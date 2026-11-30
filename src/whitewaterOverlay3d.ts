import { CAP_WW_MAX } from './renderSafety';
import { whitewaterBillboardProgram } from './shaders/3d/ssfrPass';

/** Which whitewater records one overlay draws. */
export type WhitewaterLayer3D = 'all' | 'underwater' | 'aboveWater';

const LAYER_CODE: Record<WhitewaterLayer3D, number> = { all: 0, underwater: 1, aboveWater: 2 };

export interface WhitewaterOverlayOptions3D {
  format: GPUTextureFormat;
  /** Camera uniform in the R3P layout written by `writeR3P`. */
  camera: GPUBuffer;
  layer: WhitewaterLayer3D;
  depthFormat?: GPUTextureFormat;
}

/**
 * Spray, foam and air bubbles for renderers without SSFR water distance
 * textures. Occlusion comes from the pass's depth attachment, tested but never
 * written, so transparent sprites do not hide each other or later geometry.
 */
export class WhitewaterOverlay3D {
  readonly layer: WhitewaterLayer3D;
  private readonly device: GPUDevice;
  private readonly camera: GPUBuffer;
  private readonly bindLayout: GPUBindGroupLayout;
  private readonly pipeline: GPURenderPipeline;
  private bindGroup?: GPUBindGroup;

  constructor(device: GPUDevice, options: WhitewaterOverlayOptions3D) {
    this.device = device;
    this.camera = options.camera;
    this.layer = options.layer;
    this.bindLayout = device.createBindGroupLayout({
      label: `whitewater.${options.layer}`,
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      ],
    });
    const module = device.createShaderModule({ label: 'whitewater.depth', code: whitewaterBillboardProgram('depth') });
    this.pipeline = device.createRenderPipeline({
      label: `whitewater.${options.layer}`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.bindLayout] }),
      vertex: { module, entryPoint: 'vs', constants: { WW_LAYER: LAYER_CODE[options.layer] } },
      fragment: {
        module, entryPoint: 'fs', constants: { WW_LAYER: LAYER_CODE[options.layer] },
        targets: [{
          format: options.format,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
      ...(options.depthFormat ? {
        depthStencil: { format: options.depthFormat, depthWriteEnabled: false, depthCompare: 'less' as const },
      } : {}),
    });
  }

  attach(whitewater: GPUBuffer): void {
    this.bindGroup = this.device.createBindGroup({
      layout: this.bindLayout,
      entries: [
        { binding: 0, resource: { buffer: this.camera } },
        { binding: 1, resource: { buffer: whitewater } },
      ],
    });
  }

  get attached(): boolean { return !!this.bindGroup; }

  /** Draws into the current pass and returns whether anything was recorded. */
  draw(pass: GPURenderPassEncoder): boolean {
    if (!this.bindGroup) return false;
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(6, CAP_WW_MAX);
    return true;
  }
}
