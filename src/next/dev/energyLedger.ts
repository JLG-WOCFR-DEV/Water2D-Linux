import type { ApicSim3d, ParticleMoment } from '../liquid/apic/ApicSim3d';

/**
 * Who gives the water its energy (docs/refonte-2026-10/plan-densite-neutre-2026-12.md, E0). ApicSim3d.particleTap calls it
 * after every stage of every substep; the change since the previous call is the work of that stage. A small kernel sums
 * the particles by groups of 64, the rest is added in double precision here: nothing the solver reads is written.
 */
const SUM = `
struct PackedParticle { pos: vec4f, vel: vec3f, c00: f32, cRest: array<f32, 8> }
@group(0) @binding(0) var<storage, read> particles: array<PackedParticle>;
@group(0) @binding(1) var<storage, read_write> sums: array<vec4f>; // v2, |C|2 / 4, height, count (cells, seconds)
var<workgroup> lanes: array<vec4f, 64>;
@compute @workgroup_size(64)
fn sum(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = vec4f(0.0);
  if (id.x < arrayLength(&particles)) {
    let p = particles[id.x];
    if (p.pos.w >= 0.0) {
      var c = p.c00 * p.c00;
      for (var i = 0; i < 8; i++) { c += p.cRest[i] * p.cRest[i]; }
      term = vec4f(dot(p.vel, p.vel), 0.25 * c, p.pos.y, 1.0);
    }
  }
  lanes[lane] = term;
  workgroupBarrier();
  if (lane == 0u) {
    var total = vec4f(0.0);
    for (var i = 0u; i < 64u; i++) { total += lanes[i]; }
    sums[group.x] = total;
  }
}`;
const STAGING_BYTES = 32 << 20;

/** Energy a stage gave the water over the period (mJ): translation, affine (rotation and stretch), height. */
export interface StageWork {
  kinetic: number;
  affine: number;
  potential: number;
}
export type LedgerRow = Record<ParticleMoment, StageWork> & { readonly total: number };
const emptyRow = () => ({
  start: { kinetic: 0, affine: 0, potential: 0 },
  move: { kinetic: 0, affine: 0, potential: 0 },
  shift: { kinetic: 0, affine: 0, potential: 0 },
});

export class EnergyLedger {
  private readonly groups: number;
  private readonly sums: GPUBuffer;
  private readonly pipeline: GPUComputePipeline;
  private bindings: GPUBindGroup | null = null;
  private staging: GPUBuffer[] = [];
  private moments: ParticleMoment[] = [];
  private previous: number[] | null = null;
  private readonly device: GPUDevice;
  private readonly milliJ: { kinetic: number; potential: number };

  /** `mass` of one particle in kg, `g` in m/s2 downwards. Attaches itself to the solver. */
  constructor(device: GPUDevice, sim: ApicSim3d, mass: number, g: number) {
    const dx = sim.layout.dxMetres;
    this.device = device;
    this.milliJ = { kinetic: 500 * mass * dx * dx, potential: 1000 * mass * g * dx };
    this.groups = Math.ceil(sim.count / 64);
    this.sums = device.createBuffer({
      label: 'energy ledger sums',
      size: this.groups * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.pipeline = device.createComputePipeline({
      label: 'energy ledger',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'energy ledger', code: SUM }),
        entryPoint: 'sum',
      },
    });
    sim.particleTap = (encoder, moment, particles) => this.tap(encoder, moment, particles, sim.count);
  }

  private get perStaging(): number {
    return Math.floor(STAGING_BYTES / (this.groups * 16));
  }

  private tap(encoder: GPUCommandEncoder, moment: ParticleMoment, particles: GPUBuffer, count: number): void {
    this.bindings ??= this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: particles, size: count * 64 } },
        { binding: 1, resource: { buffer: this.sums } },
      ],
    });
    const pass = encoder.beginComputePass({ label: 'energy ledger' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindings);
    pass.dispatchWorkgroups(this.groups);
    pass.end();
    const slot = this.moments.length;
    if (slot % this.perStaging === 0)
      this.staging.push(
        this.device.createBuffer({
          label: 'energy ledger readback',
          size: STAGING_BYTES,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        }),
      );
    encoder.copyBufferToBuffer(
      this.sums,
      0,
      this.staging[this.staging.length - 1],
      (slot % this.perStaging) * this.groups * 16,
      this.groups * 16,
    );
    this.moments.push(moment);
  }

  /** Work of each stage since the previous read. The work already encoded must have been submitted. */
  async read(): Promise<LedgerRow> {
    const row = emptyRow(),
      { staging, moments } = this;
    let first = this.previous?.slice() ?? null;
    this.staging = [];
    this.moments = [];
    await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
    const data = staging.map((buffer) => new Float32Array(buffer.getMappedRange()));
    moments.forEach((moment, slot) => {
      const view = data[Math.floor(slot / this.perStaging)],
        base = (slot % this.perStaging) * this.groups * 4,
        now = [0, 0, 0];
      for (let i = 0; i < this.groups; i++) for (let k = 0; k < 3; k++) now[k] += view[base + 4 * i + k];
      if (this.previous) {
        row[moment].kinetic += (now[0] - this.previous[0]) * this.milliJ.kinetic;
        row[moment].affine += (now[1] - this.previous[1]) * this.milliJ.kinetic;
        row[moment].potential += (now[2] - this.previous[2]) * this.milliJ.potential;
      }
      first ??= now.slice();
      this.previous = now;
    });
    for (const buffer of staging) buffer.destroy();
    const last = this.previous,
      total =
        first && last
          ? (last[0] - first[0]) * this.milliJ.kinetic + (last[2] - first[2]) * this.milliJ.potential
          : 0;
    return { ...row, total };
  }
}
