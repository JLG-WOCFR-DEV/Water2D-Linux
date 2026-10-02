import { SimGPU } from '/src/simGpu.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
import { controlledZeroParity } from './scatter-replay.mjs';

const PROFILE = {
  schema: 1,
  speciesId: 1,
  reference: 'artistic-dilute',
  absorptionPerUnitAtReference: [0.16, 0.08, 0.02],
  diffusionPerSecond: 0,
};
const CAP = 12000,
  DT = 1 / 120;
function check(value, message) {
  if (!value) throw new Error(message);
}
function accepted(result) {
  check(result.ok, 'Material command refused: ' + result.reason);
  return result;
}
function close(a, b, scale = 1) {
  check(Math.abs(a - b) <= 1e-6 * Math.max(1, scale), `Budget mismatch ${a} vs ${b}, scale ${scale}`);
}
function canonical(snapshot) {
  check(snapshot.liveCount === snapshot.particleIds.length, 'Count/IDs mismatch');
  check(new Set(snapshot.particleIds).size === snapshot.liveCount, 'Duplicate live ID');
  check(
    snapshot.particleIds.every((id) => id > 0),
    'Zero live ID',
  );
  check(
    snapshot.concentrations.every((c) => Number.isFinite(c) && c >= 0 && c <= 1),
    'Invalid c',
  );
  check(
    snapshot.material.subarray(snapshot.liveCount * 4).every((v) => v === 0),
    'Nonzero material tail',
  );
  const b = snapshot.ledger;
  close(
    snapshot.QLive,
    b.initialQ + b.injectedQ + b.emittedQ - b.removedQ,
    b.initialQ + b.injectedQ + b.emittedQ + b.removedQ,
  );
}
function points(snapshot) {
  return {
    epoch: snapshot.epoch,
    revision: snapshot.revision,
    liveCount: snapshot.liveCount,
    simulatedSeconds: snapshot.simulatedSeconds,
    positions: Array.from({ length: snapshot.liveCount }, (_, i) => [
      snapshot.physical[i * 4],
      snapshot.physical[i * 4 + 1],
    ]),
    particleIds: Array.from(snapshot.particleIds),
    concentrations: Array.from(snapshot.concentrations),
    QLive: snapshot.QLive,
  };
}
function seedRandom() {
  let state = 0x327bd159;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}
async function readBuffer(device, source, bytes) {
  const stage = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  try {
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(source, 0, stage, 0, bytes);
    device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    return stage.getMappedRange().slice(0);
  } finally {
    try {
      stage.unmap();
    } catch {}
    stage.destroy();
  }
}
async function makeSimulation(adapter, count, W = 3200, H = 1800, configureDiagnosticDevice) {
  // Dawn consumes an adapter when creating its device. Fresh instance for each sequential fixture.
  const freshAdapter = await navigator.gpu.requestAdapter();
  check(freshAdapter, 'No actual adapter for fixture');
  for (const key of ['vendor', 'architecture', 'device', 'description']) {
    check(freshAdapter.info[key] === adapter.info[key], 'GPU family changed between sequential fixtures');
  }
  const device = await freshAdapter.requestDevice(gpuDeviceDescriptor(freshAdapter));
  const errors = [];
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
  configureDiagnosticDevice?.(device);
  const random = Math.random;
  Math.random = seedRandom();
  let sim;
  try {
    sim = await SimGPU.create(W, H, device);
    sim.maxN = count;
    sim.spawn();
    check(sim.N === count, 'Actual spawn does not fill requested population');
  } finally {
    Math.random = random;
  }
  sim.wwScale = 0;
  sim.obst[0] = W * 0.6;
  sim.obst[1] = sim.tank.floor - 80;
  sim.obst[2] = 28;
  sim.obstN = 1;
  sim._rockDirty = true;
  return { sim, device, errors };
}

/** Copies from the actual encoder immediately before physical compactA and after material publication.
 * This oracle ties all four material words to the actual physical carrier, independently of c(id). */
