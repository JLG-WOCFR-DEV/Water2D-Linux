// GPU start-up baker for the bubble-raft foam.
//
// Adapted from Swash by Zicore (src/render/foam/foamBake.ts), MIT, Copyright (c) 2026 Zicore,
// via Overclock.js by Cookiebubba (engine/src/water/foam-bake.js), MIT.
import type { Aabb } from '../../contracts/common';
import foamBakeShader from './foamBake.wgsl?raw';

export const FOAM_ATLAS_SIZE = 512;
export const FOAM_ATLAS_MIPS = 10; // 512 -> 1
export const FOAM_ATLAS_LAYERS = 5; // 0 = raft, 1 = SDF domes, 2 = macro lace, 3 = pressed bubbles, 4 = mounds (bath foam)
export const FOAM_FIELD_MAX_SIDE = 256;

/** Isotropic square-texel dimensions for the advected surface foam field (at least 16 texels per side). */
export function foamFieldDims(tank: Aabb, maxSide = FOAM_FIELD_MAX_SIDE): [number, number] {
  const width = Math.max(tank.max[0] - tank.min[0], 1e-4);
  const depth = Math.max(tank.max[2] - tank.min[2], 1e-4);
  const longest = Math.max(width, depth);
  return [
    Math.max(16, Math.round((width / longest) * maxSide)),
    Math.max(16, Math.round((depth / longest) * maxSide)),
  ];
}
const BINS = 4096;
const EDDIES_SIZE = 256;
const EDDIES_LAYERS = 8; // 4 octave sizes x 2 phases

interface LayerParams {
  readonly kind: 'raft' | 'dome' | 'lace' | 'froth' | 'heap';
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
  readonly tile: number;
  readonly relaxSteps: number;
  readonly separate: boolean;
}

