import type { V3 } from './math';
import { viewOf } from './reuse';

/** The light in the water (water/15-light.wgsl), a trial behind `?light=1`. */
export interface LightVolumeSpec {
  /** Suspended matter: reduced scattering per metre, by colour, and the asymmetry of its phase function. */
  readonly scatteringPerMetre: V3;
  readonly asymmetry: number;
  /** Cells along the tank's longest side, photons along each side of the plane facing the sun, cones per cell. */
  readonly cells: number;
  readonly photons: number;
  readonly cones: number;
  /** Steps of a cone at most, and the length of one in widths of the cone. */
  readonly coneSteps: number;
  readonly coneStride: number;
  /** Share of the new light in what is shown: the rest is the light of the frames before. */
  readonly blend: number;
}
export const LIGHT_VOLUME: LightVolumeSpec = {
  scatteringPerMetre: [0, 0, 0],
  asymmetry: 0.5,
  cells: 64,
  photons: 256,
  cones: 48,
  coneSteps: 14,
  coneStride: 0.5,
  blend: 0.25,
};
/**
 * Whole milk stirred into the tank, in millilitres per ten litres: reduced scattering and absorption per metre.
 * Jensen, Marschner, Levoy & Hanrahan 2001, "A Practical Model for Subsurface Light Transport", table of measured
 * materials (whole milk: 2.55, 3.21, 3.77 and 0.0011, 0.0024, 0.014 per millimetre), diluted in proportion.
 */
export function milkInWater(millilitresPerTenLitres: number): { scatter: V3; absorb: V3 } {
  const share = Math.max(0, millilitresPerTenLitres) / 10_000;
  const diluted = (perMillimetre: V3) => perMillimetre.map((v) => v * 1000 * share) as unknown as V3;
  return { scatter: diluted([2.55, 3.21, 3.77]), absorb: diluted([0.0011, 0.0024, 0.014]) };
}

/** A lamp over the tank (tank frame, metres): `irradiance` is that of its target, per colour. */
export interface LightLamp {
  readonly positionMetres: V3;
  readonly targetMetres: V3;
  /** Full angle of the cone, degrees. */
  readonly coneDeg: number;
  readonly irradiance: V3;
}
function lampRows(lamp: LightLamp | null): number[] {
  if (!lamp) return new Array<number>(12).fill(0);
  const along = lamp.targetMetres.map((v, i) => v - lamp.positionMetres[i]),
    distance = Math.hypot(...along),
    edge = (Math.min(lamp.coneDeg, 170) * Math.PI) / 360;
  return [
    ...lamp.positionMetres,
    Math.cos(edge),
    ...along.map((v) => v / distance),
    Math.cos(edge * 0.85),
    ...lamp.irradiance,
    distance * distance,
  ];
}

type Bindings = [number, GPUBindingResource][];
export type LightPipelines = Readonly<
  Record<'castLight' | 'castEmitters' | 'resolveSun' | 'resolveFloor' | 'bornLight' | 'halveLight' | 'gatherLight', GPUComputePipeline>
>;

/** Textures and passes of the light volume. The frame uniform carries its settings (`frameRows`). */
export class LightVolume {
  private readonly atlases: [GPUTexture, GPUTexture];
  private readonly born: GPUTexture;
  /** Views of its mip levels. */
  private readonly levels: GPUTextureView[] = [];
  private readonly photons: GPUBuffer;
  private current = 0;
  private frames = 0;
  timings: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;

