/**
 * Bench only (24 December): water that nothing pushes must not gain energy. Dinev et al. 2018, "FEPR: Fast Energy
 * Projection for Real-Time Simulation of Deformable Objects", ACM TOG 37(4):79, take a step with an ordinary integrator,
 * then bring the result back to its energy. Here one way only, by the velocity alone, and on the kinetic energy: averaged
 * over a wave it is half the wave's energy, and it may not rise once the water has settled into its waves.
 *
 * The total energy was tried first and is a poor judge of small waves: water that packed during a gesture swells again
 * after it, which read as a gain and stopped a 1 mm slosh dead in two seconds; water that packs gives its height to the
 * waves, which then grew at a constant total.
 *
 * Average, reference and clock are carried from one quantum to the next: not in the snapshots nor in the rewind yet.
 */
const AVERAGE_SECONDS = 0.5; // over two sloshes of the round bowl and more
const SETTLE_SECONDS = 1.5; // after a push, height still turns into speed
const FULL_BRAKE_AT = 0.1; // rise of the average over its reference that calls the whole rate
const SHADER = `
struct Particle { pos: vec4f, vel: vec3f, c00: f32, cRest: array<f32, 8> }
struct Params { dims: vec4u }
override QUANTUM: f32 = 0.0;
override RESET: bool = false;
override RATE: f32 = 0.0; // most of the speed taken per second
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> sums: array<f32>;
@group(0) @binding(3) var<storage, read_write> state: array<f32, 4>; // average kinetic energy, its reference, seconds since a push, share kept
var<workgroup> lanes: array<f32, 64>;
fn total(lane: u32, term: f32) -> f32 {
  lanes[lane] = term; workgroupBarrier();
  for (var stride = 32u; stride > 0u; stride /= 2u) {
    if (lane < stride) { lanes[lane] += lanes[lane + stride]; }
    workgroupBarrier();
  }
  return lanes[0];
}
@compute @workgroup_size(64)
fn gather(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
  var term = 0.0;
  if (id.x < P.dims.w && particles[id.x].pos.w >= 0.0) {
    let v = particles[id.x].vel;
    term = 0.5 * dot(v, v);
  }
  let sum = total(lane, term);
  if (lane == 0u) { sums[group.x] = sum; }
}
@compute @workgroup_size(64)
fn decide(@builtin(local_invocation_index) lane: u32) {
  var term = 0.0;
  let groups = (P.dims.w + 63u) / 64u;
  for (var i = lane; i < groups; i += 64u) { term += sums[i]; }
  let sum = total(lane, term);
  if (lane != 0u) { return; }
  if (RESET) { state = array<f32, 4>(sum, sum, 0.0, 1.0); return; }
  let average = mix(state[0], sum, min(QUANTUM / ${AVERAGE_SECONDS}, 1.0));
  let clock = state[2] + QUANTUM;
  let reference = select(min(state[1], average), average, clock < ${SETTLE_SECONDS});
  let rise = average / max(reference, 1e-9) - 1.0;
  state = array<f32, 4>(average, reference, clock, 1.0 - RATE * QUANTUM * clamp(rise / ${FULL_BRAKE_AT}, 0.0, 1.0));
}
@compute @workgroup_size(64)
fn apply(@builtin(global_invocation_id) id: vec3u) {
  let kept = state[3];
  if (id.x >= P.dims.w || kept >= 1.0) { return; }
  particles[id.x].vel *= kept;
  particles[id.x].c00 *= kept;
  for (var i = 0; i < 8; i++) { particles[id.x].cRest[i] *= kept; }
}`;

export class EnergyBudget {
  private readonly passes: Record<
    'gather' | 'decide' | 'reset' | 'apply',
    { pipeline: GPUComputePipeline; group: GPUBindGroup }
  >;
  private readonly buffers: GPUBuffer[];
  private gravity = '';

  constructor(
    device: GPUDevice,
    params: GPUBuffer,
    particles: GPUBuffer,
    capacity: number,
    quantumSeconds: number,
    rate: number,
  ) {
    const sums = device.createBuffer({
        label: 'energy budget sums',
        size: Math.ceil(capacity / 64) * 4,
        usage: GPUBufferUsage.STORAGE,
      }),
      state = device.createBuffer({ label: 'energy budget', size: 16, usage: GPUBufferUsage.STORAGE }),
      module = device.createShaderModule({ label: 'energy budget', code: SHADER }),
      all: GPUBuffer[] = [params, particles, sums, state],
      make = (entryPoint: string, bindings: number[], constants: Record<string, number> = {}) => {
        const pipeline = device.createComputePipeline({
          label: `energy budget ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint, constants },
        });
        return {
          pipeline,
          group: device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: bindings.map((binding) => ({ binding, resource: { buffer: all[binding] } })),
          }),
        };
      };
    this.buffers = [sums, state];
    this.passes = {
      gather: make('gather', [0, 1, 2]),
      decide: make('decide', [0, 2, 3], { QUANTUM: quantumSeconds, RATE: rate }),
      reset: make('decide', [0, 2, 3], { QUANTUM: quantumSeconds, RESET: 1 }),
      apply: make('apply', [0, 1, 3]),
    };
  }

  /** At the end of a quantum. `pushed`: something gave the water energy during it, which is then its new reference. */
  encode(encoder: GPUCommandEncoder, count: number, gravity: readonly number[], pushed: boolean): void {
    const key = gravity.join(),
      reset = pushed || key !== this.gravity,
      groups = Math.ceil(count / 64),
      pass = encoder.beginComputePass({ label: 'energy budget' });
    this.gravity = key;
    for (const [name, size] of [
      ['gather', groups],
      [reset ? 'reset' : 'decide', 1],
      ...(reset ? [] : [['apply', groups] as const]),
    ] as const) {
      pass.setPipeline(this.passes[name].pipeline);
      pass.setBindGroup(0, this.passes[name].group);
      pass.dispatchWorkgroups(size);
    }
    pass.end();
  }

  dispose(): void {
    for (const buffer of this.buffers) buffer.destroy();
  }
}