function configureOracleDevice(device) {
  // The oracle reads the actual material transport uniform. COPY_SRC is diagnostic-only.
  const create = device.createBuffer.bind(device);
  device.createBuffer = (descriptor) =>
    create({
      ...descriptor,
      usage:
        descriptor.usage & GPUBufferUsage.UNIFORM
          ? descriptor.usage | GPUBufferUsage.COPY_SRC
          : descriptor.usage,
    });
}
function transportOracle(sim, device) {
  const ink = sim.ink,
    bytes = CAP * 88 + 192;
  const stage = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const pass = sim._pass.bind(sim);
  sim._pass = (enc, name, k, n, bindingName) => {
    if (name === 'compactA') {
      enc.copyBufferToBuffer(sim.pvBuf, 0, stage, 0, CAP * 16);
      enc.copyBufferToBuffer(sim.aliveBuf, 0, stage, CAP * 16, CAP * 4);
      enc.copyBufferToBuffer(sim.aliveDstBuf, 0, stage, CAP * 20, CAP * 4);
      enc.copyBufferToBuffer(ink.current, 0, stage, CAP * 24, CAP * 16);
      enc.copyBufferToBuffer(sim.statsBuf, 0, stage, CAP * 40, 64);
      enc.copyBufferToBuffer(ink.uniforms, 32 * ink.stride, stage, CAP * 40 + 64, 64);
    }
    if (name === 'renderPack') {
      enc.copyBufferToBuffer(ink.contributions, 0, stage, CAP * 40 + 128, CAP * 16);
      enc.copyBufferToBuffer(sim.pvBuf, 0, stage, CAP * 56 + 128, CAP * 16);
      enc.copyBufferToBuffer(ink.current, 0, stage, CAP * 72 + 128, CAP * 16);
      enc.copyBufferToBuffer(sim.statsBuf, 0, stage, CAP * 88 + 128, 64);
    }
    pass(enc, name, k, n, bindingName);
  };
  return {
    bytes,
    destroy: () => {
      sim._pass = pass;
      stage.destroy();
    },
    async read() {
      await stage.mapAsync(GPUMapMode.READ);
      const data = stage.getMappedRange().slice(0);
      stage.unmap();
      return data;
    },
  };
}
function auditTransport(data, requireMapping = true) {
  const pv = new Uint32Array(data, 0, CAP * 4),
    alive = new Uint32Array(data, CAP * 16, CAP),
    dst = new Uint32Array(data, CAP * 20, CAP);
  const old = new Uint32Array(data, CAP * 24, CAP * 4),
    oldF = new Float32Array(data, CAP * 24, CAP * 4);
  const stats = new Uint32Array(data, CAP * 40, 16),
    prm = new Uint32Array(data, CAP * 40 + 64, 16),
    prmF = new Float32Array(data, CAP * 40 + 64, 16);
  const contributions = new Float32Array(data, CAP * 40 + 128, CAP * 4),
    finalPv = new Uint32Array(data, CAP * 56 + 128, CAP * 4),
    finalMat = new Uint32Array(data, CAP * 72 + 128, CAP * 4);
  const n = prm[1],
    survivors = stats[5],
    total = stats[0],
    postStats = new Uint32Array(data, CAP * 88 + 128, 16);
  let mismatches = 0,
    removedQ = 0,
    emittedQ = 0;
  const raw = [0, 0, 0, 0];
  const firstMappingMismatches = [];
  for (let i = 0; i < CAP; i++)
    for (let c = 0; c < 4; c++) {
      const q = contributions[i * 4 + c];
      check(Number.isFinite(q) && q >= 0, 'Invalid event contribution');
      raw[c] += q;
    }
  for (let i = 0; i < n; i++) {
    if (!alive[i]) {
      removedQ += oldF[i * 4 + 2];
      continue;
    }
    const target = dst[i];
    check(target < survivors, 'Alive destination outside survivor prefix');
    for (let c = 0; c < 4; c++)
      if (pv[i * 4 + c] !== finalPv[target * 4 + c] || old[i * 4 + c] !== finalMat[target * 4 + c]) {
        mismatches++;
        if (firstMappingMismatches.length < 16)
          firstMappingMismatches.push({
            source: i,
            target,
            word: c,
            physicalBefore: pv[i * 4 + c],
            physicalAfter: finalPv[target * 4 + c],
            materialBefore: old[i * 4 + c],
            materialAfter: finalMat[target * 4 + c],
          });
      }
  }
  const emitterBits = new Uint32Array(new Float32Array([prmF[8]]).buffer)[0];
  for (let i = survivors; i < total; i++) {
    const expected = [prm[2] + i - survivors, 0, emitterBits, 0];
    for (let c = 0; c < 4; c++) if (finalMat[i * 4 + c] !== expected[c]) mismatches++;
    emittedQ += prmF[8];
  }
  for (let i = total * 4; i < finalMat.length; i++) if (finalMat[i]) mismatches++;
  const result = {
    mismatches,
    survivors,
    total,
    emittedQ,
    removedQ,
    rawQ: raw,
    diagnostics: {
      n,
      survivors,
      total,
      statsBeforeCompaction: Array.from(stats),
      statsAfterPublication: Array.from(postStats),
      transportParamsWords: Array.from(prm),
      transportParamsFloats: Array.from(prmF),
      aliveCount: alive.subarray(0, n).reduce((sum, value) => sum + Number(value !== 0), 0),
      deadCount: alive.subarray(0, n).reduce((sum, value) => sum + Number(value === 0), 0),
      firstDeadIndices: Array.from(alive.subarray(0, n), (value, index) => (value === 0 ? index : -1))
        .filter((index) => index >= 0)
        .slice(0, 64),
      alivePrefix: Array.from(alive.subarray(0, 32)),
      destinationPrefix: Array.from(dst.subarray(0, 32)),
      firstMappingMismatches,
    },
  };
  try {
    if (requireMapping) {
      check(
        stats[0] === postStats[0] && stats[5] === postStats[5],
        'Compaction changed published scan counts',
      );
      close(raw[0], 0);
      close(raw[1], emittedQ, emittedQ);
      close(raw[2], removedQ, removedQ);
      check(mismatches === 0, `Physical/material gather mismatches: ${mismatches}`);
    }
  } catch (error) {
    error.transportAudit = result;
    throw error;
  }
  return result;
}

