export interface SplashImpulse {
  center: readonly number[];
  radius: number;
  strength: number;
  axis?: readonly number[];
}

/** Smooth, bounded velocity impulse; creates no particles and uses no wall clock. */
export function splashVelocity(position: readonly number[], impulse: SplashImpulse): number[] {
  const dim = position.length;
  const delta = position.map((p, i) => (p - impulse.center[i]) / impulse.radius);
  const r2 = delta.reduce((sum, d) => sum + d * d, 0);
  if (!(impulse.radius > 0) || !Number.isFinite(impulse.strength) || !Number.isFinite(r2) || r2 >= 1) return position.map(() => 0);
  const gain = Math.min(900, Math.max(0, impulse.strength)) * (1 - r2) ** 2;
  if (dim === 3 && impulse.axis) {
    const axis = impulse.axis;
    const axial = delta.reduce((v, d, i) => v + d * axis[i], 0);
    const tangent = delta.map((d, i) => d - axial * axis[i]);
    const lift = 0.3 + 4 * Math.hypot(...tangent) * (1 + 0.6 * tangent[0]);
    return tangent.map((t, i) => gain * (axis[i] * lift + t * 1.1));
  }
  return delta.map((d, i) => gain * (i === 1 ? (dim === 2 ? -1 : 1) : d * 0.35));
}

/** Owns only the impulse pipeline. Particle buffers are rebound after capacity changes. */
export class GpuSplash {
  private params: GPUBuffer;
  private pipeline: GPUComputePipeline;
  constructor(private device: GPUDevice, private dim: 2 | 3) {
    this.params = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const code = `
struct Params { centerRadius: vec4f, strength: vec4f, counts: vec4u };
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, ${dim === 2 ? 'read_write' : 'read'}> pv: array<vec4f>;
@group(0) @binding(2) var<storage, read> alive: array<u32>;
${dim === 3 ? '@group(0) @binding(3) var<storage, read_write> vel: array<vec4f>;' : ''}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= P.counts.x || alive[i] == 0u) { return; }
  let d = (pv[i].${dim === 2 ? 'xy' : 'xyz'} - P.centerRadius.${dim === 2 ? 'xy' : 'xyz'}) / P.centerRadius.w;
  let r2 = dot(d,d);
  if (r2 >= 1.0) { return; }
  let gain = P.strength.x * (1.0-r2) * (1.0-r2);
  ${dim === 3 ? `if (dot(P.strength.yzw, P.strength.yzw) > 0.5) {
    let axis = P.strength.yzw;
    let tangent = d - dot(d, axis) * axis;
    let lift = 0.3 + 4.0 * length(tangent) * (1.0 + 0.6 * tangent.x);
    vel[i] = vec4f(vel[i].xyz + gain * (axis * lift + 1.1 * tangent), vel[i].w);
    return;
  }` : ''}
  ${dim === 2 ? 'pv[i] = vec4f(pv[i].xy, pv[i].zw + gain * vec2f(d.x * 0.35, -1.0));' : 'vel[i] = vec4f(vel[i].xyz + gain * vec3f(d.x * 0.35, 1.0, d.z * 0.35), vel[i].w);'}
}`;
    this.pipeline = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  }
  apply(count: number, positions: GPUBuffer, alive: GPUBuffer, impulse: SplashImpulse, velocities?: GPUBuffer): void {
    if (!(impulse.radius > 0) || !Number.isFinite(impulse.strength) || !impulse.center.every(Number.isFinite)) return;
    if (this.dim === 3 && !velocities) throw new Error('Splash 3D : buffer de vitesse absent');
    const data = new Float32Array(12);
    data.set(impulse.center.slice(0, this.dim)); data[3] = impulse.radius;
    data[4] = Math.min(900, Math.max(0, impulse.strength));
    if (this.dim === 3 && impulse.axis) data.set(impulse.axis.slice(0, 3), 5);
    new Uint32Array(data.buffer)[8] = count;
    this.device.queue.writeBuffer(this.params, 0, data);
    const buffers = [this.params, positions, alive, ...(this.dim === 3 ? [velocities!] : [])];
    const group = this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(Math.ceil(count / 64)); pass.end();
    this.device.queue.submit([encoder.finish()]);
  }
  destroy(): void { this.params.destroy(); }
}
