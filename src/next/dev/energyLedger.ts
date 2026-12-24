import type { ApicSim3d, GridStage, ParticleMoment } from '../liquid/apic/ApicSim3d';

/**
 * Who gives the water its energy (docs/refonte-2026-10/plan-densite-neutre-2026-12.md, E0). The solver calls it while
 * encoding, after every stage of every substep; the change between two calls is the work of the stage between them. On
 * the grid, the speed a particle would read there stands for its own. Two small kernels sum by groups of 64 particles,
 * the rest is added in double precision here: nothing the solver reads is written.
 *
 * Each particle counts as surface or deep for a whole substep, from the solver's own test (two cells under the surface).
 */
const LANES = `
var<workgroup> lanes: array<array<vec4f, 2>, 64>; // surface, deep
fn gather(lane: u32, group: u32, band: u32, term: vec4f) {
  lanes[lane] = array<vec4f, 2>(vec4f(0.0), vec4f(0.0));
  lanes[lane][band] = term;
  workgroupBarrier();
  if (lane == 0u) {
    var total = array<vec4f, 2>(vec4f(0.0), vec4f(0.0));
    for (var i = 0u; i < 64u; i++) { total[0] += lanes[i][0]; total[1] += lanes[i][1]; }
    sums[group] = total;
  }
}`;
const PARTICLE = `struct PackedParticle { pos: vec4f, vel: vec3f, c00: f32, cRest: array<f32, 8> }`;
const PARTICLE_SUM = `${PARTICLE}
@group(0) @binding(0) var<storage, read> particles: array<PackedParticle>;
@group(0) @binding(1) var<storage, read_write> sums: array<array<vec4f, 2>>; // v2, |C|2 / 4, height, count (cells, seconds)
@group(0) @binding(2) var<storage, read> bands: array<u32>;
${LANES}
@compute @workgroup_size(64)
fn sum(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = vec4f(0.0);
  var band = 0u;
  if (id.x < arrayLength(&particles)) {
    let p = particles[id.x];
    band = bands[id.x];
    if (p.pos.w >= 0.0) {
      var c = p.c00 * p.c00;
      for (var i = 0; i < 8; i++) { c += p.cRest[i] * p.cRest[i]; }
      term = vec4f(dot(p.vel, p.vel), 0.25 * c, p.pos.y, 1.0);
    }
  }
  gather(lane, group.x, band, term);
}`;
/** The velocity g2p would read at each particle, with its kernel, its valid nodes and its ghosts beside fixed boxes. */
const GRID_SUM = `${PARTICLE}
override GHOST: bool = false;
override CLASSIFY: bool = false;
@group(0) @binding(0) var<storage, read> particles: array<PackedParticle>;
@group(0) @binding(1) var<storage, read_write> sums: array<array<vec4f, 2>>; // v2 now, v2 as transferred, 0, count
@group(0) @binding(2) var<storage, read_write> bands: array<u32>;
@group(0) @binding(3) var<uniform> dims: vec4u;
@group(0) @binding(4) var<storage, read> faceVel: array<vec4f>;
@group(0) @binding(5) var<storage, read> faceVelOld: array<vec4f>;
@group(0) @binding(6) var<storage, read> phi: array<f32>;
@group(0) @binding(7) var ghostNow: texture_3d<f32>;
@group(0) @binding(8) var ghostOld: texture_3d<f32>;
${LANES}
fn speeds(at: vec3f) -> vec2f { // squared: now, as transferred
  var now = vec3f(0.0); var old = vec3f(0.0);
  for (var a = 0; a < 3; a++) {
    var x = at; x[a] += 0.5;
    let cell = floor(x); let f = x - cell - 0.5; let base = vec3i(cell) - 1;
    var w = array<vec3f, 3>(0.5 * (0.5 - f) * (0.5 - f), 0.75 - f * f, 0.5 * (0.5 + f) * (0.5 + f));
    var total = 0.0;
    for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
      let n = base + vec3i(i, j, k);
      if (any(n < vec3i(0)) || any(vec3u(max(n, vec3i(0))) > dims.xyz)) { continue; }
      let index = u32(n.x) + (dims.x + 1u) * (u32(n.y) + (dims.y + 1u) * u32(n.z));
      var value = faceVel[index][a]; var before = faceVelOld[index][a];
      var valid = (u32(faceVel[index].w) & (1u << u32(a))) != 0u;
      if (GHOST) {
        let ghost = textureLoad(ghostNow, n, 0); let bits = u32(ghost.w);
        if ((bits & (8u << u32(a))) != 0u) {
          value = ghost[a]; valid = (bits & (1u << u32(a))) != 0u; before = textureLoad(ghostOld, n, 0)[a];
        }
      }
      if (!valid) { continue; }
      let weight = w[i].x * w[j].y * w[k].z;
      now[a] += weight * value; old[a] += weight * before; total += weight;
    }}}
    now[a] /= max(total, 1e-6); old[a] /= max(total, 1e-6);
  }
  return vec2f(dot(now, now), dot(old, old));
}
@compute @workgroup_size(64)
fn sum(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = vec4f(0.0);
  var band = 0u;
  if (id.x < arrayLength(&particles)) {
    let p = particles[id.x];
    if (CLASSIFY) {
      let c = min(vec3u(max(p.pos.xyz, vec3f(0.0))), dims.xyz - 1u);
      bands[id.x] = select(0u, 1u, phi[c.x + dims.x * (c.y + dims.y * c.z)] < -2.0);
    }
    band = bands[id.x];
    if (p.pos.w >= 0.0) { term = vec4f(speeds(p.pos.xyz), 0.0, 1.0); }
  }
  gather(lane, group.x, band, term);
}`;
const STAGING_BYTES = 32 << 20;

