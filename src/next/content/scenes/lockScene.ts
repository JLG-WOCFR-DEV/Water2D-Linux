import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « L'écluse » (26 December): two reaches, a chamber between two lifting gates, and the duck for a boat. Behind the
// chamber, the upper reach spills over a weir into the lower one; a pump lifts that water back, so that the upper level
// holds whatever the visitor does and the lock can be worked again and again.
// Laid on the 7 mm grid of the 65 k quality (65 536 × (7 mm)³ / 8 = 2.810 L), every box face 0.2 mm beyond a grid plane
// (journal/fontaine.md, n6-lock-circuits-2026-12.md).
// Hydrostatics, levels that settle where the pressures meet: OpenStax / Rice University, University Physics Vol. 1, 2016,
// §14.1 « Fluids, Density, and Pressure »,
// https://openstax.org/books/university-physics-volume-1/pages/14-1-fluids-density-and-pressure (consulted 2026-12-26).
const DX = 0.007;
export const LOCK_ID = 'ecluse';
export const LOCK_DX_METRES = DX;

const NX = 66,
  NY = 37,
  NZ = 18,
  SILL = 9, // floor of the upper reach
  CREST = 13, // of the weir: the upper level stands two to three cells above it, the head that carries the pump's flow
  TOP = 20, // of the shut gates and of the wall beside the chamber
  UPPER = [24, 26], // the upper gate
  LOWER = [40, 42], // the lower gate
  WALL = [4, 6], // between the weir's channel, at the back, and the chamber, in front
  UPPER_WATER = 16,
  // A gap of one cell does not flow on this grid (« La vanne »); wide open, the duck passes under the gate.
  OPENINGS = [0, 2, 3, 4, 6, 8, 10, 12, 14, 15],
  beyond = 0.0002;

const half = { x: (NX / 2) * DX, z: (NZ / 2) * DX };
/** Metres from cells: x and z from the tank's corner, y from its floor. */
const at = (x: number, y: number, z: number) => [x * DX - half.x, y * DX, z * DX - half.z];
const tank = { min: at(0, 0, 0), max: at(NX, NY, NZ) };

const chamberCells = (LOWER[0] - UPPER[1]) * (NZ - WALL[1]),
  lowerCells = (NX - LOWER[1]) * NZ,
  upperVolume = UPPER[0] * NZ * (UPPER_WATER - SILL),
  /** The lower reach and the chamber begin at one level; no water is laid under the lower gate, open from the start. */
  lowerWater = (65_536 / 8 - upperVolume) / (chamberCells + lowerCells);

export const LOCK = {
  openingsMetres: OPENINGS.map((cells) => cells * DX),
  /** Both gates' faces along the lock, m. */
  upperX: UPPER.map((x) => x * DX - half.x),
  lowerX: LOWER.map((x) => x * DX - half.x),
  chamberZ: [WALL[1] * DX - half.z, half.z],
  sillMetres: SILL * DX,
  crestMetres: CREST * DX,
  topMetres: TOP * DX,
  lowerWaterMetres: lowerWater * DX,
  /** Litres per second lifted back to the upper reach: some six seconds for a passage. */
  pumpLps: 0.08,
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

const DUCK_RADIUS = 0.024,
  // As in « Le canard »: 350 kg/m³, a hollow toy (scenes/index.ts).
  DUCK_MASS = 350 * (4 / 3) * Math.PI * DUCK_RADIUS ** 3,
  spout = at(6, 33, 5);

export const lockScene = {
  ...damBreakScene,
  id: LOCK_ID,
  title: 'L’écluse',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    valves: [
      { colliderId: 'porte-amont', openingsMetres: LOCK.openingsMetres, startStop: 0 },
      { colliderId: 'porte-aval', openingsMetres: LOCK.openingsMetres, startStop: OPENINGS.length - 1 },
    ],
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.05, 0.3, 0.8] }],
  colliders: [
    box('bief-amont', [0, 0, 0], [UPPER[1], SILL, NZ]),
    box('deversoir', [UPPER[1], 0, 0], [LOWER[1], CREST, WALL[0]]),
    box('bajoyer', [UPPER[0], SILL, WALL[0]], [LOWER[1], TOP, WALL[1]]),
    box('bajoyer-pied', [UPPER[1], 0, WALL[0]], [LOWER[1], SILL, WALL[1]]),
    box('porte-amont', [UPPER[0], SILL, WALL[1]], [UPPER[1], TOP, NZ]),
    box('porte-aval', [LOWER[0], 0, WALL[1]], [LOWER[1], TOP, NZ]),
  ],
  emitters: [
    {
      id: 'pompe',
      bounds: { min: spout.map((v) => v - 0.001), max: spout.map((v) => v + 0.001) },
      fluidMaterialId: 'eau',
      massKgPerSecond: 0.9982 * LOCK.pumpLps,
      velocityMPerSecond: [0, -1.2, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
      enabled: true,
    },
  ],
  bodies: [
    {
      id: 'bateau',
      shape: { kind: 'sphere', radiusMetres: DUCK_RADIUS },
      transform: {
        position: [0.135, (lowerWater + 1.5) * DX, 0.012],
        orientation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      friction: 0.5,
      massKg: DUCK_MASS,
      pbrMaterialId: 'canard',
      velocityMPerSecond: [0, 0, 0],
      angularVelocityRadPerSecond: [0, 0, 0],
    },
  ],
  pbrMaterials: [
    {
      id: 'canard',
      baseColorLinear: [1, 0.7, 0.03, 1],
      roughness: 0.35,
      metalness: 0,
      ior: 1.5,
      transmission: 0,
    },
  ],
  drains: [
    {
      id: 'bonde',
      bounds: { min: [0.15, 0, -0.045], max: [0.21, 0.014, -0.005] },
      enabled: true,
    },
  ],
  initialFluidRegions: [
    region('amont', at(0, SILL, 0), at(UPPER[0], UPPER_WATER, NZ)),
    region('sas', at(UPPER[1], 0, WALL[1]), at(LOWER[0], lowerWater, NZ)),
    region('aval', at(LOWER[1], 0, 0), [half.x, lowerWater * DX, half.z]),
  ],
} as unknown as SceneDoc4;
