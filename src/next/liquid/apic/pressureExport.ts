import shader from './pressureExport.wgsl?raw';
import { PARTICLES_PER_CELL } from './layout';
import type { DyeVolumeView } from './MatterTransport';

/**
 * Lot 1 (10 December): copies the solver pressure (gauge, Pa) into a small 3D texture for View → Pressure and the
 * pressure probe; with it, for the views of the solver's cells, their kind, their divergence and how packed they are.
 * Created on first use; encoded only while someone looks at it, so the solver pays nothing otherwise.
 */
export class PressureExport {
  private readonly texture: GPUTexture;
  private readonly textureView: GPUTextureView;
  private readonly params: GPUBuffer;
  private readonly pipeline: GPUComputePipeline;
  private readonly group: GPUBindGroup;

  constructor(
    device: GPUDevice,
    private readonly dims: readonly [number, number, number],
    private readonly originMetres: DyeVolumeView['originMetres'],
    private readonly dxMetres: number,
    restDensityKgPerM3: number,
    buffers: Readonly<
      Record<'pressure' | 'cellType' | 'faceVel' | 'faceWeight' | 'faceSolid' | 'cellCount', GPUBuffer>
    >,
  ) {
    this.texture = device.createTexture({
      label: 'solver pressure (Pa)',
      dimension: '3d',
      size: [...dims],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    this.textureView = this.texture.createView();
    this.params = device.createBuffer({
      label: 'pressure export params',
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const data = new ArrayBuffer(32);
    new Uint32Array(data, 0, 4).set([...dims, 0]);
    new Float32Array(data, 16, 4).set([restDensityKgPerM3 * dxMetres * dxMetres, PARTICLES_PER_CELL, 0, 0]);
    device.queue.writeBuffer(this.params, 0, data);
    this.pipeline = device.createComputePipeline({
      label: 'pressure export',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'pressure export', code: shader }),
        entryPoint: 'exportPressure',
      },
    });
    this.group = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: { buffer: buffers.pressure } },
        { binding: 2, resource: { buffer: buffers.cellType } },
        { binding: 3, resource: this.textureView },
        { binding: 4, resource: { buffer: buffers.faceVel } },
        { binding: 5, resource: { buffer: buffers.faceWeight } },
        { binding: 6, resource: { buffer: buffers.faceSolid } },
        { binding: 7, resource: { buffer: buffers.cellCount } },
      ],
    });
  }

  encode(encoder: GPUCommandEncoder): void {
    const pass = encoder.beginComputePass({ label: 'pressure export' });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.group);
    pass.dispatchWorkgroups(...(this.dims.map((n) => Math.ceil(n / 4)) as [number, number, number]));
    pass.end();
  }

  view(): DyeVolumeView {
    return {
      texture: this.texture,
      view: this.textureView,
      dims: this.dims,
      originMetres: this.originMetres,
      dxMetres: this.dxMetres,
    };
  }

  /** The texture, for a probe readback (copyTextureToBuffer); rgba16float texels of 8 bytes. */
  get source(): GPUTexture {
    return this.texture;
  }

  destroy(): void {
    this.texture.destroy();
    this.params.destroy();
  }
}