/** Energy a stage gave the water over the period (mJ): translation, affine (rotation and stretch), height. */
export interface StageWork {
  kinetic: number;
  affine: number;
  potential: number;
}
/**
 * The move split along the substep, kinetic energy only (mJ): particles to grid, gravity, vorticity confinement,
 * pressure, `read` (the density shift made the particles read elsewhere, round bowl), back to the particles.
 */
export const GRID_STEPS = ['transfer', 'forces', 'vorticity', 'pressure', 'read', 'back'] as const;
export type GridSteps = Record<(typeof GRID_STEPS)[number], number>;
export interface BandWork {
  shift: number;
  move: number;
  steps: GridSteps;
}
export type LedgerRow = Record<ParticleMoment, StageWork> & {
  readonly total: number;
  /** Height the density shift and the move gave, and the grid steps, by where the particles were in the substep. */
  readonly bands: { readonly surface: BandWork; readonly deep: BandWork };
};
const work = (): StageWork => ({ kinetic: 0, affine: 0, potential: 0 });
const bandWork = (): BandWork => ({
  shift: 0,
  move: 0,
  steps: { transfer: 0, forces: 0, vorticity: 0, pressure: 0, read: 0, back: 0 },
});
const isGrid = (moment: ParticleMoment | GridStage): moment is GridStage =>
  moment === 'forces' || moment === 'vorticity' || moment === 'pressure' || moment === 'read';

export class EnergyLedger {
  private readonly groups: number;
  private readonly sums: GPUBuffer;
  private readonly particleSum: { pipeline: GPUComputePipeline; group: GPUBindGroup };
  private readonly gridSum: { pipeline: GPUComputePipeline; group: GPUBindGroup };
  private readonly gridFirst: { pipeline: GPUComputePipeline; group: GPUBindGroup };
  private staging: GPUBuffer[] = [];
  private moments: (ParticleMoment | GridStage)[] = [];
  private previous: number[] | null = null;
  private readonly device: GPUDevice;
  private readonly milliJ: { kinetic: number; potential: number };

