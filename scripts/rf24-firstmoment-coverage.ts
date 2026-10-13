import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { solidDiskP2g2d } from '../src/next/mpm/solidDiskTransfer2d';

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) {
  throw Error('Usage: vite-node scripts/rf24-firstmoment-coverage.ts --output path');
}
const dx = 0.05, radius = 0.15, nodeWidth = 25, nodeHeight = 25;
const origin = [-0.6, -0.6] as const;
const offsets = [0.001, 0.005, 0.0125, 0.025, 0.05] as const;
const angles = 72;
const hasConvexSupport = (position: readonly [number, number]): boolean => {
  const bx = Math.floor((position[0] - origin[0]) / dx - 0.5 + 1e-9);
  const by = Math.floor((position[1] - origin[1]) / dx - 0.5 + 1e-9);
  const nodes: [number, number][] = [];
  for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
    const x = origin[0] + (bx + ox) * dx;
    const y = origin[1] + (by + oy) * dx;
    if (Math.hypot(x, y) >= radius - dx * 1e-9) nodes.push([x, y]);
  }
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    for (let k = j + 1; k < nodes.length; k++) {
      const a = nodes[i], b = nodes[j], c = nodes[k];
      const determinant = (b[0] - a[0]) * (c[1] - a[1])
        - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(determinant) < dx * dx * 1e-10) continue;
      const bxWeight = ((position[0] - a[0]) * (c[1] - a[1])
        - (position[1] - a[1]) * (c[0] - a[0])) / determinant;
      const cxWeight = ((b[0] - a[0]) * (position[1] - a[1])
        - (b[1] - a[1]) * (position[0] - a[0])) / determinant;
      const axWeight = 1 - bxWeight - cxWeight;
      if (Math.min(axWeight, bxWeight, cxWeight) >= -1e-10) return true;
    }
  }
  return false;
};
const rows = [];
let coordinateFrameDisagreements = 0;
let maximumCoordinateFrameWeightError = 0;
for (const offset of offsets) {
  let supported = 0, unsupported = 0, activeSets = 0, triangleFallbacks = 0;
  let geometricSupported = 0, solverFailures = 0, falseSupports = 0;
  let unexpectedFailures = 0;
  let maximumFirstMomentErrorMetres = 0, maximumOrbitalError = 0;
  let maximumWeightChange = 0;
  const failures: { angleDegrees: number; position: readonly [number, number]; reason: string }[] = [];
  for (let angleIndex = 0; angleIndex < angles; angleIndex++) {
    const angle = 2 * Math.PI * angleIndex / angles;
    const position = [(radius + offset) * Math.cos(angle),
      (radius + offset) * Math.sin(angle)] as const;
    const particle = { position, velocity: [0.7, -0.2] as const, mass: 0.25 };
    const input = { nodeWidth, nodeHeight, origin, dx,
      disk: { center: [0, 0] as const, radius }, particles: [particle] };
    const geometryAllowsPositiveStencil = hasConvexSupport(position);
    if (geometryAllowsPositiveStencil) geometricSupported++;
    const shifted = { ...input, origin: [origin[0] + 1, origin[1] + 1] as const,
      disk: { center: [1, 1] as const, radius },
      particles: [{ ...particle, position: [position[0] + 1,
        position[1] + 1] as const }] };
    let result: ReturnType<typeof solidDiskP2g2d> | undefined;
    let shiftedResult: ReturnType<typeof solidDiskP2g2d> | undefined;
    let reason = '', shiftedReason = '';
    try { result = solidDiskP2g2d(input); }
    catch (error) { reason = error instanceof Error ? error.message : String(error); }
    try { shiftedResult = solidDiskP2g2d(shifted); }
    catch (error) { shiftedReason = error instanceof Error ? error.message : String(error); }
    if (!!result !== !!shiftedResult || reason !== shiftedReason) {
      coordinateFrameDisagreements++;
    }
    if (result && shiftedResult) {
      for (let index = 0; index < result.stencils[0].length; index++) {
        maximumCoordinateFrameWeightError = Math.max(maximumCoordinateFrameWeightError,
          Math.abs(result.stencils[0][index].weight
            - shiftedResult.stencils[0][index].weight));
      }
    }
    if (geometryAllowsPositiveStencil && !result) solverFailures++;
    if (!geometryAllowsPositiveStencil && result) falseSupports++;
    if (!result && !reason.includes('no positive stencil')) unexpectedFailures++;
    if (!result) {
      unsupported++;
      if (failures.length < 3) failures.push({ angleDegrees: angleIndex * 360 / angles,
        position, reason });
      continue;
    }
    supported++;
    activeSets += result.activeSetCorrections;
    triangleFallbacks += result.triangleFallbackCorrections;
    maximumFirstMomentErrorMetres = Math.max(maximumFirstMomentErrorMetres,
      result.maximumFirstMomentErrorMetres);
    maximumOrbitalError = Math.max(maximumOrbitalError,
      Math.abs(result.orbitalAngularMomentumResidual));
    maximumWeightChange = Math.max(maximumWeightChange, result.maximumWeightChange);
  }
  rows.push({ offsetMetres: offset, samples: angles, supported, unsupported,
    geometricSupported, solverFailures, falseSupports, unexpectedFailures, activeSets,
    triangleFallbacks, maximumFirstMomentErrorMetres, maximumOrbitalError,
    maximumWeightChange, failures });
}
const sources = ['../src/next/mpm/solidDiskTransfer2d.ts', './rf24-firstmoment-coverage.ts']
  .map(path => ({ path: path.replace(/^\.\.\//, '').replace(/^\.\//, 'scripts/'),
    sha256: createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex') }));
const report = { kind: 'rf24-positive-first-moment-coverage-v1', units: 'SI',
  fixture: { nodeWidth, nodeHeight, origin, dx, radius, angles,
    velocityMetresPerSecond: [0.7, -0.2], massKg: 0.25 },
  rows, coordinateFrameDisagreements, maximumCoordinateFrameWeightError,
  provenance: { runtime: { node: process.version, platform: process.platform,
    architecture: process.arch }, sources } };
if (coordinateFrameDisagreements || maximumCoordinateFrameWeightError > 1e-9
  || rows.some(row => row.supported + row.unsupported !== angles
  || row.supported === 0 || row.geometricSupported !== row.supported
  || row.solverFailures || row.falseSupports || row.unexpectedFailures
  || row.maximumFirstMomentErrorMetres > 1e-10 || row.maximumOrbitalError > 1e-10)
  || !rows.some(row => row.unsupported > 0)) {
  throw Error('RF-24 first-moment coverage outside its bound');
}
mkdirSync(dirname(args[1]), { recursive: true });
writeFileSync(args[1], `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output: args[1], rows, coordinateFrameDisagreements,
  maximumCoordinateFrameWeightError }));
