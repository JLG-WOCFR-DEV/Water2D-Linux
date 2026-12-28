// GPU start-up baker for opt-in bubble-raft foam (?foam=bubbles).
//
// Adapted from Swash by Zicore (src/render/foam/foamBake.ts), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-bake.js), MIT.
import foamBakeShader from './foamBake.wgsl?raw';

export const FOAM_ATLAS_SIZE = 512;
export const FOAM_ATLAS_MIPS = 10; // 512 -> 1
const BINS = 4096;

interface LayerParams {
  readonly grid: number;
  readonly salt: number;
  readonly solidOnly: number;
  readonly rMin: number;
  readonly rMax: number;
  readonly rPow: number;
  readonly keep: number;
  readonly contact: number;
  readonly attract: number;
  readonly reach: number;
  readonly roam: number;
  readonly cluster: number;
  readonly clusterFreq: number;
  readonly relaxSteps: number;
  readonly separate: boolean;
}

const LAYERS: readonly LayerParams[] = [
  // Layer 0 (raft): dense polydisperse small bubbles.
  {
    grid: 96,
    salt: 1,
    solidOnly: 1,
    rMin: 0.24,
    rMax: 0.68,
    rPow: 1.8,
    keep: 0.95,
    contact: 0.8,
    attract: 0.15,
    reach: 0.4,
    roam: 1.6,
    cluster: 0,
    clusterFreq: 8,
    relaxSteps: 24,
    separate: false,
  },
  // Layer 1 (dome): sparse larger bubbles, separated to avoid overlaps.
  {
    grid: 40,
    salt: 2,
    solidOnly: 0,
    rMin: 0.18,
    rMax: 0.62,
    rPow: 1.3,
    keep: 0.65,
    contact: 1.0,
    attract: 0.35,
    reach: 0.5,
    roam: 1.2,
    cluster: 0.4,
    clusterFreq: 8,
    relaxSteps: 48,
    separate: true,
  },
];

