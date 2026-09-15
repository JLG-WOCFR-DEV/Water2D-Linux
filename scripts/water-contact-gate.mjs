import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Consumes the visible report exported by the W0 GPU diagnostic page.
// This validates a captured run; it does not start a browser or claim a fresh GPU run.
const [path, mode = 'candidate'] = process.argv.slice(2);
assert(path, 'Usage: node scripts/water-contact-gate.mjs <report.json> [reproduction|candidate]');
assert(['reproduction', 'candidate'].includes(mode), 'Unknown gate mode');
const report = JSON.parse(readFileSync(path, 'utf8'));
assert(report.configuration?.adapter?.vendor, 'Missing hardware identification');
assert.equal(report.results?.length, 9, 'All six static and three withdrawal cases are required');
const late = report.results.find(x => x.name === 'retrait après 2 s');
const pair = report.results.find(x => x.name === 'deux balles retirées');
assert(late && pair, 'Missing persistent-contact cases');
for (const result of report.results) {
  assert.equal(result.gpuError, null, result.name + ': GPU error');
  assert.equal(result.density?.finite, true, result.name + ': non-finite state');
  assert(result.density.maxCellOccupancy <= 64, result.name + ': neighbor candidate saturation');
  assert(result.filtered.maxPenetration <= 0.5, result.name + ': solid penetration');
  if (mode === 'candidate') assert.equal(result.aliveCount, report.configuration.n, result.name + ': particle loss');
}
if (mode === 'reproduction') {
  assert(late.filtered.crownWet > 0 && late.filtered.crownParticles > 0, 'Single-ball physical defect not reproduced');
  assert(pair.filtered.crownWet > 0 && pair.filtered.crownParticles > 0, 'Two-ball physical defect not reproduced');
  console.log('REPRODUCED:', late.filtered.crownWet, 'single-ball pixels;', pair.filtered.crownWet, 'two-ball pixels');
} else {
  assert.equal(late.filtered.crownWet, 0, 'Persistent water above withdrawn ball');
  assert.equal(pair.filtered.crownWet, 0, 'Persistent water above withdrawn pair');
  console.log('Candidate contact/count checks passed. Density, motion and visual acceptance still require review.');
}