async function campaign(adapter, count) {
  const { sim, device, errors } = await makeSimulation(adapter, count, 3200, 1800, configureOracleDevice);
  let oracle, lastAudit, previousLiveCount, attemptedCullSlots;
  let activeStep = 0;
  try {
    accepted(await sim.enablePassiveInk(PROFILE));
    let snapshot = await sim.readMaterialSnapshot();
    canonical(snapshot);
    check(snapshot.liveCount === count, 'Activation used stale host/poll count');
    // Three isolated nonuniform marked carriers, plus broad dilute spots, through the actual validated API.
    const slots = [0, Math.floor(count / 2), count - 1];
    for (let k = 0; k < slots.length; k++) {
      const i = slots[k],
        before = snapshot;
      accepted(
        sim.addInk({
          epoch: snapshot.epoch,
          center: [snapshot.physical[i * 4], snapshot.physical[i * 4 + 1]],
          radius: 2,
          dose01: [0.071, 0.333, 0.977][k],
        }),
      );
      snapshot = await sim.readMaterialSnapshot();
      canonical(snapshot);
      close(
        snapshot.ledger.injectedQ - before.ledger.injectedQ,
        snapshot.QLive - before.QLive,
        snapshot.QLive,
      );
      const beforeBits = new Uint32Array(before.concentrations.buffer),
        afterBits = new Uint32Array(snapshot.concentrations.buffer);
      const expectedBits = new Uint32Array(
        new Float32Array([Math.fround([0.071, 0.333, 0.977][k])]).buffer,
      )[0];
      check(afterBits[i] === expectedBits, 'Isolated injection did not write the declared f32 dose');
      for (let j = 0; j < snapshot.liveCount; j++) {
        check(snapshot.particleIds[j] === before.particleIds[j], 'Paused injection changed carrier identity');
        if (j !== i)
          check(afterBits[j] === beforeBits[j], 'Radius-2 isolated injection changed a different carrier');
      }
    }
    // Put this one analytic carrier at an exactly representable x. No material is edited.
    // Its +11 offset and radius22 then produce r/R=1/2 exactly in binary f32.
    const analyticPhysical = snapshot.physical.slice();
    analyticPhysical[0] = 112;
    device.queue.writeBuffer(sim.pvBuf, 0, analyticPhysical);
    snapshot = await sim.readMaterialSnapshot();
    let before = snapshot;
    accepted(
      sim.addInk({
        epoch: snapshot.epoch,
        center: [snapshot.physical[0] + 11, snapshot.physical[1]],
        radius: 22,
        dose01: 0.5,
      }),
    );
    snapshot = await sim.readMaterialSnapshot();
    canonical(snapshot);
    const expectedHalfRadius = Math.fround(Math.min(1, before.concentrations[0] + 0.2109375));
    check(
      new Uint32Array(snapshot.concentrations.buffer)[0] ===
        new Uint32Array(new Float32Array([expectedHalfRadius]).buffer)[0],
      'Independent analytic r=R/2 kernel oracle failed',
    );
    close(snapshot.ledger.injectedQ - before.ledger.injectedQ, snapshot.QLive - before.QLive, snapshot.QLive);
    before = snapshot;
    accepted(
      sim.addInk({
        epoch: snapshot.epoch,
        center: [snapshot.physical[0], snapshot.physical[1]],
        radius: 2,
        dose01: 1,
      }),
    );
    snapshot = await sim.readMaterialSnapshot();
    canonical(snapshot);
    check(snapshot.concentrations[0] === 1, 'Independent clip-to-one kernel oracle failed');
    check(snapshot.ledger.clippedQ > before.ledger.clippedQ, 'Clipped dose receipt was not recorded');
    const beforeClipBits = new Uint32Array(before.concentrations.buffer),
      afterClipBits = new Uint32Array(snapshot.concentrations.buffer);
    for (let i = 1; i < snapshot.liveCount; i++)
      check(beforeClipBits[i] === afterClipBits[i], 'Isolated clipping changed another carrier');
    close(snapshot.ledger.injectedQ - before.ledger.injectedQ, 1 - before.concentrations[0], snapshot.QLive);
    for (const [dx, dose] of [
      [-0.12, 0.91],
      [0, 0.23],
      [0.17, 1e-7],
    ]) {
      const before = snapshot;
      accepted(
        sim.addInk({
          epoch: snapshot.epoch,
          center: [sim.W * (0.5 + dx), sim.tank.floor - 55],
          radius: 220,
          dose01: dose,
        }),
      );
      snapshot = await sim.readMaterialSnapshot();
      canonical(snapshot);
      close(
        snapshot.ledger.injectedQ - before.ledger.injectedQ,
        snapshot.QLive - before.QLive,
        snapshot.QLive,
      );
    }
    const initial = points(snapshot),
      initialIds = new Map(
        Array.from(snapshot.particleIds, (id, i) => [id, new Uint32Array(snapshot.concentrations.buffer)[i]]),
      );
    oracle = transportOracle(sim, device);
    sim.tap.on = true;
    sim.tap.rate = 240;
    sim.hole.w = 260;
    sim.hole.x = 0.5;
    let oracleEmitted = 0,
      oracleRemoved = 0,
      emittedCount = 0,
      removedCount = 0;
    const steps = [],
      poses = [initial];
    for (let step = 1; step <= 600; step++) {
      activeStep = step;
      previousLiveCount = snapshot.liveCount;
      attemptedCullSlots = [];
      if (step === 2 || (count === CAP && step === 3)) {
        // Physical fixture exits above the tank through the actual lateral cull branch.
        // The terminal floor projection would return a below-floor fixture into the tank.
        const modified = snapshot.physical.slice();
        attemptedCullSlots = [0, Math.floor(snapshot.liveCount / 2), snapshot.liveCount - 1];
        for (const [k, i] of attemptedCullSlots.entries()) {
          modified[i * 4] = -360 - k * 64;
          modified[i * 4 + 1] = -240 - k * 32;
          modified[i * 4 + 2] = 0;
          modified[i * 4 + 3] = 0;
        }
        device.queue.writeBuffer(sim.pvBuf, 0, modified);
      }
      if (step === (count === CAP ? 4 : 3)) sim.hole.w = 260;
      if (step === 301) accepted(sim.setEmitterConcentration(0.27));
      sim.mouse.active = step >= 30 && step <= 450;
      sim.mouse.x = sim.W * 0.5;
      sim.mouse.y = sim.tank.floor - 65;
      sim.mouse.vx = Math.sin(step * 0.03) * 190;
      sim.mouse.vy = Math.cos(step * 0.02) * 95;
      sim.step(DT, false, false);
      const audit = auditTransport(await oracle.read());
      lastAudit = audit;
      const actualBirths = audit.total - audit.survivors,
        actualRemoved = previousLiveCount - audit.survivors;
      oracleEmitted += audit.emittedQ;
      oracleRemoved += audit.removedQ;
      emittedCount += actualBirths;
      if (step === (count === CAP ? 3 : 2))
        check(actualRemoved > 0 && actualBirths > 0, 'Death + actual birth fixture did not discriminate');
      // Deliberately no polling for 50 submissions; the host N overestimates drainage.
      if (step % 50 === 0 || (count === CAP && step === 2)) sim._poll();
      const previous = snapshot;
      snapshot = await sim.readMaterialSnapshot();
      canonical(snapshot);
      close(snapshot.ledger.emittedQ - previous.ledger.emittedQ, audit.emittedQ, audit.emittedQ);
      close(snapshot.ledger.removedQ - previous.ledger.removedQ, audit.removedQ, audit.removedQ);
      const currentBits = new Uint32Array(snapshot.concentrations.buffer);
      for (let i = 0; i < snapshot.liveCount; i++)
        if (initialIds.has(snapshot.particleIds[i]))
          check(currentBits[i] === initialIds.get(snapshot.particleIds[i]), 'D=0 changed surviving c(id)');
      removedCount += previous.liveCount + (audit.total - audit.survivors) - snapshot.liveCount;
      steps.push({
        step,
        previousLiveCount,
        actualScanN: audit.diagnostics.n,
        survivors: audit.survivors,
        total: audit.total,
        actualBirths,
        actualRemoved,
        liveCount: snapshot.liveCount,
        revision: snapshot.revision,
        QLive: snapshot.QLive,
        emittedQ: audit.emittedQ,
        removedQ: audit.removedQ,
      });
      if ([60, 300, 600].includes(step)) poses.push(points(snapshot));
    }
    check(emittedCount > 0 && removedCount > 0, 'No real sources/sinks during duration campaign');
    close(snapshot.ledger.emittedQ, oracleEmitted, oracleEmitted);
    close(snapshot.ledger.removedQ, oracleRemoved, oracleRemoved);
    check(errors.length === 0, 'Uncaptured GPU errors');
    check(!sim.lastErr, 'Solver error: ' + sim.lastErr);
    return {
      ok: true,
      population: count,
      capacity: CAP,
      steps: 600,
      dt: DT,
      deviceResidentBytes: sim.ink.residentBytes,
      oracleStagingBytes: oracle.bytes,
      snapshotPeakBytes: CAP * 32 + 64 + 1024 * 32,
      moduleAndOraclePeakBytes: sim.ink.residentBytes + oracle.bytes + CAP * 32 + 64 + 1024 * 32,
      initial,
      poses,
      events: steps,
      emittedCount,
      removedCount,
      ledger: snapshot.ledger,
      finalLiveCount: snapshot.liveCount,
      independentInjectionOracles: {
        isolatedMarkers: 3,
        halfRadiusIncrement: 0.2109375,
        halfRadiusBitsExact: true,
        clipToOne: true,
      },
      cullScope:
        'Deaths forced solely by physical positions above the tank beyond the lateral solver bounds, with real same-submission emitter births; no alive/material edits. Natural hole drainage is unqualified.',
      errors,
    };
  } catch (error) {
    error.campaign = {
      population: count,
      step: activeStep,
      previousLiveCount,
      attemptedCullSlots,
      audit: error.transportAudit ?? lastAudit,
      hostN: sim.N,
      errors: errors.slice(),
      lastErr: sim.lastErr,
    };
    throw error;
  } finally {
    oracle?.destroy();
    sim.destroyPassiveInk();
    device.destroy();
  }
}

