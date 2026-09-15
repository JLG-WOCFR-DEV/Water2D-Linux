import { GpuSplash, splashVelocity } from '../splash';

const output = document.getElementById('report')!;
async function read(device: GPUDevice, buffer: GPUBuffer): Promise<number[]> {
  const stage = device.createBuffer({ size: buffer.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(buffer, 0, stage, 0, buffer.size);
  device.queue.submit([encoder.finish()]); await stage.mapAsync(GPUMapMode.READ);
  const data = Array.from(new Float32Array(stage.getMappedRange().slice(0)));
  stage.unmap(); stage.destroy(); return data;
}
async function run() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU indisponible');
  const device = await adapter.requestDevice();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const results = [];
  for (const dim of [2, 3] as const) {
    const source = new Float32Array(20), velocities = new Float32Array(20);
    const x = [0, 50, 100, 0, 0];
    for (let i = 0; i < 5; i++) {
      source.set(dim === 2 ? [x[i], 0, 10, 20] : [x[i], 0, 0, 42], i * 4);
      velocities.set([10, 20, 30, 40], i * 4);
    }
    const make = (data: Float32Array | Uint32Array) => {
      const buffer = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
      device.queue.writeBuffer(buffer, 0, data); return buffer;
    };
    const pv = make(source), vel = make(velocities), alive = make(new Uint32Array([1, 1, 1, 0, 1]));
    const impulse = { center: dim === 2 ? [0, 0] : [0, 0, 0], radius: 100, strength: 400 };
    const pulse = new GpuSplash(device, dim);
    const captures = [];
    let maxError = 0;
    for (let repeat = 1; repeat <= 2; repeat++) {
      pulse.apply(4, pv, alive, impulse, dim === 3 ? vel : undefined);
      const actual = await read(device, dim === 2 ? pv : vel);
      const positionData = dim === 2 ? actual : await read(device, pv);
      for (let i = 0; i < 5; i++) {
        const delta = i < 3 ? splashVelocity([x[i], 0, ...(dim === 3 ? [0] : [])], impulse) : Array(dim).fill(0);
        for (let axis = 0; axis < dim; axis++) {
          const at = i * 4 + axis + (dim === 2 ? 2 : 0);
          const expected = (axis + 1) * 10 + repeat * delta[axis];
          maxError = Math.max(maxError, Math.abs(actual[at] - expected));
          if (positionData[i * 4 + axis] !== source[i * 4 + axis]) throw new Error('Une position a été modifiée par Splash');
        }
      }
      if (dim === 3 && actual.some((v, i) => i % 4 === 3 && v !== 40)) throw new Error('Métadonnée de vitesse modifiée');
      captures.push({ repeat, velocities: actual, positions: positionData });
    }
    const flags = await read(device, alive);
    const aliveBits = Array.from(new Uint32Array(new Float32Array(flags).buffer));
    if (aliveBits.join() !== '1,1,1,0,1') throw new Error('Drapeaux actifs modifiés');
    if (!(maxError < 0.001)) throw new Error(`Écart GPU/analytique ${maxError}`);
    results.push({ dim, count: 4, capacity: 5, maxError, aliveBits, captures });
    pulse.destroy(); pv.destroy(); vel.destroy(); alive.destroy();
  }
  await device.queue.onSubmittedWorkDone(); device.destroy();
  output.textContent = JSON.stringify({ ok: errors.length === 0, adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture }, errors, results }, null, 2);
}
run().catch(error => { output.textContent = JSON.stringify({ ok: false, error: String(error) }); });
