#!/usr/bin/env node
// RF-31 preparatory CPU probe on the RF-30 GPU particle snapshots.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { decodeParticleSnapshot } from '../src/next/dev/particleSnapshot';
import { sampleRf31Fields, summarizeRf31Field } from '../src/next/dev/rf31Fields';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw Error(`Missing ${name} value`);
  return value;
};
const directory = option('--snapshots', 'output/snapshots/rf30-2026-10-11-r2');
const output = option('--output', 'output/refonte-w1/rf31-fields/probe.json');
for (let index = 0; index < args.length; index += 2) {
  if (!['--snapshots', '--output'].includes(args[index]) || !args[index + 1]
    || args[index + 1].startsWith('--')) throw Error('Unknown or incomplete RF-31 option');
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const manifestBytes = await readFile(join(directory, 'manifest.json'));
const manifest = JSON.parse(manifestBytes.toString('utf8'));
if (manifest.schemaVersion !== 1 || manifest.entries?.length !== 6) throw Error('Expected six RF-30 snapshots');
const sourceFiles = ['src/next/dev/particleSnapshot.ts', 'src/next/dev/rf31Fields.ts', 'scripts/rf31-field-probe.mjs'];
const sources = await Promise.all(sourceFiles.map(async path => ({ path, sha256: sha256(await readFile(path)) })));
const scenes = [];
for (const entry of manifest.entries) {
  if (!/^[a-z0-9-]+\.bin$/.test(entry.file)) throw Error('Invalid RF-30 snapshot filename');
  const bytes = await readFile(join(directory, entry.file));
  if (bytes.byteLength !== entry.byteLength || sha256(bytes) !== entry.sha256) {
    throw Error(`RF-30 snapshot identity mismatch: ${entry.file}`);
  }
  const snapshot = decodeParticleSnapshot(Uint8Array.from(bytes).buffer);
  if (snapshot.sceneId !== entry.fixture.sceneId) throw Error('RF-30 scene identity mismatch');
  const voxelSize = entry.fixture.target < 100_000 ? 8 : 16;
  const start = performance.now();
  const grid = sampleRf31Fields(snapshot, voxelSize);
  const elapsedMs = performance.now() - start;
  const tankBounds = entry.fixture.tankBounds;
  const proxy = summarizeRf31Field(grid, grid.sphereProxy, tankBounds);
  const density = summarizeRf31Field(grid, grid.densityPotential, tankBounds);
  const zhuBridson = summarizeRf31Field(grid, grid.zhuBridsonPotential, tankBounds);
  const nominalVolume = snapshot.particleCount * snapshot.particleSpacing ** 3;
  const scene = { sceneId: snapshot.sceneId, snapshotSha256: entry.sha256,
    particleCount: snapshot.particleCount, simulatedSeconds: snapshot.simulatedSeconds,
    grid: { dimensions: grid.dimensions, min: grid.min, voxelSize, cells: proxy.cells,
      voxelBytesF16: proxy.cells * 2, voxelBytesF32: proxy.cells * 4,
      supportRadius: grid.supportRadius, particleRadius: grid.particleRadius,
      densityIso: grid.densityIso },
    nominalVolumeWorldUnitsCubed: nominalVolume,
    sphereProxy: proxy, densitySplat: density, zhuBridson,
    cpuWallMsDiagnosticOnly: elapsedMs };
  scenes.push(scene);
  console.log(JSON.stringify({ sceneId: scene.sceneId, particles: scene.particleCount,
    cells: proxy.cells, inside: [proxy.insideCells, density.insideCells, zhuBridson.insideCells],
    aboveRim: [proxy.aboveRimInsideCells, density.aboveRimInsideCells,
      zhuBridson.aboveRimInsideCells], outsideTank: [proxy.outsideTankInsideCells,
      density.outsideTankInsideCells, zhuBridson.outsideTankInsideCells], cpuWallMs: elapsedMs }));
}
const report = { schemaVersion: 1, status: 'preliminary', method: 'rf31-f64-same-particle-grid-v1',
  sourceManifestSha256: sha256(manifestBytes), sources, scenes,
  observedAt: new Date().toISOString(), limits: [
    'The sphere union is a geometric proxy calibrated to nominal isolated-particle volume, not a physical liquid surface.',
    'Density splatting has no blur or redistance; Zhu–Bridson is isotropic and has no Yu–Turk covariance yet.',
    'Grid occupancy volumes and interface face counts depend on voxel resolution; no marching-cubes f64 reference is extracted.',
    'CPU wall times are diagnostic only, not GPU field-build costs or G0 budgets.',
    'Six single-time snapshots cannot establish temporal stability; MPM grid comparison is pending RF-21/22.',
    'No r16float texture, min/max mips, band map, surface renderer or gate is qualified.' ] };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ output, status: report.status, scenes: scenes.length,
  sourceManifestSha256: report.sourceManifestSha256 }));