  /** `mass` of one particle in kg, `g` in m/s2 downwards. Attaches itself to the solver. */
  constructor(device: GPUDevice, sim: ApicSim3d, mass: number, g: number) {
    const dx = sim.layout.dxMetres,
      { particles, faceVel, faceVelOld, phi, ghost } = sim.gridInputs;
    this.device = device;
    this.milliJ = { kinetic: 500 * mass * dx * dx, potential: 1000 * mass * g * dx };
    this.groups = Math.ceil(sim.count / 64);
    this.sums = device.createBuffer({
      label: 'energy ledger sums',
      size: this.groups * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const bands = device.createBuffer({
        label: 'energy ledger bands',
        size: sim.count * 4,
        usage: GPUBufferUsage.STORAGE,
      }),
      dims = device.createBuffer({
        label: 'energy ledger dims',
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
      none = device.createTexture({
        label: 'energy ledger no ghost',
        dimension: '3d',
        size: [1, 1, 1],
        format: 'rgba32float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      });
    device.queue.writeBuffer(dims, 0, new Uint32Array([...sim.layout.dims, 0]));
    const make = (code: string, constants: Record<string, number>, bound: GPUBindingResource[]) => {
      const pipeline = device.createComputePipeline({
        label: 'energy ledger',
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ label: 'energy ledger', code }),
          entryPoint: 'sum',
          constants,
        },
      });
      return {
        pipeline,
        group: device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: bound.map((resource, binding) => ({ binding, resource })),
        }),
      };
    };
    const shared: GPUBindingResource[] = [
        { buffer: particles, size: sim.count * 64 },
        { buffer: this.sums },
        { buffer: bands },
      ],
      grid: GPUBindingResource[] = [
        ...shared,
        { buffer: dims },
        { buffer: faceVel },
        { buffer: faceVelOld },
        { buffer: phi },
        (ghost?.[0] ?? none).createView(),
        (ghost?.[1] ?? none).createView(),
      ];
    this.particleSum = make(PARTICLE_SUM, {}, shared);
    this.gridSum = make(GRID_SUM, { GHOST: Number(ghost !== null) }, grid);
    this.gridFirst = make(GRID_SUM, { GHOST: Number(ghost !== null), CLASSIFY: 1 }, grid);
    sim.particleTap = (encoder, moment) => this.tap(encoder, moment);
    sim.gridTap = (encoder, stage) => this.tap(encoder, stage);
  }

  private get perStaging(): number {
    return Math.floor(STAGING_BYTES / (this.groups * 32));
  }

  private tap(encoder: GPUCommandEncoder, moment: ParticleMoment | GridStage): void {
    const { pipeline, group } = !isGrid(moment)
        ? this.particleSum
        : moment === 'forces'
          ? this.gridFirst
          : this.gridSum,
      pass = encoder.beginComputePass({ label: 'energy ledger' });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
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
      (slot % this.perStaging) * this.groups * 32,
      this.groups * 32,
    );
    this.moments.push(moment);
  }

  /** Work of each stage since the previous read. The work already encoded must have been submitted. */
  async read(): Promise<LedgerRow> {
    const row = { start: work(), move: work(), shift: work() },
      bands = [bandWork(), bandWork()],
      { staging, moments, milliJ } = this;
    let first = this.previous?.slice() ?? null;
    this.staging = [];
    this.moments = [];
    await Promise.all(staging.map((buffer) => buffer.mapAsync(GPUMapMode.READ)));
    const data = staging.map((buffer) => new Float32Array(buffer.getMappedRange()));
    // Within a substep, by band: the particles' sums at the last call, the grid's, and what the transfer had left.
    const transferred = [0, 0];
    let held: number[][] = [],
      onGrid = [0, 0];
    moments.forEach((moment, slot) => {
      const view = data[Math.floor(slot / this.perStaging)],
        base = (slot % this.perStaging) * this.groups * 8,
        now = [
          [0, 0, 0],
          [0, 0, 0],
        ];
      for (let i = 0; i < this.groups; i++)
        for (let b = 0; b < 2; b++) for (let k = 0; k < 3; k++) now[b][k] += view[base + 8 * i + 4 * b + k];
      if (isGrid(moment)) {
        for (let b = 0; b < 2; b++) {
          if (moment === 'forces') transferred[b] = now[b][1];
          const before = moment === 'forces' ? transferred[b] : onGrid[b];
          bands[b].steps[moment] += (now[b][0] - before) * milliJ.kinetic;
        }
        onGrid = now.map((sum) => sum[0]);
        return;
      }
      for (let b = 0; b < 2; b++) {
        const { steps } = bands[b];
        if (moment === 'start') steps.transfer += (transferred[b] - now[b][0]) * milliJ.kinetic;
        else bands[b][moment] += (now[b][2] - held[b][2]) * milliJ.potential;
        if (moment === 'move') steps.back += (now[b][0] - onGrid[b]) * milliJ.kinetic;
      }
      held = now;
      const all = now[0].map((sum, k) => sum + now[1][k]);
      if (this.previous) {
        row[moment].kinetic += (all[0] - this.previous[0]) * milliJ.kinetic;
        row[moment].affine += (all[1] - this.previous[1]) * milliJ.kinetic;
        row[moment].potential += (all[2] - this.previous[2]) * milliJ.potential;
      }
      first ??= all.slice();
      this.previous = all;
    });
    for (const buffer of staging) buffer.destroy();
    const last = this.previous,
      total =
        first && last ? (last[0] - first[0]) * milliJ.kinetic + (last[2] - first[2]) * milliJ.potential : 0;
    return { ...row, total, bands: { surface: bands[0], deep: bands[1] } };
  }
}
