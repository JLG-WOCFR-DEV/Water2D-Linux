import type { SceneRock } from '../../scene-v2/types';
import shader from './rockPush.wgsl?raw';
import type { ApicLayout } from './layout';
import type { BandDispatch } from './NarrowBand';

const SLOTS = 512;
const HEAD_BYTES = 16;
export const ROCK_PUSH_BYTES = HEAD_BYTES + SLOTS * 8;
const ENTRIES = ['add', 'close'] as const;

export interface RockPushRegion {
  readonly lo: readonly [number, number, number];
  readonly size: readonly [number, number, number];
}
/**
 * The cells whose faces a fixed solid shuts in part: `fractions` holds four floats per face node, x first. `within`: from
 * which cell to which along the tank and upwards, where the scene has other solids than the one that is gauged.
 */
export function pushRegion(
  fractions: Float32Array,
  dims: readonly number[],
  within: readonly (readonly [number, number])[] = [],
): RockPushRegion | null {
  const lo = [...dims],
    hi = [-1, -1, -1],
    [nx, ny, nz] = dims,
    [[x0, x1], [y0, y1]] = [0, 1].map((a) => [
      Math.max(0, within[a]?.[0] ?? 0),
      Math.min(dims[a], within[a]?.[1] ?? dims[a]),
    ]);
  for (let z = 0; z < nz; z++)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const at = (i: number, j: number, k: number) => 4 * (i + (nx + 1) * (j + (ny + 1) * k));
        if (
          fractions[at(x, y, z)] === fractions[at(x + 1, y, z)] &&
          fractions[at(x, y, z) + 1] === fractions[at(x, y + 1, z) + 1]
        )
          continue; // it cannot push along either axis
        [x, y, z].forEach((v, a) => {
          lo[a] = Math.min(lo[a], v);
          hi[a] = Math.max(hi[a], v);
        });
      }
  if (hi[0] < 0) return null;
  return {
    lo: lo as unknown as RockPushRegion['lo'],
    size: hi.map((v, a) => v - lo[a] + 1) as unknown as RockPushRegion['size'],
  };
}
/** The cells around the rock's first block, the one that is gauged: along the tank, then upwards. */
export function gaugedCells(
  { blocks: [first] }: SceneRock,
  { originMetres, dxMetres }: Pick<ApicLayout, 'originMetres' | 'dxMetres'>,
): readonly (readonly [number, number])[] {
  const reach = Math.hypot(...first.halfExtentMetres.slice(0, 2));
  return [0, 1].map((a) => {
    const cell = (metres: number) => (metres - originMetres[a]) / dxMetres;
    return [
      Math.floor(cell(first.centerMetres[a] - reach)) - 1,
      Math.ceil(cell(first.centerMetres[a] + reach)) + 1,
    ] as const;
  });
}
/** The last quanta of a copy of the ring, oldest first, in newtons (`newtonsPerUnit` = rho dx^4). */
export function decodeRockPush(
  bytes: ArrayBuffer,
  newtonsPerUnit: number,
): { readonly quanta: number; readonly forces: readonly (readonly [number, number])[] } {
  const quanta = new Uint32Array(bytes, 0, 1)[0],
    ring = new Float32Array(bytes, HEAD_BYTES),
    kept = Math.min(quanta, SLOTS);
  return {
    quanta,
    forces: Array.from({ length: kept }, (_, i) => {
      const slot = 2 * ((quanta - kept + i) % SLOTS);
      return [ring[slot] * newtonsPerUnit, ring[slot + 1] * newtonsPerUnit] as const;
    }),
  };
}

/** The gauge of `world.rock.gauge` (rockPush.wgsl). It reads the solve and changes nothing: a rewind only empties it. */
export class RockPush {
  private readonly params: GPUBuffer;
  private readonly push: GPUBuffer;
  private readonly passes = new Map<string, { pipeline: GPUComputePipeline; group: GPUBindGroup }>();
  constructor(
    private readonly device: GPUDevice,
    layout: ApicLayout,
    region: RockPushRegion,
  ) {
    this.params = device.createBuffer({
      label: 'rock push region',
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(
      this.params,
      0,
      new Uint32Array([...region.lo, layout.dims[0], ...region.size, layout.dims[1]]),
    );
    this.push = device.createBuffer({
      label: 'rock push',
      size: ROCK_PUSH_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
  }
  async compile(pressure: GPUBuffer, cellType: GPUBuffer, cuts: GPUTexture): Promise<void> {
    const { device } = this,
      module = device.createShaderModule({ label: 'rock push', code: shader });
    await Promise.all(
      ENTRIES.map(async (entryPoint) => {
        const pipeline = await device.createComputePipelineAsync({
          label: `rock push ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        });
        this.passes.set(entryPoint, {
          pipeline,
          group: device.createBindGroup({
            label: 'rock push',
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: this.params } },
              { binding: 1, resource: { buffer: pressure } },
              { binding: 2, resource: { buffer: cellType } },
              { binding: 3, resource: cuts.createView() },
              { binding: 4, resource: { buffer: this.push } },
            ],
          }),
        });
      }),
    );
  }
  /** After a substep's projection. */
  measure(dispatch: BandDispatch, lastSubstep: boolean): void {
    const { pipeline, group } = this.passes.get(lastSubstep ? 'close' : 'add')!;
    dispatch('rock push', pipeline, group, 1);
  }
  clear(encoder: GPUCommandEncoder): void {
    encoder.clearBuffer(this.push);
  }
  copyTo(encoder: GPUCommandEncoder, target: GPUBuffer): void {
    encoder.copyBufferToBuffer(this.push, 0, target, 0, ROCK_PUSH_BYTES);
  }
  dispose(): void {
    this.params.destroy();
    this.push.destroy();
  }
}