async function zeroParity(adapter) {
  const originalNow = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => 42 });
  const cases = [];
  try {
    for (const enabled of [false, true]) {
      const { sim, device, errors } = await makeSimulation(adapter, 3200, 1280, 900);
      try {
        if (enabled) accepted(await sim.enablePassiveInk(PROFILE));
        sim.tap.on = true;
        sim.tap.rate = 120;
        for (let i = 0; i < 40; i++) sim.step(DT, false, false);
        const physical = await readBuffer(device, sim.pvBuf, CAP * 16),
          alive = await readBuffer(device, sim.aliveBuf, CAP * 4);
        cases.push({ physical: new Uint32Array(physical), alive: new Uint32Array(alive), N: sim.N, errors });
        if (enabled) {
          const snapshot = await sim.readMaterialSnapshot();
          canonical(snapshot);
          check(snapshot.QLive === 0, 'Zero activation invented dye');
        }
      } finally {
        sim.destroyPassiveInk();
        device.destroy();
      }
    }
    check(cases[0].N === cases[1].N, 'Zero activation changed N');
    check(
      cases[0].physical.every((v, i) => v === cases[1].physical[i]) &&
        cases[0].alive.every((v, i) => v === cases[1].alive[i]),
      'Zero activation changed actual physical bits',
    );
    check(
      cases.every((c) => c.errors.length === 0),
      'Parity GPU errors',
    );
    return { ok: true, population: 3200, steps: 40, fixedEmissionSeed: 42, physicalBitsIdentical: true };
  } finally {
    if (originalNow) Object.defineProperty(performance, 'now', originalNow);
    else delete performance.now;
  }
}