  constructor(
    device: GPUDevice,
    readonly dims: V3,
  ) {
    const usage = GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC;
    const atlas = (i: number) =>
      device.createTexture({
        label: `light volume ${i}`,
        dimension: '3d',
        size: [dims[0], dims[1], 2.5 * dims[2] + Math.ceil((16 * dims[2]) / dims[1])],
        format: 'rgba16float',
        usage,
      });
    this.atlases = [atlas(0), atlas(1)];
    this.born = device.createTexture({
      label: 'light born in the water',
      dimension: '3d',
      size: [...dims],
      mipLevelCount: Math.floor(Math.log2(Math.max(...dims))) + 1,
      format: 'rgba16float',
      usage,
    });
    this.photons = device.createBuffer({
      label: 'light photons',
      size: (dims[0] * dims[1] * dims[2] + 4 * dims[0] * dims[2]) * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  /** Cells of a tank of `size` metres: even numbers, about cubic. */
  static dimsFor(size: V3, cells: number): V3 {
    const cell = Math.max(...size) / cells;
    return size.map((s) => 2 * Math.max(4, Math.round(s / cell / 2))) as unknown as V3;
  }

  /** Rows of the frame uniform: cells and switch; suspended matter; photons, their offset and first step; blend, cones; lamp. */
  frameRows(spec: LightVolumeSpec, lamp: LightLamp | null): number[] {
    const halton = (base: number) => {
      let f = 1,
        r = 0;
      for (let i = (this.frames % 1024) + 1; i > 0; i = Math.floor(i / base)) r += (f /= base) * (i % base);
      return r;
    };
    return [
      ...this.dims,
      1,
      ...spec.scatteringPerMetre,
      spec.asymmetry,
      spec.photons,
      halton(2),
      halton(3),
      halton(5),
      this.frames === 0 ? 1 : spec.blend,
      spec.cones,
      spec.coneSteps,
      spec.coneStride,
      ...lampRows(lamp),
    ];
  }

  view(): GPUTextureView {
    return viewOf(this.atlases[this.current]);
  }

  encode(
    encoder: GPUCommandEncoder,
    pipelines: LightPipelines,
    spec: LightVolumeSpec,
    sources: { readonly sun: boolean; readonly lamp: boolean; readonly emitters: boolean },
    bindings: (entry: keyof LightPipelines, own: Bindings) => GPUBindGroup,
  ): void {
    const before = this.view();
    this.current = 1 - this.current;
    const after = this.view(),
      [x, y, z] = this.dims,
      cells = (level = 0) => this.dims.map((d) => Math.ceil(Math.max(1, d >> level) / 4)) as [number, number, number];
    const run = (label: string, entry: keyof LightPipelines, own: Bindings, groups: readonly number[]) => {
      const pass = encoder.beginComputePass({ label, timestampWrites: this.timings?.(`render.${label}`) });
      pass.setPipeline(pipelines[entry]);
      pass.setBindGroup(0, bindings(entry, own));
      pass.dispatchWorkgroups(groups[0], groups[1], groups[2]);
      pass.end();
    };
    encoder.clearBuffer(this.photons);
    if (sources.sun || sources.lamp) {
      const groups = Math.ceil(spec.photons / 8);
      run('light photons', 'castLight', [[73, { buffer: this.photons }]], [groups, groups, sources.lamp ? 2 : 1]);
    }
    run(
      'light sun',
      'resolveSun',
      [
        [71, before],
        [72, after],
        [73, { buffer: this.photons }],
      ],
      cells(),
    );
    if (sources.lamp)
      run(
        'light floor',
        'resolveFloor',
        [
          [71, before],
          [72, after],
          [73, { buffer: this.photons }],
        ],
        [Math.ceil(x / 2), Math.ceil(z / 2), 1],
      );
    if (sources.emitters) run('light emitters', 'castEmitters', [[72, after]], cells());
    const level = (mip: number) =>
      (this.levels[mip] ??= this.born.createView({ baseMipLevel: mip, mipLevelCount: 1 }));
    run(
      'light born',
      'bornLight',
      [
        [71, before],
        [75, level(0)],
      ],
      cells(),
    );
    for (let mip = 1; mip < this.born.mipLevelCount; mip++)
      run(
        'light mips',
        'halveLight',
        [
          [75, level(mip)],
          [76, level(mip - 1)],
        ],
        cells(mip),
      );
    run(
      'light gather',
      'gatherLight',
      [
        [71, before],
        [72, after],
        [74, viewOf(this.born)],
      ],
      [Math.ceil(x / 8), Math.ceil(y / 8), Math.ceil(z / 8)],
    );
    this.frames++;
  }

  dispose(): void {
    for (const texture of [...this.atlases, this.born]) texture.destroy();
    this.photons.destroy();
  }
}
