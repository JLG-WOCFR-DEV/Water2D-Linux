import type { SceneDoc4 } from '../../scene-v2/types';
import { damBreakScene } from './flowScenes';

// Lot 3 « Vases communicants » (10 December): a glass tank cut in two by a partition with one hole at its foot, 3.2 cm
// wide and 1.6 cm high. The left branch starts at 16 cm, the right at 5.5 cm; water runs through the hole until both
// surfaces stand at the same height, 10.8 cm, within 3 mm by 10 s (a full-width passage levelled them in half a second,
// too fast to watch; the first 1.6 cm square hole took a minute, 13 s per e-fold, O3 on 10 December). At rest the pressure at the same depth is the same in both branches, rho g h, whatever their
// shapes: Pascal's principle and hydrostatics, which the pressure probe (View menu) reads. Water at 20 C as elsewhere.
// Laid on the grid of the default 65 k tier as the fountain is (journal/fontaine.md): the water volume makes the cell
// exactly 8 mm (65 536 x (8 mm)³ / 8 = 4.194 L); the tank is 40 x 30 x 16 cells; the partition is two cells thick, made
// of three boxes around the hole, and each box face lies 0.2 mm beyond a grid plane, so that a cut cell is almost empty
// rather than almost full (a cell nearly full of solid traps particles). Slip boundary, friction 0, as
// fixedObstacles.ts supports.
// Hydrostatics, p = p0 + rho g h: OpenStax / Rice University, University Physics Vol. 1, 2016, §14.2 « Measuring
// Pressure », https://openstax.org/books/university-physics-volume-1/pages/14-2-measuring-pressure (consulted
// 2026-12-10).
const DX = 0.008;
export const VASES_DX_METRES = DX;
const half = { x: 20 * DX, z: 8 * DX },
  height = 30 * DX,
  hole = 2 * DX, // height of the hole at the foot of the partition
  holeWidth = 4 * DX, // its width across the tank, centred
  wall = DX, // half thickness of the partition
  beyond = 0.0002;
const tank = { min: [-half.x, 0, -half.z], max: [half.x, height, half.z] };
// Total water exactly 4.194304 L: the hole full, then the two branches from the floor.
const total = (65_536 * DX ** 3) / 8,
  holeVolume = 2 * wall * hole * holeWidth,
  branchArea = (half.x - wall) * 2 * half.z,
  left = 0.16,
  right = (total - holeVolume) / branchArea - left;
export const VASES_LEVELS = { left, right, rest: (left + right) / 2, hole, holeWidth };

const region = (id: string, min: number[], max: number[]) => ({
  id,
  bounds: { min, max },
  fluidMaterialId: 'eau',
  velocityMPerSecond: [0, 0, 0],
  dyeConcentration: 0,
  colorLinear: [0, 0, 0, 0],
});
// A box from its min and max corners, each pushed 0.2 mm outwards (beyond its grid plane).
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
export const vasesScene = {
  ...damBreakScene,
  id: 'vases-communicants',
  title: 'Vases communicants',
  tank: { bounds: tank, wallThicknessMetres: 0.005 },
  // O3: a scale on each side of the partition, numbers away from it: the two levels read side by side.
  world: {
    ...damBreakScene.world,
    bounds: tank,
    tankTopBoundary: 'open',
    levelMarks: {
      stepMetres: 0.01,
      majorEvery: 5,
      scales: [
        { xMetres: -wall - 0.02, labelSide: 'left' },
        { xMetres: wall + 0.02, labelSide: 'right' },
      ],
    },
  },
  cameras: [{ ...damBreakScene.cameras[0], position: [0.1, 0.25, 0.75] }],
  colliders: [
    box('cloison-arriere', [-wall, 0, -half.z], [wall, height, -holeWidth / 2]),
    box('cloison-avant', [-wall, 0, holeWidth / 2], [wall, height, half.z]),
    box('cloison-linteau', [-wall, hole, -holeWidth / 2], [wall, height, holeWidth / 2]),
  ],
  initialFluidRegions: [
    region('trou', [-wall, 0, -holeWidth / 2], [wall, hole, holeWidth / 2]),
    region('branche-gauche', [-half.x, 0, -half.z], [-wall, left, half.z]),
    region('branche-droite', [wall, 0, -half.z], [half.x, right, half.z]),
  ],
} as unknown as SceneDoc4;
