import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// « Le siphon » (30 December): the last of the water circuits, an intermittent siphon (Tantalus's cup) cut open by the
// front pane. A pump fills the vessel, always at the same rate. The water climbs in the pipe, passes the crest, and falls
// on the other side in a sheet until it fills the falling leg; the whole column then pulls, faster than the pump gives.
// The vessel empties below the crest and down to the intake's lip, air gets in, the column breaks and all begins again.
// Nothing commands it: neither a clock nor a rule about levels. It needs air shut in by water to keep its volume
// (`world.sealedAir`, apic/SealedAir.ts); with every hollow at the sky's pressure the column let go at the crest.
// Laid on the 7 mm grid of the 65 k quality as the other circuits are (circuitScene.ts): 65 536 × (7 mm)³ / 8 = 2.810 L,
// every box face 0.2 mm beyond a grid plane.
// Measured on the GTX 1070 (journal/siphon-2026-12.md): a cycle of about 27 s, 0.26 L/s at best through the pipe. Below
// 0.07 L/s the pump never fills the falling leg and the water only runs over the crest; above 0.12 L/s, with the lip two
// cells lower, water and air go on through the intake together and the column never quite breaks. Real siphons have both
// limits.
// Flow of a siphon, its height and its break: A. Boatwright, S. Hughes, J. Barry, « The height limit of a siphon »,
// Scientific Reports 5, 16790 (2015), https://doi.org/10.1038/srep16790 (consulted 2026-12-30).
const DX = 0.007;
export const SIPHON_ID = 'siphon';
export const SIPHON_DX_METRES = DX;

const NX = 72,
  NY = 48,
  NZ = 16,
  BASE = 12, // the outlet's sill
  FLOOR = 18, // of the vessel
  LIP = 23, // of the intake: under it the siphon draws air
  CREST = 30,
  ROOF = 33, // of the passage over the crest
  TOP = 35,
  VESSEL = 18,
  RISE = [20, 23], // the rising leg
  FALL = [25, 28], // the falling leg
  GATE = [28, 30],
  BACK = 10, // the pipe goes from here to the front pane, along z
  OPENINGS = [0, 2, 3],
  // As though the vessel had just been filled, the pipe still behind: the column starts within a few seconds, where the
  // pump alone would take ten to bring the water there.
  UPPER = 33, // initial surface of the vessel
  RISEN = 29, // of the water in the pipe, under the crest
  beyond = 0.0002;

const half = { x: (NX / 2) * DX, z: (NZ / 2) * DX };
/** Metres from cells: x and z from the tank's corner, y from its floor. */
const at = (x: number, y: number, z: number) => [x * DX - half.x, y * DX, z * DX - half.z];
const tank = { min: at(0, 0, 0), max: at(NX, NY, NZ) };

const upperCells =
    (VESSEL * (UPPER - FLOOR) + (RISE[0] - VESSEL) * (LIP - FLOOR)) * NZ +
    (RISE[1] - RISE[0]) * (RISEN - FLOOR) * (NZ - BACK),
  lowerCells = 65_536 / 8 - upperCells;
export const SIPHON = {
  openingsMetres: OPENINGS.map((cells) => cells * DX),
  sillMetres: BASE * DX,
  floorMetres: FLOOR * DX,
  lipMetres: LIP * DX,
  crestMetres: CREST * DX,
  roofMetres: ROOF * DX,
  topMetres: TOP * DX,
  vesselX: VESSEL * DX - half.x,
  riseX: RISE.map((x) => x * DX - half.x),
  fallX: FALL.map((x) => x * DX - half.x),
  pipeZ: [BACK * DX - half.z, half.z],
  gateX: GATE.map((x) => x * DX - half.x),
  upperMetres: UPPER * DX,
  risenMetres: RISEN * DX,
  lowerMetres: (lowerCells / ((NX - GATE[1]) * NZ)) * DX,
  /** Litres per second given back to the vessel. */
  pumpLps: 0.1,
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
/** A blue dye, as in a demonstration: clear, the water in the pipe could not be told from an empty pipe. */
const TINT = { concentration: 0.35, colorLinear: [0.05, 0.45, 0.95, 1] };
const region = (id: string, min: number[], max: number[]) => ({
  id,
  bounds: { min, max },
  fluidMaterialId: 'eau',
  velocityMPerSecond: [0, 0, 0],
  dyeConcentration: TINT.concentration,
  colorLinear: TINT.colorLinear,
});
const spout = at(8, 44, 8);

export const siphonScene = {
  ...damBreakScene,
  id: SIPHON_ID,
  title: 'Le siphon',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    sealedAir: true,
    valves: [{ colliderId: 'vanne', openingsMetres: SIPHON.openingsMetres, startStop: OPENINGS.length - 1 }],
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.05, 0.25, 0.8] }],
  colliders: [
    box('socle', [0, 0, 0], [GATE[1], BASE, NZ]),
    box('fond', [0, BASE, 0], [FALL[0], FLOOR, NZ]),
    box('cloison', [VESSEL, LIP, 0], [RISE[0], TOP, NZ]),
    box('massif', [RISE[0], FLOOR, 0], [GATE[1], TOP, BACK]),
    box('massif-bas', [FALL[0], BASE, 0], [GATE[1], FLOOR, BACK]),
    box('crete', [RISE[1], FLOOR, BACK], [FALL[0], CREST, NZ]),
    box('voute', [RISE[0], ROOF, BACK], [GATE[0], TOP, NZ]),
    box('vanne', [GATE[0], BASE, BACK], [GATE[1], TOP, NZ]),
  ],
  emitters: [
    {
      id: 'pompe',
      bounds: { min: spout.map((v) => v - 0.001), max: spout.map((v) => v + 0.001) },
      fluidMaterialId: 'eau',
      massKgPerSecond: 0.9982 * SIPHON.pumpLps,
      velocityMPerSecond: [0, -1.2, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
      enabled: true,
    },
  ],
  bodies: [],
  drains: [
    {
      id: 'bonde',
      bounds: { min: [half.x - 0.1, 0, -0.015], max: [half.x - 0.03, 0.012, 0.015] },
      enabled: true,
    },
  ],
  initialFluidRegions: [
    region('cuve', at(0, FLOOR, 0), at(VESSEL, UPPER, NZ)),
    region('entree', at(VESSEL, FLOOR, 0), at(RISE[0], LIP, NZ)),
    region('montee', at(RISE[0], FLOOR, BACK), at(RISE[1], RISEN, NZ)),
    region('bas', at(GATE[1], 0, 0), [half.x, SIPHON.lowerMetres, half.z]),
  ],
} as unknown as SceneDoc4;
