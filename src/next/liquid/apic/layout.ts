import { refusal, success, type Aabb, type Result, type Vec3 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';

/** Pure layout of the APIC backend (V2-10): grid from SI scene, deterministic particle seed. */
export const PARTICLES_PER_CELL = 8;
export const GUARD_CELLS = 3;
export const APIC_LIMITS = { minParticles: 1024, maxParticles: 524_288, maxCellsPerAxis: 256 } as const;

/** N2 bench switch: baseline S4 shift, pressure-only divergence target, or hybrid pressure + residual S4. */
export type DensityMode = 'baseline' | 'pressure' | 'residual';

export interface ApicTier {
  /** Requested particle budget; the seed fills the scene's fluid at PARTICLES_PER_CELL per cell. */
  readonly targetParticles: number;
  readonly substepsPerQuantum: number;
  readonly pressureSweeps: number;
  /** Zhu-Bridson particle radius of the free-surface level set, in cells (S3; V2-11 before). */
  readonly phiRadiusCells?: number;
  /** Interior FLIP share of the velocity update (0 = pure APIC); the surface share may be lower. */
  readonly flipRatio?: number;
  /** Optional FLIP share at the free surface, blended over one fluid-cell layer; omitted means uniform FLIP. */
  readonly surfaceFlipRatio?: number;
  /** Fast water keeps this many times `flipRatio`, at the surface too (from 0.075 to 0.3 m/s); omitted means 1. */
  readonly livelyFlipGain?: number;
  /** Share of a small density excess corrected within two cells of the surface in live water; omitted means 1. */
  readonly surfaceDensityShare?: number;
  /** Bench switch: what moves the particles, the grid velocity in one Euler step or at the midpoint; omitted: the FLIP blend. */
  readonly advection?: 'grid' | 'grid_rk2';
  /** Bench switch: centres the affine term where nodes have no value, as beside fixed boxes. */
  readonly centredAffine?: boolean;
  /** Bench switches, per second: friction of the round bowl and between glass panes; omitted keeps the product's. */
  readonly bowlDamping?: number;
  readonly sloshDamping?: number;
  /** Bench switch, per second: most of the speed taken from water that gains energy by itself (EnergyBudget.ts). */
  readonly energyBudget?: number;
  /** Bench switch: in the round bowl, applies the density shift after the particles have moved, as elsewhere. */
  readonly shiftAfterMove?: boolean;
  /** Bench switch, m2/s: viscosity of nearly still water between glass panes; omitted keeps the product's. */
  readonly slowViscosity?: number;
  /** Pressure integration geometry; the old faces model remains an explicit diagnostic control. */
  readonly bodyForceModel?: 'faces' | 'surface';
  /** P2G kernel: per-particle scatter of global atomics, or block-sorted particles accumulated in workgroup memory (P1). Bit-identical. */
  readonly transfer?: 'scatter' | 'tiled';
  /**
   * Pressure solver: `pressureSweeps` red-black SOR sweeps; `multigridCycles` geometric multigrid V-cycles; or a conjugate
   * gradient preconditioned by one V-cycle (P2), at most `multigridCycles` iterations, stopped on the GPU once the max
   * residual falls below `pcgTolerance` times the max right-hand side.
   */
  readonly pressureSolver?: 'sor' | 'multigrid' | 'mgpcg';
  readonly multigridCycles?: number;
  readonly pcgTolerance?: number;
  /** Coarse-level free surface: 'air' if any child is air (McAdams et al. 2010), or 'fraction' (fluid fill, coarse ghost fluid). */
  readonly multigridCoarsening?: 'air' | 'fraction';
  /** Levels of at most this many cells run in one fused single-workgroup dispatch (S1); 0 keeps one dispatch per sweep. */
  readonly multigridTailCells?: number;
  /** S4 implicit density projection after the pressure solve (MGPCG only): packed particles are moved apart. */
  readonly densityCorrection?: boolean;
  /** N2 bench switch (defaults to 'baseline' = product S4). */
  readonly densityMode?: DensityMode;
  /** N2 bench switch: divergence rate in s^-1 carried by the pressure solve when densityMode is 'pressure' or 'residual'. */
  readonly pressureDensityRate?: number;
  /** N2c bench switch: extra dead-band threshold (after DENSITY_TOLERANCE) before residual S4 acts in 'residual' mode. */
  readonly densityResidualThreshold?: number;
  /** N2c bench switch: apply residual S4 every N quanta (`tick % N === 0`, default 1). */
  readonly densityResidualCadence?: number;
  /** N3.2 bench switch: smooth CSF normals on interface neighbours (|phi| <= 2.5) before curvature divergence. */
  readonly surfaceTensionNormalSmoothing?: boolean;
  /** R7 bench switch: ghost-fluid balanced-force CSF on liquid-air faces (exact 1/ghostTheta pairing with project). */
  readonly surfaceTensionBalanced?: boolean;
  /** R10 bench switch: partial tangential wall slip in g2p [0, 1] (0 = baseline no-slip, 1 = full free-slip). */
  readonly wallSlipFactor?: number;
  /** N5 bench switch: tile-compacted indirect redistance (4x4x4 tiles, L1<=5 halo); defaults to false. */
  readonly tileCompactRedistance?: boolean;
  /** Red-black SOR sweeps after the V-cycles, for the few cells the coarse levels hold at zero near the free surface. */
  readonly multigridPostSweeps?: number;
  /** Merge pointwise CG updates with their fixed-tree reductions. No changes to reduction order. */
  readonly fusedCg?: boolean;
  /** P9 research path, pure closed water only. Never selected by a product tier before qualification. */
  readonly narrowBand?: boolean;
  /** Specialize unit fine-grid face fractions while no body or material pressure weight exists. */
  readonly unitFineWeights?: boolean;
  /**
   * Lot 1: vorticity confinement eps (Fedkiw, Stam & Jensen 2001), dimensionless; omitted or 0 compiles nothing. The
   * force eps h (N x w) acts at least one cell under the free surface (VorticityConfinement.ts).
   */
  readonly vorticityConfinement?: number;
  /** Fixed simulation quantum in seconds; defaults to 1/120 s. High tier uses 1/60 s to halve GPU work at 262 k. */
  readonly quantumSeconds?: number;
}
// M2, M4/Metal 2026-10-17, 64k: T=1.05565 s, amplitude ratio 0.70886 (uniform 0.5: 0.65116).
// Phase 1 (journal/P1.md), M4/Metal 2026-10-17: block-tiled P2G is bit-identical to the scatter kernel; MGPCG (at most 4
// iterations, max residual 1e-3 of max |b|) replaces 40 SOR sweeps (kept as `pressureSolver: 'sor'`, still used if chosen).
// S1 (journal/S1.md): fraction coarsening of the V-cycle; 256 k particles (dx 11 mm) is the opt-in `high` tier because
// it does not hold real time on the M4 (measured 13 frames/s, half speed); the default stays at 64 k until decided.
// S4 (journal/S4.md): implicit density projection once per quantum. FLIP 0.7 / 0.5 kept by the user on 2026-10-18; 0.85
// was measured (livelier sloshing, spheres within 5 %, baked shapes less settled after 8 s).
export const DEFAULT_TIER: ApicTier = {
  targetParticles: 65_536,
  substepsPerQuantum: 2,
  pressureSweeps: 40,
  flipRatio: 0.7,
  surfaceFlipRatio: 0.5,
  // 24 December: waves lost 14 % of their height in 3 s where theory loses 3 % (apic3d.wgsl, LIVELY_FLIP_GAIN).
  livelyFlipGain: 1.25,
  surfaceDensityShare: 0.6,
  bodyForceModel: 'surface',
  transfer: 'tiled',
  pressureSolver: 'mgpcg',
  multigridCycles: 4,
  pcgTolerance: 1e-3,
  multigridCoarsening: 'fraction',
  densityCorrection: true,
  fusedCg: true,
  unitFineWeights: true,
  vorticityConfinement: 1,
};
/** Capacity only: all three budgets retain the measured M2 integration and transport. */
export const TIERS = Object.freeze({
  low: Object.freeze({ ...DEFAULT_TIER, targetParticles: 32_768 }),
  default: Object.freeze({ ...DEFAULT_TIER }),
  // 10 December: at 262 k (dx 11 mm) FLIP 0.7 / 0.5 never settles: the once-per-quantum density projection moves
  // particles and the FLIP increment turns that into velocity, a slow limit cycle (kinetic energy rising for 30 s after
  // a stir, the same without vorticity confinement, at 1/120 s too). FLIP 0.2 / 0.15 calms down within a minute and keeps
  // the level (GTX 1070, `apicCheck?scenario=decay`); 0.35 still wanders, 0.5 re-ignites after 26 s.
  high: Object.freeze({
    ...DEFAULT_TIER,
    targetParticles: 262_144,
    quantumSeconds: 1 / 60,
    flipRatio: 0.2,
    surfaceFlipRatio: 0.15,
    livelyFlipGain: 1,
    surfaceDensityShare: 1,
  }),
  // 10 December, O3: the user found the water « thick ». Twice the high tier (dx 8.7 mm where high is 11 mm): the
  // rendered surface follows the solver cell, so splashes and sheets come out finer. Opt-in only, same settings as high.
  ultra: Object.freeze({
    ...DEFAULT_TIER,
    targetParticles: 524_288,
    quantumSeconds: 1 / 60,
    flipRatio: 0.2,
    surfaceFlipRatio: 0.15,
    livelyFlipGain: 1,
    surfaceDensityShare: 1,
  }),
});

export interface ApicLayout {
  readonly dxMetres: number;
  readonly dims: readonly [number, number, number];
  /** Interior walls in cell coordinates (cell c spans [c, c + 1)). */
  readonly lo: Vec3;
  readonly hi: Vec3;
  /** SI position of cell coordinate 0. SI = origin + cells × dx. */
  readonly originMetres: Vec3;
  readonly tank: Aabb;
}

const volume = (box: Aabb) =>
  (box.max[0] - box.min[0]) * (box.max[1] - box.min[1]) * (box.max[2] - box.min[2]);
function intersect(a: Aabb, b: Aabb): Aabb | null {
  const min = [0, 1, 2].map((i) => Math.max(a.min[i], b.min[i])) as unknown as Vec3;
  const max = [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i])) as unknown as Vec3;
  return min.every((value, i) => value < max[i]) ? { min, max } : null;
}

