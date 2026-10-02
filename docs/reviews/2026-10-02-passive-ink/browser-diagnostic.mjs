import { SimGPU } from '/src/simGpu.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
const CAP = 12000,
  PROFILE = {
    schema: 1,
    speciesId: 1,
    reference: 'artistic-dilute',
    absorptionPerUnitAtReference: [0.16, 0.08, 0.02],
    diffusionPerSecond: 0,
  };
function check(value, message) {
  if (!value) throw new Error(message);
}
async function copy(device, buffer, bytes) {
  const stage = device.createBuffer({
    size: bytes,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  try {
    const enc = device.createCommandEncoder();
    enc.copyBufferToBuffer(buffer, 0, stage, 0, bytes);
    device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    return new Uint32Array(stage.getMappedRange().slice(0));
  } finally {
    try {
      stage.unmap();
    } catch {}
    stage.destroy();
  }
}
async function digest(words) {
  const result = await crypto.subtle.digest('SHA-256', words);
  return Array.from(new Uint8Array(result), (v) => v.toString(16).padStart(2, '0')).join('');
}
function difference(a, b, physical = false) {
  let count = 0,
    maxAbs = 0;
  const first = [],
    columns = [0, 0, 0, 0],
    fa = new Float32Array(a.buffer),
    fb = new Float32Array(b.buffer);
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i]) {
      count++;
      if (physical) {
        columns[i % 4]++;
        maxAbs = Math.max(maxAbs, Math.abs(fa[i] - fb[i]));
      }
      if (first.length < 24)
        first.push({
          index: i,
          a: a[i],
          b: b[i],
          aF: physical ? fa[i] : undefined,
          bF: physical ? fb[i] : undefined,
        });
    }
  return {
    equal: count === 0,
    count,
    columns: physical ? columns : undefined,
    maxAbs: physical ? maxAbs : undefined,
    first,
  };
}
async function fixture(enabled, index) {
  const adapter = await navigator.gpu.requestAdapter();
  check(adapter, 'No adapter');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter)),
    errors = [];
  device.addEventListener('uncapturederror', (event) =>
    errors.push({ name: event.error.constructor.name, message: event.error.message }),
  );
  // Diagnostic-only COPY_SRC on observed storage/grid and uniform/params resources; no values/passes changed.
  const create = device.createBuffer.bind(device);
  device.createBuffer = (d) =>
    create({
      ...d,
      usage:
        d.usage & (GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM)
          ? d.usage | GPUBufferUsage.COPY_SRC
          : d.usage,
    });
  const random = Math.random;
  let seed = 0x327bd159;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  let sim;
  try {
    sim = await SimGPU.create(1280, 900, device);
    sim.maxN = 3200;
    sim.spawn();
  } catch (error) {
    error.diagnostic = { enabled, index, errors: errors.slice(), initializationFailed: true };
    sim?.destroyPassiveInk();
    device.destroy();
    throw error;
  } finally {
    Math.random = random;
  }
  sim.wwScale = 0;
  sim.obst[0] = 1280 * 0.6;
  sim.obst[1] = sim.tank.floor - 80;
  sim.obst[2] = 28;
  sim.obstN = 1;
  sim._rockDirty = true;
  const snapshots = [];
  async function snapshot(step) {
    const physical = await copy(device, sim.pvBuf, CAP * 16),
      alive = await copy(device, sim.aliveBuf, CAP * 4),
      sidx = await copy(device, sim.sidxBuf, CAP * 4),
      params = await copy(device, sim.paramsBuf, 128),
      counters = await copy(device, sim.statsBuf, 64),
      gcount = await copy(device, sim._gcount, sim._nc * 4),
      gstart = await copy(device, sim._gstart, (sim._nc + 1) * 4);
    snapshots.push({ step, N: sim.N, physical, alive, sidx, params, counters, gcount, gstart });
  }
  try {
    if (enabled) {
      const activation = await sim.enablePassiveInk(PROFILE);
      check(activation.ok, 'Activation failed');
    }
    sim.tap.on = true;
    sim.tap.rate = 120;
    await snapshot(0);
    for (let step = 1; step <= 40; step++) {
      sim.step(1 / 120, false, false);
      if ([1, 2, 40].includes(step)) await snapshot(step);
    }
    check(
      errors.length === 0 && !sim.lastErr,
      'Diagnostic GPU failure: ' + JSON.stringify({ errors, lastErr: sim.lastErr }),
    );
    return {
      enabled,
      index,
      snapshots,
      errors,
      device: {
        vendor: adapter.info.vendor,
        architecture: adapter.info.architecture,
        device: adapter.info.device,
        description: adapter.info.description,
      },
    };
  } catch (error) {
    error.diagnostic = {
      enabled,
      index,
      errors: errors.slice(),
      lastErr: sim.lastErr,
      completedSteps: snapshots.map((s) => s.step),
    };
    throw error;
  } finally {
    sim.destroyPassiveInk();
    device.destroy();
  }
}
export async function runDiagnostic() {
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => 42 });
  const report = {
    ok: false,
    scope:
      'Diagnostic off/off/on/on repeats; raw atomic scatter order, unchanged shaders; no relaxed parity assertion',
  };
  try {
    const cases = [];
    for (const [index, enabled] of [false, false, true, true].entries()) {
      cases.push(await fixture(enabled, index));
      console.log(`M1 diagnostic fixture ${index} ${enabled ? 'on' : 'off'} done`);
    }
    report.devices = cases.map((c) => c.device);
    report.cases = [];
    for (const c of cases) {
      const checkpoints = [];
      for (const s of c.snapshots) {
        const hashes = {};
        for (const key of ['physical', 'alive', 'sidx', 'params', 'counters', 'gcount', 'gstart'])
          hashes[key] = await digest(s[key]);
        checkpoints.push({
          step: s.step,
          N: s.N,
          hashes,
          params: Array.from(s.params),
          counters: Array.from(s.counters),
          maxCellOccupation: Math.max(...s.gcount),
          cellsOver64: Array.from(s.gcount).filter((n) => n > 64).length,
        });
      }
      report.cases.push({ enabled: c.enabled, index: c.index, checkpoints, errors: c.errors });
    }
    report.comparisons = [];
    for (const [left, right, label] of [
      [0, 1, 'off/off'],
      [2, 3, 'on/on'],
      [0, 2, 'off/on'],
      [1, 3, 'off/on second'],
    ]) {
      const checkpoints = [];
      for (let i = 0; i < cases[left].snapshots.length; i++) {
        const a = cases[left].snapshots[i],
          b = cases[right].snapshots[i],
          diff = {};
        for (const key of ['physical', 'alive', 'sidx', 'params', 'counters', 'gcount', 'gstart'])
          diff[key] = difference(a[key], b[key], key === 'physical');
        checkpoints.push({ step: a.step, NEqual: a.N === b.N, differences: diff });
      }
      report.comparisons.push({ label, left, right, checkpoints });
    }
    report.ok = true;
  } catch (error) {
    report.failure = error.stack || String(error);
    report.failedFixture = error.diagnostic;
  } finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
  return report;
}
