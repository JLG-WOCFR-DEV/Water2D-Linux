import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// K8 « La vanne » (25 December): a first water circuit. A high basin stands on a block; its water leaves by a shaft in
// its floor, turns a right angle into a short duct and comes out over a low basin, through a sluice gate. A drain in the
// low basin and a pump bring it back above the high one, always at the same rate: the gate therefore sets the level. Shut,
// the high basin fills and runs over the wall; opened a little, its water stands high enough to push the pump's flow
// through the gap; wide open, it stands low. In steady flow Q = C a w sqrt(2 g h) (a: opening, w: width, h: head over
// the opening), so h goes as 1 / a².
// Laid on the grid of the default 65 k tier as the fountain is (journal/fontaine.md): the water makes the cell exactly
// 7 mm (65 536 x (7 mm)³ / 8 = 2.810 L); the tank is 50 x 46 x 16 cells; every box face stands 0.2 mm beyond a grid
// plane, the gate's too at each of its stops, one cell apart. The shaft and the duct run along the front pane, so that
// the water in them is seen.
// Measured on the GTX 1070 (25 December, scripts/circuit-check.mjs), the pump at 0.5 L/s, the high basin's surface once
// settled: shut and 1.4 cm, over the wall (26.6 cm); 2.1 cm, 26.4; 2.8 cm, 22.4; 3.5 cm, 20.2; 4.2 cm, 19.4. The flow
// under the gate is then the pump's (0.45 to 0.54 L/s), about half what a real gate of this size lets through at that
// head (C = 0.6): at 7 mm the walls slow the water, as they do Torricelli's jets.
// With the paddle wheel in the way the levels stand higher: 27.3 cm at 2.1 cm, 23.8 at 2.8, 21.9 at 3.5.
// Flow under a sluice gate: OpenStax / Rice University, University Physics Vol. 1, 2016, §14.6 « Bernoulli's Equation »,
// https://openstax.org/books/university-physics-volume-1/pages/14-6-bernoullis-equation (consulted 2026-12-25).
const DX = 0.007;
export const CIRCUIT_ID = 'vanne';
export const CIRCUIT_DX_METRES = DX;
const NX = 50,
  NY = 46,
  NZ = 16,
  BASE = 14, // under the duct
  FLOOR = 22, // of the high basin
  ROOF = 20, // of the duct
  SHAFT = [2, 8], // the shaft, along x
  WALL = [14, 16],
  DUCT_BACK = 11, // the duct and the shaft go from here to the front pane, along z
  WALL_TOP = 38,
  // The gap under the gate at each stop. One cell lets nothing through: the grid cannot carry a flow in it.
  OPENINGS = [0, 2, 3, 4, 5, 6],
  UPPER = 33, // initial surface of the high basin
  beyond = 0.0002;
const half = { x: (NX / 2) * DX, z: (NZ / 2) * DX };
/** Metres from cells: x and z from the tank's corner, y from its floor. */
const at = (x: number, y: number, z: number) => [x * DX - half.x, y * DX, z * DX - half.z];
const tank = { min: at(0, 0, 0), max: at(NX, NY, NZ) };

/** Water cells: the high basin, the shaft and the duct, and what is left in the low basin. */
const widthCells = NZ - DUCT_BACK,
  upperCells = WALL[0] * NZ * (UPPER - FLOOR),
  shaftCells = (SHAFT[1] - SHAFT[0]) * widthCells * (FLOOR - BASE),
  ductCells = (WALL[0] - SHAFT[1]) * widthCells * (ROOF - BASE),
  lowerCells = 65_536 / 8 - upperCells - shaftCells - ductCells;
export const CIRCUIT = {
  openingsMetres: OPENINGS.map((cells) => cells * DX),
  widthMetres: widthCells * DX,
  sillMetres: BASE * DX,
  gateX: [WALL[0] * DX - half.x, WALL[1] * DX - half.x] as const,
  gateZ: [DUCT_BACK * DX - half.z, half.z] as const,
  upperFloorMetres: FLOOR * DX,
  upperMetres: UPPER * DX,
  wallTopMetres: WALL_TOP * DX,
  lowerMetres: (lowerCells / ((NX - WALL[1]) * NZ)) * DX,
  /** Litres per second given back to the high basin. */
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
// The paddle wheel, on its axle under the gate, in the water that comes out: oak, 720 kg/m³. Every opening turns it. As
// drawn it reaches 1.45 radii around its axle and 0.77 along it: 1 mm from the front pane.
const WHEEL_RADIUS = 0.03,
  OAK = [0.3763, 0.1812, 0.0685, 1];
const spout = at(11, 42, 6);
export const circuitScene = {
  ...damBreakScene,
  id: CIRCUIT_ID,
  title: 'La vanne',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    valves: [{ colliderId: 'vanne', openingsMetres: CIRCUIT.openingsMetres, startStop: 3 }],
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.05, 0.25, 0.8] }],
  colliders: [
    box('socle', [0, 0, 0], [WALL[1], BASE, NZ]),
    box('fond-gauche', [0, BASE, 0], [SHAFT[0], FLOOR, NZ]),
    box('fond-droit', [SHAFT[1], ROOF, 0], [WALL[0], FLOOR, NZ]),
    box('fond-arriere', [SHAFT[0], BASE, 0], [WALL[0], FLOOR, DUCT_BACK]),
    box('mur', [WALL[0], BASE, 0], [WALL[1], WALL_TOP, DUCT_BACK]),
    box('vanne', [WALL[0], BASE, DUCT_BACK], [WALL[1], WALL_TOP, NZ]),
  ],
  emitters: [
    {
      id: 'pompe',
      bounds: { min: spout.map((v) => v - 0.001), max: spout.map((v) => v + 0.001) },
      fluidMaterialId: 'eau',
      massKgPerSecond: 0.9982 * CIRCUIT.pumpLps,
      velocityMPerSecond: [0, -1.2, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
      enabled: true,
    },
  ],
  bodies: [
    {
      id: 'roue-a-aubes',
      shape: { kind: 'sphere', radiusMetres: WHEEL_RADIUS },
      transform: { position: [0, 0.075, 0.032], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
      friction: 0.5,
      massKg: 720 * (4 / 3) * Math.PI * WHEEL_RADIUS ** 3,
      pbrMaterialId: 'roue',
      velocityMPerSecond: [0, 0, 0],
      angularVelocityRadPerSecond: [0, 0, 0],
    },
  ],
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
      bounds: { min: [half.x - 0.1, 0, -0.015], max: [half.x - 0.03, 0.012, 0.015] },
      enabled: true,
    },
  ],
  initialFluidRegions: [
    region('haut', at(0, FLOOR, 0), at(WALL[0], UPPER, NZ)),
    region('puits', at(SHAFT[0], BASE, DUCT_BACK), at(SHAFT[1], FLOOR, NZ)),
    region('conduit', at(SHAFT[1], BASE, DUCT_BACK), at(WALL[0], ROOF, NZ)),
    region('bas', at(WALL[1], 0, 0), [half.x, CIRCUIT.lowerMetres, half.z]),
  ],
} as unknown as SceneDoc4;
