import { openTankWorldCells3d,
  projectOpenTankWorldFaces3d } from '../tests/oracles/mpmOpenTankWorldProjection3d';

const walls = { min: [0.5, 0.8, 0.5], max: [1.53, 1.5, 1.5],
  openTop: true } as const;
const topology = openTankWorldCells3d([0, 0, 0], [2, 2, 2], walls);
const cell = (x: number, y: number, z: number) => (z * 3 + y) * 3 + x;
const dtSeconds = 1 / 120;
const densityKgPerCubicMetre = 1000;
const neumann = projectOpenTankWorldFaces3d({ topology,
  fluidCell: new Uint8Array(topology.cellVolumeCubicMetres.length).fill(1),
  initialFaceVelocity: Float64Array.from(topology.faces, (face, index) =>
    face.open ? Math.sin(index + 1) : 0), densityKgPerCubicMetre,
  dtSeconds });
const fluidCell = new Uint8Array(topology.cellVolumeCubicMetres.length);
fluidCell[cell(1, 1, 1)] = 1;
const rimFace = topology.faces.findIndex(face => face.axis === 1
  && face.plane === walls.max[1]
  && face.firstCell === cell(1, 1, 1)
  && face.secondCell === cell(1, 2, 1));
if (rimFace < 0 || !topology.faces[rimFace].open)
  throw new RangeError('Missing open rim face');
const initialFaceVelocity = new Float64Array(topology.faces.length);
initialFaceVelocity[rimFace] = 0.3;
const freeSurface = projectOpenTankWorldFaces3d({ topology, fluidCell,
  initialFaceVelocity, densityKgPerCubicMetre, dtSeconds });
console.log(JSON.stringify({ method: 'one disjoint cubic world, fixed binary water mask',
  worldVolumeM3: topology.cellVolumeCubicMetres.reduce((sum, volume) =>
    sum + volume, 0),
  neumann: { cells: topology.cellVolumeCubicMetres.length,
    faces: topology.faces.length, pinnedComponents: neumann.pinnedComponents,
    residualM3PerS: neumann.maximumFluidFluxResidualCubicMetresPerSecond,
    faceEnergyBeforeJ: neumann.kineticEnergyBeforeJ,
    faceEnergyAfterJ: neumann.kineticEnergyAfterJ,
    pressureWorkJ: neumann.pressureWorkJ },
  freeSurface: { waterVolumeM3: topology.cellVolumeCubicMetres[cell(1, 1, 1)],
    rimFaceAreaM2: topology.faces[rimFace].areaSquareMetres,
    rimFaceMassKg: freeSurface.faceMassKg[rimFace],
    pressurePa: freeSurface.pressurePa[cell(1, 1, 1)],
    residualM3PerS: freeSurface.maximumFluidFluxResidualCubicMetresPerSecond,
    faceEnergyBeforeJ: freeSurface.kineticEnergyBeforeJ,
    faceEnergyAfterJ: freeSurface.kineticEnergyAfterJ } }, null, 2));