/** Fluid boxes of the scene, clipped to the tank. */
export function fluidBoxes(scene: SceneDoc4): Aabb[] {
  return (scene.initialFluidRegions ?? [])
    .map((region) => intersect(region.bounds, scene.tank.bounds))
    .filter((box): box is Aabb => box !== null);
}

export function apicLayout(
  scene: SceneDoc4,
  tier: ApicTier,
  freeFluidVolumeMetres3?: number,
): Result<ApicLayout> {
  if (scene.dimension !== 3) return refusal('unsupported', 'The APIC backend is 3D');
  if (
    !Number.isSafeInteger(tier.targetParticles) ||
    tier.targetParticles < APIC_LIMITS.minParticles ||
    tier.targetParticles > APIC_LIMITS.maxParticles
  ) {
    return refusal(
      'invalid-input',
      `Particle budget must be within ${APIC_LIMITS.minParticles}–${APIC_LIMITS.maxParticles}`,
    );
  }
  const boxes = fluidBoxes(scene);
  const fluidVolume = freeFluidVolumeMetres3 ?? boxes.reduce((sum, box) => sum + volume(box), 0);
  if (!(fluidVolume > 0)) return refusal('invalid-input', 'The scene has no initial fluid inside the tank');
  const tank = scene.tank.bounds;
  // O3: a long tank at a large budget would need more than maxCellsPerAxis cells; the cell grows to fit and the scene
  // then holds fewer particles than asked (the ultra tier on the solitary wave, the high tier on the beach).
  const widest = Math.max(...[0, 1, 2].map((i) => tank.max[i] - tank.min[i]));
  const dx = Math.max(
    Math.cbrt((fluidVolume * PARTICLES_PER_CELL) / tier.targetParticles),
    widest / (APIC_LIMITS.maxCellsPerAxis - 2 * GUARD_CELLS - 1),
  );
  const cells = [0, 1, 2].map((i) => (tank.max[i] - tank.min[i]) / dx);
  const dims = cells.map((c) => Math.ceil(c) + 2 * GUARD_CELLS) as unknown as [number, number, number];
  if (dims.some((d) => d > APIC_LIMITS.maxCellsPerAxis))
    return refusal('budget', 'Grid exceeds the per-axis cell limit');
  const lo: Vec3 = [GUARD_CELLS, GUARD_CELLS, GUARD_CELLS];
  const hi = cells.map((c) => GUARD_CELLS + c) as unknown as Vec3;
  const originMetres = tank.min.map((m) => m - GUARD_CELLS * dx) as unknown as Vec3;
  return success({ dxMetres: dx, dims, lo, hi, originMetres, tank });
}

