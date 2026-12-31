import { tableHalfSize } from './scene/geometry';
import {
  LightVolume,
  laserRows,
  type LightLamp,
  type LightLaser,
  type LightPipelines,
  type LightVolumeSpec,
} from './lightVolume';
import { waterShader, waterShaderLocation, type DrawnRock, type TankShape } from './water';
import { EVERYTHING, FinalPicture, ORDINARY, USES, usesMask } from './finalPicture';
import { integrateJetPaths, JET_PATH_POINTS, type LitJet } from './jetPaths';
import postShader from './post.wgsl?raw';
import taaShader from './taa.wgsl?raw';
import type { Aabb } from '../../contracts/common';
import type { GravityField } from '../../scene-v2/types';
import type { BodyBufferView, ParticleBufferView, SurfaceHeightView } from '../../liquid/apic/ApicSim3d';
import { invert, multiply, transformPoint, type Mat4, type V3 } from './math';
import { DEFAULT_SCENE, FLOOR_STYLES, type FloorStyle } from './scene/environment';
import { decodeRgbe, irradianceSh, toHalf, toRgbaHalf } from './environment/hdr';
import { loadBakedBodies } from './bodies/visuals';
import { fetchBinary } from './assets/fetchBinary';
import { NOZZLE_GEOMETRY, type NozzleView } from './tap/Nozzle';
import { fetchTapParts, TAP_VERTEX_FLOATS, tapScale, tapVertices, type TapParts, type TapShape } from './tap/Tap';
import { generateMipmaps, mipLevelCount, type MipFilter } from './mipmaps';
import { RIPPLE, rippleGrid, rippleSubsteps, type RippleDrop, type RippleGrid } from './ripples';
import type { DeskWaterView } from './deskWater';
import type { GlassMap } from '../../liquid/shownGlass';
import { REWIND_SECONDS } from '../../liquid/apic/rewind';
import {
  DEFAULT_WATER_STYLE,
  FOAM_KINDS,
  FOAM_SECONDS,
  foamKindOf,
  styledOptics,
  type FoamKind,
  type WaterStyle,
} from '../../liquid/waterStyle';
import { INSPECT_MODES, type InspectMode, type ObstacleMaterialId, type PhysicsVizMode } from '../../liquid/api';
import { heightSurfaceSupported } from './surfaceMetrics';
import { ShownState } from './shownState';
import { BindGroups, viewOf } from './reuse';
import { FOAM_ATLAS_LAYERS, FoamBubbleAtlas, foamFieldDims } from './foamBake';

const OBSTACLE_MAT_CODE: Readonly<Record<ObstacleMaterialId, number>> = {
  sand: 0,
  slate: 2,
  ceramic: 3,
  'frosted-glass': 4,
  brass: 5,
};
/** K8: the sluice gate keeps its paint whatever the walls are made of (shadeObstacle, 04-bodies.wgsl). */
const GATE_CODE = -1;

/**
 * Water look presets. `clear` uses pure-water absorption (Pope & Fry 1997): almost colourless at tank scale,
 * which is physically right. The others are labelled artistic presets adding dissolved matter and scattering.
 */
export const WATER_LOOKS = {
  clear: { absorb: [0.34, 0.057, 0.0092], scatter: [0.0, 0.0, 0.0, 0.0] },
  aquarium: { absorb: [1.6, 0.42, 0.3], scatter: [0.01, 0.05, 0.06, 0.25] },
  pool: { absorb: [3.6, 1.05, 0.55], scatter: [0.04, 0.24, 0.32, 0.6] },
  sea: { absorb: [3.4, 1.0, 0.75], scatter: [0.02, 0.2, 0.24, 0.65] },
} as const;
export type WaterLook = keyof typeof WATER_LOOKS;
/** K1: water that lights up where it moves, seen in a darker water (water/08-splashes.wgsl `glowSource`). */
export interface GlowSpec {
  readonly colorLinear: V3;
  /** Radiance added per metre of water moving at full speed. */
  readonly radiancePerMetre: number;
  /** Speeds (m/s) where spray starts to light and where it is full (the water's own light: GlowField.ts). */
  readonly speedMPerSecond: readonly [number, number];
  /** Gain of drops and jets, far thinner than the tank, and metres of glowing water that light the foam. */
  readonly dropGain: number;
  readonly foamMetres: number;
  /** Absorption of the water while it glows (1/m), and its scattering (as WATER_LOOKS). */
  readonly absorb: V3;
  readonly scatter: readonly [number, number, number, number];
}
/**
 * Colour: 475 nm, about where marine plankton emits (Haddock, Moline & Case 2010, "Bioluminescence in the sea"), from the
 * CIE 1931 observer to linear sRGB, brought into the gamut by adding white. The rest: visual choices.
 */
export const PLANKTON_GLOW: GlowSpec = {
  colorLinear: [0, 0.26, 1],
  radiancePerMetre: 60,
  speedMPerSecond: [0.05, 0.5],
  dropGain: 3,
  foamMetres: 0.03,
  absorb: [6, 2.6, 1.6],
  scatter: [0.0, 0.02, 0.04, 0.15],
};

export interface RenderCamera {
  readonly view: Mat4;
  readonly proj: Mat4;
  readonly eye: V3;
  readonly near: number;
  readonly far: number;
}

/** Atelier panorama and oak table top rendered by artifacts/blender/atelier_env.py. */
const ENVIRONMENT_URL = new URL('./environment/assets/atelier.hdr', import.meta.url).href;
// Table top maps prepared by artifacts/blender/table_wood.py from a CC0 scan (environment/assets/SOURCE.json).
const TABLE_ALBEDO_URL = new URL('./environment/assets/table_albedo.jpg', import.meta.url).href;
const TABLE_SURFACE_URL = new URL('./environment/assets/table_surface.jpg', import.meta.url).href;
/** Visual choices, uncalibrated: panorama exposure, contact shadow, caustic gain, iso-level of the normalized density. */
const LOOK = {
  exposure: 1.0,
  contactShadow: 0.35,
  caustic: 0.7,
  iso: 0.5,
  sun: [0.15, 0.85, -0.5] as V3,
} as const;
/** P10: nozzles drawn and jets lit at once (the solver's four emitters, water/*.wgsl MAX_JETS). */
export const MAX_JETS = 4;
const JET_PATH_FLOATS = (8 + 4 * JET_PATH_POINTS) * 4;
/** Droplets a lone particle of water is drawn as, at most (08-splashes.wgsl DROP_PARTS). */
const DROP_PARTS = 12;
/** Images of a bubble the water may show: through two panes and through the surface (08-splashes.wgsl IMAGES). */
const IMAGES = 3;
/** 11-jets.wgsl jetDraw: capsules (5 words), padding, full-screen passes (4), lone drops (5), padding. */
const JET_DRAW_BYTES = 80;
/** P18: fixed boxes drawn at once (the solver's limit, water/*.wgsl MAX_OBSTACLES). */
export const MAX_OBSTACLES = 8;
/** M1: object slots whose look the frame carries (two vec4 each, liquid/solidLooks.ts packBodyLooks). */
const LOOK_SLOTS = 8;
/** O3: level-mark scales drawn at once (water/00-bindings.wgsl `levelScales`). */
export const MAX_LEVEL_SCALES = 4;
/** O3: graduations fired onto the glass, one tick per step from the floor, numbered every `majorEvery` steps (cm). */
export interface LevelMarksSpec {
  readonly stepMetres: number;
  readonly majorEvery: number;
  /** Where the ticks stand along the pane (tank frame, x), and on which side of them the numbers go. */
  readonly scales: readonly { readonly xMetres: number; readonly labelSide: 'left' | 'right' }[];
}
/** Submersible coloured LEDs and neon tubes inside the tank (water/00-bindings.wgsl). */
export const MAX_WATER_LIGHTS = 6;
const FRAME_FLOATS =
  64 +
  (37 + 2 * LOOK_SLOTS + 5 * MAX_JETS + 1 + 3 * MAX_OBSTACLES) * 4 +
  4 +
  9 * 4 +
  (1 + 3 * MAX_WATER_LIGHTS) * 4 +
  4 +
  4 +
  3 * 4 + // O3: level marks and their scales
  4 + // O3: calm water drawn flat
  8 + // G1a: the grid of the water spilled on the desk
  8 + // K1: glowing water
  28 + // the light in the water, and its lamp
  8 + // A5: water on the four outer vertical glass faces
  4 + // the scene's rock
  4 + // the views of the simulation and their divider
  12 + // what the visitor set in the look of the water (waterStyle.ts)
  12 + // the sun through the tank onto the table
  12; // the laser
/** 19-table-light.wgsl: rays a side of the lattice on the table, bytes of a landing, texels a side of their map. */
const SUN_RAYS = 352,
  LANDING_BYTES = 24,
  TABLE_TEXELS = 384,
  TABLE_MARGIN = 0.1; // m round the shadow, for the light bent out of it
/** Diffuse particles (spray, foam, bubbles): ring buffer of 32-byte records, overwritten oldest first. */
// Lot 2: 131 k ring slots (4 MB); drawn through the compacted live list, so only live ones cost.
const DIFFUSE_CAPACITY = 131_072;
const FOAM_COVER_BYTES = 128 * 128 * 4; // 08-splashes.wgsl COVER_SIDE
const WET_OBJECT_TEXELS = 8 * 32 * 16; // 13-wetness.wgsl: 8 objects x WET_LON x WET_LAT
const WET_PANE_END = WET_OBJECT_TEXELS + 4 * 96 * 64; // R13: then 4 panes x GLASS_U x GLASS_V
const WET_BEACH_END = WET_PANE_END + 256 * 8; // 13-wetness.wgsl: BEACH_U x BEACH_V
const WET_ROCK_END = WET_BEACH_END + 2 * 96 * 36 * 64; // 16-rock.wgsl: ROCK_FILM, then the foam laid there (20)
const WET_ROCK_FILM_END = WET_BEACH_END + 96 * 36 * 64; // what the pass runs over
const WET_SAND_END = WET_BEACH_END + 256 * 32; // 20-laid-foam.wgsl: LAID_U x LAID_V
const WET_TOPS_END = WET_BEACH_END + 128 * 128; // 20-laid-foam.wgsl: TOP_PLACES, what the pass runs over
const WET_TOPS_FILM_END = WET_TOPS_END + 128 * 128; // and the damp sand after them
const PANE_DROPS = [256, 160] as const; // 18-glass-drops.wgsl: DROP_U x DROP_V, on each of four panes
const PANE_DROP_FLOATS = 4 * PANE_DROPS[0] * PANE_DROPS[1] * 2 * 4; // two states of four floats; before the rock's film
const MARGIN_VOXELS = 2;
/** K5: the drawn water of a round vessel goes on over the rim and past the glass, as far as the solver's (apic/layout.ts). */
const VESSEL_AIR_METRES = 0.06;
const aroundVessel = ({ min, max }: Aabb, glass: number, dx: number): Aabb => {
  const beside = glass + 3 * dx;
  return {
    min: [min[0] - beside, min[1], min[2] - beside],
    max: [max[0] + beside, max[1] + VESSEL_AIR_METRES, max[2] + beside],
  };
};
/** Bubble pops reported per frame at most (water/*.wgsl POP_CAPACITY). */
const POP_CAPACITY = 64;
/**
 * G7 finishing, visual choices: the scene is rendered in linear HDR, then a light bloom picks up only the highlights
 * above `threshold` (sun glints on water and glass), and AgX tone maps (ACES fit kept for comparison).
 */
const POST = { threshold: 1.4, knee: 0.7, bloom: 0.05, exposure: 1.0, levels: 4 } as const;
const NOTHING: ReadonlySet<never> = new Set();
/** The settings of one pass (post.wgsl Post), and where the next pass's are: the largest alignment WebGPU allows. */
const POST_BYTES = 48,
  POST_STRIDE = 256;
/** Simulated seconds since the last picture in the frame uniform (`diffuse.x`, 00-bindings.wgsl). */
const STEP_FLOAT = 132;
/** G7 TAA: history weight and the 8-point Halton(2, 3) jitter sequence in pixels (±0.5). */
const TAA_BLEND = 0.85;
const halton = (index: number, base: number) => {
  let f = 1,
    r = 0,
    i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
};
/** Where the sun's rays aim: two cells beyond the shadow all round, moved with the anti-aliasing's pictures. */
const sunLattice = (
  [x, z, width, depth]: readonly number[],
  jitter: readonly [number, number],
): readonly [number, number, number, number] => {
  const cell = [width / (SUN_RAYS - 7), depth / (SUN_RAYS - 7)];
  return [x + (jitter[0] - 3) * cell[0], z + (jitter[1] - 3) * cell[1], cell[0], cell[1]];
};
/** The views drawn in the water itself, as 06-shading.wgsl numbers them; 0: none. */
const vizIndexOf = (mode: PhysicsVizMode): number =>
  ['pressure', 'velocity', 'forces', 'vorticity', 'phases'].indexOf(mode) + 1;
