import type { DrawnRock, TankShape } from './water';
import { waterShader } from './water';

/**
 * The final picture is one program: the camera's ray through the glass, the water, and everything they may meet. Compiled
 * whole it takes the driver half a minute of processor on a first visit, most of it for objects, boxes or lamps the scene
 * has not. So it is compiled for what a scene uses, a bit each (the `USES` lines of 03-geometry.wgsl): what the opening
 * needs before the first image, then the same with objects and the whole behind it. A picture that needs more than what is
 * ready waits for its program (runtime.ts holds the water meanwhile): nothing is ever left out of it.
 */
export const USES = {
  bodies: 1,
  /** Fixed boxes and the wave maker's plate. */
  boxes: 2,
  /** Light in the water, LEDs, the lamp, plankton. */
  lights: 4,
  /** Lit jets and nozzles. */
  jets: 8,
  /** The solver's values shown in the water. */
  views: 16,
  /** Dyes, salt, oil, honey. */
  liquids: 32,
  /** Water without its glass box: the desk scenes and the view of that name. */
  open: 64,
  /** The laser: a third more to compile, for something rarely lit. */
  laser: 128,
} as const;
export const EVERYTHING = 255;
/** What is compiled behind the first images; the laser waits to be lit. */
export const ORDINARY = EVERYTHING & ~USES.laser;
export type Uses = Readonly<Partial<Record<keyof typeof USES, unknown>>>;
export function usesMask(uses: Uses): number {
  return (Object.keys(USES) as (keyof typeof USES)[]).reduce(
    (mask, key) => (uses[key] ? mask | USES[key] : mask),
    0,
  );
}
const bits = (mask: number): number => mask.toString(2).replaceAll('0', '').length;
/** Of the masks that hold all of `needs`, the one with the least besides; null: none does. */
export function closestCover(masks: Iterable<number>, needs: number): number | null {
  let best: number | null = null;
  for (const mask of masks)
    if ((mask & needs) === needs && (best === null || bits(mask) < bits(best))) best = mask;
  return best;
}

type Program = 'compositeFs' | 'oilCompositeFs';
export class FinalPicture {
  private readonly modules = new Map<number, GPUShaderModule>();
  private readonly asked = new Map<string, Promise<void>>();
  private readonly ready: Readonly<Record<Program, Map<number, GPURenderPipeline>>> = {
    compositeFs: new Map(),
    oilCompositeFs: new Map(),
  };
  /** Benches: this program instead, whatever the scene uses. */
  forced: GPURenderPipeline | null = null;

  constructor(
    private readonly device: GPUDevice,
    private readonly shape: TankShape,
    private readonly rock: DrawnRock,
    private readonly format: GPUTextureFormat,
    /** The renderer's own module, which holds everything. */
    whole: GPUShaderModule,
  ) {
    this.modules.set(EVERYTHING, whole);
  }

  /** Compiles the picture for these uses, once; `oil`: with the second program, for scenes with several liquids. */
  async ask(uses: number, oil: boolean): Promise<void> {
    await Promise.all([this.compile('compositeFs', uses), oil && this.compile('oilCompositeFs', uses)]);
  }
  private compile(entryPoint: Program, uses: number): Promise<void> {
    const key = `${entryPoint} ${uses}`;
    let pending = this.asked.get(key);
    if (!pending) {
      let module = this.modules.get(uses);
      if (!module) {
        module = this.device.createShaderModule({
          label: 'water final picture',
          code: waterShader(this.shape, this.rock, uses),
        });
        this.modules.set(uses, module);
      }
      pending = this.device
        .createRenderPipelineAsync({
          label: `water composite ${uses}`,
          layout: 'auto',
          vertex: { module, entryPoint: 'fullscreenVs' },
          fragment: { module, entryPoint, targets: [{ format: this.format }, { format: 'rg32float' }] },
          primitive: { topology: 'triangle-list' },
        })
        .then((pipeline) => void this.ready[entryPoint].set(uses, pipeline));
      this.asked.set(key, pending);
    }
    return pending;
  }
  /** Whether a picture with these uses can be drawn now. */
  covers(uses: number, oil: boolean): boolean {
    return (
      closestCover(this.ready.compositeFs.keys(), uses) !== null &&
      (!oil || closestCover(this.ready.oilCompositeFs.keys(), uses) !== null)
    );
  }
  program(uses: number, oil: boolean): GPURenderPipeline {
    if (this.forced && !oil) return this.forced;
    const ready = this.ready[oil ? 'oilCompositeFs' : 'compositeFs'],
      mask = closestCover(ready.keys(), uses);
    if (mask === null) throw new Error(`The final picture is not compiled for ${uses}`);
    return ready.get(mask)!;
  }
}
