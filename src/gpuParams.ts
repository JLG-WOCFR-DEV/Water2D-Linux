import { CAP2D_MAX, CAP3D_MAX, GRID_CELL_MAX, MAX_BODIES, MAX_ROCKS, clampInt } from './renderSafety';

/** Borne du protocole expérimental; le produit reste verrouillé à trois. */
export const MAX_CONSTRAINT_ITERATIONS = 4;

export interface UniformViews {
  f32: Float32Array<ArrayBuffer>;
  u32: Uint32Array<ArrayBuffer>;
}

export function createUniformViews(byteLength: number): UniformViews {
  if (!Number.isInteger(byteLength) || byteLength <= 0 || byteLength % 4 !== 0) {
    throw new RangeError('uniform byteLength must be a positive multiple of 4');
  }
  const buffer = new ArrayBuffer(byteLength);
  return {
    f32: new Float32Array(buffer),
    u32: new Uint32Array(buffer)
  };
}

function uint(value: number, max: number): number {
  return clampInt(value, 0, max);
}

// Indices are 32-bit word offsets in wgslComp.SimParams. Keeping integer
// writes in one place prevents Float32 bit patterns from being read as u32.
export const SIM2D_U32 = {
  particleCount: 1,
  emittedCount: 2,
  viewMode: 4,
  gridWidth: 7,
  gridHeight: 8,
  obstacleCount: 29,
  bodyCount: 30
} as const;

export function writeSim2DU32(
  target: Uint32Array<ArrayBuffer>,
  particleCount: number,
  emittedCount: number,
  viewMode: number,
  gridWidth: number,
  gridHeight: number,
  obstacleCount: number,
  bodyCount: number
): void {
  target[SIM2D_U32.particleCount] = uint(particleCount, CAP2D_MAX);
  target[SIM2D_U32.emittedCount] = uint(emittedCount, CAP2D_MAX);
  target[SIM2D_U32.viewMode] = uint(viewMode, 4);
  // Grid axes of 0 make WGSL clamp(x, 0, gw-1) undefined (low > high).
  target[SIM2D_U32.gridWidth] = clampInt(gridWidth, 1, GRID_CELL_MAX);
  target[SIM2D_U32.gridHeight] = clampInt(gridHeight, 1, GRID_CELL_MAX);
  target[SIM2D_U32.obstacleCount] = uint(obstacleCount, MAX_ROCKS);
  target[SIM2D_U32.bodyCount] = uint(bodyCount, MAX_BODIES);
}

// Indices are 32-bit word offsets in wgsl3d.SimParams.
export const SIM3D_U32 = {
  particleCount: 1,
  emittedCount: 2,
  viewMode: 4,
  gridWidth: 7,
  gridHeight: 8,
  gridDepth: 9,
  bodyCount: 22,
  obstacleCount: 23,
  iterations: 25
} as const;

/** Bit 0 of SimParams.mode : tension IPBF intérieure. */
export const SIM3D_MODE_IPBF_INTERIOR = 1;
/** Bit 1 : puits du plafond ouvert (robinet ou verseau). */
export const SIM3D_MODE_TAP_APERTURE = 2;
/** Bit 2 : apesanteur (microgravité g = 0). */
export const SIM3D_MODE_GRAV_ZERO = 4;
/** Bit 3 : gravité inversée (vers le haut). */
export const SIM3D_MODE_GRAV_INVERT = 8;
/** Bit 4 : gravité centrale radiale (Water Sphere / Waterball). */
export const SIM3D_MODE_GRAV_SPHERE = 16;
/** Bit 5 : gravité inclinée (vagues latérales). */
export const SIM3D_MODE_GRAV_TILT = 32;

export type GravityMode3D = 'earth' | 'zero' | 'invert' | 'sphere' | 'tilt';

export function gravityModeToCode3D(mode: GravityMode3D): number {
  if (mode === 'zero') return 1;
  if (mode === 'invert') return 2;
  if (mode === 'sphere') return 3;
  if (mode === 'tilt') return 4;
  return 0;
}

export function packSim3DModeFlags(options: {
  ipbfInteriorTension?: boolean;
  tapAperture?: boolean;
  gravityMode?: GravityMode3D;
}): number {
  let gravBits = 0;
  if (options.gravityMode === 'zero') gravBits = SIM3D_MODE_GRAV_ZERO;
  else if (options.gravityMode === 'invert') gravBits = SIM3D_MODE_GRAV_INVERT;
  else if (options.gravityMode === 'sphere') gravBits = SIM3D_MODE_GRAV_SPHERE;
  else if (options.gravityMode === 'tilt') gravBits = SIM3D_MODE_GRAV_TILT;
  return (options.ipbfInteriorTension ? SIM3D_MODE_IPBF_INTERIOR : 0)
    | (options.tapAperture ? SIM3D_MODE_TAP_APERTURE : 0)
    | gravBits;
}

export function writeSim3DU32(
  target: Uint32Array<ArrayBuffer>,
  particleCount: number,
  emittedCount: number,
  viewMode: number,
  gridWidth: number,
  gridHeight: number,
  gridDepth: number,
  bodyCount: number,
  obstacleCount: number,
  iterations: number
): void {
  target[SIM3D_U32.particleCount] = uint(particleCount, CAP3D_MAX);
  target[SIM3D_U32.emittedCount] = uint(emittedCount, CAP3D_MAX);
  target[SIM3D_U32.viewMode] = uint(viewMode, 0x7f);
  target[SIM3D_U32.gridWidth] = clampInt(gridWidth, 1, GRID_CELL_MAX);
  target[SIM3D_U32.gridHeight] = clampInt(gridHeight, 1, GRID_CELL_MAX);
  target[SIM3D_U32.gridDepth] = clampInt(gridDepth, 1, GRID_CELL_MAX);
  target[SIM3D_U32.bodyCount] = uint(bodyCount, MAX_BODIES);
  target[SIM3D_U32.obstacleCount] = uint(obstacleCount, MAX_ROCKS);
  target[SIM3D_U32.iterations] = clampInt(iterations, 1, MAX_CONSTRAINT_ITERATIONS);
}
