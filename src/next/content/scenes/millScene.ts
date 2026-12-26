import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « Le moulin à eau » (26 December): a two-tier overshot watermill. A pump lifts water at a steady rate into the upper
// millrace; a full-width sluice gate meters the discharge onto an upper oak paddlewheel, whose tailwater runs along a
// mid-level terrace and spills off its lip onto a second, lower paddlewheel before returning through the floor drain.
// Laid on the exact 7 mm grid of the default 65 k tier (65 536 × (7 mm)³ / 8 = 2.810 L), with every box face standing
// 0.2 mm beyond a grid plane so no cut cell traps particles (journal/fontaine.md, journal/circuit-2026-12.md).
// Hydraulic power of a waterfall P = ρ g Q H: OpenStax / Rice University, University Physics Vol. 1, 2016,
// §14.6 « Bernoulli's Equation », https://openstax.org/books/university-physics-volume-1/pages/14-6-bernoullis-equation
// (consulted 2026-12-26).
const DX = 0.007;
export const MILL_ID = 'moulin';
export const MILL_DX_METRES = DX;

const NX = 66,
  NY = 59,
  NZ = 14,
  UPPER_SILL = 35, // floor of the upper millrace (24.5 cm)
  UPPER_WALL = [22, 24], // headwall holding the upper millrace
  UPPER_WALL_TOP = 51, // crest of the gate when closed; +6 cells at max opening = 57 < NY
  GATE_Z = [3, 11], // centred 8-cell (5.6 cm) sluice opening aimed squarely at the two wheels
  TERRACE_TOP = 20, // mid-level terrace floor (14.0 cm)
  TERRACE_END = 42, // lip where the terrace spills onto the lower wheel
  // One-cell gap does not flow on the grid (same stops as « La vanne »).
  OPENINGS = [0, 2, 3, 4, 5, 6],
  UPPER_WATER = 48, // initial surface in the headpond (9.1 cm above sill)
  TERRACE_WATER = 24, // initial 4-cell sheet on the mid-level terrace
  beyond = 0.0002;

const half = { x: (NX / 2) * DX, z: (NZ / 2) * DX };
/** Metres from cells: x and z from the tank's corner, y from its floor. */
const at = (x: number, y: number, z: number) => [x * DX - half.x, y * DX, z * DX - half.z];
const tank = { min: at(0, 0, 0), max: at(NX, NY, NZ) };

const upperCells = UPPER_WALL[0] * NZ * (UPPER_WATER - UPPER_SILL),
  terraceCells = (TERRACE_END - UPPER_WALL[1]) * NZ * (TERRACE_WATER - TERRACE_TOP),
  lowerCells = 65_536 / 8 - upperCells - terraceCells;

export const MILL = {
  openingsMetres: OPENINGS.map((cells) => cells * DX),
  widthMetres: (GATE_Z[1] - GATE_Z[0]) * DX,
  upperSillMetres: UPPER_SILL * DX,
  terraceTopMetres: TERRACE_TOP * DX,
  gateX: [UPPER_WALL[0] * DX - half.x, UPPER_WALL[1] * DX - half.x] as const,
  terraceEndX: TERRACE_END * DX - half.x,
  upperWaterMetres: UPPER_WATER * DX,
  wallTopMetres: UPPER_WALL_TOP * DX,
  lowerMetres: (lowerCells / ((NX - TERRACE_END) * NZ)) * DX,
  /** Litres per second lifted back to the upper millrace (within LIQUID_LIMITS.pour.maxLitresPerSecond). */
  pumpLps: 0.5,
};

const box = (id: string, from: number[], to: number[]) => {
  const lo = at(from[0], from[1], from[2]).map((v) => v - beyond),
    hi = at(to[0], to[1], to[2]).map((v) => v + beyond);
  return {
    id,
    shape: { kind: 'box', halfExtentMetres: hi.map((v, a) => (v - lo[a]) / 2) },
    transform: { position: hi.map((v, a) => (v + lo[a]) / 2), orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
    friction: 0,
  };
};

const region = (id: string, min: number[], max: number[]) => ({
  id,
  bounds: { min, max },
  fluidMaterialId: 'eau',
  velocityMPerSecond: [0, 0, 0],
  dyeConcentration: 0,
  colorLinear: [0, 0, 0, 0],
});

// Two oak paddlewheels pinned on horizontal Z-axles down the middle of the flume (720 kg/m³).
// Each wheel stays > 1.8 R (5.4 cm, the solver's conservative shape envelope) away from every fixed box.
const WHEEL_RADIUS = 0.03,
  OAK = [0.3763, 0.1812, 0.0685, 1],
  WHEEL_MASS = 720 * (4 / 3) * Math.PI * WHEEL_RADIUS ** 3;

const wheel = (id: string, xCells: number, yMetres: number) => ({
  id,
  shape: { kind: 'sphere', radiusMetres: WHEEL_RADIUS },
  transform: {
    position: [xCells * DX - half.x, yMetres, 0],
    orientation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  },
  friction: 0.5,
  massKg: WHEEL_MASS,
  pbrMaterialId: 'roue',
  velocityMPerSecond: [0, 0, 0],
  angularVelocityRadPerSecond: [0, 0, 0],
});

const spout = at(11, 56, 7);

export const millScene = {
  ...damBreakScene,
  id: MILL_ID,
  title: 'Le moulin à eau',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    valves: [{ colliderId: 'vanne', openingsMetres: MILL.openingsMetres, startStop: 2 }],
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.06, 0.28, 0.92] }],
  colliders: [
    box('bief-socle', [0, 0, 0], [UPPER_WALL[1], UPPER_SILL, NZ]),
    box('bief-mur-arriere', [UPPER_WALL[0], UPPER_SILL, 0], [UPPER_WALL[1], UPPER_WALL_TOP, GATE_Z[0]]),
    box('bief-mur-avant', [UPPER_WALL[0], UPPER_SILL, GATE_Z[1]], [UPPER_WALL[1], UPPER_WALL_TOP, NZ]),
    box('vanne', [UPPER_WALL[0], UPPER_SILL, GATE_Z[0]], [UPPER_WALL[1], UPPER_WALL_TOP, GATE_Z[1]]),
    box('palier', [UPPER_WALL[1], 0, 0], [TERRACE_END, TERRACE_TOP, NZ]),
  ],
  emitters: [
    {
      id: 'pompe',
      bounds: { min: spout.map((v) => v - 0.001), max: spout.map((v) => v + 0.001) },
      fluidMaterialId: 'eau',
      massKgPerSecond: 0.9982 * MILL.pumpLps,
      velocityMPerSecond: [0, -1.2, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
      enabled: true,
    },
  ],
  bodies: [wheel('roue-haute', 32.5, 0.202), wheel('roue-basse', 50.5, 0.104)],
  pbrMaterials: [
    {
      id: 'roue',
      baseColorLinear: OAK,
      roughness: 0.6,
      metalness: 0,
      ior: 1.5,
      transmission: 0,
    },
  ],
  drains: [
    {
      id: 'bonde',
      bounds: { min: [0.115, 0, -0.021], max: [0.195, 0.014, 0.021] },
      enabled: true,
    },
  ],
  initialFluidRegions: [
    region('bief', at(0, UPPER_SILL, 0), at(UPPER_WALL[0], UPPER_WATER, NZ)),
    region('canal', at(UPPER_WALL[1], TERRACE_TOP, 0), at(TERRACE_END, TERRACE_WATER, NZ)),
    region('bassin', at(TERRACE_END, 0, 0), [half.x, MILL.lowerMetres, half.z]),
  ],
} as unknown as SceneDoc4;
