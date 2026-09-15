import { SimGPU } from '../simGpu';
import { Sim3D } from '../sim3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { WaterPiston } from '../waterPiston';

const report = document.getElementById('report')!;
async function read(device: GPUDevice, buffer: GPUBuffer, count: number) {
  const stage = device.createBuffer({ size: count * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const enc = device.createCommandEncoder(); enc.copyBufferToBuffer(buffer, 0, stage, 0, count * 16);
  device.queue.submit([enc.finish()]); await stage.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(stage.getMappedRange().slice(0)); stage.unmap(); stage.destroy(); return data;
}
async function run() {
  let adapterInfo = {};
  const results = [];
  for (const mode of ['2d', 'pbf', 'flex'] as const) {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU indisponible');
    adapterInfo = { vendor: adapter.info.vendor, architecture: adapter.info.architecture };
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
    const errors: string[] = [];
    device.addEventListener('uncapturederror', e => errors.push(e.error.message));
    try {
      const sim = mode === '2d' ? await SimGPU.create(640, 420, device) : await Sim3D.create(device, { flex: mode === 'flex', capacity: 6000 });
      sim.maxN = mode === '2d' ? 900 : 6000; sim.tap.on = false; sim.spawn(1);
      if (sim instanceof SimGPU) sim.hole.w = 0;
      if (mode === 'flex' && sim instanceof Sim3D) sim.dropBody(0, 0, 90, 0);
      const count = sim.N, pvIdentity = sim.pvBuf;
      const bounds = () => sim instanceof SimGPU ? { left: sim.tank.L, right: sim.tank.R } : { left: sim.boxMin[0], right: sim.boxMax[0] };
      const original = bounds(), piston = new WaterPiston();
      const step = async (ticks: number) => {
        for (let i = 0; i < ticks; i++) {
          const right = piston.advance(1 / 120, bounds());
          if (sim instanceof SimGPU) sim.tank.R = right; else sim.boxMax[0] = right;
          sim.step(1 / 120, false, false);
          if (i % 20 === 19) await device.queue.onSubmittedWorkDone();
        }
      };
      const capture = async (name: string) => {
        const pv = await read(device, sim.pvBuf, count);
        const vel = sim instanceof SimGPU ? pv : await read(device, sim.velBuf, count);
        const flags = await read(device, sim.aliveBuf, Math.ceil(count / 4));
        const active = new Uint32Array(flags.buffer).slice(0, count).reduce((a, b) => a + Number(b !== 0), 0);
        const xs = Array.from({ length: count }, (_, i) => pv[4 * i]);
        const meanY = Array.from({ length: count }, (_, i) => pv[4 * i + 1]).reduce((a, b) => a + b, 0) / count;
        const result = { name, ...bounds(), count: sim.N, active, meanY, minX: Math.min(...xs), maxX: Math.max(...xs), finite: pv.every(Number.isFinite) && vel.every(Number.isFinite), sameBuffer: sim.pvBuf === pvIdentity, error: sim.lastErr };
        if (result.active !== count || !result.finite || !result.sameBuffer || result.error || result.left !== original.left || result.maxX > result.right + 0.5) throw new Error(JSON.stringify(result));
        return result;
      };
      await step(360); const initial = await capture('repos');
      piston.request(25, bounds()); await step(600); const compressed = await capture('compression 25 %');
      const rise = mode === '2d' ? initial.meanY - compressed.meanY : compressed.meanY - initial.meanY;
      if (rise < 5) throw new Error(`Le niveau moyen ne monte pas : ${mode}, ${rise}`);
      piston.request(0, bounds()); await step(600); const restored = await capture('réouverture');
      if (restored.right !== original.right || errors.length) throw new Error(JSON.stringify({ restored, errors }));
      results.push({ mode, count, rise, errors, captures: [initial, compressed, restored] });
      report.textContent = JSON.stringify({ running: true, results }, null, 2);
    } finally { await device.queue.onSubmittedWorkDone(); device.destroy(); }
  }
  report.textContent = JSON.stringify({ ok: true, adapter: adapterInfo, dt: 1 / 120, results }, null, 2);
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