const LAYERS: readonly LayerParams[] = [
  // Layer 0 (raft): dense polydisperse small bubbles.
  {
    kind: 'raft',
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
    tile: 0.14,
    relaxSteps: 24,
    separate: false,
  },
  // Layer 1 (dome): sparse larger SDF domes (3.5-8.8 mm at tile=0.22 m), separated to avoid overlaps.
  {
    kind: 'dome',
    grid: 28,
    salt: 2,
    solidOnly: 0,
    rMin: 0.22,
    rMax: 0.56,
    rPow: 1.25,
    keep: 0.68,
    contact: 1.0,
    attract: 0.35,
    reach: 0.5,
    roam: 1.2,
    cluster: 0.45,
    clusterFreq: 6,
    tile: 0.22,
    relaxSteps: 48,
    separate: true,
  },
  // Layer 2 (lace): eddy-converged filaments + warped Voronoi holes + mound relief gradient.
  {
    kind: 'lace',
    grid: 18,
    salt: 3,
    solidOnly: 0,
    rMin: 0.25,
    rMax: 0.58,
    rPow: 1.4,
    keep: 0.72,
    contact: 0.92,
    attract: 0.0,
    reach: 0.0,
    roam: 0.85,
    cluster: 0.0,
    clusterFreq: 6,
    tile: 0.16,
    relaxSteps: 16,
    separate: false,
  },
  // Layer 3 (froth): bubbles of unequal size pressed against each other, no gap between them.
  {
    kind: 'froth',
    grid: 64,
    salt: 4,
    solidOnly: 0,
    rMin: 0.2,
    rMax: 1.25,
    rPow: 2.6,
    keep: 0.96,
    contact: 0.85,
    attract: 0.1,
    reach: 0.4,
    roam: 1.4,
    cluster: 0,
    clusterFreq: 8,
    tile: 0.035,
    relaxSteps: 24,
    separate: false,
  },
  // Layer 4 (heap): the mounds that foam piles up in.
  {
    kind: 'heap',
    grid: 9,
    salt: 5,
    solidOnly: 0,
    rMin: 0.35,
    rMax: 0.72,
    rPow: 1.2,
    keep: 0.95,
    contact: 0.8,
    attract: 0,
    reach: 0,
    roam: 0.8,
    cluster: 0,
    clusterFreq: 3,
    tile: 0.36,
    relaxSteps: 16,
    separate: false,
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
  f32[14] = layer.tile;
  f32[15] = 0;
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}

/**
 * Tileable 512x512x5 rgba16float atlas (with full mip chain) baked once on the GPU when ?foam=bubbles is enabled.
 * Layer 0 (raft): R = spherical-cap height, G/B = radial disc offset * 0.5 + 0.5, A = CDF-ranked pop order (0..1).
 * Layer 1 (dome): R/G = signed offset from centre (mm), B = signed rim distance (mm, > 0 inside), A = correlated luck.
 * Layer 2 (lace): R = Gaussian rank G (low = thick web, high = hole), G/B = smooth mound gradient, A = G^2.
 * Layer 3 (froth): R = distance to the wall / radius, G/B = offset / radius, A = the bubble's own random number.
 * Layer 4 (heap): R = height of the mounds (0..1), G/B = its gradient per tile.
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
      size: [FOAM_ATLAS_SIZE, FOAM_ATLAS_SIZE, FOAM_ATLAS_LAYERS],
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
      raster_dome: makePipeline('raster_dome'),
      raster_froth: makePipeline('raster_froth'),
      raster_heap: makePipeline('raster_heap'),
      eddies: makePipeline('eddies'),
      raster_lace: makePipeline('raster_lace'),
      histogram: makePipeline('histogram'),
      cumulate: makePipeline('cumulate'),
      finish_raft: makePipeline('finish_raft'),
      rank_lace: makePipeline('rank_lace'),
      finish_lace: makePipeline('finish_lace'),
      mip: makePipeline('mip'),
    };
    const group = (pipeline: GPUComputePipeline, entries: [number, GPUBindingResource][]) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: entries.map(([binding, resource]) => ({ binding, resource })),
      });
    const eddiesSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
    });

    const tempBuffers: GPUBuffer[] = [];
    const tempTextures: GPUTexture[] = [];
    const storageBuffer = (label: string, size: number) => {
      const b = device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE });
      tempBuffers.push(b);
      return b;
    };
    const rawTexture = (label: string) => {
      const t = device.createTexture({
        label,
        dimension: '2d',
        size: [FOAM_ATLAS_SIZE, FOAM_ATLAS_SIZE],
        format: 'rgba32float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });
      tempTextures.push(t);
      return t;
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

      const mip0View = texture.createView({
        dimension: '2d',
        baseArrayLayer: layerIndex,
        arrayLayerCount: 1,
        baseMipLevel: 0,
        mipLevelCount: 1,
      });

      if (layer.kind === 'raft') {
        const raw = rawTexture(`foam bake raw ${layerIndex}`);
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
      } else if (layer.kind !== 'lace') {
        const raster = pipelines[`raster_${layer.kind}`];
        pass.setPipeline(raster);
        pass.setBindGroup(
          0,
          group(raster, [
            [0, { buffer: params }],
            [1, { buffer: discsA }],
            [8, mip0View],
          ]),
        );
        pass.dispatchWorkgroups(atlasGroups, atlasGroups);
      } else {
        const eddiesTex = device.createTexture({
          label: 'foam bake eddies',
          dimension: '2d',
          size: [EDDIES_SIZE, EDDIES_SIZE, EDDIES_LAYERS],
          format: 'rgba16float',
          usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        });
        tempTextures.push(eddiesTex);
        const eddiesView = eddiesTex.createView({ dimension: '2d-array' });
        const rawA = rawTexture('foam bake lace raw A');
        const rawB = rawTexture('foam bake lace raw B');
        const rawAView = rawA.createView();
        const rawBView = rawB.createView();
        const eddyGroups = Math.ceil(EDDIES_SIZE / 8);

        pass.setPipeline(pipelines.eddies);
        pass.setBindGroup(
          0,
          group(pipelines.eddies, [
            [0, { buffer: params }],
            [9, eddiesView],
          ]),
        );
        pass.dispatchWorkgroups(eddyGroups, eddyGroups, EDDIES_LAYERS);

        pass.setPipeline(pipelines.raster_lace);
        pass.setBindGroup(
          0,
          group(pipelines.raster_lace, [
            [0, { buffer: params }],
            [1, { buffer: discsA }],
            [4, rawAView],
            [10, eddiesView],
            [11, eddiesSampler],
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
            [3, rawAView],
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

        pass.setPipeline(pipelines.rank_lace);
        pass.setBindGroup(
          0,
          group(pipelines.rank_lace, [
            [0, { buffer: params }],
            [3, rawAView],
            [4, rawBView],
            [7, { buffer: cdf }],
          ]),
        );
        pass.dispatchWorkgroups(atlasGroups, atlasGroups);

        pass.setPipeline(pipelines.finish_lace);
        pass.setBindGroup(
          0,
          group(pipelines.finish_lace, [
            [0, { buffer: params }],
            [3, rawBView],
            [8, mip0View],
          ]),
        );
        pass.dispatchWorkgroups(atlasGroups, atlasGroups);
      }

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