async function journalDuration(adapter) {
  const { sim, device, errors } = await makeSimulation(adapter, 3200);
  let drains = 0;
  try {
    const { epoch } = accepted(await sim.enablePassiveInk(PROFILE));
    for (let step = 0; step < 600; step++) {
      if (sim.materialNeedsFlush) {
        accepted(await sim.flushMaterialCommands());
        drains++;
      }
      accepted(sim.addInk({ epoch, center: [-1000, -1000], radius: 10, dose01: 0 }));
      sim.step(DT, false, false);
    }
    const snapshot = await sim.readMaterialSnapshot();
    canonical(snapshot);
    check(drains >= 1, 'No actual bounded journal drain');
    check(snapshot.ledger.archivedEvents > 0, 'Host history never exercised summary bound');
    check(
      snapshot.ledger.events.length === 1024 && snapshot.ledger.historyToSequence === 1200,
      'Journal loss/double counting',
    );
    check(snapshot.QLive === 0 && errors.length === 0, 'Journal duration failed');
    const again = await sim.readMaterialSnapshot();
    check(
      again.ledger.historyToSequence === 1200 && again.ledger.injectedQ === snapshot.ledger.injectedQ,
      'Snapshot double consumed journal',
    );
    return {
      ok: true,
      population: 3200,
      steps: 600,
      events: 1200,
      actualDrains: drains,
      ledger: snapshot.ledger,
      errors,
    };
  } finally {
    sim.destroyPassiveInk();
    device.destroy();
  }
}

