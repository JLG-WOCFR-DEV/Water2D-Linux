import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-cut-cell-geometry-study.mjs <output.json>');
const rho = 1000, g = 9.81, radius = 0.12, exactArea = Math.PI * radius * radius;
const cases = [];
for (const dx of [0.04, 0.02, 0.01]) {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx);
  const xEdges = Array.from({ length: nx + 1 }, (_, x) => -0.4 + x * dx);
  const yEdges = Array.from({ length: ny + 1 }, (_, y) => -0.36 + y * dx);
  for (const [phaseX, phaseY] of [[0, 0], [0.25, 0], [0, 0.25], [0.25, 0.25]]) {
    const cx = phaseX * dx, cy = phaseY * dx;
    let blockedArea = 0, cutCells = 0, force = 0, forceCentroid = 0, forceLinear = 0;
    let interfaceProjectedYArea = 0;
    let maximumFaceMismatch = 0;
    let mismatchFace = null;
    const geometry = [];
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const x0 = xEdges[x], y0 = yEdges[y];
      const cell = circleCellGeometry(x0, y0, xEdges[x + 1], yEdges[y + 1], cx, cy, radius);
      geometry.push(cell);
      blockedArea += cell.blockedArea;
      if (cell.fluidArea > 1e-12 && cell.blockedArea > 1e-12) cutCells++;
      if (cell.fluidArea > 1e-12 && cell.blockedArea > 1e-12) {
        const length = Math.hypot(cell.bodyNormalIntegralX, cell.bodyNormalIntegralY);
        if (length > 1e-12) interfaceProjectedYArea += dx * cell.bodyNormalIntegralY ** 2 / (2 * length);
      }
      const pressureAtCellCenter = rho * g * (0.28 - (y0 + 0.5 * dx));
      force += pressureAtCellCenter * cell.bodyNormalIntegralY;
      const interfaceYMoment = cell.fluidArea
        - (yEdges[y + 1] * cell.topOpen - y0 * cell.bottomOpen);
      forceLinear += rho * g * (0.28 * cell.bodyNormalIntegralY - interfaceYMoment);
      if (cell.fluidArea > 1e-12) {
        assert.ok(cell.fluidCentroidY >= y0 - 1e-8
          && cell.fluidCentroidY <= yEdges[y + 1] + 1e-8);
        forceCentroid += rho * g * (0.28 - cell.fluidCentroidY)
          * cell.bodyNormalIntegralY;
      }
      if (x > 0) {
        const difference = Math.abs(geometry[y * nx + x - 1].rightOpen - cell.leftOpen);
        if (difference > maximumFaceMismatch) {
          maximumFaceMismatch = difference;
          mismatchFace = { axis: 'x', x, y, left: geometry[y * nx + x - 1].rightOpen,
            right: cell.leftOpen };
        }
      }
      if (y > 0) {
        const difference = Math.abs(geometry[(y - 1) * nx + x].topOpen - cell.bottomOpen);
        if (difference > maximumFaceMismatch) {
          maximumFaceMismatch = difference;
          mismatchFace = { axis: 'y', x, y, below: geometry[(y - 1) * nx + x].topOpen,
            above: cell.bottomOpen };
        }
      }
    }
    let exactDynamicYArea = 0, modeledFaceYArea = 0, bottomWallDualArea = 0;
    let blockedFaceDualArea = 0;
    for (let y = 0; y <= ny; y++) for (let x = 0; x < nx; x++) {
      const faceY = yEdges[y];
      const lower = y === 0 ? faceY : (yEdges[y - 1] + faceY) / 2;
      const upper = y === ny ? faceY : (faceY + yEdges[y + 1]) / 2;
      const dual = circleCellGeometry(xEdges[x], lower, xEdges[x + 1], upper,
        cx, cy, radius).fluidArea;
      if (y === 0) bottomWallDualArea += dual;
      else exactDynamicYArea += dual;
      if (y > 0) {
        const aperture = geometry[(y - 1) * nx + x].topOpen;
        modeledFaceYArea += aperture * (upper - lower);
        if (aperture <= 1e-12) blockedFaceDualArea += dual;
      }
    }
    const areaRelativeError = (blockedArea - exactArea) / exactArea;
    const hydrostaticForceRelativeError = (force - rho * g * exactArea) / (rho * g * exactArea);
    const centroidForceRelativeError = (forceCentroid - rho * g * exactArea) / (rho * g * exactArea);
    const linearForceRelativeError = (forceLinear - rho * g * exactArea) / (rho * g * exactArea);
    const fluidArea = (xEdges[nx] - xEdges[0]) * (yEdges[ny] - yEdges[0]) - blockedArea;
    const modeledAreaBias = modeledFaceYArea - exactDynamicYArea;
    const contactAreaBias = modeledAreaBias + interfaceProjectedYArea;
    assert.ok(Math.abs(areaRelativeError) < 1e-7);
    assert.ok(Math.abs(exactDynamicYArea + bottomWallDualArea - fluidArea) < 1e-8);
    assert.ok(maximumFaceMismatch < 1e-12, JSON.stringify({ dx, phaseX, phaseY,
      maximumFaceMismatch, mismatchFace }));
    assert.ok(Math.abs(linearForceRelativeError) < 1e-7);
    assert.ok(cutCells > 0);
    cases.push({ dx, phaseX, phaseY, cutCells, blockedArea, areaRelativeError,
      maximumFaceMismatch, hydrostaticForceRelativeError, centroidForceRelativeError,
      linearForceRelativeError, exactDynamicYArea, modeledFaceYArea,
      interfaceProjectedYArea, blockedFaceDualArea, modeledAreaBias, contactAreaBias });
  }
}
const report = { kind: 'rf24-circle-cut-cell-geometry', exactArea, cases };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
