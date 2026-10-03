async page => {
  await page.waitForFunction(() => window.__gpuHealth?.().paused && window.__gpuHealth?.().ready && !window.__gpuHealth?.().queuePending);
  const result = await page.evaluate(async () => {
    const sim = window.__simRef(), gate = sim.materialGate;
    const before = window.__gpuHealth(), generation = sim._gen;
    const bytes = sim.CAP * 4;
    if (sim.CAP !== 12000 || bytes > 1024 * 1024) throw Error('RT3 UI census bounds');
    if (!gate) throw Error('RT3 UI requires the actual application gate');
    const lease = await gate.acquire('rt3-ui-census');
    let stage;
    let census;
    try {
      const { checkedRenderTargetAllocation3D } = await import('/src/renderTargetAllocation3d.ts');
      stage = await checkedRenderTargetAllocation3D(sim.device,
        () => sim.device.createBuffer({ label: 'rt3.ui.readonly-alive', size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
        candidate => candidate?.destroy());
      const encoder = sim.device.createCommandEncoder();
      encoder.copyBufferToBuffer(sim.aliveBuf, 0, stage, 0, bytes);
      sim.device.queue.submit([encoder.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      if (sim._gen !== generation) throw Error('RT3 UI seed changed during census');
      if (lease) gate.check(lease);
      const alive = new Uint32Array(stage.getMappedRange());
      if (!alive.every(value => value === 0 || value === 1)) throw Error('RT3 UI invalid alive slot');
      census = alive.reduce((total, value) => total + value, 0);
    } finally {
      try { stage?.unmap(); } catch { /* Device failure can invalidate mapping. */ }
      stage?.destroy();
      if (lease) gate.release(lease);
    }
    const material = window.__ink3D.state();
    let snapshot;
    if (material.enabled) {
      const actual = await window.__ink3D.snapshot();
      snapshot = { epoch: actual.epoch, liveCount: actual.liveCount, simulatedSeconds: actual.simulatedSeconds,
        QLive: actual.QLive, ids: Array.from(actual.particleIds), concentrations: Array.from(actual.concentrations) };
    }
    const document = window.__sceneDocument();
    const state = { before, after: window.__gpuHealth(), N: sim.N, aliveN: sim.aliveN, capacity: sim.CAP, census,
      renderProducerCurrent: sim.renderProducerCurrent, spawnRenderDirty: sim.spawnRenderDirty,
      material, snapshot, bodies: document.bodies, rocks: document.rocks,
      waterControl: Number(window.document.getElementById('o_water').value),
      errors: { page: window.__rt3UI.pageErrors.slice(), gpu: window.__rt3UI.gpuErrors.slice() },
      privateStageBytes: bytes, privateStageDestroyed: true };
    window.__rt3UI.states.push(state);
    return state;
  });
  console.log(JSON.stringify(result));
};
