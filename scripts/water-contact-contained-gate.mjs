import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Separate W1 fixture: the W0 open-rim gate and its recorded red are preserved.
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.equal(report.configuration.contained, true, 'Requires extended side walls');
assert.equal(report.results.length, 11, 'Requires static, withdrawal and release cases');
assert(report.configuration.adapter.vendor, 'Requires hardware identity');
for (const r of report.results) {
  assert.equal(r.gpuError, null, r.name + ': GPU error');
  assert.equal(r.aliveCount, report.configuration.n, r.name + ': particle loss');
  assert.equal(r.escapeRecords.length, 0, r.name + ': unexpected escape');
  assert.equal(r.density.finite, true, r.name + ': non-finite state');
  assert(r.density.maxCellOccupancy <= 64, r.name + ': candidate saturation');
  assert(r.filtered.maxPenetration <= 0.5, r.name + ': solid penetration');
  // Global interior density/occupied-volume tolerance; not a per-particle bound.
  assert(Math.abs(r.density.interiorMeanSignedRelativeError) <= 0.05, r.name + ': interior density');
  assert(Math.abs(r.density.occupiedVolume / r.referenceVolume - 1) <= 0.05, r.name + ': occupied volume');
}
for (const name of ['balle sèche', 'retrait après 2 s', 'deux balles écartées retirées', 'poche libérée par écartement']) {
  const r = report.results.find(r => r.name === name);
  assert(r, name + ': missing');
  assert.equal(r.filtered.crownParticles, 0, name + ': retained particles');
  assert.equal(r.filtered.crownWet, 0, name + ': retained liquid envelope');
}
console.log('Contained count, density, contact and drainage checks passed. Open-rim splash and visual acceptance remain separate.');