/** Deterministic stratified seed (2×2×2 jittered samples per cell), positions in cell coordinates. */
export function seedParticles(scene: SceneDoc4, layout: ApicLayout): Float32Array {
  const out: number[] = [];
  let state = (0x9e3779b9 ^ (scene.seed >>> 0)) >>> 0 || 1;
  const random = () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (state % 1_000_000) / 1_000_000;
  };
  const { dxMetres: dx, originMetres: origin } = layout;
  for (const box of fluidBoxes(scene)) {
    const first = [0, 1, 2].map((i) => Math.floor((box.min[i] - origin[i]) / dx));
    const last = [0, 1, 2].map((i) => Math.ceil((box.max[i] - origin[i]) / dx));
    for (let k = first[2]; k < last[2]; k++)
      for (let j = first[1]; j < last[1]; j++)
        for (let i = first[0]; i < last[0]; i++) {
          for (let s = 0; s < PARTICLES_PER_CELL; s++) {
            const local = [
              (s & 1) * 0.5 + 0.1 + 0.3 * random(),
              ((s >> 1) & 1) * 0.5 + 0.1 + 0.3 * random(),
              ((s >> 2) & 1) * 0.5 + 0.1 + 0.3 * random(),
            ];
            const cell = [i + local[0], j + local[1], k + local[2]];
            const si = cell.map((c, a) => origin[a] + c * dx);
            if (si.some((value, a) => value < box.min[a] || value >= box.max[a])) continue;
            out.push(cell[0], cell[1], cell[2]);
          }
        }
  }
  const filledBox = fluidBoxes(scene);
  if (
    scene.world.overflow &&
    filledBox.length === 1 &&
    [0, 1, 2].every(
      (a) => filledBox[0].min[a] === layout.tank.min[a] && filledBox[0].max[a] === layout.tank.max[a],
    )
  ) {
    // A full-to-the-rim volumetric experiment cannot inherit the jittered boundary's ~1% volume rounding:
    // the displaced 3 cm sphere is smaller than that error. Carry exactly the authored volume in equal-volume samples.
    const desired = Math.round(volume(filledBox[0]) / (dx ** 3 / PARTICLES_PER_CELL));
    if (out.length / 3 > desired) {
      const keep = Array.from({ length: out.length / 3 }, (_, i) => i)
        .sort((a, b) => out[a * 3 + 1] - out[b * 3 + 1] || a - b)
        .slice(0, desired)
        .sort((a, b) => a - b);
      return new Float32Array(keep.flatMap((i) => out.slice(i * 3, i * 3 + 3)));
    }
    const missing = desired - out.length / 3;
    for (let i = 0; i < missing; i++) {
      const x = ((i + 0.5) * 0.6180339887498949) % 1,
        z = ((i + 0.5) * 0.7548776662466927) % 1;
      out.push(
        layout.lo[0] + x * (layout.hi[0] - layout.lo[0]),
        layout.hi[1] - 0.15 - 0.15 * ((i * 0.569840290998) % 1),
        layout.lo[2] + z * (layout.hi[2] - layout.lo[2]),
      );
    }
  }
  return new Float32Array(out);
}

export const toCells = (layout: ApicLayout, metres: Vec3): Vec3 =>
  metres.map((m, i) => (m - layout.originMetres[i]) / layout.dxMetres) as unknown as Vec3;
export const toMetres = (layout: ApicLayout, cells: Vec3): Vec3 =>
  cells.map((c, i) => layout.originMetres[i] + c * layout.dxMetres) as unknown as Vec3;

const MG_MAX_LEVELS = 8;
/** Pressure multigrid hierarchy (P2): each coarse level halves every axis (ceil) until an axis reaches 4 cells. */
export function multigridLevels(dims: readonly [number, number, number]): [number, number, number][] {
  const levels: [number, number, number][] = [[dims[0], dims[1], dims[2]]];
  while (Math.min(...levels[levels.length - 1]) > 4 && levels.length < MG_MAX_LEVELS) {
    levels.push(levels[levels.length - 1].map((d) => Math.ceil(d / 2)) as [number, number, number]);
  }
  return levels;
}