function writeParams(device: GPUDevice, layer: LayerParams): GPUBuffer {
  const buffer = device.createBuffer({
    label: 'foam bake params',
    size: 64,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const data = new ArrayBuffer(64);
  const u32 = new Uint32Array(data);
  const f32 = new Float32Array(data);
  u32[0] = layer.grid;
  u32[1] = FOAM_ATLAS_SIZE;
  u32[2] = layer.salt;
  f32[3] = layer.solidOnly;
  f32[4] = layer.rMin;
  f32[5] = layer.rMax;
  f32[6] = layer.rPow;
  f32[7] = layer.keep;
  f32[8] = layer.contact;
  f32[9] = layer.attract;
  f32[10] = layer.reach;
  f32[11] = layer.roam;
  f32[12] = layer.cluster;
  f32[13] = layer.clusterFreq;
  f32[14] = 0;
  f32[15] = 0;
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}

/**
 * Tileable 512x512x2 rgba16float atlas (with full mip chain) baked once on the GPU when ?foam=bubbles is enabled.
 * Layer 0 holds dense small bubbles (raft); layer 1 holds sparse larger domes.
 * Channels: R = spherical-cap height, G/B = radial disc offset * 0.5 + 0.5, A = CDF-ranked pop order (0..1).
 */
export class FoamBubbleAtlas {
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;

  private constructor(texture: GPUTexture) {
    this.texture = texture;
    this.view = texture.createView({ dimension: '2d-array' });
  }

  static create(device: GPUDevice): FoamBubbleAtlas {
    const texture = device.createTexture({
      label: 'foam bubble atlas',
      dimension: '2d',
      size: [FOAM_ATLAS_SIZE, FOAM_ATLAS_SIZE, LAYERS.length],
      format: 'rgba16float',
      mipLevelCount: FOAM_ATLAS_MIPS,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
    const module = device.createShaderModule({ label: 'foam bake', code: foamBakeShader });
    const makePipeline = (entryPoint: string) =>
      device.createComputePipeline({
        label: `foam bake ${entryPoint}`,
        layout: 'auto',
        compute: { module, entryPoint },
      });
    const pipelines = {
      seed: makePipeline('seed'),
      relax: makePipeline('relax'),
      separate: makePipeline('separate'),
      raster_raft: makePipeline('raster_raft'),
      histogram: makePipeline('histogram'),
      cumulate: makePipeline('cumulate'),
      finish_raft: makePipeline('finish_raft'),
      mip: makePipeline('mip'),
    };
    const group = (pipeline: GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: entries.map(([binding, resource]) => ({ binding, resource })),
      });

    const tempBuffers: GPUBuffer[] = [];
    const tempTextures: GPUTexture[] = [];
    const storageBuffer = (label: string, size: number) => {
      const b = device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE });
      tempBuffers.push(b);
      return b;
    };

    const encoder = device.createCommandEncoder({ label: 'foam bubble bake' });
    const pass = encoder.beginComputePass({ label: 'foam bubble bake' });

    for (let layerIndex = 0; layerIndex < LAYERS.length; layerIndex++) {
      const layer = LAYERS[layerIndex];
      const params = writeParams(device, layer);
      tempBuffers.push(params);
      const discBytes = layer.grid * layer.grid * 16;
      let discsA = storageBuffer(`foam discs A ${layerIndex}`, discBytes);
      let discsB = storageBuffer(`foam discs B ${layerIndex}`, discBytes);
      const gridGroups = Math.ceil(layer.grid / 8);
      const atlasGroups = Math.ceil(FOAM_ATLAS_SIZE / 8);

      pass.setPipeline(pipelines.seed);
      pass.setBindGroup(
        0,
        group(pipelines.seed, [
          [0, { buffer: params }],
          [2, { buffer: discsA }],
        ]),
      );
      pass.dispatchWorkgroups(gridGroups, gridGroups);

      pass.setPipeline(pipelines.relax);
      for (let s = 0; s < layer.relaxSteps; s++) {
        pass.setBindGroup(
          0,
          group(pipelines.relax, [
            [0, { buffer: params }],
            [1, { buffer: discsA }],
            [2, { buffer: discsB }],
          ]),
        );
        pass.dispatchWorkgroups(gridGroups, gridGroups);
        [discsA, discsB] = [discsB, discsA];
      }

      if (layer.separate) {
        pass.setPipeline(pipelines.separate);
        pass.setBindGroup(
          0,
          group(pipelines.separate, [
            [0, { buffer: params }],
            [1, { buffer: discsA }],
            [2, { buffer: discsB }],
          ]),
        );
        pass.dispatchWorkgroups(gridGroups, gridGroups);
        discsA = discsB;
      }

      const raw = device.createTexture({
        label: `foam bake raw ${layerIndex}`,
        dimension: '2d',
        size: [FOAM_ATLAS_SIZE, FOAM_ATLAS_SIZE],
        format: 'rgba32float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });
      tempTextures.push(raw);
      const rawView = raw.createView();

      pass.setPipeline(pipelines.raster_raft);
      pass.setBindGroup(
        0,
        group(pipelines.raster_raft, [
          [0, { buffer: params }],
          [1, { buffer: discsA }],
          [4, rawView],
        ]),
      );
      pass.dispatchWorkgroups(atlasGroups, atlasGroups);

      const bins = storageBuffer(`foam bins ${layerIndex}`, BINS * 4);
      const cdf = storageBuffer(`foam cdf ${layerIndex}`, (BINS + 1) * 4);

      pass.setPipeline(pipelines.histogram);
      pass.setBindGroup(
        0,
        group(pipelines.histogram, [
          [0, { buffer: params }],
          [3, rawView],
          [5, { buffer: bins }],
        ]),
      );
      pass.dispatchWorkgroups(atlasGroups, atlasGroups);

      pass.setPipeline(pipelines.cumulate);
      pass.setBindGroup(
        0,
        group(pipelines.cumulate, [
          [5, { buffer: bins }],
          [6, { buffer: cdf }],
        ]),
      );
      pass.dispatchWorkgroups(1);

      const mip0View = texture.createView({
        dimension: '2d',
        baseArrayLayer: layerIndex,
        arrayLayerCount: 1,
        baseMipLevel: 0,
        mipLevelCount: 1,
      });
      pass.setPipeline(pipelines.finish_raft);
      pass.setBindGroup(
        0,
        group(pipelines.finish_raft, [
          [0, { buffer: params }],
          [3, rawView],
          [7, { buffer: cdf }],
          [8, mip0View],
        ]),
      );
      pass.dispatchWorkgroups(atlasGroups, atlasGroups);

      pass.setPipeline(pipelines.mip);
      for (let m = 1; m < FOAM_ATLAS_MIPS; m++) {
        const srcView = texture.createView({
          dimension: '2d',
          baseArrayLayer: layerIndex,
          arrayLayerCount: 1,
          baseMipLevel: m - 1,
          mipLevelCount: 1,
        });
        const dstView = texture.createView({
          dimension: '2d',
          baseArrayLayer: layerIndex,
          arrayLayerCount: 1,
          baseMipLevel: m,
          mipLevelCount: 1,
        });
        const mipGroups = Math.ceil(Math.max(1, FOAM_ATLAS_SIZE >> m) / 8);
        pass.setBindGroup(
          0,
          group(pipelines.mip, [
            [3, srcView],
            [8, dstView],
          ]),
        );
        pass.dispatchWorkgroups(mipGroups, mipGroups);
      }
    }

    pass.end();
    device.queue.submit([encoder.finish()]);
    void device.queue.onSubmittedWorkDone().then(() => {
      for (const b of tempBuffers) b.destroy();
      for (const t of tempTextures) t.destroy();
    });

    return new FoamBubbleAtlas(texture);
  }

  destroy(): void {
    this.texture.destroy();
  }
}
