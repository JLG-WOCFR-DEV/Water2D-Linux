import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// Lot 3 « Jets de Torricelli » (10 December): a reservoir whose front wall has three holes, 2.4 cm high and 3.6 cm wide,
// their bottoms 1.8, 7.2 and 12.6 cm above the floor. Each hole lets out a jet at about v = sqrt(2 g h), h the depth
// of the hole under the surface: the deeper the hole, the faster the jet. Where it lands, R = 2 sqrt(h y) from the wall
// (y the height of the hole), the middle hole reaches farthest here. A drain on the basin floor takes the water back to
// two spouts above the reservoir (the fountain's pump, `pump.wgsl`), which keeps its level near 17 cm.
// Laid on the grid of the default 65 k tier as the fountain is (journal/fontaine.md): all the water starts in the
// reservoir and makes the cell exactly 6 mm (65 536 x (6 mm)³ / 8 = 1.769 L, 19.5 cm deep); the tank is 62 x 40 x 14
// cells; the wall is two cells thick, six boxes around the holes, each face 0.2 mm beyond a grid plane (a cell nearly
// full of solid traps particles). Holes of 4 x 6 cells, so the jets read at this distance; one cell makes a dotted jet
// (journal/canard-jet.md). Measured on the GTX 1070 (10 December): the jets leave at 0.88, 0.67 and 0.40 m/s, about
// 55 % of sqrt(2 g h) in the same order, about 0.95 L/s together. The spouts ask 0.5 L/s each, more than that, so the
// reservoir is fed as fast as the drain receives water: the pump starves rather than overfills, and shares what it has
// between them. A third spout (until 16 December) got almost nothing and dripped, drawn as a slab (R19); given its
// share, its stream 2.5 cm from the drilled wall stopped the top jet after about 20 s. The drain keeps 3 cm from the
// end walls.
// Torricelli's law and the range of the jets: OpenStax / Rice University, University Physics Vol. 1, 2016, §14.6
// « Bernoulli's Equation », https://openstax.org/books/university-physics-volume-1/pages/14-6-bernoullis-equation
// (consulted 2026-12-10).
const DX = 0.006;
export const TORRICELLI_DX_METRES = DX;
const half = { x: 31 * DX, z: 7 * DX },
  height = 40 * DX,
  reservoir = 18 * DX, // inside width
  wall = 2 * DX,
  holeHeight = 4 * DX,
  holeWidth = 6 * DX,
  beyond = 0.0002;
const tank = { min: [-half.x, 0, -half.z], max: [half.x, height, half.z] };
const wallMin = -half.x + reservoir,
  wallMax = wallMin + wall;
/** Hole bottoms, in cells above the floor. */
const HOLE_CELLS = [3, 12, 21];
const WALL_TOP_CELLS = 40;
export const TORRICELLI_HOLES = HOLE_CELLS.map((cells) => ({
  bottomMetres: cells * DX,
  centreMetres: cells * DX + holeHeight / 2,
  heightMetres: holeHeight,
  widthMetres: holeWidth,
}));
const total = (65_536 * DX ** 3) / 8;
export const TORRICELLI_LEVEL = total / (reservoir * 2 * half.z);
export const TORRICELLI_WALL_X = wallMax;

const box = (id: string, min: number[], max: number[]) => {
  const lo = min.map((v) => v - beyond),
    hi = max.map((v) => v + beyond);
  return {
    id,
    shape: { kind: 'box', halfExtentMetres: hi.map((v, a) => (v - lo[a]) / 2) },
    transform: { position: hi.map((v, a) => (v + lo[a]) / 2), orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
    friction: 0,
  };
};
const column = [0, ...HOLE_CELLS.map((c) => c + holeHeight / DX)].map((start, i) => {
  const end = i < HOLE_CELLS.length ? HOLE_CELLS[i] : WALL_TOP_CELLS;
  return box(`paroi-${i}`, [wallMin, start * DX, -holeWidth / 2], [wallMax, end * DX, holeWidth / 2]);
});
// R19: each spout is drawn as a chrome arm out of the back pane, the water leaving through the underside of its end (a
// shower arm) as wide as the stream (0.5 L/s at 1.8 m/s: 9.4 mm of radius). Its bottom is at the emitter; it reaches
// one radius past the stream, which falls from z = 0. Presentation only; drawn one time step of flight lower, where the
// water appears (`ScenePipe.emitterId`): 1.5 cm at 1/120 s puts its top 4 mm under the rim, 3 cm at 1/60 s (Haute).
const PIPE_RADIUS = 0.01,
  PIPE_AXIS_Y = 0.231 + PIPE_RADIUS;
const pipe = (x: number, i: number) => ({
  emitterId: `bec-${i + 1}`,
  baseMetres: [x, PIPE_AXIS_Y, -half.z],
  direction: [0, 0, 1],
  wallNormal: [0, 0, 1],
  lengthMetres: half.z + PIPE_RADIUS,
  radiusMetres: PIPE_RADIUS,
  flange: 1.2,
});
const SPOUT_X = [-half.x + 0.025, -half.x + reservoir / 2];
const spout = (id: string, x: number) => ({
  id,
  bounds: { min: [x - 0.001, 0.23, -0.001], max: [x + 0.001, 0.232, 0.001] },
  fluidMaterialId: 'eau',
  massKgPerSecond: 0.4991,
  velocityMPerSecond: [0, -1.8, 0],
  dyeConcentration: 0,
  colorLinear: [0, 0, 0, 0],
  enabled: true,
});
export const torricelliScene = {
  ...damBreakScene,
  id: 'jets-torricelli',
  title: 'Jets de Torricelli',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  // O3: a scale on the reservoir beside the drilled wall: the depth of each hole under the surface reads off it.
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'closed',
    levelMarks: {
      stepMetres: 0.01,
      majorEvery: 5,
      scales: [{ xMetres: wallMin - 0.012, labelSide: 'left' }],
    },
    pipes: SPOUT_X.map(pipe),
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.05, 0.2, 0.7] }],
  colliders: [
    box('paroi-arriere', [wallMin, 0, -half.z], [wallMax, WALL_TOP_CELLS * DX, -holeWidth / 2]),
    box('paroi-avant', [wallMin, 0, holeWidth / 2], [wallMax, WALL_TOP_CELLS * DX, half.z]),
    ...column,
  ],
  emitters: SPOUT_X.map((x, i) => spout(`bec-${i + 1}`, x)),
  drains: [
    {
      id: 'bonde',
      bounds: { min: [wallMax + 0.03, 0, -0.015], max: [half.x - 0.03, 0.012, 0.015] },
      enabled: true,
    },
  ],
  initialFluidRegions: [
    {
      id: 'reservoir',
      bounds: { min: [-half.x, 0, -half.z], max: [wallMin, TORRICELLI_LEVEL, half.z] },
      fluidMaterialId: 'eau',
      velocityMPerSecond: [0, 0, 0],
      dyeConcentration: 0,
      colorLinear: [0, 0, 0, 0],
    },
  ],
} as unknown as SceneDoc4;
