/** Diagnostic-only order control. The product scatter and every physical shader remain unchanged. */
export async function controlledZeroParity({ adapter, makeSimulation, PROFILE, CAP, DT, check, canonical }) {
  const oldNow = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => 42 });
  const records = [],
    checkpoints = [];
  let maximumOccupation = 0,
    cellsOver64 = 0,
    nativeOrderDifferences = 0,
    maximumDiagnosticBufferBytes = 0;
  function equal(a, b, label) {
    check(a.length === b.length, `${label}: actual word counts differ`);
    const first = a.findIndex((v, i) => v !== b[i]);
    check(first === -1, `${label}: actual bits differ at word ${first}, ${a[first]} vs ${b[first]}`);
  }
  async function hash(words) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', words)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
  }
  try {
    for (const enabled of [false, true]) {
      // Observe private grid counts/prefix via an allocation descriptor hook confined to this fixture.
      // makeSimulation accepts this diagnostic hook before creating SimGPU resources.
      const { sim, device, errors } = await makeSimulation(adapter, 3200, 1280, 900, (device) => {
        const create = device.createBuffer.bind(device);
        device.createBuffer = (descriptor) =>
          create({
            ...descriptor,
            usage:
              descriptor.usage & (GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM)
                ? descriptor.usage | GPUBufferUsage.COPY_SRC
                : descriptor.usage,
          });
      });
      const nc = sim._nc,
        gridBytes = CAP * 4 + nc * 4 + (nc + 1) * 4,
        physicalOffset = gridBytes,
        aliveOffset = physicalOffset + CAP * 16,
        paramsOffset = aliveOffset + CAP * 4,
        countersOffset = paramsOffset + 128,
        bytes = countersOffset + 64;
      maximumDiagnosticBufferBytes = Math.max(maximumDiagnosticBufferBytes, bytes + (enabled ? CAP * 4 : 0));
      const stage = device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const replay = enabled
        ? device.createBuffer({ size: CAP * 4, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
        : null;
      const pass = sim._pass.bind(sim);
      let step = 0;
      sim._pass = (encoder, name, kernel, n, binding) => {
        if (name === 'predict') {
          encoder.copyBufferToBuffer(sim.sidxBuf, 0, stage, 0, CAP * 4);
          encoder.copyBufferToBuffer(sim._gcount, 0, stage, CAP * 4, nc * 4);
          encoder.copyBufferToBuffer(sim._gstart, 0, stage, CAP * 4 + nc * 4, (nc + 1) * 4);
          if (enabled) encoder.copyBufferToBuffer(replay, 0, sim.sidxBuf, 0, CAP * 4);
        }
        pass(encoder, name, kernel, n, binding);
      };
      async function snapshot() {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(sim.pvBuf, 0, stage, physicalOffset, CAP * 16);
        encoder.copyBufferToBuffer(sim.aliveBuf, 0, stage, aliveOffset, CAP * 4);
        encoder.copyBufferToBuffer(sim.paramsBuf, 0, stage, paramsOffset, 128);
        encoder.copyBufferToBuffer(sim.statsBuf, 0, stage, countersOffset, 64);
        device.queue.submit([encoder.finish()]);
        await stage.mapAsync(GPUMapMode.READ);
        try {
          const raw = stage.getMappedRange().slice(0),
            words = new Uint32Array(raw);
          return {
            N: sim.N,
            sidx: words.slice(0, CAP),
            gcount: words.slice(CAP, CAP + nc),
            gstart: words.slice(CAP + nc, CAP + nc + nc + 1),
            physical: words.slice(physicalOffset / 4, aliveOffset / 4),
            alive: words.slice(aliveOffset / 4, paramsOffset / 4),
            params: words.slice(paramsOffset / 4, countersOffset / 4),
            counters: words.slice(countersOffset / 4),
          };
        } finally {
          stage.unmap();
        }
      }
      async function compare(record) {
        const base = records[step];
        check(base.N === record.N, `step ${step}: host N differs`);
        for (const field of ['physical', 'alive', 'params', 'counters'])
          equal(base[field], record[field], `step ${step} ${field}`);
        if (step > 0) {
          equal(base.gcount, record.gcount, `step ${step} cell counts`);
          equal(base.gstart, record.gstart, `step ${step} cell prefix`);
          for (let cell = 0; cell < nc; cell++) {
            const lo = base.gstart[cell],
              hi = base.gstart[cell + 1];
            check(hi - lo === base.gcount[cell] && hi <= CAP, `step ${step}: invalid actual prefix`);
            const a = base.sidx.slice(lo, hi),
              b = record.sidx.slice(lo, hi);
            nativeOrderDifferences += a.reduce((sum, value, i) => sum + Number(value !== b[i]), 0);
            a.sort();
            b.sort();
            equal(a, b, `step ${step} cell ${cell} actual membership before replay`);
          }
        }
        checkpoints.push({
          step,
          N: record.N,
          physicalBitsIdentical: true,
          aliveBitsIdentical: true,
          paramsBitsIdentical: true,
          countersBitsIdentical: true,
          prefixAndMembershipIdentical: step > 0 ? true : null,
          physicalSHA256: await hash(record.physical),
          baselineScatterSHA256: step ? await hash(base.sidx) : null,
        });
      }
      try {
        if (enabled) check((await sim.enablePassiveInk(PROFILE)).ok, 'Controlled activation refused');
        sim.tap.on = true;
        sim.tap.rate = 120;
        const initial = await snapshot();
        if (enabled) await compare(initial);
        else records.push(initial);
        for (step = 1; step <= 40; step++) {
          if (enabled) device.queue.writeBuffer(replay, 0, records[step].sidx);
          sim.step(DT, false, false);
          const record = await snapshot();
          if (enabled) await compare(record);
          else {
            records.push(record);
            maximumOccupation = Math.max(maximumOccupation, ...record.gcount);
            cellsOver64 += record.gcount.reduce((sum, count) => sum + Number(count > 64), 0);
          }
        }
        if (enabled) {
          const material = await sim.readMaterialSnapshot();
          canonical(material);
          check(material.QLive === 0, 'Controlled zero profile invented dye');
        }
        check(
          errors.length === 0 && !sim.lastErr,
          'Controlled parity GPU errors: ' + JSON.stringify({ errors, lastErr: sim.lastErr }),
        );
      } catch (error) {
        error.controlledParity = {
          enabled,
          step,
          errors: errors.slice(),
          lastErr: sim.lastErr,
          completedCheckpoints: checkpoints.map((c) => c.step),
        };
        throw error;
      } finally {
        sim._pass = pass;
        stage.destroy();
        replay?.destroy();
        sim.destroyPassiveInk();
        device.destroy();
      }
    }
    return {
      ok: true,
      population: 3200,
      steps: 40,
      fixedEmissionSeed: 42,
      scope:
        'Physical bit identity conditional on replaying the actual off fixture scatter order, after actual prefix/membership equality; product scatter determinism is unqualified',
      maximumOccupation,
      cellStepsOver64: cellsOver64,
      nativeOrderDifferences,
      maximumDiagnosticBufferBytes,
      checkpoints,
      baselineHostRecords: records.length,
      baselineHostRecordsBytes: records.reduce(
        (total, record) =>
          total +
          ['sidx', 'gcount', 'gstart', 'physical', 'alive', 'params', 'counters'].reduce(
            (sum, key) => sum + record[key].byteLength,
            0,
          ),
        0,
      ),
      hostMemoryScope:
        'Diagnostic host arrays recorded for 41 boundaries, separate from GPU module/peak budgets; one current on record and transient hashes also exist',
      diagnosticBuffers:
        'one grid+physical staging buffer and one CAP*4 replay buffer, destroyed with each fixture',
    };
  } finally {
    if (oldNow) Object.defineProperty(performance, 'now', oldNow);
    else delete performance.now;
  }
}
