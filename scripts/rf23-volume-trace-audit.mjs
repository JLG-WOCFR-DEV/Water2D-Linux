#!/usr/bin/env node
// RF-20/23/31 diagnostic: current MPM volume and iso thresholds on one fixed lattice.
import { readFile, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
if (args.length !== 6 || args[0] !== '--eight' || args[2] !== '--one' || args[4] !== '--output'
  || ![args[1], args[3], args[5]].every(path => path.startsWith('output/'))) {
  throw Error('Usage: --eight output/trace8.json --one output/trace1.json --output output/audit.json');
}
const grid = { origin: [0.5, 0.3, 0.5], dimensions: [85, 75, 60], voxelSize: 0.02,
  supportRadius: 0.12 };
const [nx, ny, nz] = grid.dimensions;
const voxelVolume = grid.voxelSize ** 3;
const cellCount = nx * ny * nz;
const kernelIntegral = 64 * Math.PI * grid.supportRadius ** 3 / 315;
const indexOf = (x, y, z) => (z * ny + y) * nx + x;

function raster(particles) {
  const field = new Float64Array(cellCount);
  for (const particle of particles) {
    const position = particle.positionMetres, volume = particle.currentVolumeM3;
    if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)
      || !Number.isFinite(volume) || volume <= 0) throw Error('Invalid accepted particle volume');
    if (position.some((coordinate, axis) => coordinate - grid.supportRadius < grid.origin[axis]
      || coordinate + grid.supportRadius > grid.origin[axis]
        + grid.dimensions[axis] * grid.voxelSize)) {
      throw Error('Particle kernel extends beyond fixed audit grid');
    }
    const ranges = position.map((coordinate, axis) => [
      Math.max(0, Math.ceil((coordinate - grid.supportRadius - grid.origin[axis]) / grid.voxelSize - 0.5)),
      Math.min(grid.dimensions[axis] - 1,
        Math.floor((coordinate + grid.supportRadius - grid.origin[axis]) / grid.voxelSize - 0.5)),
    ]);
    if (ranges.some(([lower, upper]) => lower > upper)) throw Error('Particle kernel left fixed audit grid');
    for (let z = ranges[2][0]; z <= ranges[2][1]; z++) {
      const dz = grid.origin[2] + (z + 0.5) * grid.voxelSize - position[2];
      for (let y = ranges[1][0]; y <= ranges[1][1]; y++) {
        const dy = grid.origin[1] + (y + 0.5) * grid.voxelSize - position[1];
        for (let x = ranges[0][0]; x <= ranges[0][1]; x++) {
          const dx = grid.origin[0] + (x + 0.5) * grid.voxelSize - position[0];
          const squared = dx * dx + dy * dy + dz * dz;
          if (squared >= grid.supportRadius ** 2) continue;
          field[indexOf(x, y, z)] += volume * (1 - squared / grid.supportRadius ** 2) ** 3
            / kernelIntegral;
        }
      }
    }
  }
  return field;
}

function chooseIso(field, targetCells) {
  const positive = Array.from(field).filter(value => value > 0).sort((a, b) => b - a);
  if (targetCells < 1 || targetCells >= positive.length) throw Error('Target iso lies outside positive support');
  const tied = positive[targetCells - 1];
  let first = targetCells - 1, last = first;
  while (first > 0 && positive[first - 1] === tied) first--;
  while (last + 1 < positive.length && positive[last + 1] === tied) last++;
  const countBefore = first, countAfter = last + 1;
  if (Math.abs(countBefore - targetCells) < Math.abs(countAfter - targetCells)) {
    const above = positive[first - 1];
    return { iso: (above + tied) / 2, cells: countBefore };
  }
  const below = positive[last + 1] ?? 0;
  return { iso: (tied + below) / 2, cells: countAfter };
}

function occupiedCells(field, iso) {
  let count = 0;
  for (const value of field) if (value > iso) count++;
  return count;
}

function audit(label, source) {
  const trace = source?.result?.volumeTrace, surface = source?.result?.route?.surfaceCheckpoints;
  if (!Array.isArray(trace) || trace.length < 5 || trace.length !== surface?.length
    || trace.some((entry, index) => entry.step !== surface[index].step)) {
    throw Error(`${label}: accepted GPU trace and surface checkpoints do not align`);
  }
  const restVolume = trace[0].particles.reduce((sum, particle) => sum + particle.currentVolumeM3, 0);
  const targetCells = Math.round(restVolume / voxelVolume);
  const firstField = raster(trace[0].particles);
  const initialMatch = chooseIso(firstField, targetCells);
  const fixedIso = initialMatch.iso;
  const checkpoints = trace.map(entry => {
    const field = raster(entry.particles), currentVolume = entry.particles
      .reduce((sum, particle) => sum + particle.currentVolumeM3, 0);
    const integral = field.reduce((sum, value) => sum + value, 0) * voxelVolume;
    const matched = chooseIso(field, targetCells);
    const matchedCells = occupiedCells(field, matched.iso);
    if (matchedCells !== matched.cells) throw Error(`${label}: iso selection lost selected cells`);
    const fixedCells = occupiedCells(field, fixedIso);
    return { step: entry.step, elapsedSeconds: entry.elapsedSeconds,
      currentVolumeM3: currentVolume, currentToRestRatio: currentVolume / restVolume,
      kernelIntegralM3: integral, kernelIntegralRelativeError: integral / currentVolume - 1,
      fixedIsoCells: fixedCells, fixedIsoVolumeM3: fixedCells * voxelVolume,
      fixedIsoVolumeToRestRatio: fixedCells * voxelVolume / restVolume,
      fixedIsoCellsToInitialRatio: fixedCells / initialMatch.cells,
      matchedIso: matched.iso, matchedIsoCells: matchedCells,
      matchedIsoQuantizationCells: matchedCells - targetCells };
  });
  return { label, particleCount: trace[0].particles.length, restVolumeM3: restVolume,
    targetCells, initialMatchedCells: initialMatch.cells,
    initialQuantizationCells: initialMatch.cells - targetCells, fixedIso,
    minCurrentToRest: Math.min(...checkpoints.map(item => item.currentToRestRatio)),
    maxCurrentToRest: Math.max(...checkpoints.map(item => item.currentToRestRatio)),
    maxKernelIntegralError: Math.max(...checkpoints.map(item => Math.abs(item.kernelIntegralRelativeError))),
    minFixedIsoVolumeToRest: Math.min(...checkpoints.map(item => item.fixedIsoVolumeToRestRatio)),
    maxFixedIsoVolumeToRest: Math.max(...checkpoints.map(item => item.fixedIsoVolumeToRestRatio)),
    checkpoints };
}

const [eight, one] = await Promise.all([args[1], args[3]].map(async path => JSON.parse(await readFile(path, 'utf8'))));
const result = { task: 'RF-20/23/31 current-volume and iso audit', grid,
  cases: [audit('eight', eight), audit('one', one)],
  limitation: 'Fixed voxel occupancy is not a marching-cubes volume or visual temporal-continuity proof.' };
await writeFile(args[5], JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ cases: result.cases.map(({ label, minCurrentToRest, maxCurrentToRest,
  minFixedIsoVolumeToRest, maxFixedIsoVolumeToRest, maxKernelIntegralError }) => ({ label,
  minCurrentToRest, maxCurrentToRest, minFixedIsoVolumeToRest,
  maxFixedIsoVolumeToRest, maxKernelIntegralError })) }));