async function redGather(adapter) {
  const { sim, device, errors } = await makeSimulation(adapter, 3200, 3200, 1800, configureOracleDevice);
  let oracle, audit;
  try {
    const { epoch } = accepted(await sim.enablePassiveInk(PROFILE));
    let snapshot = await sim.readMaterialSnapshot();
    accepted(
      sim.addInk({ epoch, center: [snapshot.physical[0], snapshot.physical[1]], radius: 2, dose01: 0.71 }),
    );
    snapshot = await sim.readMaterialSnapshot();
    sim.hole.w = sim.tank.R - sim.tank.L;
    const changed = snapshot.physical.slice();
    changed[0] = -360;
    changed[1] = -240;
    device.queue.writeBuffer(sim.pvBuf, 0, changed);
    oracle = transportOracle(sim, device);
    const ink = sim.ink,
      pass = ink.pass.bind(ink);
    ink.pass = (enc, name, ...args) => {
      if (name === 'compact') {
        enc.clearBuffer(ink.contributions);
        return;
      }
      pass(enc, name, ...args);
    };
    sim.step(DT, false, false);
    audit = auditTransport(await oracle.read(), false);
    check(
      errors.length === 0 && !sim.lastErr,
      'Red oracle capture GPU errors: ' + JSON.stringify({ errors, lastErr: sim.lastErr, audit }),
    );
    check(audit.mismatches > 0, 'Omitted gather fault did not fail physical ownership');
    let rejected = false;
    try {
      await sim.readMaterialSnapshot();
    } catch {
      rejected = true;
    }
    check(rejected, 'Malformed red state was published as a valid snapshot');
    check(errors.length === 0, 'Red must be an oracle failure, not WGSL validation failure');
    return {
      ok: true,
      fault: 'material gather omitted',
      physicalOwnershipMismatches: audit.mismatches,
      snapshotRejected: true,
      independentlyExpectedRemovedQ: audit.removedQ,
      observedRemovedContributionsQ: audit.rawQ[2],
      diagnostics: audit.diagnostics,
      errors,
    };
  } catch (error) {
    error.redGather = {
      audit,
      errors: errors.slice(),
      lastErr: sim.lastErr,
      hostN: sim.N,
      holeWidth: sim.hole.w,
      oracleStagingBytes: oracle?.bytes,
    };
    throw error;
  } finally {
    oracle?.destroy();
    sim.destroyPassiveInk();
    device.destroy();
  }
}

