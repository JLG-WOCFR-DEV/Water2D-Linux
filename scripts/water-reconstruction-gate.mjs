import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// W1 engineering acceptance: apparent 2D area near N*S² in two settled,
// unobstructed water states. This is a rendering calibration, not a density
// oracle, exact volume measurement or an override of the W0 contact gate.
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const name of ['repos', 'retrait après 2 s']) {
  const result = report.results.find(r => r.name === name);
  assert(result, name + ': missing');
  assert.equal(result.gpuError, null, name + ': GPU error');
  const error = result.filtered.wetArea / result.referenceVolume - 1;
  assert(Math.abs(error) <= 0.05, `${name}: apparent area error ${(100 * error).toFixed(2)}% exceeds 5%`);
}
console.log('Settled apparent-area calibration passed (5% engineering bound).');