const jitterSequence = (length: number): readonly [number, number][] =>
  Array.from({ length }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
const TAA_JITTER = jitterSequence(8);
/** F1: below display size each scene pixel covers several display pixels, so the sequence is longer (UE4 TAAU: 8 / scale²). */
const TAA_JITTER_UPSAMPLED = jitterSequence(16);
/** F1: lowest scene-to-display ratio accepted; below it the reconstruction smears thin edges (glass, threads). */
export const MIN_RENDER_SCALE = 0.25;

/** F1: size of the traced scene for a display size and a render scale, clamped to [MIN_RENDER_SCALE, 1]. */
export function sceneSize(width: number, height: number, scale: number): [number, number] {
  const s = Number.isFinite(scale) ? Math.min(1, Math.max(MIN_RENDER_SCALE, scale)) : 1;
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

/** F1: sub-pixel offset of frame `index`, in scene pixels; the longer sequence once the scene is smaller than the display. */
export function taaJitter(index: number, upsampling: boolean): readonly [number, number] {
  const sequence = upsampling ? TAA_JITTER_UPSAMPLED : TAA_JITTER;
  return sequence[index % sequence.length];
}
const HDR_FORMAT: GPUTextureFormat = 'rgba16float';
/** Light, coverage, and the depth of water it came through (06-shading.wgsl causticFs). */
const CAUSTIC_FORMAT: GPUTextureFormat = 'rgba16float';
/** R5: distance written where no foam lies (water/*.wgsl FOAM_NONE). */
const FOAM_NONE = 60000;
/** R4: screen tile of the jet passes, in scene pixels (water/*.wgsl JET_TILE). */
const JET_TILE = 16;
/** R2: ripple texels per caustic grid vertex (water/*.wgsl CAUSTIC_STRIDE). */
const CAUSTIC_STRIDE = 2;

interface Environment {
  readonly texture: GPUTexture;
  readonly sh: Float32Array;
  readonly loaded: boolean;
}
interface BodyShapes {
  readonly distance: GPUTexture;
  readonly material: GPUTexture;
  readonly field: readonly [number, number, number, number];
}

/** 32 bytes a particle, by blocks of 16 384: a tap adds some at every picture, and the list is not made again each time. */
const listBytes = (count: number) => Math.max(1, Math.ceil(count / 16_384)) * 16_384 * 32;

export class WaterRenderer {
  private readonly frame: GPUBuffer;
  private readonly sampler: GPUSampler;
  private readonly clampSampler: GPUSampler;
  private readonly tableSampler: GPUSampler;
  private readonly emptyBodies: GPUBuffer;
  private readonly emptyPoses: GPUBuffer;
  private readonly emptyDesk: GPUBuffer;
  /** G1a: the water spilled on the desk (14-desk-water.wgsl); null where a scene keeps its water in its tank. */
  deskWater: DeskWaterView | null = null;
  private readonly diffuse: GPUBuffer;
  private readonly diffuseCursor: GPUBuffer;
  /** Development `?gpuProfile=1` only: timestamps for each pass, from the solver's profiler (labels `render.*`). */
  timings: ((label: string) => GPUComputePassTimestampWrites | undefined) | undefined;
  private readonly diffuseLive: GPUBuffer;
  private readonly diffuseLiveOther: GPUBuffer;
  private readonly wetMap: GPUBuffer;
  /** Flecks of foam per cell seen from above: this frame's count, and the frame before's, which the flecks read. */
  private readonly foamCounts: GPUBuffer;
  private readonly foamCounted: GPUBuffer;
  private readonly diffuseDraw: GPUBuffer;
  private readonly spriteIndices: GPUBuffer;
  /**
   * R4: indexed indirect draw of the detached particles (6, instances, 0, 0, 0), then at byte 32 that of the full-screen
   * passes (3, 1 when any particle is detached, 0, 0); reset each frame from its defaults. Tiles touched by a particle.
   */
  private readonly jetDraw: GPUBuffer;
  private readonly jetDrawDefaults: GPUBuffer;
  private jetTiles: GPUBuffer | null = null;
  private jetParticles: GPUBuffer | null = null;
  /** R19: the detached particles away from every stream, drawn one by one. */
  private dropParticles: GPUBuffer | null = null;
  private jetTargets: {
    width: number;
    height: number;
    raw: GPUTexture;
    rawThickness: GPUTexture;
    temp: GPUTexture;
    tempThickness: GPUTexture;
    depth: GPUTexture;
    thickness: GPUTexture;
    z: GPUTexture;
    behind: GPUTexture;
    foam: GPUTexture;
    foamNearest: GPUTexture;
    cloud: GPUTexture;
    /** The layers that hold nothing already: they are not cleared again. */
    empty: ReadonlySet<'jets' | 'foam' | 'cloud'>;
  } | null = null;
  private readonly jetPaths: GPUBuffer;
  /** R19: the flight paths of every active emitter (`streams`), same layout as `jetPaths`. */
  private readonly streamPaths: GPUBuffer;
  private streamPathKey = '';
  private readonly oilDraws: GPUBuffer;
  private readonly oilDrawDefaults: GPUBuffer;
  /** R1 ripples: drops of the frame (count, then x, z, radius, dent), object poses, parameters; field and kicks per tank. */
  private readonly rippleDrops: GPUBuffer;
  private readonly rippleBodies: GPUBuffer;
  private readonly rippleUniform: GPUBuffer;
  private ripple: {
    grid: RippleGrid;
    key: string;
    fields: [GPUTexture, GPUTexture];
    current: 0 | 1;
    kick: GPUBuffer;
    slopes: GPUTexture;
  } | null = null;
  private rippleSurface: { buffer: GPUBuffer; dims: readonly [number, number]; strideFloats: number } | null =
    null;
  private pendingDrops: RippleDrop[] = [];
  private rippleReset = false;
  /** R2: light on the tank floor relative to a flat surface (r) and coverage (g), on the ripple grid. */
  private causticMap: GPUTexture | null = null;
  /** R1 comparison switch: false draws the volume's normal alone (`?ripples=0`). */
  ripples = true;
  /** Comparison switch: false draws foam, spray and drops over the water in front of them, as before (`?occlusion=0`). */
  spriteOcclusion = true;
  /** R2 comparison switch: false lights the floor as under flat water (`?caustics=0`). */
  caustics = true;
  /** O3: density voxels per solver cell along each axis (1 or 2); 2 draws a finer surface from the same particles. */
  surfaceDetail: 1 | 2 = 1;
  /** R4 comparison switch: false draws the detached particles as the D1 streaks (`?jets=0`). */
  screenJets = true;
  /** R5 comparison switch: false draws the foam patch by patch, each blended over the last (`?foam=0`). */
  foamLayer = true;
  /** Foam as a raft of bubbles carried by a field, after Swash by way of Overclock.js; 'classic': the foam before it (`?foam=classic`). */
  foamStyle: 'classic' | 'bubbles' = 'bubbles';
  /** R5 comparison switch: false draws each fine bubble as a speck instead of one milky cloud (`?cloud=0`). */
  bubbleCloud = true;
  /** R4 development view of the jet surface: 0 shaded, 1 normal, 2 thickness. */
  jetDebug: 0 | 1 | 2 = 0;
  /** M1: per object slot, the look of its material (liquid/solidLooks.ts packBodyLooks); zeros read as a plain plastic. */
  bodyLooks: Float32Array = new Float32Array(LOOK_SLOTS * 8);
  /** R3: tiles of the tank floor. */
  floorStyle: FloorStyle = 'atelier';
  /** From the inside's floor down to the table; null: as thick as the glass. */
  footMetres: number | null = null;
  private oilColumns: GPUTexture | null = null;
  private sceneDepth: GPUTexture | null = null;
  private frameIndex = 0;
  /** Simulated seconds advanced since the previous frame (quanta x quantum); 0 freezes splashes, e.g. while paused. */
  stepSeconds = 0;
  /** Simulated seconds since the previous picture: `stepSeconds`, but in slow motion, drawn between two states of the water. */
  elapsedSeconds = 0;
  /** Slow motion (liquid/shownTime.ts): how long before the solver's state the picture is, and how long ago the splashes moved. */
  behindSeconds = 0;
  aheadSeconds = 0;
  /** `behindSeconds` as a share of a quantum; null outside slow motion. */
  behindShare: number | null = null;
  private readonly shownState: ShownState;
  private readonly bindGroups: BindGroups;
  /** R15: simulation quantum reached by this frame; seeds the splash randomness so a given simulated instant draws the
   * same spray whatever the frame rate (it followed the frame count: 650 to 726 bubbles at the same instant). */
  simTick = 0;
  /** Diffuse spray, foam and bubbles; the solver droplets are always drawn. */
  splashes = true;
  /** F2 comparison switch: false draws no object (the solver still has them), to isolate what they cost. */
  drawBodies = true;
  /** Whether the scene holds any object now. */
  objects = true;
  /**
   * F2 measurement (development): the composite pass run this many times per frame, so that its cost stands out of the
   * vsync-quantized frame time. Whole passes: a tile-based GPU shades only the last of overlapping opaque draws.
   */
  compositeRepeat = 1;
  /** P16: current fluid fields, in tank-frame SI units, including restored/moved centres. */
  gravityFields: readonly GravityField[] = [];
  fieldWorld: Aabb | null = null;
  private jetPathKey = '';
  private volume: {
    dims: [number, number, number];
    min: V3;
    voxel: number;
    accumulator: GPUBuffer;
    /** The separable blur's passes, then the solver-resolution density of the finer surface (01-density.wgsl). */
    blur: [GPUBuffer, GPUBuffer, GPUBuffer, GPUBuffer];
    /** R8 (Yu & Turk): anisotropic density accumulator (1 i32/voxel), cleared and filled only when anisotropicSurface is on. */
    anisoAcc: GPUBuffer;
    texture: GPUTexture;
  } | null = null;
  look: WaterLook = 'aquarium';
  /** What the visitor changed in the look of the water, its foam and its drops. */
  style: WaterStyle = DEFAULT_WATER_STYLE;
  /** The experience drawn: sea water or not, for its foam. */
  sceneId = '';
  sun: V3 = LOOK.sun;
  selectedSlot = -1;
  /** Display-referred sRGB accent resolved from the UI tokens; the selected object gets a rim of it in the image. */
  selectionAccent: V3 = [0, 0, 0];
  /** Tone mapping operator of the final pass. */
  toneMapping: 'agx' | 'aces' = 'agx';
  /** G7 temporal antialiasing; off for captures and comparisons. */
  taa = true;
  /** R9: back-advect water pixels by local fluid velocity in TAA + medium/depth rejection. */
  fluidVelocityTaa = true;
  /** The history of what is seen through the water follows it, not the water (taa.wgsl); off for comparison. */
  bentTaa = true;
  /** R16: the history survives where a 3×3 neighbour matches its medium and depth (the jitter moves every contour by a
   * fraction of a pixel); false = rejected as soon as the pixel itself changes medium or depth (R9, until 16 December). */
  taaEdgeHistory = true;
  /** R8 bench switch: grid-accelerated Yu & Turk (2013) anisotropic surface reconstruction; false = isotropic baseline. */
  anisotropicSurface = false;
  /** R8 maximum principal-axis anisotropy ratio (e.g. 2.5:1). */
  anisotropicMaxRatio = 2.5;
  private wetGlassShown = false;
  /** R12: enclosed air pockets in moving water break up into bubbles (08-splashes.wgsl); on since 16 December, false = baseline. */
  airPockets = true;
  /** R13: slope a/w of the dynamic meniscus against the side panes (07-ripples.wgsl); 1 since 16 December (water on clean glass), 0 = off. */
  meniscus = 1;
  /** R13: beads left on the side panes after the water falls, which gather and run back (18-glass-drops.wgsl); on since 16 December, false = baseline. */
  wetGlass = true;
  /** A strip on the inclined face of the beach, after the four pane maps. */
  beach = false;
  /** The tops of upright boxes the waves wash over, seen from above (L'île). */
  tops = false;
  /** Camera seconds since surfacing. Negative when dry or submerged. */
  lensAge = -1;
  /** Toggle bloom post-processing live from the graphics menu. */
  bloom = true;
  /**
   * F1: traced scene size as a fraction of the display, in [MIN_RENDER_SCALE, 1]; TAA rebuilds the display image from
   * the jittered samples. Presentation only: the solver never sees it. Ignored (full size) without TAA and for captures.
   */
  renderScale = 1;
  private clearTemporal = false;
  /** What the last built water was drawn with, for the held views that follow it (`buildWater`). */
  private builtVolume: WaterRenderer['volume'] = null;
  private held: {
    bodies?: GPUBuffer;
    poses?: GPUBuffer;
    puddle?: GPUBuffer;
    glass?: GPUBuffer;
    glassShown?: GPUBuffer;
  } | null = null;
  /** Keeps what a held view needs with each built water; off, a held view is a whole one. */
  holdViews = false;
  private taaState: {
    history: [GPUTexture, GPUTexture];
    index: number;
    valid: boolean;
    prevViewProj: Mat4;
    prevEye: V3;
    uniform: GPUBuffer;
    /** The view of what is kept, made the first time it is asked for. */
    seen?: { readonly picture: GPUTexture; readonly uniform: GPUBuffer };
    width: number;
    height: number;
  } | null = null;
  /** P4: where the moving tank is in the room (offset, yaw about its vertical centre line); the scene is drawn in its frame. */
  tankMotion: { offsetMetres: V3; angleRadians: number } = { offsetMetres: [0, 0, 0], angleRadians: 0 };
  /** P6: a movable sun (linear colour × intensity) on top of the panorama; null keeps the panorama's light alone. */
  sunLight: V3 | null = null;
  /** Room day/night mood (window daylight, night dim, warm room lamp beside the tank). */
  roomMood: { nightAmount: number; roomLamp: number; windowGlow: number } = {
    nightAmount: 0,
    roomLamp: 0,
    windowGlow: 1,
  };
  /** Glass-free diorama view (water volume stands cleanly without aquarium panes or frame). */
  diorama = false;
  /** O3: level marks on the front and back panes (03-geometry.wgsl `levelMarkCoverage`); null hides them. */
  levelMarks: LevelMarksSpec | null = null;
  /**
   * O3: share of the free surface drawn at the solver's column heights, 0 to 1 (01-density.wgsl `levelled`). The runtime
   * follows the solver's calm with it, only where those heights describe the surface (Earth-like gravity).
   */
  calmLevel = 0;
  /** K1: glowing plankton; null leaves the water as it is. */
  glow: GlowSpec | null = null;
  /** The light in the water (15-light.wgsl); null: the flat colours and the caustics on the floor. Needs `compileLight`. */
  light: LightVolumeSpec | null = null;
  /** A lamp over the tank, drawn by the light volume only. */
  lamp: LightLamp | null = null;
  /** A beam or a fan of them in the water, drawn by the light volume only. */
  laser: LightLaser | null = null;
  private lightVolume: LightVolume | null = null;
  private lightCompilation: Promise<void> | null = null;
  private lightPipelines: LightPipelines | null = null;
  /** K2: where the water glows, and the lamp it makes for the room (liquid/apic/GlowField.ts); null: dark water. */
  glowField: { readonly view: GPUTextureView; readonly lamp: GPUBuffer } | null = null;
  /** Scientific field visualization overlay: 0 normal water, 1 pressure, 2 velocity, 3 forces, 4 vorticity, 5 phases. */
  vizMode: PhysicsVizMode = 'water';
  /** Share of the picture, from the left, that keeps the plain water beside that view. */
  vizSplit = 0;
  /** Where the cut of the solver's views is across the tank, 0 to 1. */
  vizSlice = 0.5;
  /** 17-inspect.wgsl, compiled the first time one of its views is asked for; the plain water shows until then. */
  private inspectPipelines: {
    readonly surface: GPURenderPipeline;
    readonly beads: GPURenderPipeline;
    readonly sparks: GPURenderPipeline;
  } | null = null;
  private inspectCompilation: Promise<void> | null = null;
  private inspectZ: GPUTexture | null = null;
  private inspecting(): number {
    return this.inspectPipelines ? INSPECT_MODES.indexOf(this.vizMode as InspectMode) + 1 : 0;
  }
  /** Null when the view asked for needs nothing more. */
  compileInspect(): Promise<void> | null {
    if (this.inspectPipelines || !INSPECT_MODES.includes(this.vizMode as InspectMode)) return null;
    return (this.inspectCompilation ??= this.compileInspectPasses());
  }
  private async compileInspectPasses(): Promise<void> {
    const module = this.device.createShaderModule({
      label: 'water views',
      code: waterShader(this.shape, this.rocky),
    });
    const points = (entryPoint: 'beadVs' | 'sparkVs') =>
      this.device.createRenderPipelineAsync({
        label: `water ${entryPoint}`,
        layout: 'auto',
        vertex: { module, entryPoint },
        fragment: { module, entryPoint: 'beadFs', targets: [{ format: HDR_FORMAT }] },
        primitive: { topology: 'triangle-list' },
        // The beads hide one another; what is only drawn shows through them.
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: entryPoint === 'beadVs',
          depthCompare: entryPoint === 'beadVs' ? 'less' : 'always',
        },
      });
    const [surface, beads, sparks] = await Promise.all([
      this.device.createRenderPipelineAsync({
        label: 'water views',
        layout: 'auto',
        vertex: { module, entryPoint: 'fullscreenVs' },
        fragment: {
          module,
          entryPoint: 'inspectFs',
          targets: [{ format: HDR_FORMAT }, { format: 'rg32float' }],
        },
        primitive: { topology: 'triangle-list' },
      }),
      points('beadVs'),
      points('sparkVs'),
    ]);
    this.inspectPipelines = { surface, beads, sparks };
  }
  private vizClockSeconds = 0;
  /** K2: byte offset in the frame uniform of the light entry the glow writes; null without one. */
  private glowLampOffset: number | null = null;
  /** Lot 1: the solver's gauge pressure in pascals (r) and liquid flag (g) on the solver grid, while View → Pressure is on. */
  pressure: {
    view: GPUTextureView;
    dims: readonly [number, number, number];
    originMetres: V3;
    dxMetres: number;
  } | null = null;
  /** Submersible coloured LEDs and neon tubes inside the tank (tank-local metres). */
  waterLights: readonly {
    kind: 'led' | 'neon';
    positionMetres: V3;
    axisMetres: V3;
    sizeMetres: number;
    /** Of a neon's tube. */
    radiusMetres: number;
    colorLinear: V3;
    intensity: number;
  }[] = [];
  /** P8 Colladon, P10 nozzles: lit jets (nozzle, initial velocity, radius, light intensity), MAX_JETS at most. */
  jets: readonly { nozzleMetres: V3; velocityMPerSecond: V3; radiusMetres: number; intensity: number }[] = [];
  /** R19: every active emitter (vertical pours included, light ignored), MAX_JETS at most: the detached particles along
   * their paths are drawn as one smooth stream, the others as lone drops. */
  streams: readonly LitJet[] = [];
  /** P10: the jet nozzles on the walls, MAX_JETS at most. */
  nozzles: readonly NozzleView[] = [];
  /** P10: the wave-maker piston (wet face offset from tank.min.x, plate thickness towards the wall), or none. */
  waveMaker: { positionMetres: number; thicknessMetres: number } | null = null;
  /** Optional live resized interior bounds (smaller than the scene's allocation tank) for the resizable glass box. */
  boxBounds: Aabb | null = null;
  /** P18: the scene's fixed boxes (tank frame): centre, half extents, orientation xyzw local → tank. */
  obstacles: readonly {
    centreMetres: V3;
    halfExtentMetres: V3;
    orientation: readonly [number, number, number, number];
    /** Drawn as a glass wall (the desk aquarium) instead of an opaque block. */
    glass?: boolean;
    /** K8: the sluice gate, drawn as painted metal. */
    gate?: boolean;
  }[] = [];
  /** The aquarium's panes, drawn thinner than the solver's walls; null where they are drawn as they are. */
  glassMap: GlassMap | null = null;
  /** The world's floor is the desk itself: water spilled on it is drawn over the table, not over tiles. */
  deskFloor = false;
  /** Visual material applied to non-glass fixed obstacles inside the tank. */
  obstacleMaterial: ObstacleMaterialId = 'sand';
  /** P7: the taps on the back rim, one over each stream that falls straight down. */
  taps: readonly TapShape[] = [];
  /** A4: null until `loadTap`, called by the scenes that place a tap; the others never fetch its model. */
  private tapParts: TapParts | null = null;
  /** The mesh of `taps` as last drawn (`key`), rebuilt when one moves. */
  private tapMesh: { readonly key: string; readonly vertices: GPUBuffer; readonly count: number } | null = null;
  private tapLoad: Promise<void> | null = null;
  private disposed = false;
  private tapTargets: {
    width: number;
    height: number;
    colour: GPUTexture;
    depth: GPUTexture;
    zBuffer: GPUTexture;
  } | null = null;
  /** P6: the solver's pigment and salt volume (ApicSim3d.dyeView) while it carries matter; null keeps plain water. */
  dye: {
    view: GPUTextureView;
    dims: readonly [number, number, number];
    originMetres: V3;
    dxMetres: number;
  } | null = null;
  /** P7: the solver's liquid fractions (oil, honey, salt) on the dye grid, while a scene carries them. */
  materials: {
    view: GPUTextureView;
    dims: readonly [number, number, number];
    originMetres: V3;
    dxMetres: number;
  } | null = null;
  /** The scene's rock (16-rock.wgsl): metres to it at the nodes of the solver's lattice (liquid/apic/rockField.ts). */
  private rock: {
    readonly texture: GPUTexture;
    readonly view: GPUTextureView;
    readonly originMetres: V3;
    readonly spacingMetres: number;
  } | null = null;
  setRock(
    field: { nodes: readonly [number, number, number]; metres: Float32Array; originMetres: V3; spacingMetres: number } | null,
  ): void {
    this.rock?.texture.destroy();
    this.rock = null;
    if (!field) return;
    const [nx, ny, nz] = field.nodes,
      texture = this.device.createTexture({
        label: 'water rock',
        dimension: '3d',
        size: [nx, ny, nz],
        format: 'r16float',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
    this.device.queue.writeTexture(
      { texture },
      Uint16Array.from(field.metres, toHalf),
      { bytesPerRow: nx * 2, rowsPerImage: ny },
      [nx, ny, nz],
    );
    this.rock = {
      texture,
      view: viewOf(texture),
      originMetres: field.originMetres,
      spacingMetres: field.spacingMetres,
    };
  }
  /** The slot the rock and the liquids share: a scene has one or the other. */
  private solidOrLiquids(): GPUTextureView {
    return this.rock?.view ?? this.materials?.view ?? viewOf(this.noDye);
  }
  private readonly noDye: GPUTexture;
  private readonly noLaser: GPUBuffer;
  private readonly noFoamBubbles: GPUTexture;
  private noFoamBubblesView: GPUTextureView | null = null;
  private readonly noFoamField: GPUTexture;
  private readonly noFoamDrift: GPUTexture;
  private foamBubbles: FoamBubbleAtlas | null = null;
  private foamFieldReset = false;
  /** Simulated time of the state drawn (runtime.ts). */
  simSeconds = 0;
  /** Bath foam lasts longer than the rewind reaches: its field at each second passed, put back with the water. */
  private foamKept: { readonly at: number; readonly textures: readonly [GPUTexture, GPUTexture] }[] = [];
  private foamField: {
    readonly key: string;
    readonly dims: readonly [number, number];
    readonly fields: readonly [GPUTexture, GPUTexture];
    readonly drifts: readonly [GPUTexture, GPUTexture];
    current: 0 | 1;
  } | null = null;
  private foamKind(): FoamKind {
    return this.style.foamKind ?? foamKindOf(this.sceneId, this.look);
  }
  private foamBubblesView(): GPUTextureView {
    if (this.foamStyle === 'bubbles') {
      this.foamBubbles ??= FoamBubbleAtlas.create(this.device);
      return this.foamBubbles.view;
    }
    return (this.noFoamBubblesView ??= this.noFoamBubbles.createView({ dimension: '2d-array' }));
  }
  private foamInField(): boolean {
    return this.foamStyle === 'bubbles' && this.shape !== 'sphere' && this.foamField !== null;
  }
  private foamFieldViews(active: boolean): [GPUTextureView, GPUTextureView] {
    if (active && this.foamField) {
      return [
        viewOf(this.foamField.fields[this.foamField.current]),
        viewOf(this.foamField.drifts[this.foamField.current]),
      ];
    }
    return [viewOf(this.noFoamField), viewOf(this.noFoamDrift)];
  }
  /** P7 audio events: bubbles popping at the surface, read back a frame or two later. */
  private readonly pops: GPUBuffer;
  private readonly popCount: GPUBuffer;
  private readonly popStaging: GPUBuffer;
  private popPending = false;
  private targets: {
    width: number;
    height: number;
    sceneWidth: number;
    sceneHeight: number;
    hdr: GPUTexture;
    levels: GPUTexture[];
    uniforms: GPUBuffer;
  } | null = null;

  private constructor(
    private readonly device: GPUDevice,
    private readonly pipelines: {
      splat: GPUComputePipeline;
      anisoSplat: GPUComputePipeline;
      blurX: GPUComputePipeline;
      blurY: GPUComputePipeline;
      blurZ: GPUComputePipeline;
      coarseX: GPUComputePipeline;
      coarseY: GPUComputePipeline;
      resolve: GPUComputePipeline;
      oil: GPUComputePipeline;
      emit: GPUComputePipeline;
      update: GPUComputePipeline;
      wetness: GPUComputePipeline;
      aimDrops: GPUComputePipeline;
      gatherDrops: GPUComputePipeline;
      droplets: GPURenderPipeline;
      dropletList: GPURenderPipeline;
      diffuse: GPURenderPipeline;
      foamSplat: GPURenderPipeline;
      foamShade: GPURenderPipeline;
      foamFieldStep: GPUComputePipeline;
      cloudSplat: GPURenderPipeline;
      cloudShade: GPURenderPipeline;
      selectJets: GPUComputePipeline;
      deskFlights: GPUComputePipeline;
      jetDepth: GPURenderPipeline;
      jetThickness: GPURenderPipeline;
      jetFilterX: GPURenderPipeline;
      jetFilterY: GPURenderPipeline;
      jetShade: GPURenderPipeline;
      prefilter: GPURenderPipeline;
      downsample: GPURenderPipeline;
      upsample: GPURenderPipeline;
      finish: GPURenderPipeline;
      finishCapture: GPURenderPipeline;
      tap: GPURenderPipeline;
      taa: GPURenderPipeline;
      rippleDrops: GPUComputePipeline;
      rippleLevels: GPUComputePipeline;
      rippleSources: GPUComputePipeline;
      rippleStep: GPUComputePipeline;
      rippleStore: GPUComputePipeline;
      rippleGradients: GPUComputePipeline;
      calmLevels: GPUComputePipeline;
      calmBlocks: GPUComputePipeline;
      caustics: GPURenderPipeline;
      tableSun: GPURenderPipeline;
      castTableSun: GPUComputePipeline;
    },
    private readonly environment: Environment,
    private readonly table: Table,
    private readonly shapes: BodyShapes,
    /** Bocal rond: the glass sphere inscribed in the (cubic) bounds; K4: the open round vessel inscribed in them. */
    readonly shape: TankShape,
    private readonly rocky: DrawnRock,
    readonly finalPicture: FinalPicture,
  ) {
    this.frame = device.createBuffer({
      label: 'water frame',
      size: FRAME_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.oilDraws = device.createBuffer({
      label: 'water oil draw selection',
      size: 32,
      usage:
        GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.oilDrawDefaults = device.createBuffer({
      label: 'water plain draw defaults',
      size: 32,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.oilDrawDefaults, 0, new Uint32Array([3, 1, 0, 0, 0, 1, 0, 0]));
    this.jetPaths = device.createBuffer({
      label: 'water jet paths',
      size: JET_PATH_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.streamPaths = device.createBuffer({
      label: 'water stream paths',
      size: JET_PATH_FLOATS * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.shownState = new ShownState(device);
    this.bindGroups = new BindGroups(device);
    this.emptyBodies = device.createBuffer({
      label: 'water no bodies',
      size: 8 * 80,
      usage: GPUBufferUsage.STORAGE,
    });
    this.emptyPoses = device.createBuffer({
      label: 'water no poses',
      size: 8 * 128,
      usage: GPUBufferUsage.STORAGE,
    });
    this.emptyDesk = device.createBuffer({
      label: 'water no desk water',
      size: 16,
      usage: GPUBufferUsage.STORAGE,
    });
    this.diffuse = device.createBuffer({
      label: 'water diffuse particles',
      size: DIFFUSE_CAPACITY * 32,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    }); // COPY_SRC: scripts/wave-bench.mjs
    const cover = (label: string, use: GPUBufferUsageFlags) =>
      device.createBuffer({
        label,
        size: FOAM_COVER_BYTES,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | use,
      });
    this.foamCounts = cover('water foam count', GPUBufferUsage.COPY_SRC);
    this.foamCounted = cover('water foam counted', 0);
    this.wetMap = device.createBuffer({
      label: 'water object wet maps',
      size: ((rocky ? WET_ROCK_END : WET_TOPS_FILM_END) + PANE_DROP_FLOATS) * 4, // objects, panes, beach, drops, then the rock or the sand
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.diffuseLive = device.createBuffer({
      label: 'water diffuse live foam',
      size: DIFFUSE_CAPACITY * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    this.diffuseLiveOther = device.createBuffer({
      label: 'water diffuse live spray, bubbles and mist',
      size: DIFFUSE_CAPACITY * 4,
      usage: GPUBufferUsage.STORAGE,
    });
    this.diffuseDraw = device.createBuffer({
      label: 'water diffuse indirect draw',
      size: 40, // two indirect draws: foam, then the rest
      usage:
        GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    device.queue.writeBuffer(this.diffuseDraw, 0, new Uint32Array([6, 0, 0, 0, 0, 6 * IMAGES, 0, 0, 0, 0]));
    this.diffuseCursor = device.createBuffer({
      label: 'water diffuse cursor',
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    // spriteCorner(3) = spriteCorner(0), spriteCorner(4) = spriteCorner(2). Keep both triangles and their order,
    // while letting the GPU reuse four vertex results per instance. Neither shader nor blending changes.
    this.spriteIndices = device.createBuffer({
      label: 'water sprite quad indices',
      size: 12 * DROP_PARTS,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    // One quad for every sprite; a lone drop draws DROP_PARTS of them, the droplets it has broken up into.
    const quad = [0, 1, 2, 0, 2, 5];
    device.queue.writeBuffer(
      this.spriteIndices,
      0,
      new Uint16Array(Array.from({ length: DROP_PARTS }, (_, part) => quad.map((i) => 6 * part + i)).flat()),
    );
    this.jetDraw = device.createBuffer({
      label: 'water jet draw',
      size: JET_DRAW_BYTES,
      usage:
        GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.jetDrawDefaults = device.createBuffer({
      label: 'water jet draw defaults',
      size: JET_DRAW_BYTES,
      usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(
      this.jetDrawDefaults,
      0,
      new Uint32Array([6, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 6 * DROP_PARTS, 0, 0, 0, 0, 0, 0, 0]),
    );
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'clamp-to-edge',
      addressModeW: 'clamp-to-edge',
    });
    this.clampSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    // The table is sampled with the pixel's footprint on its plane: trilinear, and anisotropic at grazing angles.
    this.tableSampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      maxAnisotropy: 16,
    });
    this.noLaser = LightVolume.laserBuffer(device);
    this.noDye = device.createTexture({
      label: 'water no dye',
      dimension: '3d',
      size: [1, 1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.noFoamBubbles = device.createTexture({
      label: 'water no foam bubbles',
      dimension: '2d',
      size: [1, 1, FOAM_ATLAS_LAYERS],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.noFoamField = device.createTexture({
      label: 'water no foam field',
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.noFoamDrift = device.createTexture({
      label: 'water no foam drift',
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.pops = device.createBuffer({
      label: 'water bubble pops',
      size: POP_CAPACITY * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.popCount = device.createBuffer({
      label: 'water bubble pop count',
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.popStaging = device.createBuffer({
      label: 'water bubble pops staging',
      size: 16 + POP_CAPACITY * 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.rippleDrops = device.createBuffer({
      label: 'ripple drops',
      size: 16 + RIPPLE.dropCapacity * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    });
    this.rippleBodies = device.createBuffer({
      label: 'ripple objects',
      size: 16 * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.landings = device.createBuffer({
      label: 'sun rays landed on the table',
      size: SUN_RAYS * SUN_RAYS * LANDING_BYTES,
      usage: GPUBufferUsage.STORAGE,
    });
    this.rippleUniform = device.createBuffer({
      label: 'ripple parameters',
      size: 7 * 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  static async create(
    device: GPUDevice,
    format: GPUTextureFormat,
    shape: TankShape = 'box',
    rock: DrawnRock = false,
    /** What the first picture uses (finalPicture.ts), and whether the scene holds several liquids. */
    opening = EVERYTHING,
    withOil = true,
  ): Promise<WaterRenderer> {
    const module = device.createShaderModule({ label: 'water', code: waterShader(shape, rock) });
    // Nothing below waits before every pipeline is requested, so that they compile beside the solver's (29 December: the
    // last thirty were asked for once the solver's two hundred were done, 1.4 s more at each opening). The sources are
    // checked on the way, and first of all: their message names the file and the line.
    const sourceChecks: Promise<void>[] = [];
    const checkSource = (source: GPUShaderModule, line: (m: GPUCompilationMessage) => string) =>
      sourceChecks.push(
        source.getCompilationInfo().then(({ messages }) => {
          const errors = messages.filter((message) => message.type === 'error');
          if (errors.length)
            throw new Error(errors.map((m) => `${line(m)}:${m.linePos} ${m.message}`).join('\n'));
        }),
      );
    const where = (m: GPUCompilationMessage) => {
      const at = waterShaderLocation(m.lineNum);
      return at ? `${at.file}:${at.line}` : String(m.lineNum);
    };
    checkSource(module, where);
    const finalPicture = new FinalPicture(device, shape, rock, HDR_FORMAT, module),
      firstPicture = finalPicture.ask(opening, withOil);
    const blend: GPUBlendState = {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
    const sprites = (entryPoint: 'dropletVs' | 'dropletListVs' | 'diffuseVs', target: GPUTextureFormat) =>
      device.createRenderPipelineAsync({
        label: `water ${entryPoint} ${target}`,
        layout: 'auto',
        vertex: { module, entryPoint },
        fragment: {
          module,
          entryPoint: entryPoint === 'diffuseVs' ? 'spriteFs' : 'dropletFs',
          targets: [{ format: target, blend }],
        },
        primitive: { topology: 'triangle-list' },
      });
    const compute = (entryPoint: string) =>
      device.createComputePipelineAsync({
        label: `water ${entryPoint}`,
        layout: 'auto',
        compute: { module, entryPoint },
      });
    const postModule = device.createShaderModule({ label: 'water post', code: postShader });
    checkSource(postModule, (m) => `post.wgsl:${m.lineNum}`);
    const additive: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    };
    const post = (entryPoint: string, target: GPUTextureFormat, blendState?: GPUBlendState) =>
      device.createRenderPipelineAsync({
        label: `water post ${entryPoint} ${target}`,
        layout: 'auto',
        vertex: { module: postModule, entryPoint: 'fullscreenVs' },
        fragment: { module: postModule, entryPoint, targets: [{ format: target, blend: blendState }] },
        primitive: { topology: 'triangle-list' },
      });
    const tapPipeline = device.createRenderPipelineAsync({
      label: 'water tap',
      layout: 'auto',
      vertex: {
        module,
        entryPoint: 'tapVs',
        buffers: [
          {
            arrayStride: TAP_VERTEX_FLOATS * 4,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x3' },
              { shaderLocation: 1, offset: 12, format: 'float32x3' },
              { shaderLocation: 2, offset: 24, format: 'float32x3' },
              { shaderLocation: 3, offset: 36, format: 'float32' },
              { shaderLocation: 4, offset: 40, format: 'float32' },
            ],
          },
        ],
      },
      fragment: { module, entryPoint: 'tapFs', targets: [{ format: HDR_FORMAT }, { format: 'r32float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    });
    const causticPipeline = device.createRenderPipelineAsync({
      label: 'water caustics',
      layout: 'auto',
      vertex: { module, entryPoint: 'causticVs' },
      fragment: { module, entryPoint: 'causticFs', targets: [{ format: CAUSTIC_FORMAT, blend: additive }] },
      primitive: { topology: 'triangle-list' },
    });
    const tableSunPipeline = device.createRenderPipelineAsync({
      label: 'water sun on the table',
      layout: 'auto',
      vertex: { module, entryPoint: 'tableSunVs' },
      fragment: { module, entryPoint: 'tableSunFs', targets: [{ format: CAUSTIC_FORMAT, blend: additive }] },
      primitive: { topology: 'triangle-list' },
    });
    // R4: the detached particles' nearest view depth (depth-tested) and summed thickness, in one pass; then the filter and the shading.
    const jetRaster = (entryPoint: 'jetDepthFs' | 'jetThicknessFs') =>
      device.createRenderPipelineAsync({
        label: `water ${entryPoint}`,
        layout: 'auto',
        vertex: { module, entryPoint: 'jetVs' },
        fragment: {
          module,
          entryPoint,
          targets: [
            { format: 'r32float', writeMask: entryPoint === 'jetDepthFs' ? GPUColorWrite.ALL : 0 },
            {
              format: 'r16float',
              blend: additive,
              writeMask: entryPoint === 'jetThicknessFs' ? GPUColorWrite.ALL : 0,
            },
          ],
        },
        primitive: { topology: 'triangle-list' },
        depthStencil: {
          format: 'depth32float',
          depthWriteEnabled: entryPoint === 'jetDepthFs',
          depthCompare: entryPoint === 'jetDepthFs' ? 'less' : 'always',
        },
      });
    const jetPass = (entryPoint: string, targets: GPUColorTargetState[]) =>
      device.createRenderPipelineAsync({
        label: `water ${entryPoint}`,
        layout: 'auto',
        vertex: { module, entryPoint: 'fullscreenVs' },
        fragment: { module, entryPoint, targets },
        primitive: { topology: 'triangle-list' },
      });
    const jetFilterTargets: GPUColorTargetState[] = [{ format: 'r32float' }, { format: 'r16float' }];
    const taaModule = device.createShaderModule({ label: 'water taa', code: taaShader });
    checkSource(taaModule, (m) => `taa.wgsl:${m.lineNum}`);
    const taaPipeline = device.createRenderPipelineAsync({
      label: 'water taa',
      layout: 'auto',
      vertex: { module: taaModule, entryPoint: 'fullscreenVs' },
      fragment: { module: taaModule, entryPoint: 'taaFs', targets: [{ format: HDR_FORMAT }] },
      primitive: { topology: 'triangle-list' },
    });
    // R5: the foam patches summed into one layer (additive), then laid over the scene.
    const foamSplatPipeline = device.createRenderPipelineAsync({
      label: 'water foam layer',
      layout: 'auto',
      vertex: { module, entryPoint: 'diffuseVs' },
      fragment: {
        module,
        entryPoint: 'foamSplatFs',
        targets: [
          { format: 'rgba16float', blend: additive },
          {
            format: 'r16float',
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'min' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'min' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-list' },
    });
    const foamShadePipeline = device.createRenderPipelineAsync({
      label: 'water foam shade',
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' },
      fragment: { module, entryPoint: 'foamShadeFs', targets: [{ format: HDR_FORMAT, blend }] },
      primitive: { topology: 'triangle-list' },
    });
    // R5: the fine bubbles' puffs summed into one cloud (additive), then laid over the scene.
    const cloudSplatPipeline = device.createRenderPipelineAsync({
      label: 'water bubble cloud',
      layout: 'auto',
      vertex: { module, entryPoint: 'bubbleCloudVs' },
      fragment: {
        module,
        entryPoint: 'bubbleCloudFs',
        targets: [{ format: 'rgba16float', blend: additive }],
      },
      primitive: { topology: 'triangle-list' },
    });
    const cloudShadePipeline = device.createRenderPipelineAsync({
      label: 'water bubble cloud shade',
      layout: 'auto',
      vertex: { module, entryPoint: 'fullscreenVs' },
      fragment: { module, entryPoint: 'cloudShadeFs', targets: [{ format: HDR_FORMAT, blend }] },
      primitive: { topology: 'triangle-list' },
    });
    const foamPipelines = Promise.all([
      foamSplatPipeline,
      foamShadePipeline,
      cloudSplatPipeline,
      cloudShadePipeline,
      compute('foamFieldStep'),
    ]);
    const jetPipelines = Promise.all([
      compute('selectJetParticles'),
      compute('listDeskFlights'),
      jetRaster('jetDepthFs'),
      jetRaster('jetThicknessFs'),
      jetPass('jetFilterXFs', jetFilterTargets),
      jetPass('jetFilterYFs', jetFilterTargets),
      jetPass('jetShadeFs', [{ format: HDR_FORMAT, blend }]),
    ]);
    const otherPipelines = Promise.all([
      compute('splat'),
      compute('anisoSplat'),
      compute('blurX'),
      compute('blurY'),
      compute('blurZ'),
      compute('coarseX'),
      compute('coarseY'),
      compute('resolve'),
      compute('buildOilColumns'),
      compute('emitDiffuse'),
      compute('updateDiffuse'),
      compute('updateWetness'),
      compute('aimDrops'),
      compute('gatherDrops'),
      sprites('dropletVs', HDR_FORMAT),
      sprites('dropletListVs', HDR_FORMAT),
      sprites('diffuseVs', HDR_FORMAT),
      post('prefilterFs', HDR_FORMAT),
      post('downsampleFs', HDR_FORMAT),
      post('upsampleFs', HDR_FORMAT, additive),
      post('finishFs', format),
      post('finishFs', 'rgba8unorm'),
      tapPipeline,
      taaPipeline,
      compute('splatRippleDrops'),
      compute('rippleBodyLevels'),
      compute('rippleSources'),
      compute('rippleStep'),
      compute('rippleBodyStore'),
      compute('rippleGradients'),
      compute('calmLevelColumns'),
      compute('calmMassBlocks'),
      causticPipeline,
      tableSunPipeline,
      compute('castTableSun'),
      loadEnvironment(device),
      loadTable(device),
      loadBodyShapes(device),
    ]);
    // The batches are awaited one after the other: a failure in a later one is not left unobserved meanwhile.
    for (const batch of [foamPipelines, jetPipelines, otherPipelines, firstPicture]) batch.catch(() => {});
    await Promise.all(sourceChecks);
    const [foamSplat, foamShade, cloudSplat, cloudShade, foamFieldStep] = await foamPipelines,
      [selectJets, deskFlights, jetDepth, jetThickness, jetFilterX, jetFilterY, jetShade] = await jetPipelines;
    const [
      splat,
      anisoSplat,
      blurX,
      blurY,
      blurZ,
      coarseX,
      coarseY,
      resolve,
      oil,
      emit,
      update,
      wetness,
      aimDrops,
      gatherDrops,
      droplets,
      dropletList,
      diffuse,
      prefilter,
      downsample,
      upsample,
      finish,
      finishCapture,
      tap,
      taa,
      rippleDrops,
      rippleLevels,
      rippleSources,
      rippleStep,
      rippleStore,
      rippleGradients,
      calmLevels,
      calmBlocks,
      caustics,
      tableSun,
      castTableSun,
      environment,
      table,
      shapes,
    ] = await otherPipelines;
    await firstPicture;
    return new WaterRenderer(
      device,
      {
        splat,
        anisoSplat,
        blurX,
        blurY,
        blurZ,
        coarseX,
        coarseY,
        resolve,
        oil,
        emit,
        update,
        wetness,
        aimDrops,
        gatherDrops,
        droplets,
        dropletList,
        diffuse,
        foamSplat,
        foamShade,
        foamFieldStep,
        cloudSplat,
        cloudShade,
        selectJets,
        deskFlights,
        jetDepth,
        jetThickness,
        jetFilterX,
        jetFilterY,
        jetShade,
        prefilter,
        downsample,
        upsample,
        finish,
        finishCapture,
        tap,
        taa,
        rippleDrops,
        rippleLevels,
        rippleSources,
        rippleStep,
        rippleStore,
        rippleGradients,
        calmLevels,
        calmBlocks,
        caustics,
        tableSun,
        castTableSun,
      },
      environment,
      table,
      shapes,
      shape,
      rock,
      finalPicture,
    );
  }

  /** Density volume over the tank interior plus a margin, one voxel per solver cell. */
  /**
   * The density voxel: the solver cell, or half of it with the fine surface while its accumulator (16 bytes a voxel)
   * stays within the device's storage binding limit and 256 MB (the satellite at 524 k would need 157 MB).
   */
  private volumeVoxel(tank: Aabb, dx: number): number {
    if (this.surfaceDetail === 1) return dx;
    const voxel = dx / this.surfaceDetail;
    const voxels = tank.min.reduce(
      (product, value, axis) => product * (Math.ceil((tank.max[axis] - value) / voxel) + 2 * MARGIN_VOXELS),
      1,
    );
    const budget = Math.min(this.device.limits.maxStorageBufferBindingSize, 256 * 1024 * 1024);
    return voxels * 16 <= budget ? voxel : dx;
  }

  private ensureVolume(tank: Aabb, dx: number) {
    const min = tank.min.map((value) => value - MARGIN_VOXELS * dx) as unknown as V3;
    const dims = tank.min.map(
      (value, axis) => Math.ceil((tank.max[axis] - value) / dx) + 2 * MARGIN_VOXELS,
    ) as [number, number, number];
    const current = this.volume;
    if (
      current &&
      current.voxel === dx &&
      current.dims.every((value, axis) => value === dims[axis]) &&
      current.min.every((value, axis) => value === min[axis])
    )
      return current;
    current?.accumulator.destroy();
    current?.anisoAcc.destroy();
    current?.blur.forEach((buffer) => buffer.destroy());
    current?.texture.destroy();
    const blur = (label: string, bytes = 16) =>
      this.device.createBuffer({
        label,
        size: dims[0] * dims[1] * dims[2] * bytes,
        usage: GPUBufferUsage.STORAGE,
      });
    this.volume = {
      dims,
      min,
      voxel: dx,
      accumulator: this.device.createBuffer({
        label: 'water density and momentum accumulator',
        size: dims[0] * dims[1] * dims[2] * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
      blur: [
        blur('water density blurred'),
        blur('water density half blurred'),
        blur('water coarse density half blurred', 4),
        blur('water coarse density', 4),
      ],
      anisoAcc: this.device.createBuffer({
        label: 'water anisotropic density accumulator',
        size: dims[0] * dims[1] * dims[2] * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
      texture: this.device.createTexture({
        label: 'water density volume',
        dimension: '3d',
        size: dims,
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      }),
    }; // COPY_SRC: scripts/surface-check.mjs
    return this.volume;
  }

  private writeFrame(
    width: number,
    height: number,
    particles: ParticleBufferView,
    camera: RenderCamera,
    tank: Aabb,
    glassMetres: number,
    bodySlots: number,
    volume: NonNullable<WaterRenderer['volume']>,
    gravity: V3,
    jitter: readonly [number, number] | null,
  ): Float32Array {
    const data = new Float32Array(FRAME_FLOATS),
      style = this.style,
      look = styledOptics(this.glow ?? WATER_LOOKS[this.look], style),
      // Suspended matter takes light out of a ray as well: a scattered ray is lost for the eye.
      haze = (this.lightVolume && this.light?.scatteringPerMetre) || [0, 0, 0],
      sun = Math.hypot(...this.sun);
    // The camera carries the inverse tank motion: view·M, M = tank frame → room.
    const toRoom = tankToRoom(tank, this.tankMotion),
      view = multiply(camera.view, toRoom),
      eye = transformPoint(invert(toRoom), camera.eye);
    const proj = new Float32Array(camera.proj),
      jets = this.jets,
      nozzles = this.nozzles,
      floor = FLOOR_STYLES[this.floorStyle];
    const fields = this.gravityFields
      .filter((f) => f.enabled && f.affectFluid && f.maxAccelerationMPerSecond2 > 0)
      .slice(0, 4);
    if (jitter) {
      proj[8] += (jitter[0] * 2) / width;
      proj[9] += (jitter[1] * 2) / height;
    } // sub-pixel offset of the projection centre
    data.set(view, 0);
    data.set(proj, 16);
    data.set(invert(view), 32);
    data.set(invert(proj), 48);
    const drawnTank = this.boxBounds ?? tank;
    const reach = this.glassMap,
      glassReach = reach ? [...reach.inner, ...reach.outer] : [];
    const rows: number[][] = [
      [...eye, this.environment.loaded ? 1 : 0],
      [width, height, 1 / width, 1 / height],
      [...particles.originMetres, particles.dxMetres],
      [...volume.min, volume.voxel],
      [...volume.dims, LOOK.iso],
      [...drawnTank.min, glassMetres],
      [...drawnTank.max, bodySlots],
      [...look.absorb.map((v, i) => v + haze[i]), particles.count],
      [...look.scatter],
      [
        DEFAULT_SCENE.glass.ior,
        DEFAULT_SCENE.glass.bevelMetres,
        DEFAULT_SCENE.frame.widthMetres,
        LOOK.exposure,
      ],
      [
        this.taps[0]?.footMetres[0] ?? 0,
        this.taps[0]?.footMetres[2] ?? 0,
        this.taps[0] ? tapScale(this.taps[0]) : 0,
        this.footMetres ?? glassMetres,
      ],
      [...tableHalfSize(tank, glassMetres), this.table.loaded ? 1 : 0, LOOK.contactShadow],
      [floor.tileSizeMetres, floor.groutFraction, floor.groutContrast, this.caustics ? LOOK.caustic : 0],
      [...floor.tileLinear, floor.groutLinear ?? -1],
      [this.sun[0] / sun, this.sun[1] / sun, this.sun[2] / sun, 0],
      [this.selectedSlot, ...this.selectionAccent],
      [...this.shapes.field],
      [this.stepSeconds, (this.simTick * 7919) % 1_000_003, DIFFUSE_CAPACITY, this.splashes ? 1 : 0],
      [...gravity, fields.length],
      [...this.tankMotion.offsetMetres, this.tankMotion.angleRadians],
      this.sunLight ? [...this.sunLight, 1] : [0, 0, 0, 0],
      (this.dye ?? this.materials)
        ? [...(this.dye ?? this.materials)!.originMetres, (this.dye ?? this.materials)!.dxMetres]
        : [0, 0, 0, 1],
      this.dye ? [...this.dye.dims, 1] : [1, 1, 1, 0],
      this.materials ? [...this.materials.dims, 1] : [1, 1, 1, 0],
      [
        this.glow ? 0 : Math.min(jets.length, MAX_JETS), // K1: a lamp in the nozzle would drown the glow
        Math.min(nozzles.length, MAX_JETS),
        this.spriteOcclusion ? 0 : 1,
        this.jetDebug,
      ],
      ...Array.from({ length: MAX_JETS }, (_, i) =>
        jets[i]
          ? [
              [...jets[i].nozzleMetres, jets[i].radiusMetres],
              [...jets[i].velocityMPerSecond, jets[i].intensity],
            ]
          : [
              [0, 0, 0, 0],
              [0, 0, 0, 0],
            ],
      ).flat(),
      ...Array.from({ length: MAX_JETS }, (_, i) =>
        nozzles[i]
          ? [
              [...nozzles[i].baseMetres, nozzles[i].radiusMetres ?? NOZZLE_GEOMETRY.radiusMetres],
              [...nozzles[i].direction, nozzles[i].lengthMetres ?? NOZZLE_GEOMETRY.lengthMetres],
              [...nozzles[i].wallNormal, nozzles[i].flange ?? 1],
            ]
          : [
              [0, 0, 0, 0],
              [1, 0, 0, 0],
              [1, 0, 0, 0],
            ],
      ).flat(),
      [
        NOZZLE_GEOMETRY.flangeRadiusMetres,
        NOZZLE_GEOMETRY.flangeMetres,
        this.foamLayer ? (this.foamStyle === 'bubbles' ? 2 : 1) : 0,
        this.bubbleCloud ? 1 : 0,
      ],
      this.waveMaker ? [this.waveMaker.positionMetres, this.waveMaker.thicknessMetres, 1, 0] : [0, 0, 0, 0],
      [...(this.fieldWorld ?? tank).min, 0],
      [...(this.fieldWorld ?? tank).max, 0],
      ...Array.from({ length: 4 }, (_, i) =>
        fields[i]
          ? [
              [...fields[i].centerMetres, fields[i].rangeMetres],
              [
                (fields[i].kind === 'attractor' ? -1 : 1) * fields[i].maxAccelerationMPerSecond2,
                fields[i].softeningMetres,
                fields[i].affectOutsideTank ? 1 : 0,
                0,
              ],
            ]
          : [
              [0, 0, 0, 0],
              [0, 1, 0, 0],
            ],
      ).flat(),
      [
        Math.min(this.obstacles.length, MAX_OBSTACLES),
        this.deskFloor ? 1 : 0,
        this.glassMap?.wallMetres ?? 0,
        this.glassMap?.shownMetres ?? 0,
      ],
      ...Array.from({ length: MAX_OBSTACLES }, (_, i) =>
        this.obstacles[i]
          ? [
              [
                ...this.obstacles[i].centreMetres,
                this.obstacles[i].glass
                  ? 1
                  : this.obstacles[i].gate
                    ? GATE_CODE
                    : OBSTACLE_MAT_CODE[this.obstacleMaterial],
              ],
              [...this.obstacles[i].halfExtentMetres, glassReach[i] ?? 0],
              [...this.obstacles[i].orientation],
            ]
          : [
              [0, 0, 0, 0],
              [0, 0, 0, 0],
              [0, 0, 0, 1],
            ],
      ).flat(),
      ...Array.from({ length: 2 * LOOK_SLOTS }, (_, i) =>
        Array.from(this.bodyLooks.subarray(4 * i, 4 * i + 4)),
      ).map((row) => (row.length === 4 ? row : [0, 0, 0, 0])),
    ];
    rows.forEach((row, i) => data.set(row, 64 + 4 * i));
    const tapAt = 64 + 4 * rows.length;
    data.set(
      [this.currentTapMesh() ? 1 : 0, this.behindSeconds, this.aheadSeconds, particles.strideBytes / 16],
      tapAt,
    );
    data.set(this.environment.sh, tapAt + 4);
    const waterLightCount = Math.min(this.waterLights.length, MAX_WATER_LIGHTS);
    const moodAt = tapAt + 40;
    // K2: the glowing water is one more lamp, if a place is left: its entry is copied over this one by the GPU (render).
    const glowLamp = this.glow && this.glowField && waterLightCount < MAX_WATER_LIGHTS;
    this.glowLampOffset = glowLamp ? (moodAt + 4 + waterLightCount * 12) * 4 : null;
    data.set(
      [
        this.roomMood.nightAmount,
        this.roomMood.roomLamp,
        waterLightCount + (glowLamp ? 1 : 0),
        this.roomMood.windowGlow,
      ],
      moodAt,
    );
    for (let i = 0; i < MAX_WATER_LIGHTS; i++) {
      const base = moodAt + 4 + i * 12;
      const item = this.waterLights[i];
      if (!item) {
        data.set([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], base);
        continue;
      }
      const axLen = Math.hypot(item.axisMetres[0], item.axisMetres[1], item.axisMetres[2]) || 1;
      data.set(
        [
          item.positionMetres[0],
          item.positionMetres[1],
          item.positionMetres[2],
          item.kind === 'neon' ? 2 + item.radiusMetres : 1,
          item.axisMetres[0] / axLen,
          item.axisMetres[1] / axLen,
          item.axisMetres[2] / axLen,
          item.sizeMetres,
          item.colorLinear[0],
          item.colorLinear[1],
          item.colorLinear[2],
          item.intensity,
        ],
        base,
      );
    }
    const vizIndex = vizIndexOf(this.vizMode);
    this.vizClockSeconds += Math.max(0, Math.min(this.elapsedSeconds, 0.05));
    const viewAt = moodAt + 4 + MAX_WATER_LIGHTS * 12;
    data.set([this.diorama ? 1 : 0, vizIndex, vizIndex > 0 ? 0.88 : 0, this.vizClockSeconds], viewAt);
    const divider = this.vizMode === 'water' ? 0 : Math.round(this.vizSplit * width);
    data.set([this.inspecting(), divider, this.vizSlice], viewAt + 80);
    data.set(
      [
        style.reflections,
        style.ripples,
        style.foam,
        style.foamOpacity,
        style.foamSize,
        style.foamGathering,
        style.bubbles,
        style.bubbleRise,
        style.spray,
        style.dropSize,
        FOAM_KINDS.indexOf(this.foamKind()),
      ],
      viewAt + 84,
    );
    const map = this.causticMapSize(tank),
      floorDims = rippleGrid(tank).dims,
      patch = (this.sunPatch = this.tablePatch(drawnTank, glassMetres));
    data.set(
      [
        ...(patch?.patch ?? [0, 0, 0, 0]),
        floorDims[0] / map[0],
        floorDims[1] / map[1],
        TABLE_TEXELS / map[0],
        TABLE_TEXELS / map[1],
        ...sunLattice(patch?.shadow ?? [0, 0, 0, 0], jitter ? TAA_JITTER[this.frameIndex % TAA_JITTER.length] : [0, 0]),
      ],
      viewAt + 96,
    );
    // Lot 1: solver pressure volume, cells per axis; w = 1 when bound (its origin and cell size are F.particle's).
    data.set(this.pressure ? [...this.pressure.dims, 1] : [1, 1, 1, 0], viewAt + 4);
    const marks = this.levelMarks,
      scales = marks?.scales.slice(0, MAX_LEVEL_SCALES) ?? [];
    data.set(marks ? [marks.stepMetres, marks.majorEvery, scales.length, 1] : [0.01, 5, 0, 0], viewAt + 8);
    scales.forEach((scale, i) =>
      data.set([scale.xMetres, scale.labelSide === 'left' ? -1 : 1], viewAt + 12 + 2 * i),
    );
    data.set(
      [
        this.calmLevel,
        FOAM_SECONDS[this.foamKind()] * style.foamLife,
        this.anisotropicSurface ? Math.max(1, this.anisotropicMaxRatio) : 0,
        (this.wetGlass ? 1 : 0) +
          (this.airPockets ? 2 : 0) +
          (this.beach ? 4 : 0) +
          (this.tops ? 8 : 0) +
          16 * Math.round(Math.max(0, this.meniscus) * 1000),
      ],
      viewAt + 20,
    );
    const desk = this.deskWater;
    if (desk) {
      const glass = desk.glass;
      data.set(
        [
          ...desk.originMetres,
          desk.cellMetres,
          ...desk.dims,
          desk.unitMetres,
          desk.flightSlots,
          glass ? glass.nv : 0,
        ],
        viewAt + 24,
      );
      if (glass)
        data.set(
          [
            glass.outerLo[0],
            glass.outerLo[2],
            glass.outerHi[0],
            glass.outerHi[2],
            glass.outerLo[1],
            glass.cellMetres,
            glass.nuZ,
            glass.nuX,
          ],
          viewAt + 68,
        );
    }
    if (this.rock) data.set([...this.rock.originMetres, this.rock.spacingMetres], viewAt + 76);
    const glow = this.glow;
    if (glow)
      data.set(
        [...glow.colorLinear, glow.radiancePerMetre, ...glow.speedMPerSecond, glow.dropGain, glow.foamMetres],
        viewAt + 32,
      );
    if (this.lightVolume && this.light) {
      data.set(this.lightVolume.frameRows(this.light, this.lamp), viewAt + 40);
      data.set(laserRows(this.laser), FRAME_FLOATS - 12);
    }
    if (fields.length && jets.length) {
      const key = JSON.stringify([jets, gravity, fields, this.fieldWorld ?? tank, tank]);
      if (key !== this.jetPathKey) {
        this.device.queue.writeBuffer(
          this.jetPaths,
          0,
          integrateJetPaths(jets, gravity, fields, this.fieldWorld ?? tank, tank),
        );
        this.jetPathKey = key;
      }
    }
    const streams = this.streams.slice(0, MAX_JETS),
      streamKey = JSON.stringify([streams, gravity, fields, this.fieldWorld ?? tank, tank]);
    if (streamKey !== this.streamPathKey) {
      const paths = integrateJetPaths(streams, gravity, fields, this.fieldWorld ?? tank, tank);
      streams.forEach((stream, j) => {
        paths[j * 8 + 3] = 1;
        paths[j * 8 + 7] = stream.radiusMetres;
      });
      this.device.queue.writeBuffer(this.streamPaths, 0, paths);
      this.streamPathKey = streamKey;
    }
    this.device.queue.writeBuffer(this.frame, 0, data);
    this.viewRowsAt = viewAt;
    return data;
  }
  private viewRowsAt = 0;
  /** Development comparison: false builds the water again for every picture, as before 30 December. */
  reuseWater = true;
  /** The frame uniform and the resources the drawn water was built from. */
  private builtFrom: { readonly frame: Float32Array; readonly from: readonly unknown[] } | null = null;
  /** Whether the water would be built the same: all but the camera, and what moves at each picture to be averaged. */
  private sameWater(frame: Float32Array, from: readonly unknown[]): boolean {
    const { builtFrom: built, viewRowsAt: rows } = this;
    if (!built || this.stepSeconds > 0 || this.elapsedSeconds > 0) return false;
    const ofPicture = (i: number) =>
      i < 67 || // view, projection, eye
      (i >= 68 && i < 72) || // viewport
      i === STEP_FLOAT || // no time passes in this picture
      i === rows + 3 || // clock of the views
      (i >= rows + 49 && i < rows + 53) || // light volume: photons' offset, share of the new light
      (i >= rows + 104 && i < rows + 108); // sunRays
    return (
      from.length === built.from.length &&
      from.every((value, i) => value === built.from[i]) &&
      frame.every((value, i) => value === built.frame[i] || ofPicture(i))
    );
  }

  private forgetHistory(): void {
    if (this.taaState) this.taaState.valid = false;
  }
  /** P8 rewind: forgets the TAA history, the spray in flight and the ripples; the next frame starts from the restored state alone. */
  resetTemporal(): void {
    this.forgetHistory();
    this.clearTemporal = true;
    this.rippleReset = true;
    this.foamFieldReset = true;
    this.pendingDrops = [];
  }

  /** R1: dents in the ripples (tank frame), applied at the next frame that advances simulated time. */
  addRippleDrops(drops: readonly RippleDrop[]): void {
    this.pendingDrops.push(
      ...drops.filter(
        (drop) =>
          [drop.xMetres, drop.zMetres, drop.radiusMetres, drop.depthMm].every(Number.isFinite) &&
          drop.radiusMetres > 0,
      ),
    );
    if (this.pendingDrops.length > 64) this.pendingDrops.splice(0, this.pendingDrops.length - 64);
  }

  /** R1 field for this tank: two ping-pong textures (zero at creation, and again after a reset) and the kick accumulator. */
  private ensureRipple(tank: Aabb): NonNullable<WaterRenderer['ripple']> {
    const grid = rippleGrid(tank),
      key = JSON.stringify(grid),
      current = this.ripple;
    if (current && current.key === key && !this.rippleReset) return current;
    current?.fields.forEach((texture) => texture.destroy());
    current?.kick.destroy();
    current?.slopes.destroy();
    const field = (label: string) =>
      this.device.createTexture({
        label,
        size: [...grid.dims],
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
      }); // COPY_SRC: read back by tests
    this.ripple = {
      grid,
      key,
      fields: [field('ripples A'), field('ripples B')],
      current: 0,
      slopes: field('ripple and level slopes'),
      kick: this.device.createBuffer({
        label: 'ripple kicks',
        size: grid.dims[0] * grid.dims[1] * 4,
        usage: GPUBufferUsage.STORAGE,
      }),
    };
    this.device.queue.writeBuffer(this.rippleBodies, 0, new Float32Array(64));
    this.rippleReset = false;
    return this.ripple;
  }

  /** The bubble raft's advected surface foam field and 2-phase Lagrangian drift ping-pong textures. */
  private ensureFoamField(tank: Aabb): NonNullable<WaterRenderer['foamField']> {
    const dims = foamFieldDims(tank),
      key = JSON.stringify([tank.min, tank.max, dims]),
      current = this.foamField;
    if (current && current.key === key && !this.foamFieldReset) return current;
    current?.fields.forEach((texture) => texture.destroy());
    current?.drifts.forEach((texture) => texture.destroy());
    const makeTex = (label: string) =>
      this.device.createTexture({
        label,
        size: [...dims],
        format: 'rgba16float',
        usage:
          GPUTextureUsage.STORAGE_BINDING |
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_SRC | // kept for the rewind, read back by scripts/foam-kinds-check.mjs
          GPUTextureUsage.COPY_DST,
      });
    this.foamField = {
      key,
      dims,
      fields: [makeTex('foam field A'), makeTex('foam field B')],
      drifts: [makeTex('foam drift A'), makeTex('foam drift B')],
      current: 0,
    };
    this.foamFieldReset = false;
    return this.foamField;
  }
  private dropFoamKept(from: number): void {
    for (const { textures } of this.foamKept.splice(from)) textures.forEach((texture) => texture.destroy());
  }
  /** After a rewind the mounds are those of the time gone back to, within a second. */
  private restoreFoam(encoder: GPUCommandEncoder, field: NonNullable<WaterRenderer['foamField']>): void {
    this.dropFoamKept(this.foamKept.filter(({ at }) => at <= this.simSeconds).length);
    const kept = this.foamKept.at(-1);
    if (!kept || kept.textures[0].width !== field.dims[0] || kept.textures[0].height !== field.dims[1]) return;
    const to = [field.fields[field.current], field.drifts[field.current]];
    kept.textures.forEach((texture, i) =>
      encoder.copyTextureToTexture({ texture }, { texture: to[i] }, [...field.dims]),
    );
  }
  private keepFoam(encoder: GPUCommandEncoder): void {
    const field = this.foamField,
      last = this.foamKept.at(-1);
    if (!field || this.foamKind() !== 'bath') return this.dropFoamKept(0);
    if (last && this.simSeconds < last.at + 1) return;
    const textures = ['kept foam field', 'kept foam drift'].map((label) =>
      this.device.createTexture({
        label,
        size: [...field.dims],
        format: 'rgba16float',
        usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
      }),
    ) as [GPUTexture, GPUTexture];
    [field.fields[field.current], field.drifts[field.current]].forEach((texture, i) =>
      encoder.copyTextureToTexture({ texture }, { texture: textures[i] }, [...field.dims]),
    );
    this.foamKept.push({ at: this.simSeconds, textures });
    if (this.foamKept.length > REWIND_SECONDS + 2)
      this.foamKept.shift()!.textures.forEach((texture) => texture.destroy());
  }

  /** The floor's caustics, a texel for each of the ripples', and under them the table's part of the map. */
  private causticMapSize(tank: Aabb): [number, number] {
    const [columns, rows] = rippleGrid(tank).dims;
    return [Math.max(columns, TABLE_TEXELS), rows + TABLE_TEXELS];
  }
  /** Development comparison: false draws the table's light as before 30 December, without the sun's shadow of the water. */
  tableSun = true;
  /** The part of the table the tank stands in the sun's way of (`shadow`), and with a little round it for the light bent
   * out of it (`patch`): corner and size (tank frame, m). */
  private tablePatch(tank: Aabb, glass: number): { readonly shadow: readonly number[]; readonly patch: readonly number[] } | null {
    if (!this.sunLight || !this.tableSun || this.deskFloor || this.diorama) return null;
    const { angleRadians, offsetMetres } = this.tankMotion,
      [c, s] = [Math.cos(angleRadians), Math.sin(angleRadians)],
      height = tank.max[1] - tank.min[1] + 3 * glass,
      [x, y, z] = this.sun,
      rise = height / Math.max(y, 1e-3),
      // The sun in the tank's frame; the shadow runs away from it.
      along = [-(c * x - s * z) * rise, -(s * x + c * z) * rise],
      half = tableHalfSize(tank, glass),
      bounds = (margin: number) => {
        const [[left, right], [back, front]] = [0, 2].map((axis, i) => {
          // A tank that turns or moves shows it more of the table than its two sides.
          const edge = angleRadians ? Math.hypot(...half) : half[i] + Math.abs(offsetMetres[axis]);
          return [
            Math.max(tank.min[axis] - glass + Math.min(along[i], 0) - margin, -edge - margin),
            Math.min(tank.max[axis] + glass + Math.max(along[i], 0) + margin, edge + margin),
          ];
        });
        return [left, back, right - left, front - back];
      };
    return { shadow: bounds(0), patch: bounds(TABLE_MARGIN) };
  }
  private sunPatch: { readonly shadow: readonly number[]; readonly patch: readonly number[] } | null = null;
  private readonly landings: GPUBuffer;
  private ensureCausticMap(dims: readonly [number, number]): GPUTexture {
    if (this.causticMap && this.causticMap.width === dims[0] && this.causticMap.height === dims[1])
      return this.causticMap;
    this.causticMap?.destroy();
    this.causticMap = this.device.createTexture({
      label: 'water caustics',
      size: [...dims],
      format: CAUSTIC_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    return this.causticMap;
  }

  private calmLevelBuffer: GPUBuffer | null = null;
  /** O3: the median water level per solver column, one float per entry of the column heights' rows. */
  private ensureCalmLevels(floats: number): GPUBuffer {
    if (!this.calmLevelBuffer || this.calmLevelBuffer.size < floats * 4) {
      this.calmLevelBuffer?.destroy();
      this.calmLevelBuffer = this.device.createBuffer({
        label: 'calm water levels',
        size: Math.max(16, floats * 4),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, // COPY_SRC: read by the O3 level benches
      });
    }
    return this.calmLevelBuffer;
  }
  private calmMassBuffer: GPUBuffer | null = null;
  private calmBlockBuffer: GPUBuffer | null = null;
  /** O3: per 4 x 4 columns, the area-weighted sums of the volume levels and the level set (01-density.wgsl). */
  private ensureCalmBlocks(dims: readonly [number, number]): GPUBuffer {
    const size = Math.max(16, Math.ceil(dims[0] / 4) * Math.ceil(dims[1] / 4) * 16);
    if (!this.calmBlockBuffer || this.calmBlockBuffer.size !== size) {
      this.calmBlockBuffer?.destroy();
      this.calmBlockBuffer = this.device.createBuffer({
        label: 'calm water level blocks',
        size,
        usage: GPUBufferUsage.STORAGE,
      });
    }
    return this.calmBlockBuffer;
  }
  /** O3: the solver's column levels at rest density and their weights (`SurfaceHeightView.massTexture`). */
  private copyMassLevels(
    encoder: GPUCommandEncoder,
    surface: SurfaceHeightView | null,
    levels: NonNullable<WaterRenderer['rippleSurface']>,
  ): GPUBuffer {
    const bytesPerRow = Math.ceil((levels.dims[0] * 8) / 256) * 256,
      size = bytesPerRow * levels.dims[1];
    if (!this.calmMassBuffer || this.calmMassBuffer.size !== size) {
      this.calmMassBuffer?.destroy();
      this.calmMassBuffer = this.device.createBuffer({
        label: 'calm water column mass levels',
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    }
    // Without the levels every column weighs nothing: the level set's median then stands alone.
    if (surface?.massTexture)
      encoder.copyTextureToBuffer(
        { texture: surface.massTexture },
        { buffer: this.calmMassBuffer, bytesPerRow },
        [...levels.dims],
      );
    else encoder.clearBuffer(this.calmMassBuffer);
    return this.calmMassBuffer;
  }
  /** R1: the solver's column heights copied to a buffer each frame (r32float textures are not filterable, nor bound here). */
  private copySurface(
    encoder: GPUCommandEncoder,
    surface: SurfaceHeightView | null,
  ): NonNullable<WaterRenderer['rippleSurface']> {
    const dims: readonly [number, number] = surface ? surface.dims : [1, 1],
      bytesPerRow = Math.ceil((dims[0] * 4) / 256) * 256;
    const current = this.rippleSurface;
    if (!current || current.dims[0] !== dims[0] || current.dims[1] !== dims[1]) {
      current?.buffer.destroy();
      this.rippleSurface = {
        dims,
        strideFloats: bytesPerRow / 4,
        buffer: this.device.createBuffer({
          label: 'ripple water levels',
          size: bytesPerRow * dims[1],
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        }),
      };
    }
    if (surface)
      encoder.copyTextureToBuffer(
        { texture: surface.texture },
        { buffer: this.rippleSurface!.buffer, bytesPerRow },
        [...dims],
      );
    // Also before the first picture between two states: it needs the one before.
    if (surface && this.behindShare !== null)
      this.shownState.levels(encoder, this.rippleSurface!.buffer, this.simTick);
    return this.rippleSurface!;
  }

  /**
   * The water of one picture, from the solver's particles: its density volume, ripples, splashes, foam, detached drops and
   * caustics. The view is drawn from these alone, so that a `held` one can follow the camera while the solver is at work
   * on its next quantum (liquid/smoothView.ts).
   */
  private buildWater(
    encoder: GPUCommandEncoder,
    group: BindGroups['get'],
    built: {
      readonly volume: NonNullable<WaterRenderer['volume']>;
      readonly ripple: NonNullable<WaterRenderer['ripple']>;
      readonly causticMap: GPUTexture;
      readonly jetParticles: GPUBuffer;
      readonly dropParticles: GPUBuffer | null;
      readonly tank: Aabb;
    },
    particles: ParticleBufferView,
    bodies: BodyBufferView | null,
    surface: SurfaceHeightView | null,
    gravity: V3,
  ): void {
    const { volume, ripple, jetParticles, dropParticles, tank } = built;
    this.builtVolume = volume;
    this.keepForHeld(encoder, bodies);
    encoder.clearBuffer(volume.accumulator);
    if (this.anisotropicSurface) encoder.clearBuffer(volume.anisoAcc);
    if (this.materials) encoder.copyBufferToBuffer(this.oilDrawDefaults, 0, this.oilDraws, 0, 32);
    const columnSize: [number, number] = [this.materials?.dims[0] ?? 1, this.materials?.dims[2] ?? 1];
    if (
      this.materials &&
      (!this.oilColumns ||
        this.oilColumns.width !== columnSize[0] ||
        this.oilColumns.height !== columnSize[1])
    ) {
      this.oilColumns?.destroy();
      this.oilColumns = this.device.createTexture({
        label: 'water oil columns',
        size: columnSize,
        format: 'rgba16float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });
    }
    if (this.clearTemporal) {
      encoder.clearBuffer(this.diffuse);
      encoder.clearBuffer(this.diffuseCursor);
      encoder.clearBuffer(this.diffuseDraw, 4, 4);
      encoder.clearBuffer(this.diffuseDraw, 24, 4);
      encoder.clearBuffer(this.wetMap);
      encoder.clearBuffer(this.foamCounts);
      this.clearTemporal = false;
      if (this.foamField) this.restoreFoam(encoder, this.ensureFoamField(tank));
    }
    // R1: ripples follow simulated time like the splashes; off where the column heights do not describe the surface.
    const levels = this.copySurface(encoder, surface),
      massLevels = this.calmLevel > 0 ? this.copyMassLevels(encoder, surface, levels) : null;
    const ripplesOn =
      this.ripples &&
      surface !== null &&
      heightSurfaceSupported(gravity) &&
      !this.gravityFields.some((f) => f.enabled && f.affectFluid && f.maxAccelerationMPerSecond2 > 0);
    const substeps = ripplesOn
      ? rippleSubsteps(this.elapsedSeconds, ripple.grid.texelMetres)
      : { count: 0, dtSeconds: 0 };
    this.device.queue.writeBuffer(
      this.rippleUniform,
      0,
      new Float32Array([
        ripple.grid.originMetres[0],
        ripple.grid.originMetres[1],
        ripple.grid.texelMetres,
        1 / ripple.grid.texelMetres,
        ...ripple.grid.dims,
        substeps.dtSeconds,
        ripplesOn ? 1 : 0,
        RIPPLE.speedMPerSecond ** 2,
        RIPPLE.damping,
        RIPPLE.dropCapacity,
        RIPPLE.bodyGain,
        surface?.originMetres[0] ?? 0,
        surface?.originMetres[2] ?? 0,
        surface?.dxMetres ?? 1,
        levels.strideFloats,
        ...levels.dims,
        RIPPLE.impactMmPerMPerSecond,
        RIPPLE.impactOnsetMPerSecond,
        RIPPLE.slopeGain,
        1 - Math.exp(-this.elapsedSeconds / RIPPLE.bodyFollowSeconds),
        RIPPLE.bodyOnsetMPerSecond * this.elapsedSeconds,
        RIPPLE.viscosityM2PerSecond,
        this.behindSeconds > 0 ? 60 * this.elapsedSeconds : 1,
        0,
        0,
        0,
      ]),
    );
    if (this.stepSeconds > 0) {
      // The frame's pointer drops; emitDiffuse appends the particles' after them.
      const drops = ripplesOn ? this.pendingDrops.splice(0) : [];
      const header = new ArrayBuffer(16 + drops.length * 16);
      new Uint32Array(header, 0, 1)[0] = drops.length;
      new Float32Array(header, 16).set(
        drops.flatMap((drop) => [drop.xMetres, drop.zMetres, drop.radiusMetres, drop.depthMm]),
      );
      this.device.queue.writeBuffer(this.rippleDrops, 0, header);
    }
    const rippleIn = (index: 0 | 1) => viewOf(ripple.fields[index]);
    if (this.screenJets) encoder.copyBufferToBuffer(this.jetDrawDefaults, 0, this.jetDraw, 0, JET_DRAW_BYTES);
    // Lot 2: updateDiffuse lists the live slots again; a paused frame keeps the last list, which is still right.
    if (this.stepSeconds > 0 && this.splashes) {
      encoder.clearBuffer(this.diffuseDraw, 4, 4);
      encoder.clearBuffer(this.diffuseDraw, 24, 4);
      encoder.copyBufferToBuffer(this.foamCounts, 0, this.foamCounted, 0, FOAM_COVER_BYTES);
      encoder.clearBuffer(this.foamCounts);
    }
    const compute = encoder.beginComputePass({
      label: 'water density volume',
      timestampWrites: this.timings?.('render.water density volume'),
    });
    compute.setPipeline(this.pipelines.splat);
    compute.setBindGroup(
      0,
      group(this.pipelines.splat, [
        [0, { buffer: this.frame }],
        [1, { buffer: particles.buffer }],
        [2, { buffer: volume.accumulator }],
      ]),
    );
    compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
    if (this.anisotropicSurface) {
      compute.setPipeline(this.pipelines.anisoSplat);
      compute.setBindGroup(
        0,
        group(this.pipelines.anisoSplat, [
          [0, { buffer: this.frame }],
          [1, { buffer: particles.buffer }],
          [2, { buffer: volume.accumulator }],
          [65, { buffer: volume.anisoAcc }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
    }
    // O3: the median level of calm water (01-density.wgsl), only while some of it is drawn flat.
    const calmLevels = this.ensureCalmLevels(levels.strideFloats * levels.dims[1]);
    if (massLevels) {
      const blocks = this.ensureCalmBlocks(levels.dims);
      compute.setPipeline(this.pipelines.calmBlocks);
      compute.setBindGroup(
        0,
        group(this.pipelines.calmBlocks, [
          [31, { buffer: levels.buffer }],
          [33, { buffer: this.rippleUniform }],
          [63, { buffer: massLevels }],
          [64, { buffer: blocks }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(levels.dims[0] / 32), Math.ceil(levels.dims[1] / 32));
      compute.setPipeline(this.pipelines.calmLevels);
      compute.setBindGroup(
        0,
        group(this.pipelines.calmLevels, [
          [31, { buffer: levels.buffer }],
          [33, { buffer: this.rippleUniform }],
          [58, { buffer: calmLevels }],
          [64, { buffer: blocks }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(levels.dims[0] / 8), Math.ceil(levels.dims[1] / 8));
    }
    const volumeGroups = volume.dims.map((value) => Math.ceil(value / 4)) as [number, number, number];
    compute.setPipeline(this.pipelines.blurX);
    compute.setBindGroup(
      0,
      group(this.pipelines.blurX, [
        [0, { buffer: this.frame }],
        [2, { buffer: volume.accumulator }],
        [60, { buffer: volume.blur[0] }],
        [65, { buffer: volume.anisoAcc }],
      ]),
    );
    compute.dispatchWorkgroups(...volumeGroups);
    compute.setPipeline(this.pipelines.blurY);
    compute.setBindGroup(
      0,
      group(this.pipelines.blurY, [
        [0, { buffer: this.frame }],
        [59, { buffer: volume.blur[0] }],
        [60, { buffer: volume.blur[1] }],
      ]),
    );
    compute.dispatchWorkgroups(...volumeGroups);
    compute.setPipeline(this.pipelines.blurZ);
    compute.setBindGroup(
      0,
      group(this.pipelines.blurZ, [
        [0, { buffer: this.frame }],
        [59, { buffer: volume.blur[1] }],
        [60, { buffer: volume.blur[0] }],
      ]),
    );
    compute.dispatchWorkgroups(...volumeGroups);
    if (this.surfaceDetail > 1) {
      compute.setPipeline(this.pipelines.coarseX);
      compute.setBindGroup(
        0,
        group(this.pipelines.coarseX, [
          [0, { buffer: this.frame }],
          [59, { buffer: volume.blur[0] }],
          [62, { buffer: volume.blur[2] }],
        ]),
      );
      compute.dispatchWorkgroups(...volumeGroups);
      compute.setPipeline(this.pipelines.coarseY);
      compute.setBindGroup(
        0,
        group(this.pipelines.coarseY, [
          [0, { buffer: this.frame }],
          [61, { buffer: volume.blur[2] }],
          [62, { buffer: volume.blur[3] }],
        ]),
      );
      compute.dispatchWorkgroups(...volumeGroups);
    }
    compute.setPipeline(this.pipelines.resolve);
    compute.setBindGroup(
      0,
      group(this.pipelines.resolve, [
        [0, { buffer: this.frame }],
        [2, { buffer: volume.accumulator }],
        [59, { buffer: volume.blur[0] }],
        [61, { buffer: volume.blur[3] }],
        [3, viewOf(volume.texture)],
        [8, { buffer: bodies?.buffer ?? this.emptyBodies }],
        [9, viewOf(this.shapes.distance)],
        [11, this.clampSampler],
        [16, { buffer: bodies?.poses ?? this.emptyPoses }],
        [22, this.solidOrLiquids()],
        [33, { buffer: this.rippleUniform }],
        [58, { buffer: calmLevels }],
      ]),
    );
    compute.dispatchWorkgroups(
      ...(volume.dims.map((value) => Math.ceil(value / 4)) as [number, number, number]),
    );
    if (this.screenJets) {
      compute.setPipeline(this.pipelines.selectJets);
      compute.setBindGroup(
        0,
        group(this.pipelines.selectJets, [
          [0, { buffer: this.frame }],
          [1, { buffer: particles.buffer }],
          [4, viewOf(volume.texture)],
          [11, this.clampSampler],
          [39, { buffer: jetParticles }],
          [40, { buffer: this.jetDraw }],
          [66, { buffer: dropParticles! }],
          [67, { buffer: this.streamPaths }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
      if (this.deskWater) {
        compute.setPipeline(this.pipelines.deskFlights);
        compute.setBindGroup(
          0,
          group(this.pipelines.deskFlights, [
            [0, { buffer: this.frame }],
            [39, { buffer: jetParticles }],
            [40, { buffer: this.jetDraw }],
            [66, { buffer: dropParticles! }],
            [70, { buffer: this.deskWater.flights }],
          ]),
        );
        compute.dispatchWorkgroups(Math.ceil(this.deskWater.flightSlots / 64));
      }
    }
    if (this.materials) {
      compute.setPipeline(this.pipelines.oil);
      compute.setBindGroup(
        0,
        group(this.pipelines.oil, [
          [0, { buffer: this.frame }],
          [22, this.materials.view],
          [23, viewOf(this.oilColumns!)],
          [26, { buffer: this.oilDraws }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(columnSize[0] / 8), Math.ceil(columnSize[1] / 8));
    }
    if (this.stepSeconds > 0) {
      compute.setPipeline(this.pipelines.emit);
      compute.setBindGroup(
        0,
        group(this.pipelines.emit, [
          [0, { buffer: this.frame }],
          [1, { buffer: particles.buffer }],
          [4, viewOf(volume.texture)],
          [8, { buffer: bodies?.buffer ?? this.emptyBodies }],
          [11, this.clampSampler],
          [12, { buffer: this.diffuse }],
          [13, { buffer: this.diffuseCursor }],
          [30, { buffer: this.rippleDrops }],
          [33, { buffer: this.rippleUniform }],
        ]),
      );
      compute.dispatchWorkgroups(Math.ceil(particles.count / 64));
      // Splashes off: the ring is neither moved nor listed (emitDiffuse above still feeds the ripples).
      if (this.splashes) {
        compute.setPipeline(this.pipelines.update);
        compute.setBindGroup(
          0,
          group(this.pipelines.update, [
            [0, { buffer: this.frame }],
            [4, viewOf(volume.texture)],
            [11, this.clampSampler],
            [12, { buffer: this.diffuse }],
            [18, { buffer: this.pops }],
            [51, { buffer: this.diffuseLive }],
            [56, { buffer: this.diffuseLiveOther }],
            [52, { buffer: this.diffuseDraw }],
            [19, { buffer: this.popCount }],
            [22, this.solidOrLiquids()],
            [79, { buffer: this.foamCounts }],
            [80, { buffer: this.foamCounted }],
          ]),
        );
        compute.dispatchWorkgroups(Math.ceil(DIFFUSE_CAPACITY / 64));
      }
      if (
        this.splashes &&
        this.foamLayer &&
        this.foamStyle === 'bubbles' &&
        this.shape !== 'sphere' &&
        surface !== null &&
        heightSurfaceSupported(gravity)
      ) {
        const ff = this.ensureFoamField(tank);
        const from = ff.current;
        const to: 0 | 1 = from === 0 ? 1 : 0;
        ff.current = to;
        compute.setPipeline(this.pipelines.foamFieldStep);
        compute.setBindGroup(
          0,
          group(this.pipelines.foamFieldStep, [
            [0, { buffer: this.frame }],
            [4, viewOf(volume.texture)],
            [11, this.clampSampler],
            [22, this.solidOrLiquids()],
            [31, { buffer: levels.buffer }],
            [33, { buffer: this.rippleUniform }],
            [80, { buffer: this.foamCounted }],
            [82, viewOf(ff.fields[from])],
            [83, viewOf(ff.fields[to])],
            [84, viewOf(ff.drifts[from])],
            [85, viewOf(ff.drifts[to])],
          ]),
        );
        compute.dispatchWorkgroups(Math.ceil(ff.dims[0] / 8), Math.ceil(ff.dims[1] / 8));
      }
      if (this.rock || this.beach || this.tops || (bodies && this.drawBodies) || this.wetGlass || this.wetGlassShown) {
        // Lot 3: the objects' wet maps, at simulated time like the splashes; R13: the panes' film after them.
        compute.setPipeline(this.pipelines.wetness);
        compute.setBindGroup(
          0,
          group(this.pipelines.wetness, [
            [0, { buffer: this.frame }],
            [4, viewOf(volume.texture)],
            [8, { buffer: bodies?.buffer ?? this.emptyBodies }],
            [9, viewOf(this.shapes.distance)],
            [11, this.clampSampler],
            [16, { buffer: bodies?.poses ?? this.emptyPoses }],
            [22, this.solidOrLiquids()],
            [54, { buffer: this.wetMap }],
            [82, this.foamFieldViews(this.foamInField())[0]],
          ]),
        );
        // Once the switch goes off, one more pass zeroes the panes' film.
        compute.dispatchWorkgroups(
          Math.ceil(
            (this.rock
              ? WET_ROCK_FILM_END
              : this.beach
              ? WET_SAND_END
              : this.tops
              ? WET_TOPS_END
              : this.wetGlass || this.wetGlassShown
                ? WET_PANE_END
                : WET_OBJECT_TEXELS) / 64,
          ),
        );
        if ((this.wetGlass || this.wetGlassShown) && this.stepSeconds > 0) {
          const drops = [Math.ceil(PANE_DROPS[0] / 8), Math.ceil((4 * PANE_DROPS[1]) / 8)] as const;
          compute.setPipeline(this.pipelines.aimDrops);
          compute.setBindGroup(
            0,
            group(this.pipelines.aimDrops, [
              [0, { buffer: this.frame }],
              [4, viewOf(volume.texture)],
              [11, this.clampSampler],
              [54, { buffer: this.wetMap }],
            ]),
          );
          compute.dispatchWorkgroups(...drops);
          compute.setPipeline(this.pipelines.gatherDrops);
          compute.setBindGroup(
            0,
            group(this.pipelines.gatherDrops, [
              [0, { buffer: this.frame }],
              [54, { buffer: this.wetMap }],
            ]),
          );
          compute.dispatchWorkgroups(...drops);
        }
        this.wetGlassShown = this.wetGlass;
      }
    }
    if (substeps.count > 0) {
      const objects = { buffer: bodies?.buffer ?? this.emptyBodies },
        groups = [Math.ceil(ripple.grid.dims[0] / 8), Math.ceil(ripple.grid.dims[1] / 8)] as const;
      const run = (
        pipeline: GPUComputePipeline,
        entries: [number, GPUBindingResource][],
        x: number,
        y = 1,
      ) => {
        compute.setPipeline(pipeline);
        compute.setBindGroup(0, group(pipeline, entries));
        compute.dispatchWorkgroups(x, y);
      };
      run(
        this.pipelines.rippleLevels,
        [
          [0, { buffer: this.frame }],
          [8, objects],
          [31, { buffer: levels.buffer }],
          [32, { buffer: this.rippleBodies }],
          [33, { buffer: this.rippleUniform }],
        ],
        1,
      );
      // Listed when the splashes move, once.
      if (this.stepSeconds > 0)
        run(
          this.pipelines.rippleDrops,
          [
            [29, { buffer: ripple.kick }],
            [30, { buffer: this.rippleDrops }],
            [33, { buffer: this.rippleUniform }],
          ],
          RIPPLE.dropCapacity,
        );
      const swap = () => {
        const from = ripple.current;
        ripple.current = from === 0 ? 1 : 0;
        return [rippleIn(from), viewOf(ripple.fields[ripple.current])] as const;
      };
      const [sourceIn, sourceOut] = swap();
      run(
        this.pipelines.rippleSources,
        [
          [0, { buffer: this.frame }],
          [8, objects],
          [9, viewOf(this.shapes.distance)],
          [11, this.clampSampler],
          [16, { buffer: bodies?.poses ?? this.emptyPoses }],
          [22, this.solidOrLiquids()],
          [27, sourceIn],
          [28, sourceOut],
          [29, { buffer: ripple.kick }],
          [31, { buffer: levels.buffer }],
          [32, { buffer: this.rippleBodies }],
          [33, { buffer: this.rippleUniform }],
        ],
        ...groups,
      );
      for (let step = 0; step < substeps.count; step++) {
        const [stepIn, stepOut] = swap();
        run(
          this.pipelines.rippleStep,
          [
            [27, stepIn],
            [28, stepOut],
            [33, { buffer: this.rippleUniform }],
          ],
          ...groups,
        );
      }
      run(
        this.pipelines.rippleStore,
        [
          [0, { buffer: this.frame }],
          [8, objects],
          [32, { buffer: this.rippleBodies }],
          [33, { buffer: this.rippleUniform }],
        ],
        1,
      );
      run(
        this.pipelines.rippleGradients,
        [
          [11, this.clampSampler],
          [27, rippleIn(ripple.current)],
          [33, { buffer: this.rippleUniform }],
          [37, viewOf(ripple.slopes)],
        ],
        ...groups,
      );
    }
    compute.end();
    if (this.stepSeconds > 0) this.keepFoam(encoder);
    this.castSun(encoder, group, built);
    this.buildLight(encoder, group, built, bodies);
    if (this.stepSeconds > 0 && !this.popPending && this.popStaging.mapState === 'unmapped') {
      encoder.copyBufferToBuffer(this.popCount, 0, this.popStaging, 0, 16);
      encoder.copyBufferToBuffer(this.pops, 0, this.popStaging, 16, POP_CAPACITY * 16);
      encoder.clearBuffer(this.popCount);
      this.popPending = true;
    }
  }

  /** The sun through the water: on the floor, and on the table around the tank. */
  private castSun(
    encoder: GPUCommandEncoder,
    group: BindGroups['get'],
    {
      volume,
      ripple,
      causticMap,
    }: {
      readonly volume: NonNullable<WaterRenderer['volume']>;
      readonly ripple: NonNullable<WaterRenderer['ripple']>;
      readonly causticMap: GPUTexture;
    },
  ): void {
    // R2: the floor's caustics from this frame's surface and ripples (a flat surface leaves r = 1 under the water).
    if (this.sunPatch) {
      const rays = encoder.beginComputePass({
        label: 'water sun rays to the table',
        timestampWrites: this.timings?.('render.sun rays to the table'),
      });
      rays.setPipeline(this.pipelines.castTableSun);
      rays.setBindGroup(
        0,
        group(this.pipelines.castTableSun, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [11, this.clampSampler],
          [22, this.solidOrLiquids()],
          [27, viewOf(ripple.fields[ripple.current])],
          [33, { buffer: this.rippleUniform }],
          [38, viewOf(ripple.slopes)],
          [86, { buffer: this.landings }],
        ]),
      );
      rays.dispatchWorkgroups(SUN_RAYS / 8, SUN_RAYS / 8);
      rays.end();
    }
    const causticPass = encoder.beginRenderPass({
      label: 'water caustics',
      timestampWrites: this.timings?.('render.water caustics'),
      colorAttachments: [
        { view: viewOf(causticMap), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      ],
    });
    if (this.caustics && LOOK.caustic > 0) {
      causticPass.setViewport(0, 0, ...ripple.grid.dims, 0, 1);
      causticPass.setPipeline(this.pipelines.caustics);
      causticPass.setBindGroup(
        0,
        group(this.pipelines.caustics, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [11, this.clampSampler],
          [27, viewOf(ripple.fields[ripple.current])],
          [33, { buffer: this.rippleUniform }],
          [38, viewOf(ripple.slopes)],
        ]),
      );
      const [columns, rows] = ripple.grid.dims.map((n) => Math.ceil(n / CAUSTIC_STRIDE));
      causticPass.draw(6 * (columns - 1) * (rows - 1));
    }
    if (this.sunPatch) {
      causticPass.setViewport(0, ripple.grid.dims[1], TABLE_TEXELS, TABLE_TEXELS, 0, 1);
      causticPass.setPipeline(this.pipelines.tableSun);
      causticPass.setBindGroup(
        0,
        group(this.pipelines.tableSun, [
          [0, { buffer: this.frame }],
          [87, { buffer: this.landings }],
        ]),
      );
      causticPass.draw(6 * (SUN_RAYS - 1) ** 2);
    }
    causticPass.end();
  }

  /** Compiles the light volume's passes, once; `light` is ignored until then, in the round bowl and on the desk. */
  compileLight(): Promise<void> {
    return (this.lightCompilation ??= this.compileLightPasses());
  }
  private async compileLightPasses(): Promise<void> {
    const module = this.device.createShaderModule({ label: 'water light', code: waterShader(this.shape, this.rocky) });
    const compile = (entryPoint: string) =>
      this.device.createComputePipelineAsync({
        label: `water ${entryPoint}`,
        layout: 'auto',
        compute: { module, entryPoint },
      });
    const [castLaser, castLight, castEmitters, resolveSun, resolveFloor, bornLight, halveLight, gatherLight] = await Promise.all(
      ['castLaser', 'castLight', 'castEmitters', 'resolveSun', 'resolveFloor', 'bornLight', 'halveLight', 'gatherLight'].map(compile),
    );
    this.lightPipelines = { castLaser, castLight, castEmitters, resolveSun, resolveFloor, bornLight, halveLight, gatherLight };
  }
  /** The light volume of this tank, made or thrown away before the frame uniform is written. */
  private ensureLight(tank: Aabb): void {
    const wanted = this.light && this.lightPipelines && this.shape !== 'sphere' && !this.deskFloor;
    const box = this.boxBounds ?? tank;
    const dims = wanted
      ? LightVolume.dimsFor(box.max.map((v, i) => v - box.min[i]) as unknown as V3, this.light!.cells)
      : null;
    if (dims && this.lightVolume && dims.every((d, i) => d === this.lightVolume!.dims[i])) return;
    this.lightVolume?.dispose();
    this.lightVolume = dims ? new LightVolume(this.device, dims) : null;
  }
  private buildLight(
    encoder: GPUCommandEncoder,
    group: BindGroups['get'],
    built: {
      readonly volume: NonNullable<WaterRenderer['volume']>;
      readonly ripple: NonNullable<WaterRenderer['ripple']>;
    },
    bodies: BodyBufferView | null,
  ): void {
    const volume = this.lightVolume,
      pipelines = this.lightPipelines,
      { ripple } = built;
    if (!volume || !pipelines || !this.light) return;
    volume.timings = this.timings;
    const frame: [number, GPUBindingResource] = [0, { buffer: this.frame }],
      water: [number, GPUBindingResource] = [4, viewOf(built.volume.texture)],
      clamped: [number, GPUBindingResource] = [11, this.clampSampler];
    const objects: [number, GPUBindingResource][] = [
      [8, { buffer: bodies?.buffer ?? this.emptyBodies }],
      [9, viewOf(this.shapes.distance)],
      [16, { buffer: bodies?.poses ?? this.emptyPoses }],
    ];
    const throughWater: [number, GPUBindingResource][] = [
      frame,
      water,
      clamped,
      ...objects,
      [17, this.dye?.view ?? viewOf(this.noDye)],
      [22, this.solidOrLiquids()],
      [27, viewOf(ripple.fields[ripple.current])],
      [33, { buffer: this.rippleUniform }],
      [38, viewOf(ripple.slopes)],
    ];
    const shared: Record<keyof LightPipelines, [number, GPUBindingResource][]> = {
      castLaser: throughWater,
      castLight: throughWater,
      castEmitters: [
        frame,
        water,
        clamped,
        ...objects,
        [17, this.dye?.view ?? viewOf(this.noDye)],
        [22, this.solidOrLiquids()],
      ],
      resolveSun: [frame],
      resolveFloor: [frame],
      bornLight: [
        frame,
        water,
        clamped,
        ...objects,
        [22, this.solidOrLiquids()],
        [70, (this.glow && this.glowField?.view) || viewOf(this.noDye)],
      ],
      halveLight: [],
      gatherLight: [frame, water, clamped],
    };
    const sources = {
      sun: this.sunLight !== null,
      lamp: this.lamp !== null,
      emitters: this.waterLights.length > 0,
      laser: this.laser !== null,
    };
    volume.encode(encoder, pipelines, this.light, sources, (entry, own) =>
      group(pipelines[entry], [...shared[entry], ...own]),
    );
  }

  /** What the solver moves on by itself during a held view: the objects, and the puddle on the desk. */
  private keepForHeld(encoder: GPUCommandEncoder, bodies: BodyBufferView | null): void {
    if (!this.holdViews) {
      this.releaseHeld();
      return;
    }
    const sources = {
      bodies: bodies?.buffer,
      poses: bodies?.poses,
      puddle: this.deskWater?.volume,
      glass: this.deskWater?.glass?.volume,
      glassShown: this.deskWater?.glass?.shown,
    };
    const held = (this.held ??= {});
    for (const name of ['bodies', 'poses', 'puddle', 'glass', 'glassShown'] as const) {
      const source = sources[name];
      if (held[name]?.size !== source?.size) {
        held[name]?.destroy();
        held[name] =
          source &&
          this.device.createBuffer({
            label: `held ${name}`,
            size: source.size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          });
      }
      if (source) encoder.copyBufferToBuffer(source, 0, held[name]!, 0, source.size);
    }
  }
  private releaseHeld(): void {
    for (const buffer of Object.values(this.held ?? {})) buffer?.destroy();
    this.held = null;
  }

  /** What the next picture meets, as writeFrame tells the shader (finalPicture.ts). */
  uses(): number {
    return usesMask({
      bodies: this.drawBodies && this.objects,
      boxes: this.obstacles.length || this.waveMaker,
      lights: this.waterLights.length || this.light || this.glow,
      jets: this.jets.length || this.nozzles.length,
      views: vizIndexOf(this.vizMode),
      liquids: this.dye || this.materials,
      open: this.diorama || this.deskFloor,
      laser: this.laser && this.light,
    });
  }
  /** Null when the next picture can be drawn; else what it waits for. */
  pictureMissing(): Promise<void> | null {
    const uses = this.uses(),
      oil = this.materials !== null;
    if (this.finalPicture.covers(uses, oil)) return null;
    const missing = this.finalPicture.ask(uses, oil);
    // Behind the first laser, everything with it. A failure is told when a picture needs that program: it is asked again.
    if (uses & USES.laser) missing.then(() => this.finalPicture.ask(EVERYTHING, oil)).catch(() => {});
    return missing;
  }
  /** Before the laser is lit, what it will need: its box is in the light menu, open a few seconds before it is ticked. */
  async compileLaser(): Promise<void> {
    await this.compileLight();
    await this.finalPicture.ask(this.uses() | USES.lights | USES.laser, this.materials !== null);
  }
  /** Behind the first images: the same picture with objects, the first thing a visitor adds, then everything. */
  async compileRest(): Promise<void> {
    const oil = this.materials !== null;
    // One after the other: side by side they would share the processor, and objects would come later.
    for (const uses of [this.uses() | USES.bodies, this.laser ? EVERYTHING : ORDINARY]) await this.finalPicture.ask(uses, oil);
  }

  /**
   * `surface` (the solver's column heights) places the R1 ripples; without it, or off Earth-like gravity, they stay off.
   * `held` draws the last built water again, from this camera, while the solver works on the next; `still` says that
   * nothing was done to the water since: it is built again only if the picture asks for another (`sameWater`). */
  render(
    encoder: GPUCommandEncoder,
    target: GPUTextureView,
    width: number,
    height: number,
    particles: ParticleBufferView,
    camera: RenderCamera,
    tank: Aabb,
    glassMetres: number = DEFAULT_SCENE.glass.thicknessMetres,
    bodies: BodyBufferView | null = null,
    surface: SurfaceHeightView | null = null,
    gravity: V3 = [0, -9.81, 0],
    targetFormat: 'canvas' | 'rgba8unorm' = 'canvas',
    water: 'moving' | 'still' | 'held' = 'moving',
  ): void {
    const drawn = this.shape === 'cylinder' ? aroundVessel(tank, glassMetres, particles.dxMetres) : tank;
    const volume = this.ensureVolume(drawn, this.volumeVoxel(drawn, particles.dxMetres));
    this.frameIndex++;
    const useTaa = this.taa && targetFormat !== 'rgba8unorm',
      taa = useTaa ? this.ensureTaa(width, height) : null;
    // A picture shown without it: the history is of an earlier one.
    if (!this.taa && targetFormat === 'canvas') this.forgetHistory();
    // F1: the scene is traced at the render scale and the TAA pass rebuilds the display size; full size without TAA.
    const [sceneWidth, sceneHeight] = taa ? sceneSize(width, height, this.renderScale) : [width, height];
    const upsampling = sceneWidth !== width || sceneHeight !== height,
      jitter = taa ? taaJitter(taa.index, upsampling) : null;
    this.ensureLight(tank);
    const frame = this.writeFrame(
      sceneWidth,
      sceneHeight,
      particles,
      camera,
      tank,
      glassMetres,
      this.drawBodies ? (bodies?.slots ?? 0) : 0,
      volume,
      gravity,
      jitter,
    );
    if (this.glowLampOffset !== null && this.glowField)
      encoder.copyBufferToBuffer(this.glowField.lamp, 0, this.frame, this.glowLampOffset, 48);
    if (this.behindShare !== null) this.shownState.instant(this.behindSeconds, this.behindShare);
    if (this.behindSeconds > 0) bodies = this.shownState.objects(encoder, bodies);
    const glowView = (this.glow && this.glowField?.view) || viewOf(this.noDye);
    const depth = this.ensureDepth(sceneWidth, sceneHeight);
    const group = this.bindGroups.get;
    // A held view needs the water of an earlier picture, in the volume it was built in.
    const kept = water === 'held' && this.builtVolume === volume && !this.clearTemporal ? this.held : null,
      // Water poured since has made room for itself in the solver only: the lists drawn are the built ones.
      listed = kept ? 0 : particles.count;
    const ripple = this.ensureRipple(tank),
      rippleIn = (index: 0 | 1) => viewOf(ripple.fields[index]),
      jetParticles = this.ensureJetParticles(listed),
      dropParticles = this.screenJets ? this.ensureDropParticles(listed) : null,
      causticMap = this.ensureCausticMap(this.causticMapSize(tank));
    const built = { volume, ripple, causticMap, jetParticles, dropParticles, tank };
    if (!kept) {
      const from = [
        ...Object.values(built),
        particles.buffer,
        bodies?.buffer,
        bodies?.poses,
        surface?.texture,
        surface?.massTexture,
        this.dye?.view,
        this.materials?.view,
        this.rock?.view,
        this.deskWater?.flights,
        this.shapes.distance,
        this.shownState.ready,
        this.ripples,
        this.screenJets,
      ];
      if (water === 'still' && this.reuseWater && !this.clearTemporal && this.sameWater(frame, from)) {
        // The rays to the table fall elsewhere in their cells at each picture, and the light in the water settles.
        if (this.sunPatch && jitter) this.castSun(encoder, group, built);
        this.buildLight(encoder, group, built, bodies);
      } else {
        this.buildWater(encoder, group, built, particles, bodies, surface, gravity);
        this.builtFrom = { frame, from };
      }
    }
    const lightView = this.lightVolume?.view() ?? viewOf(this.noDye),
      laserPaths = this.lightVolume?.laserPaths ?? this.noLaser;
    const bodyBuffer = kept?.bodies ?? bodies?.buffer ?? this.emptyBodies,
      poseBuffer = kept?.poses ?? bodies?.poses ?? this.emptyPoses,
      puddle = kept?.puddle ?? this.deskWater?.volume ?? this.emptyDesk,
      glassVol = kept?.glass ?? this.deskWater?.glass?.volume ?? this.emptyDesk,
      glassShown = kept?.glassShown ?? this.deskWater?.glass?.shown ?? this.emptyDesk;
    const targets = this.ensureTargets(width, height, sceneWidth, sceneHeight),
      hdr = viewOf(targets.hdr);
    const tapTargets = this.ensureTapTargets(sceneWidth, sceneHeight),
      tapMesh = this.currentTapMesh();
    if (tapMesh) {
      const tapPass = encoder.beginRenderPass({
        label: 'water tap',
        timestampWrites: this.timings?.('render.water tap'),
        colorAttachments: [
          {
            view: viewOf(tapTargets.colour),
            clearValue: [0, 0, 0, 0],
            loadOp: 'clear',
            storeOp: 'store',
          },
          {
            view: viewOf(tapTargets.depth),
            clearValue: [1e6, 0, 0, 0],
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: viewOf(tapTargets.zBuffer),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      tapPass.setPipeline(this.pipelines.tap);
      tapPass.setBindGroup(
        0,
        group(this.pipelines.tap, [
          [0, { buffer: this.frame }],
          [5, this.sampler],
          [6, viewOf(this.environment.texture)],
        ]),
      );
      tapPass.setVertexBuffer(0, tapMesh.vertices);
      tapPass.draw(tapMesh.count);
      tapPass.end();
    }
    const plainWidth = this.inspecting() ? Math.round(this.vizSplit * sceneWidth) : sceneWidth;
    for (let repeat = 0; repeat < this.compositeRepeat; repeat++) {
      const pass = encoder.beginRenderPass({
        label: 'water composite',
        timestampWrites: this.timings?.('render.water composite'),
        colorAttachments: [
          { view: hdr, clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' },
          { view: viewOf(depth), clearValue: [1e6, 1e6, 0, 0], loadOp: 'clear', storeOp: 'store' },
        ],
      });
      // Keep the oil-free shader's call graph intact, including honey/salt scenes with no oil. The GPU selects
      // exactly one draw after scanning the current material columns; there is no CPU readback or two-tracer branch.
      const composite = (pipeline: GPURenderPipeline, oil: boolean) => {
        pass.setPipeline(pipeline);
        pass.setBindGroup(
          0,
          group(pipeline, [
            [0, { buffer: this.frame }],
            [4, viewOf(volume.texture)],
            [5, this.sampler],
            [6, viewOf(this.environment.texture)],
            [7, viewOf(this.table.albedo)],
            [35, viewOf(this.table.surface)],
            [36, this.tableSampler],
            [8, { buffer: bodyBuffer }],
            [9, viewOf(this.shapes.distance)],
            [10, viewOf(this.shapes.material)],
            [11, this.clampSampler],
            [16, { buffer: poseBuffer }],
            [17, this.dye?.view ?? viewOf(this.noDye)],
            [55, { buffer: this.wetMap }],
            [20, viewOf(tapTargets.colour)],
            [21, viewOf(tapTargets.depth)],
            [22, this.solidOrLiquids()],
            [25, { buffer: this.jetPaths }],
            [27, rippleIn(ripple.current)],
            [33, { buffer: this.rippleUniform }],
            [34, viewOf(causticMap)],
            [38, viewOf(ripple.slopes)],
            [68, { buffer: puddle }],
            [69, { buffer: this.deskWater?.blocked ?? this.emptyDesk }],
            [70, glowView],
            [71, lightView],
            [88, { buffer: laserPaths }],
            [77, { buffer: glassVol }],
            [78, { buffer: glassShown }],
            // The oil shader draws no pressure view: its automatic layout has no binding 57 (scenes with several
            // liquids stopped at their first frame from 10 to 12 December), and the plain one has no oil columns.
            ...((oil
              ? [[24, viewOf(this.oilColumns!)]]
              : [[57, this.pressure?.view ?? viewOf(this.noDye)]]) as [number, GPUBindingResource][]),
          ]),
        );
        if (this.materials) pass.drawIndirect(this.oilDraws, oil ? 16 : 0);
        else pass.draw(3);
      };
      // The views of the simulation: right of the divider only, and nothing of the usual picture is traced under them.
      const views = this.inspecting() ? this.inspectPipelines : null;
      if (views) pass.setScissorRect(0, 0, plainWidth, sceneHeight);
      if (plainWidth > 0) {
        const uses = this.uses();
        composite(this.finalPicture.program(uses, false), false);
        if (this.materials) composite(this.finalPicture.program(uses, true), true);
      }
      if (views && plainWidth < sceneWidth) {
        pass.setScissorRect(plainWidth, 0, sceneWidth - plainWidth, sceneHeight);
        pass.setPipeline(views.surface);
        pass.setBindGroup(
          0,
          group(views.surface, [
            [0, { buffer: this.frame }],
            [4, viewOf(volume.texture)],
            [8, { buffer: bodyBuffer }],
            [9, viewOf(this.shapes.distance)],
            [11, this.clampSampler],
            [16, { buffer: poseBuffer }],
            [21, viewOf(tapTargets.depth)],
            [22, this.solidOrLiquids()],
            [55, { buffer: this.wetMap }],
            [57, this.pressure?.view ?? viewOf(this.noDye)],
          ]),
        );
        pass.draw(3);
      }
      pass.end();
    }
    const jetTargets = this.ensureJetTargets(sceneWidth, sceneHeight);
    const jetTiles = this.screenJets
      ? this.encodeJets(encoder, group, jetTargets, jetParticles, depth, targets.hdr)
      : null;
    // The spray's drops show the scene through them: copied with the jets (encodeJets), or here without them.
    if (!jetTiles)
      encoder.copyTextureToTexture({ texture: targets.hdr }, { texture: jetTargets.behind }, [
        sceneWidth,
        sceneHeight,
      ]);
    if (!jetTiles && !jetTargets.empty.has('jets'))
      encoder
        .beginRenderPass({
          label: 'water no jets',
          timestampWrites: this.timings?.('render.water no jets'),
          colorAttachments: [
            {
              view: viewOf(jetTargets.depth),
              clearValue: [0, 0, 0, 0],
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        })
        .end();
    // R5: the foam's light and coverage summed in one layer (cleared when it is not drawn: the bubbles read it).
    const layered = this.splashes && this.foamLayer;
    if (layered || !jetTargets.empty.has('foam')) {
    const foamPass = encoder.beginRenderPass({
      label: 'water foam layer',
      timestampWrites: this.timings?.('render.water foam layer'),
      colorAttachments: [
        { view: viewOf(jetTargets.foam), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
        {
          view: viewOf(jetTargets.foamNearest),
          clearValue: [FOAM_NONE, 0, 0, 0],
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    if (layered) {
      foamPass.setIndexBuffer(this.spriteIndices, 'uint16');
      foamPass.setPipeline(this.pipelines.foamSplat);
      foamPass.setBindGroup(
        0,
        group(this.pipelines.foamSplat, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [11, this.clampSampler],
          [22, this.solidOrLiquids()],
          [14, viewOf(depth)],
          [15, { buffer: this.diffuse }],
          [45, viewOf(jetTargets.depth)],
          [53, { buffer: this.diffuseLive }],
          [70, glowView],
        ]),
      );
      foamPass.drawIndexedIndirect(this.diffuseDraw, 0); // foam only
    }
    foamPass.end();
    }
    const foamView = viewOf(jetTargets.foam),
      foamNearest = viewOf(jetTargets.foamNearest);
    // R5: the fine bubbles' cloud, summed in one layer.
    const clouded = this.splashes && this.bubbleCloud;
    if (clouded || !jetTargets.empty.has('cloud')) {
    const cloudPass = encoder.beginRenderPass({
      label: 'water bubble cloud',
      timestampWrites: this.timings?.('render.water bubble cloud'),
      colorAttachments: [
        { view: viewOf(jetTargets.cloud), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      ],
    });
    if (clouded) {
      cloudPass.setIndexBuffer(this.spriteIndices, 'uint16');
      cloudPass.setPipeline(this.pipelines.cloudSplat);
      cloudPass.setBindGroup(
        0,
        group(this.pipelines.cloudSplat, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [11, this.clampSampler],
          [14, viewOf(depth)],
          [15, { buffer: this.diffuse }],
          [45, viewOf(jetTargets.depth)],
          [53, { buffer: this.diffuseLiveOther }],
          [70, glowView],
        ]),
      );
      cloudPass.drawIndexedIndirect(this.diffuseDraw, 20); // bubbles are in the rest
    }
    cloudPass.end();
    }
    // A layer nothing is drawn in is cleared once.
    if (jetTiles && layered && clouded) jetTargets.empty = NOTHING;
    else
      jetTargets.empty = new Set([
        ...(jetTiles ? [] : (['jets'] as const)),
        ...(layered ? [] : (['foam'] as const)),
        ...(clouded ? [] : (['cloud'] as const)),
      ]);
    const sprites = encoder.beginRenderPass({
      label: 'water splashes',
      timestampWrites: this.timings?.('render.water splashes'),
      colorAttachments: [{ view: hdr, loadOp: 'load', storeOp: 'store' }],
    });
    sprites.setIndexBuffer(this.spriteIndices, 'uint16');
    if (plainWidth < sceneWidth) sprites.setScissorRect(0, 0, plainWidth, sceneHeight);
    if (jetTiles) this.drawJetShade(sprites, group, jetTargets, jetTiles, depth, glowView);
    // The cloud under the water, then the foam on it: over the jets, which hide them, under the spray and the beads.
    if (clouded) {
      sprites.setPipeline(this.pipelines.cloudShade);
      sprites.setBindGroup(0, group(this.pipelines.cloudShade, [
          [0, { buffer: this.frame }],
          [50, viewOf(jetTargets.cloud)],
        ]));
      sprites.draw(3);
    }
    if (layered) {
      const fieldActive = this.foamInField();
      const [foamFieldView, foamDriftView] = this.foamFieldViews(fieldActive);
      sprites.setPipeline(this.pipelines.foamShade);
      sprites.setBindGroup(
        0,
        group(this.pipelines.foamShade, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [5, this.sampler],
          [6, viewOf(this.environment.texture)],
          [11, this.clampSampler],
          [14, viewOf(depth)],
          [22, this.solidOrLiquids()],
          [36, this.tableSampler],
          [45, viewOf(jetTargets.depth)],
          [48, foamView],
          [49, foamNearest],
          [55, { buffer: this.wetMap }],
          [70, glowView],
          [81, this.foamBubblesView()],
          [82, foamFieldView],
          [84, foamDriftView],
        ]),
      );
      sprites.draw(3);
    }
    // The solver's detached particles: with R4, the lone drops listed by the jet selection (R19: the streams' particles
    // are in the jet surface); without, every detached particle as a D1 streak.
    {
      const droplets = dropParticles ? this.pipelines.dropletList : this.pipelines.droplets;
      sprites.setPipeline(droplets);
      sprites.setBindGroup(
        0,
        group(droplets, [
          [0, { buffer: this.frame }],
          // The list's drops are already sorted; dropletVs reads the volume to find the detached particles.
          ...((dropParticles
            ? [[41, { buffer: dropParticles }]]
            : [
                [1, { buffer: particles.buffer }],
                [4, viewOf(volume.texture)],
              ]) as [number, GPUBindingResource][]),
          [5, this.sampler],
          [6, viewOf(this.environment.texture)],
          [11, this.clampSampler],
          [14, viewOf(depth)],
          [25, { buffer: this.jetPaths }],
          [44, viewOf(jetTargets.behind)],
          [45, viewOf(jetTargets.depth)],
          [70, glowView],
        ]),
      );
      if (dropParticles) sprites.drawIndexedIndirect(this.jetDraw, 48);
      else sprites.drawIndexed(6, particles.count);
    }
    if (this.splashes) {
      const diffuse = this.pipelines.diffuse;
      sprites.setPipeline(diffuse);
      // The volume gives foam discs the water's normal.
      const spriteGroup = (list: GPUBuffer) =>
        group(diffuse, [
          [0, { buffer: this.frame }],
          [4, viewOf(volume.texture)],
          [5, this.sampler],
          [6, viewOf(this.environment.texture)],
          [11, this.clampSampler],
          [22, this.solidOrLiquids()],
          [14, viewOf(depth)],
          [15, { buffer: this.diffuse }],
          [44, viewOf(jetTargets.behind)],
          [45, viewOf(jetTargets.depth)],
          [48, foamView],
          [49, foamNearest],
          [53, { buffer: list }],
          [70, glowView],
        ]);
      sprites.setBindGroup(0, spriteGroup(this.diffuseLiveOther));
      sprites.drawIndexedIndirect(this.diffuseDraw, 20);
      // Foam drawn here only when it is not its own layer (R5).
      if (!layered) {
        sprites.setBindGroup(0, spriteGroup(this.diffuseLive));
        sprites.drawIndexedIndirect(this.diffuseDraw, 0);
      }
    }
    sprites.end();
    if (this.inspecting() && this.vizMode === 'particles' && plainWidth < sceneWidth)
      this.drawBeads(encoder, group, targets.hdr, depth, volume.texture, particles, particles.count, plainWidth);
    let resolved = targets.hdr,
      shown: GPUTexture | null = null;
    if (taa) {
      // Unjittered camera of this frame (tank frame) for reprojection; the previous one is kept from the last frame.
      const toRoom = tankToRoom(tank, this.tankMotion),
        view = multiply(camera.view, toRoom),
        viewProj = multiply(camera.proj, view);
      const eye = transformPoint(invert(toRoom), camera.eye),
        weight = taa.valid ? TAA_BLEND : 0;
      const data = new Float32Array(64);
      data.set(taa.prevViewProj, 0);
      data.set(invert(viewProj), 16);
      data.set([...eye, weight], 32);
      data.set([1 / width, 1 / height, width, height], 36);
      data.set([sceneWidth, sceneHeight, ...jitter!], 40);
      data.set([...volume.min, this.elapsedSeconds], 44);
      data.set(
        [
          volume.dims[0] * volume.voxel,
          volume.dims[1] * volume.voxel,
          volume.dims[2] * volume.voxel,
          // Flags (taa.wgsl): 1 fluid velocity, 2 edge history (R16).
          // 8: what is under the water is followed along its bent ray (bends, 08-splashes.wgsl).
          (this.fluidVelocityTaa ? 1 : 0) +
            (this.taaEdgeHistory ? 2 : 0) +
            (this.bentTaa && this.shape === 'box' && !this.deskFloor ? 8 : 0),
        ],
        48,
      );
      data.set([...taa.prevEye, 0], 52);
      data.set([...tank.min, 0], 56);
      data.set([...tank.max, 0], 60);
      this.device.queue.writeBuffer(taa.uniform, 0, data);
      const [previous, next] =
        taa.index % 2 === 0 ? [taa.history[0], taa.history[1]] : [taa.history[1], taa.history[0]];
      const taaGroup = (uniform: GPUBuffer) =>
        group(this.pipelines.taa, [
          [0, { buffer: uniform }],
          [1, viewOf(targets.hdr)],
          [2, this.clampSampler],
          [3, viewOf(previous)],
          [4, viewOf(depth)],
          [5, viewOf(volume.texture)],
        ]);
      const pass = encoder.beginRenderPass({
        label: 'water taa',
        timestampWrites: this.timings?.('render.water taa'),
        colorAttachments: [
          { view: viewOf(next), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' },
        ],
      });
      pass.setPipeline(this.pipelines.taa);
      pass.setBindGroup(0, taaGroup(taa.uniform));
      pass.draw(3);
      pass.end();
      if (this.vizMode === 'history') {
        // Beside the history, which goes on as if nobody looked: the same pass again, right of the divider in false colours.
        const seen = (taa.seen ??= {
          picture: this.device.createTexture({
            label: 'taa history seen',
            size: [width, height],
            format: HDR_FORMAT,
            usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
          }),
          uniform: this.device.createBuffer({
            label: 'taa history seen uniform',
            size: 256,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          }),
        });
        data[51] += 4;
        this.device.queue.writeBuffer(seen.uniform, 0, data);
        const view = encoder.beginRenderPass({
          label: 'water taa history seen',
          colorAttachments: [
            { view: viewOf(seen.picture), clearValue: [0, 0, 0, 1], loadOp: 'clear', storeOp: 'store' },
          ],
        });
        view.setPipeline(this.pipelines.taa);
        const left = Math.round(this.vizSplit * width);
        if (left > 0) {
          view.setBindGroup(0, taaGroup(taa.uniform));
          view.draw(3);
        }
        if (left < width) {
          view.setScissorRect(left, 0, width - left, height);
          view.setBindGroup(0, taaGroup(seen.uniform));
          view.draw(3);
        }
        view.end();
        shown = seen.picture;
      }
      taa.prevViewProj = viewProj;
      taa.prevEye = eye;
      taa.valid = true;
      taa.index++;
      resolved = next;
    }
    // F1: below display size the bloom starts from the traced scene, a quarter of the pixels; it is blurred anyway.
    this.encodePost(
      encoder,
      targets,
      target,
      targetFormat === 'rgba8unorm',
      shown ?? resolved,
      shown ?? (upsampling ? targets.hdr : resolved),
    );
  }

  /** The particles view: every particle of the solver, then the ones that are only drawn (17-inspect.wgsl). */
  private drawBeads(
    encoder: GPUCommandEncoder,
    group: BindGroups['get'],
    hdr: GPUTexture,
    depth: GPUTexture,
    volume: GPUTexture,
    particles: ParticleBufferView,
    count: number,
    left: number,
  ): void {
    const { beads, sparks } = this.inspectPipelines!;
    if (this.inspectZ?.width !== hdr.width || this.inspectZ.height !== hdr.height) {
      this.inspectZ?.destroy();
      this.inspectZ = this.device.createTexture({
        label: 'water beads depth',
        size: [hdr.width, hdr.height],
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      });
    }
    const pass = encoder.beginRenderPass({
      label: 'water beads',
      timestampWrites: this.timings?.('render.water beads'),
      colorAttachments: [{ view: viewOf(hdr), loadOp: 'load', storeOp: 'store' }],
      depthStencilAttachment: {
        view: viewOf(this.inspectZ),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    pass.setScissorRect(left, 0, hdr.width - left, hdr.height);
    pass.setIndexBuffer(this.spriteIndices, 'uint16');
    pass.setPipeline(beads);
    pass.setBindGroup(
      0,
      group(beads, [
        [0, { buffer: this.frame }],
        [1, { buffer: particles.buffer }],
        [4, viewOf(volume)],
        [11, this.clampSampler],
        [14, viewOf(depth)],
      ]),
    );
    pass.drawIndexed(6, count);
    if (this.splashes) {
      pass.setPipeline(sparks);
      for (const [list, offset] of [
        [this.diffuseLiveOther, 20],
        [this.diffuseLive, 0],
      ] as const) {
        pass.setBindGroup(
          0,
          group(sparks, [
            [0, { buffer: this.frame }],
            [14, viewOf(depth)],
            [15, { buffer: this.diffuse }],
            [53, { buffer: list }],
          ]),
        );
        pass.drawIndexedIndirect(this.diffuseDraw, offset);
      }
    }
    pass.end();
  }

  /**
   * R4: the detached particles as one surface. Their capsules' nearest view depth and summed thickness, the depth smoothed
   * by the narrow-range filter (two axes), and a copy of the composite for the surface to refract (drawJetShade).
   */
  private encodeJets(
    encoder: GPUCommandEncoder,
    group: BindGroups['get'],
    jets: NonNullable<WaterRenderer['jetTargets']>,
    particles: GPUBuffer,
    depth: GPUTexture,
    hdr: GPUTexture,
  ): GPUBuffer {
    const tiles = this.ensureJetTiles(Math.ceil(hdr.width / JET_TILE) * Math.ceil(hdr.height / JET_TILE));
    encoder.clearBuffer(tiles);
    const raster = encoder.beginRenderPass({
      label: 'water jet depth',
      timestampWrites: this.timings?.('render.water jet depth'),
      colorAttachments: [
        { view: viewOf(jets.raw), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
        { view: viewOf(jets.rawThickness), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' },
      ],
      depthStencilAttachment: {
        view: viewOf(jets.z),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    raster.setIndexBuffer(this.spriteIndices, 'uint16');
    for (const pipeline of [this.pipelines.jetDepth, this.pipelines.jetThickness]) {
      raster.setPipeline(pipeline);
      raster.setBindGroup(
        0,
        group(pipeline, [
          [0, { buffer: this.frame }],
          [14, viewOf(depth)],
          [41, { buffer: particles }],
          ...(pipeline === this.pipelines.jetDepth
            ? ([[47, { buffer: tiles }]] as [number, GPUBindingResource][])
            : []),
        ]),
      );
      raster.drawIndexedIndirect(this.jetDraw, 0);
    }
    raster.end();
    const fullscreen = (
      label: string,
      pipeline: GPURenderPipeline,
      targets: GPUTexture[],
      entries: [number, GPUBindingResource][],
    ) => {
      const pass = encoder.beginRenderPass({
        label,
        timestampWrites: this.timings?.(`render.${label}`),
        colorAttachments: targets.map(
          (target) =>
            ({
              view: viewOf(target),
              clearValue: [0, 0, 0, 0],
              loadOp: 'clear',
              storeOp: 'store',
            }) as GPURenderPassColorAttachment,
        ),
      });
      // Drawn only when some particle is detached (the selection sets the instance count).
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        group(pipeline, [[0, { buffer: this.frame }], [47, { buffer: tiles }], ...entries]),
      );
      pass.drawIndirect(this.jetDraw, 32);
      pass.end();
    };
    fullscreen(
      'water jet filter x',
      this.pipelines.jetFilterX,
      [jets.temp, jets.tempThickness],
      [
        [42, viewOf(jets.raw)],
        [46, viewOf(jets.rawThickness)],
      ],
    );
    fullscreen(
      'water jet filter y',
      this.pipelines.jetFilterY,
      [jets.depth, jets.thickness],
      [
        [42, viewOf(jets.temp)],
        [46, viewOf(jets.tempThickness)],
      ],
    );
    encoder.copyTextureToTexture({ texture: hdr }, { texture: jets.behind }, [hdr.width, hdr.height]);
    return tiles;
  }

  /** R4: the jet surface shaded over the composite, first in the splashes pass (which loads the scene anyway). */
  private drawJetShade(
    pass: GPURenderPassEncoder,
    group: BindGroups['get'],
    jets: NonNullable<WaterRenderer['jetTargets']>,
    tiles: GPUBuffer,
    depth: GPUTexture,
    glow: GPUTextureView,
  ): void {
    pass.setPipeline(this.pipelines.jetShade);
    pass.setBindGroup(
      0,
      group(this.pipelines.jetShade, [
        [0, { buffer: this.frame }],
        [5, this.sampler],
        [6, viewOf(this.environment.texture)],
        [11, this.clampSampler],
        [14, viewOf(depth)],
        [22, this.solidOrLiquids()],
        [25, { buffer: this.jetPaths }],
        [67, { buffer: this.streamPaths }],
        [43, viewOf(jets.thickness)],
        [44, viewOf(jets.behind)],
        [45, viewOf(jets.depth)],
        [47, { buffer: tiles }],
        [70, glow],
      ]),
    );
    pass.drawIndirect(this.jetDraw, 32);
  }

  private ensureJetTiles(count: number): GPUBuffer {
    if (this.jetTiles && this.jetTiles.size >= count * 4) return this.jetTiles;
    this.jetTiles?.destroy();
    this.jetTiles = this.device.createBuffer({
      label: 'water jet tiles',
      size: count * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    return this.jetTiles;
  }

  /** R19: room for every particle to be a lone drop at once. */
  private ensureDropParticles(count: number): GPUBuffer {
    const size = listBytes(count);
    if (this.dropParticles && this.dropParticles.size >= size) return this.dropParticles;
    this.dropParticles?.destroy();
    this.dropParticles = this.device.createBuffer({
      label: 'water lone drops',
      size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC, // read by scripts/desk-water-check.mjs
    });
    return this.dropParticles;
  }

  /** R4: room for every particle to be detached at once. */
  private ensureJetParticles(count: number): GPUBuffer {
    const size = listBytes(count);
    if (this.jetParticles && this.jetParticles.size >= size) return this.jetParticles;
    this.jetParticles?.destroy();
    this.jetParticles = this.device.createBuffer({
      label: 'water detached particles',
      size,
      usage: GPUBufferUsage.STORAGE,
    });
    return this.jetParticles;
  }

  private ensureJetTargets(width: number, height: number): NonNullable<WaterRenderer['jetTargets']> {
    const current = this.jetTargets;
    if (current && current.width === width && current.height === height) return current;
    if (current) for (const texture of jetTextures(current)) texture.destroy();
    const make = (
      label: string,
      format: GPUTextureFormat,
      usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    ) => this.device.createTexture({ label, size: [width, height], format, usage });
    this.jetTargets = {
      width,
      height,
      raw: make('jet depth', 'r32float'),
      rawThickness: make('jet thickness', 'r16float'),
      temp: make('jet depth filtered x', 'r32float'),
      tempThickness: make('jet thickness filtered x', 'r16float'),
      depth: make('jet depth filtered', 'r32float'),
      thickness: make('jet thickness filtered', 'r16float'),
      z: make('jet z', 'depth32float', GPUTextureUsage.RENDER_ATTACHMENT),
      behind: make('jet background', HDR_FORMAT, GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING),
      foam: make('foam layer', 'rgba16float'),
      foamNearest: make('foam nearest distance', 'r16float'),
      cloud: make('bubble cloud', 'rgba16float'),
      empty: NOTHING,
    };
    return this.jetTargets;
  }

  /** R15, benches only: restarts the frame count (post grain) and the TAA jitter, so that the frames a bench draws repeat
   * from one run to the next whatever was drawn before it took over (with `resetTemporal`). */
  restartFrameCount(): void {
    this.frameIndex = 0;
    if (this.taaState) this.taaState.index = 0;
  }
  private ensureTaa(width: number, height: number): NonNullable<WaterRenderer['taaState']> {
    const current = this.taaState;
    if (current && current.width === width && current.height === height) return current;
    current?.history.forEach((texture) => texture.destroy());
    current?.uniform.destroy();
    current?.seen?.picture.destroy();
    current?.seen?.uniform.destroy();
    const make = (label: string) =>
      this.device.createTexture({
        label,
        size: [width, height],
        format: HDR_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
    this.taaState = {
      history: [make('taa history A'), make('taa history B')],
      index: 0,
      valid: false,
      prevViewProj: new Float32Array(16),
      prevEye: [0, 0, 0],
      width,
      height,
      uniform: this.device.createBuffer({
        label: 'taa uniform',
        size: 256,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    };
    return this.taaState;
  }

  /** Bloom chain (half, quarter, eighth, sixteenth resolution of `glow`), then tone mapping of `source` into the display or capture target. */
  private encodePost(
    encoder: GPUCommandEncoder,
    targets: NonNullable<WaterRenderer['targets']>,
    target: GPUTextureView,
    capture: boolean,
    source = targets.hdr,
    glow = source,
  ): void {
    const { levels, uniforms } = targets;
    const passes: {
      readonly pipeline: GPURenderPipeline;
      readonly source: GPUTexture;
      readonly view: GPUTextureView;
      readonly bloom?: GPUTexture;
    }[] = [];
    if (this.bloom) {
      passes.push({ pipeline: this.pipelines.prefilter, source: glow, view: viewOf(levels[0]) });
      for (let i = 1; i < levels.length; i++)
        passes.push({ pipeline: this.pipelines.downsample, source: levels[i - 1], view: viewOf(levels[i]) });
      for (let i = levels.length - 1; i > 0; i--)
        passes.push({ pipeline: this.pipelines.upsample, source: levels[i], view: viewOf(levels[i - 1]) });
    }
    passes.push({
      pipeline: capture ? this.pipelines.finishCapture : this.pipelines.finish,
      source,
      view: target,
      bloom: this.bloom ? levels[0] : this.noFoamField, // black
    });
    // Uniform per pass: texel of the pass's source, then the look.
    const data = new Float32Array((passes.length * POST_STRIDE) / 4);
    passes.forEach(({ source }, i) =>
      data.set(
        [
          1 / source.width,
          1 / source.height,
          POST.threshold,
          POST.knee,
          this.bloom ? POST.bloom : 0,
          POST.exposure,
          this.frameIndex % 64,
          this.toneMapping === 'aces' ? 1 : 0,
          this.lensAge,
        ],
        (i * POST_STRIDE) / 4,
      ),
    );
    this.device.queue.writeBuffer(uniforms, 0, data);
    passes.forEach(({ pipeline, source, view, bloom }, i) => {
      const pass = encoder.beginRenderPass({
        label: pipeline.label,
        timestampWrites: this.timings?.(`render.${pipeline.label}`),
        colorAttachments: [
          {
            view,
            clearValue: [0, 0, 0, 1],
            loadOp: pipeline === this.pipelines.upsample ? 'load' : 'clear',
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(
        0,
        this.bindGroups.get(pipeline, [
          [0, { buffer: uniforms, offset: i * POST_STRIDE, size: POST_BYTES }],
          [1, viewOf(source)],
          [2, this.clampSampler],
          ...(bloom ? [[3, viewOf(bloom)] as const] : []),
        ]),
      );
      pass.draw(3);
      pass.end();
    });
  }

  /** Scene HDR and bloom levels at the traced size; the TAA output alone is at display size. */
  private ensureTargets(
    width: number,
    height: number,
    sceneWidth: number,
    sceneHeight: number,
  ): NonNullable<WaterRenderer['targets']> {
    const current = this.targets;
    if (
      current &&
      current.width === width &&
      current.height === height &&
      current.sceneWidth === sceneWidth &&
      current.sceneHeight === sceneHeight
    )
      return current;
    current?.hdr.destroy();
    current?.levels.forEach((level) => level.destroy());
    current?.uniforms.destroy();
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const levels = Array.from({ length: POST.levels }, (_, i) =>
      this.device.createTexture({
        label: `water bloom ${i + 1}`,
        size: [
          Math.max(1, Math.ceil(sceneWidth / 2 ** (i + 1))),
          Math.max(1, Math.ceil(sceneHeight / 2 ** (i + 1))),
        ],
        format: HDR_FORMAT,
        usage,
      }),
    );
    this.targets = {
      width,
      height,
      sceneWidth,
      sceneHeight,
      levels,
      hdr: this.device.createTexture({
        label: 'water scene hdr',
        size: [sceneWidth, sceneHeight],
        format: HDR_FORMAT,
        usage: usage | GPUTextureUsage.COPY_SRC,
      }), // COPY_SRC: R4 jets
      uniforms: this.device.createBuffer({
        label: 'water post',
        size: 2 * POST.levels * POST_STRIDE,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    };
    return this.targets;
  }

  /**
   * Bubbles that popped at the surface since the previous read (position m, radius m); empty while a read is in
   * flight or nothing popped. Call after the frame's submit.
   */
  async readPops(): Promise<{ positionMetres: V3; radiusMetres: number }[]> {
    if (!this.popPending) return [];
    await this.popStaging.mapAsync(GPUMapMode.READ);
    const bytes = this.popStaging.getMappedRange().slice(0),
      count = Math.min(new Uint32Array(bytes, 0, 1)[0], POP_CAPACITY),
      data = new Float32Array(bytes, 16);
    this.popStaging.unmap();
    this.popPending = false;
    return Array.from({ length: count }, (_, i) => ({
      positionMetres: [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]] as V3,
      radiusMetres: data[i * 4 + 3],
    }));
  }

  private ensureTapTargets(width: number, height: number): NonNullable<WaterRenderer['tapTargets']> {
    const current = this.tapTargets;
    if (current && current.width === width && current.height === height) return current;
    current?.colour.destroy();
    current?.depth.destroy();
    current?.zBuffer.destroy();
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    this.tapTargets = {
      width,
      height,
      colour: this.device.createTexture({
        label: 'tap colour',
        size: [width, height],
        format: HDR_FORMAT,
        usage,
      }),
      depth: this.device.createTexture({
        label: 'tap distance',
        size: [width, height],
        format: 'r32float',
        usage,
      }),
      zBuffer: this.device.createTexture({
        label: 'tap z',
        size: [width, height],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
      }),
    };
    return this.tapTargets;
  }

  private ensureDepth(width: number, height: number): GPUTexture {
    if (this.sceneDepth && this.sceneDepth.width === width && this.sceneDepth.height === height)
      return this.sceneDepth;
    this.sceneDepth?.destroy();
    // x: first opaque distance, y: first water distance (water/*.wgsl CompositeOut).
    this.sceneDepth = this.device.createTexture({
      label: 'water scene depth',
      size: [width, height],
      format: 'rg32float',
      // COPY_SRC: read back by realism-bench --flicker (R15), which sorts the pixels into glass, table and water.
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC,
    });
    return this.sceneDepth;
  }

  /** A4: fetches and uploads the tap model once; drawn from the frame after. Resolves even if the fetch fails (no tap). */
  loadTap(): Promise<void> {
    this.tapLoad ??= fetchTapParts().then((parts) => {
      this.tapParts = parts;
    });
    return this.tapLoad;
  }
  /** The mesh of the taps as they are now; null without a tap or before its model is here. */
  private currentTapMesh() {
    if (this.taps.length === 0 || !this.tapParts || this.disposed) return null;
    const key = JSON.stringify(this.taps);
    if (this.tapMesh?.key === key) return this.tapMesh;
    const data = tapVertices(this.tapParts, this.taps),
      vertices = this.device.createBuffer({
        label: 'tap vertices',
        size: data.byteLength,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    this.device.queue.writeBuffer(vertices, 0, data as Float32Array<ArrayBuffer>);
    this.tapMesh?.vertices.destroy();
    this.tapMesh = { key, vertices, count: data.length / TAP_VERTEX_FLOATS };
    return this.tapMesh;
  }

  dispose(): void {
    this.disposed = true;
    this.emptyDesk.destroy();
    this.volume?.accumulator.destroy();
    this.volume?.anisoAcc.destroy();
    this.volume?.blur.forEach((buffer) => buffer.destroy());
    this.volume?.texture.destroy();
    this.volume = null;
    this.lightVolume?.dispose();
    this.lightVolume = null;
    this.targets?.hdr.destroy();
    this.targets?.levels.forEach((level) => level.destroy());
    this.targets?.uniforms.destroy();
    this.targets = null;
    this.tapTargets?.colour.destroy();
    this.tapTargets?.depth.destroy();
    this.tapTargets?.zBuffer.destroy();
    this.tapTargets = null;
    this.tapMesh?.vertices.destroy();
    this.tapMesh = null;
    this.taaState?.history.forEach((texture) => texture.destroy());
    this.taaState?.uniform.destroy();
    this.taaState?.seen?.picture.destroy();
    this.taaState?.seen?.uniform.destroy();
    this.taaState = null;
    this.frame.destroy();
    this.jetPaths.destroy();
    this.streamPaths.destroy();
    this.emptyBodies.destroy();
    this.shownState.dispose();
    this.emptyPoses.destroy();
    this.noDye.destroy();
    this.noFoamBubbles.destroy();
    this.noFoamField.destroy();
    this.noFoamDrift.destroy();
    this.foamBubbles?.destroy();
    this.foamBubbles = null;
    this.dropFoamKept(0);
    this.foamField?.fields.forEach((texture) => texture.destroy());
    this.foamField?.drifts.forEach((texture) => texture.destroy());
    this.foamField = null;
    this.inspectZ?.destroy();
    this.rock?.texture.destroy();
    this.pops.destroy();
    this.popCount.destroy();
    this.popStaging.destroy();
    this.environment.texture.destroy();
    this.table.albedo.destroy();
    this.table.surface.destroy();
    this.shapes.distance.destroy();
    this.shapes.material.destroy();
    this.ripple?.fields.forEach((texture) => texture.destroy());
    this.ripple?.kick.destroy();
    this.ripple?.slopes.destroy();
    this.ripple = null;
    this.rippleSurface?.buffer.destroy();
    this.calmLevelBuffer?.destroy();
    this.calmMassBuffer?.destroy();
    this.calmBlockBuffer?.destroy();
    this.rippleSurface = null;
    this.rippleDrops.destroy();
    this.rippleBodies.destroy();
    this.rippleUniform.destroy();
    this.landings.destroy();
    this.causticMap?.destroy();
    this.causticMap = null;
    this.releaseHeld();
    this.oilDraws.destroy();
    this.oilDrawDefaults.destroy();
    this.oilColumns?.destroy();
    this.diffuse.destroy();
    this.diffuseLive.destroy();
    this.diffuseLiveOther.destroy();
    this.wetMap.destroy();
    this.foamCounts.destroy();
    this.foamCounted.destroy();
    this.diffuseDraw.destroy();
    this.diffuseCursor.destroy();
    this.spriteIndices.destroy();
    this.sceneDepth?.destroy();
    this.jetDraw.destroy();
    this.jetDrawDefaults.destroy();
    this.jetParticles?.destroy();
    this.jetParticles = null;
    this.dropParticles?.destroy();
    this.dropParticles = null;
    this.jetTiles?.destroy();
    this.jetTiles = null;
    if (this.jetTargets) for (const texture of jetTextures(this.jetTargets)) texture.destroy();
    this.jetTargets = null;
  }
}

/** The panorama, or a 1x1 placeholder and the shader's procedural sky when it cannot be fetched or decoded. */
async function loadEnvironment(device: GPUDevice): Promise<Environment> {
  try {
    const image = decodeRgbe(new Uint8Array(await fetchBinary(ENVIRONMENT_URL)));
    // Mips for glossy reflections: the shader reads the level whose texel spans the reflection lobe.
    const texture = device.createTexture({
      label: 'atelier environment',
      size: [image.width, image.height],
      format: 'rgba16float',
      mipLevelCount: mipLevelCount(image.width, image.height),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.writeTexture({ texture }, toRgbaHalf(image), { bytesPerRow: image.width * 8 }, [
      image.width,
      image.height,
    ]);
    generateMipmaps(device, texture);
    return { texture, sh: irradianceSh(image), loaded: true };
  } catch {
    const texture = device.createTexture({
      label: 'no environment',
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    return { texture, sh: new Float32Array(36), loaded: false };
  }
}

interface Table {
  albedo: GPUTexture;
  surface: GPUTexture;
  loaded: boolean;
}

async function loadTableMap(
  device: GPUDevice,
  url: string,
  label: string,
  format: GPUTextureFormat,
  filter: MipFilter,
): Promise<GPUTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  // Linear maps must reach the texture byte for byte: no colour management on decode.
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const texture = device.createTexture({
    label,
    size: [bitmap.width, bitmap.height],
    format,
    mipLevelCount: mipLevelCount(bitmap.width, bitmap.height),
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height]);
  bitmap.close();
  generateMipmaps(device, texture, filter);
  return texture;
}

/** Oak table top: sRGB albedo, and normal x, y with roughness; 1x1 placeholders (a flat brown top) on failure. */
async function loadTable(device: GPUDevice): Promise<Table> {
  const [albedo, surface] = await Promise.allSettled([
    loadTableMap(device, TABLE_ALBEDO_URL, 'oak table albedo', 'rgba8unorm-srgb', 'colour'),
    loadTableMap(device, TABLE_SURFACE_URL, 'oak table normal and roughness', 'rgba8unorm', 'surface'),
  ]);
  if (albedo.status === 'fulfilled' && surface.status === 'fulfilled')
    return { albedo: albedo.value, surface: surface.value, loaded: true };
  for (const map of [albedo, surface]) if (map.status === 'fulfilled') map.value.destroy();
  const placeholder = (label: string, format: GPUTextureFormat) =>
    device.createTexture({ label, size: [1, 1], format, usage: GPUTextureUsage.TEXTURE_BINDING });
  return {
    albedo: placeholder('no table albedo', 'rgba8unorm-srgb'),
    surface: placeholder('no table surface', 'rgba8unorm'),
    loaded: false,
  };
}

/** Baked body shapes as two stacked 3D textures, or 1x1x1 placeholders (every body drawn as its sphere) on failure. */
async function loadBodyShapes(device: GPUDevice): Promise<BodyShapes> {
  try {
    const baked = await loadBakedBodies();
    if (!baked) throw new Error('No baked bodies');
    const size: [number, number, number] = [baked.n, baked.n, baked.n * baked.count];
    const distance = device.createTexture({
      label: 'body shape distances',
      dimension: '3d',
      size,
      format: 'r16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const material = device.createTexture({
      label: 'body shape materials',
      dimension: '3d',
      size,
      format: 'r8uint',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture(
      { texture: distance },
      baked.distances,
      { bytesPerRow: baked.n * 2, rowsPerImage: baked.n },
      size,
    );
    device.queue.writeTexture(
      { texture: material },
      baked.materials,
      { bytesPerRow: baked.n, rowsPerImage: baked.n },
      size,
    );
    return { distance, material, field: [baked.n, baked.count, baked.extent, 1] };
  } catch {
    const placeholder = (format: GPUTextureFormat) =>
      device.createTexture({
        label: 'no body shapes',
        dimension: '3d',
        size: [1, 1, 1],
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING,
      });
    return { distance: placeholder('r16float'), material: placeholder('r8uint'), field: [1, 1, 1, 0] };
  }
}

const jetTextures = (targets: NonNullable<WaterRenderer['jetTargets']>) => [
  targets.raw,
  targets.rawThickness,
  targets.temp,
  targets.tempThickness,
  targets.depth,
  targets.thickness,
  targets.z,
  targets.behind,
  targets.foam,
  targets.foamNearest,
  targets.cloud,
];

/** Tank frame → room: yaw about the tank's vertical centre line, then the offset (P4). Identity for a still tank. */
export function tankToRoom(
  tank: Aabb,
  motion: { readonly offsetMetres: V3; readonly angleRadians: number },
): Mat4 {
  const cx = (tank.min[0] + tank.max[0]) / 2,
    cz = (tank.min[2] + tank.max[2]) / 2,
    c = Math.cos(motion.angleRadians),
    s = Math.sin(motion.angleRadians);
  const [ox, oy, oz] = motion.offsetMetres,
    m = new Float32Array(16);
  // Column-major: x' = c x + s z, z' = -s x + c z around (cx, cz), as rotateYaw in water/*.wgsl.
  m.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, cx - c * cx - s * cz + ox, oy, cz + s * cx - c * cz + oz, 1]);
  return m;
}
