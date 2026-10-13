import type { HeightfieldSurface3D } from '../../heightfieldSurface3d';
import { checkedRenderTargetAllocation3D } from '../../renderTargetAllocation3d';
import program from './waveBodyCoupling.wgsl?raw';

export interface WaveBodySample {
  radius: number; y: number; level: number; height: number; gradient: readonly [number, number];
  ratio: number; held: boolean; gravity: number; dt: number;
}

/** CPU oracle for the preview pressure/Archimedes increment, in legacy world units. */
export function waveBodyImpulse(sample: WaveBodySample): [number, number, number] {
  const { radius, y, level, height, gradient, ratio, held, gravity, dt } = sample;
  if (held || ![radius, y, level, height, ...gradient, ratio, gravity, dt].every(Number.isFinite)
    || radius <= 0 || ratio <= 0 || gravity < 0 || dt <= 0 || dt > 1 / 30) return [0, 0, 0];
  const r = Math.max(radius, 8);
  const cap = (surface: number) => {
    const depth = Math.min(2 * r, Math.max(0, surface - y + r));
    return depth * depth * (3 * r - depth) / (4 * r ** 3);
  };
  const wet = cap(level + height), flatWet = cap(level), gain = gravity * dt / Math.max(ratio, 0.08);
  return [-gain * wet * gradient[0], gain * (wet - flatWet), -gain * wet * gradient[1]].map(value => value === 0 ? 0 : value) as [number, number, number];
}

/** Adds wave-pressure momentum to the real GPU body state, before its existing
 * integrator, contacts and reciprocal particle displacement. Never moves a pose. */
export class WaveBodyCoupling {
  private params!: GPUBuffer;
  private pipeline!: GPUComputePipeline;
  private readonly data = new Float32Array(12);
  private bound?: { wave: GPUBuffer; state: GPUBuffer; control: GPUBuffer; group: GPUBindGroup };
  private constructor(private device: GPUDevice) {}

  static async create(device: GPUDevice, signal: AbortSignal): Promise<WaveBodyCoupling> {
    signal.throwIfAborted(); const coupling = new WaveBodyCoupling(device);
    try {
      coupling.params = await checkedRenderTargetAllocation3D(device,
        () => device.createBuffer({ label: 'next.wave-body.params', size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        buffer => buffer?.destroy(), signal);
      const module = device.createShaderModule({ label: 'next.wave-body', code: program });
      const info = await module.getCompilationInfo(); signal.throwIfAborted();
      const errors = info.messages.filter(message => message.type === 'error');
      if (errors.length) throw Error(errors.map(error => `Wave body ${error.lineNum}:${error.linePos} ${error.message}`).join('\n'));
      coupling.pipeline = await device.createComputePipelineAsync({ label: 'next.wave-body', layout: 'auto', compute: { module, entryPoint: 'couple' } });
      signal.throwIfAborted(); return coupling;
    } catch (error) { coupling.destroy(); throw error; }
  }

  apply(surface: HeightfieldSurface3D, state: GPUBuffer, control: GPUBuffer, count: number, dt: number, gravity: number): void {
    if (!Number.isInteger(count) || count < 0 || count > 8 || !Number.isFinite(dt) || dt <= 0 || dt > 1 / 30
      || !Number.isFinite(gravity) || gravity < 0) throw Error('Invalid wave body step');
    if (!count) return;
    surface.withPublication(wave => {
      this.data.set([wave.minX, wave.maxX, wave.minZ, wave.maxZ, wave.resolution, wave.waterLevel, dt, gravity]);
      new Uint32Array(this.data.buffer)[8] = count;
      this.device.queue.writeBuffer(this.params, 0, this.data);
      if (!this.bound || this.bound.wave !== wave.stateBuffer || this.bound.state !== state || this.bound.control !== control) {
        const buffers = [this.params, wave.stateBuffer, state, control];
        this.bound = { wave: wave.stateBuffer, state, control, group: this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0),
          entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) }) };
      }
      const encoder = this.device.createCommandEncoder({ label: 'next.wave-body' });
      const pass = encoder.beginComputePass(); pass.setPipeline(this.pipeline); pass.setBindGroup(0, this.bound.group); pass.dispatchWorkgroups(1); pass.end();
      this.device.queue.submit([encoder.finish()]);
    });
  }
  destroy(): void { this.bound = undefined; this.params?.destroy(); }
}
