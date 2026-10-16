import type { Aabb } from '../../../contracts/common';
import type { SurfaceViews } from '../../../contracts/surface';
import type { BodyBufferView, ParticleBufferView } from '../../../liquid/apic/ApicSim3d';
import { textureCopyLayout } from '../../../liquid/capture';
import { invert } from '../math';
import { WATER_LOOKS, type RenderCamera, type WaterLook } from '../WaterRenderer';
import { DEFAULT_SCENE, packSceneUniforms } from '../scene/environment';
import { decodeWorldPaths, MAX_WORLD_INTERFACES, WORLD_PATH_BYTES, WORLD_PROBE_SIDE } from './paths';
import { worldShader } from './shader';

/** Static M13 diagnostic renderer. It owns no simulation and never enters the product render route. */
export class WorldRenderer {
  private readonly uniform: GPUBuffer;
  private readonly probes: GPUBuffer;
  private readonly status: GPUTexture;
  private separationMetres = 0;
  private budget = MAX_WORLD_INTERFACES;
  private constructor(private readonly device: GPUDevice, private readonly pipeline: GPURenderPipeline, readonly width: number, readonly height: number) {
    this.uniform = device.createBuffer({ label: 'world frame', size: 480, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.probes = device.createBuffer({ label: 'world actual ray paths', size: WORLD_PROBE_SIDE ** 2 * WORLD_PATH_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    this.status = device.createTexture({ label: 'world path completion', size: [width, height], format: 'r32uint', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  }
  static async create(device: GPUDevice, format: GPUTextureFormat, width = 600, height = 375): Promise<WorldRenderer> {
    const module = device.createShaderModule({ label: 'M13 world field', code: worldShader }), info = await module.getCompilationInfo();
    const errors = info.messages.filter(message => message.type === 'error'); if (errors.length) throw new Error(errors.map(error => `${error.lineNum}: ${error.message}`).join('\n'));
    const pipeline = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'mainVs' },
      fragment: { module, entryPoint: 'mainFs', targets: [{ format }, { format: 'r32uint' }] }, primitive: { topology: 'triangle-list' } });
    return new WorldRenderer(device, pipeline, width, height);
  }
  render(encoder: GPUCommandEncoder, target: GPUTextureView, field: SurfaceViews, camera: RenderCamera, tank: Aabb,
    particles: ParticleBufferView, bodies: BodyBufferView, look: WaterLook = 'pool', budget = MAX_WORLD_INTERFACES): void {
    if (field.storage.kind !== 'texture' || field.storage.format !== 'r32float' || field.dimension !== 3 || field.validity.kind !== 'whole-domain'
      || !Number.isFinite(field.certificate.lipschitzUpper) || !field.certificate.lipschitzUpper || field.certificate.lipschitzUpper <= 0
      || !field.voxelSizeMetres.every(value => Number.isFinite(value) && value > 0 && value === field.voxelSizeMetres[0])
      || field.certificate.reference !== 'declared-reconstruction' || field.certificate.sign !== 'negative-inside' || field.certificate.zero !== 'boundary'
      || ![field.certificate.quantizationError, field.certificate.interpolationError, field.certificate.evaluationError].every(value => Number.isFinite(value) && value >= 0)
      || !Number.isSafeInteger(budget) || budget < 4 || budget > MAX_WORLD_INTERFACES) throw new Error('Unsupported prototype field or interface budget');
    const glass = DEFAULT_SCENE.glass.thicknessMetres;
    if (tank.min.some((value, axis) => field.bounds.min[axis] > value - glass) || tank.max.some((value, axis) => field.bounds.max[axis] < value + (axis === 1 ? 0 : glass))) throw new Error('The prototype tank leaves admitted field support');
    const { width, height } = this, data = new Float32Array(120), error = field.certificate.quantizationError + field.certificate.interpolationError + field.certificate.evaluationError;
    this.separationMetres = Math.max(field.voxelSizeMetres[0] * 0.001, error * 2); this.budget = budget;
    data.set(invert(camera.view)); data.set(invert(camera.proj), 16); data.set([...camera.eye, camera.far], 32);
    data.set([...tank.min, DEFAULT_SCENE.glass.thicknessMetres], 36); data.set([...tank.max, bodies.slots], 40); data.set([...particles.originMetres, particles.dxMetres], 44);
    data.set([...field.bounds.min, field.voxelSizeMetres[0]], 48); data.set([...field.bounds.max, field.certificate.lipschitzUpper], 52);
    const geometryUlp = 8 * 2 ** -23 * Math.max(1, ...camera.eye.map(Math.abs), ...field.bounds.min.map(Math.abs), ...field.bounds.max.map(Math.abs));
    data.set([error, this.separationMetres, budget, geometryUlp], 56); data.set([width, height, 1 / width, 1 / height], 60);
    data.set([...WATER_LOOKS[look].absorb, 0], 64); data.set(WATER_LOOKS[look].scatter, 68); data.set(packSceneUniforms(), 72);
    this.device.queue.writeBuffer(this.uniform, 0, data);
    const group = this.device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: field.storage.texture.createView() },
      { binding: 2, resource: { buffer: bodies.buffer } }, { binding: 3, resource: { buffer: this.probes } }] });
    const pass = encoder.beginRenderPass({ label: 'world signed-field trace', colorAttachments: [
      { view: target, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' },
      { view: this.status.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(this.pipeline); pass.setBindGroup(0, group); pass.draw(3); pass.end();
  }
  async diagnostics() {
    const { device, width, height } = this, layout = textureCopyLayout(width, height), pathBytes = this.probes.size;
    const paths = device.createBuffer({ size: pathBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const status = device.createBuffer({ size: layout.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(this.probes, 0, paths, 0, pathBytes);
      encoder.copyTextureToBuffer({ texture: this.status }, { buffer: status, bytesPerRow: layout.bytesPerRow }, [width, height]); device.queue.submit([encoder.finish()]);
      await paths.mapAsync(GPUMapMode.READ); await status.mapAsync(GPUMapMode.READ);
      const decoded = decodeWorldPaths(paths.getMappedRange().slice(0), WORLD_PROBE_SIDE ** 2, this.separationMetres, this.budget), values = new Uint32Array(status.getMappedRange());
      const pixels = { complete: 0, overflow: 0, unresolved: 0, maxInterfaces: 0 }, reasons: Record<number, number> = {};
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const raw = values[y * layout.bytesPerRow / 4 + x], value = raw & 127, reason = raw >>> 7; pixels[value < 32 ? 'complete' : value < 64 ? 'overflow' : 'unresolved']++; pixels.maxInterfaces = Math.max(pixels.maxInterfaces, value % 32); if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1; }
      return { pixels, reasons, probes: decoded, separationMetres: this.separationMetres, residentBytes: this.uniform.size + this.probes.size + width * height * 4 };
    } finally { if (paths.mapState === 'mapped') paths.unmap(); if (status.mapState === 'mapped') status.unmap(); paths.destroy(); status.destroy(); }
  }
  dispose(): void { this.uniform.destroy(); this.probes.destroy(); this.status.destroy(); }
}
