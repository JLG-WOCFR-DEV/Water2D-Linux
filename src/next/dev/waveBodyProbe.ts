import { HeightfieldSurface3D } from '../../heightfieldSurface3d';
import { checkedRenderTargetAllocation3D } from '../../renderTargetAllocation3d';
import { WaveBodyCoupling, waveBodyImpulse } from '../water/waveBodyCoupling';

/** Real shader oracle: fixed plane, known mass/immersion, no PBF or render noise. */
export async function runWaveBodyProbe(device: GPUDevice, coupling: WaveBodyCoupling, signal: AbortSignal) {
  const surface = await HeightfieldSurface3D.create(device, { resolution: 32, waterLevel: 100 }, signal);
  const owned: GPUBuffer[] = [];
  try {
    const buffers = await checkedRenderTargetAllocation3D(device, () => {
      const make = (size: number, usage: GPUBufferUsageFlags) => { const buffer = device.createBuffer({ size, usage }); owned.push(buffer); return buffer; };
      return { state: make(512, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC),
        control: make(128, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
        read: make(512, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ) };
    }, () => owned.forEach(buffer => buffer.destroy()), signal);
    const wave = new Float32Array(32 * 32 * 2);
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) wave[(z * 32 + x) * 2] = 0.1 * (-220 + x * 440 / 31) - 0.05 * (-220 + z * 440 / 31);
    const state = new Float32Array(128), control = new Float32Array(32);
    const fixtures = [
      { name: 'light', x: 0, y: 100, ratio: 0.45, held: false },
      { name: 'dense', x: 0, y: 100, ratio: 2.8, held: false },
      { name: 'held', x: 0, y: 100, ratio: 0.45, held: true },
      { name: 'dry', x: 0, y: 140, ratio: 0.45, held: false },
      { name: 'crest', x: 80, y: 100, ratio: 0.45, held: false },
      { name: 'trough', x: -80, y: 100, ratio: 0.45, held: false },
    ];
    fixtures.forEach((fixture, index) => {
      state.set([fixture.x, fixture.y, 0, -22, 0, 0, 0, fixture.ratio], index * 16);
      state[index * 16 + 15] = 1; control[index * 4 + 3] = fixture.held ? 1 : 0;
    });
    device.queue.writeBuffer(surface.stateBuffer, 0, wave);
    device.queue.writeBuffer(buffers.state, 0, state); device.queue.writeBuffer(buffers.control, 0, control);
    coupling.apply(surface, buffers.state, buffers.control, fixtures.length, 1 / 120, 1400);
    const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(buffers.state, 0, buffers.read, 0, 512); device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone(); signal.throwIfAborted();
    await buffers.read.mapAsync(GPUMapMode.READ); const actual = new Float32Array(buffers.read.getMappedRange().slice(0)); buffers.read.unmap();
    const cases = fixtures.map((fixture, index) => {
      const expected = waveBodyImpulse({ radius: 22, y: fixture.y, level: 100, height: fixture.x * 0.1, gradient: [0.1, -0.05],
        ratio: fixture.ratio, held: fixture.held, gravity: 1400, dt: 1 / 120 });
      const velocity = Array.from(actual.subarray(index * 16 + 4, index * 16 + 7));
      const maxError = Math.max(...velocity.map((value, axis) => Math.abs(value - expected[axis])));
      const poseUnchanged = actual[index * 16] === fixture.x && actual[index * 16 + 1] === fixture.y && actual[index * 16 + 2] === 0;
      return { name: fixture.name, velocity, expected, maxError, poseUnchanged, passed: maxError < 5e-5 && poseUnchanged };
    });
    if (cases.some(result => !result.passed)) throw Error(`Wave body shader oracle mismatch: ${JSON.stringify(cases)}`);
    return { passed: true, cases };
  } finally { surface.destroy(); owned.forEach(buffer => buffer.destroy()); }
}