export async function runProbe() {
  const adapter = await navigator.gpu?.requestAdapter();
  check(adapter, 'No actual WebGPU adapter');
  const info = adapter.info,
    deviceInfo = {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    };
  const report = {
    ok: false,
    device: deviceInfo,
    units: { length: 'simulation-unit', time: 'second', concentration: 'reference-fraction' },
    scope: 'M1 transport only; no product ink appearance, diffusion, p95 or other GPU qualification',
  };
  try {
    report.uncontrolledZeroParity = {
      qualified: false,
      evidence: 'gpu-diagnostic.json and the original red result retained by the runner archive',
      reason:
        'Raw atomic scatter is non-deterministic, including off/off at the first step. The original bit-identity assertion remains unchanged in this harness; its red result is preserved.',
    };
    report.controlledZeroParity = await controlledZeroParity({
      adapter,
      makeSimulation,
      PROFILE,
      CAP,
      DT,
      check,
      canonical,
    });
    console.log('M1 conditional scatter-replay zero-parity green');
    report.red = await redGather(adapter);
    console.log('M1 omitted-gather red discriminates');
    report.campaigns = [];
    for (const count of [3200, 12000]) {
      report.campaigns.push(await campaign(adapter, count));
      console.log(`M1 ${count} x600 transport green`);
    }
    report.journal = await journalDuration(adapter);
    console.log('M1 journal1200 green');
    report.ok = true;
  } catch (error) {
    report.failure = error.stack || String(error);
    report.controlledFailure = error.controlledParity;
    report.redFailure = error.redGather;
    report.campaignFailure = error.campaign;
  }
  return report;
}
