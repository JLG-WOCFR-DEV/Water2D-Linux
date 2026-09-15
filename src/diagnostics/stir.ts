import { kFinalize } from '../wgslComp';
import { SimGPU } from '../simGpu';
import { Sim3D } from '../sim3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { applyStirCommand2D, driveStirCommand2D, linearStirEvents2D } from '../stirCommand2d';
import { applyStirCommand3D, driveStirCommand3D, linearStirEvents3D } from '../stirCommand3d';

const output = document.getElementById('report')!;
async function read(device: GPUDevice, buffer: GPUBuffer, floats: number) {
  const stage = device.createBuffer({ size: floats * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder(); enc.copyBufferToBuffer(buffer, 0, stage, 0, floats * 4);
  device.queue.submit([enc.finish()]); await stage.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(stage.getMappedRange().slice(0)); stage.unmap(); stage.destroy(); return data;
}
async function run() {
  const contained = new URLSearchParams(location.search).has('contained');
  const results = [], failures: string[] = [];
  let adapterInfo = {};
  for (const mode of ['2d', 'pbf', 'flex'] as const) {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU indisponible');
    adapterInfo = { vendor: adapter.info.vendor, architecture: adapter.info.architecture };
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
    const errors: string[] = [];
    device.addEventListener('uncapturederror', e => errors.push(e.error.message));
    try {
      const sim = mode === '2d' ? await SimGPU.create(640, 420, device) : await Sim3D.create(device, { flex: mode === 'flex', capacity: 6000 });
      sim.maxN = mode === '2d' ? 900 : 4000; sim.tap.on = false; sim.spawn(1);
      if (sim instanceof SimGPU) { sim.hole.w = 0; if (contained) sim.tank.top = -2000; }
      let escapeCount: GPUBuffer | null = null, escapes: GPUBuffer | null = null;
      if (sim instanceof SimGPU) {
        escapeCount = device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        escapes = device.createBuffer({ size: sim.N * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const code = kFinalize.replace('@compute @workgroup_size(64)', '@group(0) @binding(5) var<storage, read_write> escapeCount: array<atomic<u32>>;\n@group(0) @binding(6) var<storage, read_write> escapes: array<vec4f>;\n@compute @workgroup_size(64)')
          .replace('alive[i] = 0u;', 'let slot = atomicAdd(&escapeCount[0], 1u); if (slot < arrayLength(&escapes)) { escapes[slot] = vec4f(pos, vel); } alive[i] = 0u;');
        const types: GPUBufferBindingType[] = ['uniform', 'storage', 'read-only-storage', 'storage', 'read-only-storage', 'storage', 'storage'];
        const layout = device.createBindGroupLayout({ entries: types.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) });
        sim.kFinalize = { layout, pipe: device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } }) };
        sim._entries.finalize.push(escapeCount, escapes); sim._entries.finalizeAlt.push(escapeCount, escapes); sim._bgCache.clear();
      }
      for (let i = 0; i < 360; i++) { sim.step(1 / 120, false, false); if (i % 20 === 19) await device.queue.onSubmittedWorkDone(); }
      const count = sim.N, initial = await read(device, sim.pvBuf, count * 4);
      const initialVel = sim instanceof Sim3D ? await read(device, sim.velBuf, count * 4) : null;
      const cases = [];
      for (const hz of [60, 30, 120]) {
        sim.spawn(1); device.queue.writeBuffer(sim.pvBuf, 0, initial);
        if (escapeCount) device.queue.writeBuffer(escapeCount, 0, new Uint32Array(1));
        if (sim instanceof Sim3D && initialVel) device.queue.writeBuffer(sim.velBuf, 0, initialVel);
        const trajectory = sim instanceof SimGPU
          ? driveStirCommand2D(linearStirEvents2D(0.5, 120, hz))
          : driveStirCommand3D(linearStirEvents3D(0.5, 120, hz));
        for (const sample of trajectory.samples) {
          if (sim instanceof SimGPU && 'vx' in sample) applyStirCommand2D(sim.mouse, sample);
          else if (sim instanceof Sim3D && 'mv' in sample) applyStirCommand3D(sim.mouse, sample);
          sim.step(1 / 120, false, false); sim.step(1 / 120, false, false);
          await device.queue.onSubmittedWorkDone();
        }
        const pv = await read(device, sim.pvBuf, count * 4);
        const vel = sim instanceof Sim3D ? await read(device, sim.velBuf, count * 4) : pv;
        const aliveData = await read(device, sim.aliveBuf, count);
        const flags = new Uint32Array(aliveData.buffer);
        const active = flags.reduce((a, b) => a + Number(b !== 0), 0);
        let outflowCount = 0;
        let outflowRecords: number[][] = [];
        if (escapeCount && escapes) {
          outflowCount = new Uint32Array((await read(device, escapeCount, 1)).buffer)[0];
          if (outflowCount > count) throw new Error('Trace des sorties débordée');
          if (outflowCount) {
            const data = await read(device, escapes, outflowCount * 4);
            outflowRecords = Array.from({ length: outflowCount }, (_, i) => Array.from(data.subarray(i * 4, i * 4 + 4)));
          }
        }
        const explainedOutflow = active + outflowCount === count && outflowRecords.every(p => p[1] > 550 || p[0] < -180 || p[0] > 820);
        const dim = mode === '2d' ? 2 : 3, center = Array(dim).fill(0) as number[];
        let kineticPerParticle = 0;
        for (let i = 0; i < count; i++) if (flags[i]) for (let axis = 0; axis < dim; axis++) {
          center[axis] += pv[i * 4 + axis] / active;
          kineticPerParticle += 0.5 * vel[i * 4 + axis + (dim === 2 ? 2 : 0)] ** 2 / active;
        }
        const current = { hz, active, outflowCount, outflowRecords, explainedOutflow, center, kineticPerParticle, impulse: trajectory.impulse,
          finite: pv.every(Number.isFinite) && vel.every(Number.isFinite), error: sim.lastErr };
        if (active !== count || !current.finite || current.error) failures.push(`${mode}/${hz} : état physique invalide`);
        const expected = mode === '2d' ? 120 : 960;
        if (Math.abs(trajectory.impulse[0] / expected - 1) > 0.02) failures.push(`${mode}/${hz} : impulsion hors ±2 %`);
        if (cases.length) {
          const ref = cases[0];
          if (Math.hypot(...center.map((v, i) => v - ref.center[i])) > 4) failures.push(`${mode}/${hz} : centre hors 4 unités`);
          if (Math.abs(kineticPerParticle - ref.kineticPerParticle) > Math.max(2, Math.abs(ref.kineticPerParticle) * 0.15)) failures.push(`${mode}/${hz} : énergie hors 15 % / plancher 2`);
        }
        cases.push(current);
      }
      if (errors.length) failures.push(...errors);
      results.push({ mode, count, cases, errors });
      output.textContent = JSON.stringify({ running: true, results, failures }, null, 2);
    } finally { await device.queue.onSubmittedWorkDone(); device.destroy(); }
  }
  output.textContent = JSON.stringify({ ok: failures.length === 0, adapter: adapterInfo, contained, results, failures,
    contract: { impulseRelative: 0.02, center: 4, energyRelative: 0.15, energyFloor: 2 } }, null, 2);
}
run().catch(error => { output.textContent = JSON.stringify({ ok: false, error: String(error) }); });
