import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';

/** Benchmark-only Rayleigh sponge, zero upstream of its start; no position, mass or count edits.
 * Principle: Peric & Abdel-Maksoud, Analytical Prediction of Reflection Coefficients for Wave Absorbing Layers
 * in Flow Simulations of Regular Free-Surface Waves, Ocean Engineering / Elsevier, 2017,
 * https://arxiv.org/abs/1705.06940 (consulted 2026-10-20). Quadratic profile and rate are numerical choices.
 * The product solver never constructs or dispatches this module.
 */
export class WaveBeach {
  private constructor(
    private readonly params: GPUBuffer,
    private readonly pipeline: GPUComputePipeline,
    private readonly group: GPUBindGroup,
    private readonly count: number,
  ) {}
  static async create(
    device: GPUDevice,
    sim: ApicSim3d,
    startMetres: number,
    endMetres: number,
    ratePerSecond: number,
  ) {
    const view = sim.particleView();
    if (view.strideBytes !== 64)
      throw new Error('Wave beach requires the native f32 64-byte particle record');
    const params = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(
      params,
      0,
      new Float32Array([
        (startMetres - sim.layout.originMetres[0]) / sim.layout.dxMetres,
        sim.layout.dxMetres / (endMetres - startMetres),
        ratePerSecond * QUANTUM_SECONDS,
        view.count,
      ]),
    );
    const module = device.createShaderModule({
      label: 'benchmark wave beach',
      code: `
      @group(0) @binding(0) var<uniform> P: vec4f;
      @group(0) @binding(1) var<storage, read_write> particles: array<vec4f>;
      @compute @workgroup_size(64) fn damp(@builtin(global_invocation_id) id: vec3u) {
        if (id.x >= u32(P.w)) { return; }
        let o = id.x * 4u; let weight = clamp((particles[o].x - P.x) * P.y, 0.0, 1.0);
        let decay = exp(-P.z * weight * weight);
        particles[o + 1u] *= decay; particles[o + 2u] *= decay; particles[o + 3u] *= decay;
      }
    `,
    });
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'damp' },
    });
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding: 1, resource: { buffer: view.buffer } },
      ],
    });
    return new WaveBeach(params, pipeline, group, view.count);
  }
  encode(encoder: GPUCommandEncoder) {
    const pass = encoder.beginComputePass({ label: 'benchmark wave beach' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.dispatchWorkgroups(Math.ceil(this.count / 64));
    pass.end();
  }
  dispose() {
    this.params.destroy();
  }
}
