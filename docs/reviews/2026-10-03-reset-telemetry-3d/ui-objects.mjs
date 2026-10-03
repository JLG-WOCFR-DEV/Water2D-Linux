async page => {
  await page.waitForFunction(() => window.__gpuHealth?.().paused && window.__gpuHealth?.().ready && !window.__gpuHealth?.().queuePending);
  return await page.evaluate(() => {
    const sim = window.__simRef();
    const document = window.__sceneDocument();
    if (!Array.isArray(document.objects)) throw Error('RT3 requires real SceneDocument.objects');
    const state = {
      health: window.__gpuHealth(), material: window.__ink3D.state(),
      objects: document.objects, bodies: sim.bodies,
      rockCount: sim.rockN, rocks: Array.from(sim.rocks),
      bodyDirty: sim._bodyDirty, rockDirty: sim._rockDirty,
      N: sim.N, aliveN: sim.aliveN,
      waterControl: Number(window.document.getElementById('o_water').value),
      renderProducerCurrent: sim.renderProducerCurrent,
      spawnRenderDirty: sim.spawnRenderDirty,
    };
    window.__rt3UI.objectStates ??= [];
    // Serialize now: host objects are mutable, so retaining references would rewrite history.
    const copy = JSON.parse(JSON.stringify(state));
    window.__rt3UI.objectStates.push(copy);
    return copy;
  });
};
