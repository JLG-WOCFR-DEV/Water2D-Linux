import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { normalize } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const uiDirectory = root + 'output/playwright/reset-telemetry-3d/ui/';
const sha = value => createHash('sha256').update(value).digest('hex');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const output = process.argv.find(arg => arg.startsWith('--output='))?.slice(9);
if (!output || !/^[a-z0-9-]+\.json$/.test(output)) throw Error('Explicit exclusive output required');
async function files(path) {
  const result = [];
  for (const item of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path + '/' + item.name;
    if (item.isDirectory()) result.push(...await files(full));
    else result.push(full);
  }
  return result;
}
async function artifact(path) {
  const bytes = await readFile(path);
  return { file: path.slice(root.length), bytes: bytes.length, sha256: sha(bytes) };
}
async function cliResult(label) {
  const record = await json(uiDirectory + label + '.json');
  assert.equal(record.exitCode, 0, label);
  const marker = '### Result\n';
  const start = record.stdout.indexOf(marker);
  assert.ok(start >= 0, label + ': result marker');
  const end = record.stdout.indexOf('\n### Ran Playwright code', start);
  assert.ok(end > start, label + ': end marker');
  return JSON.parse(record.stdout.slice(start + marker.length, end));
}
function healthy(health) {
  assert.equal(health.ready, true); assert.equal(health.paused, true); assert.equal(health.queuePending, false);
  assert.equal(health.mode, '3d-pbf'); assert.equal(health.rendererKind, 'ssfr');
  for (const key of ['fatalGpuError', 'rendererError', 'simulationError', 'rendererSwitchError']) assert.equal(health[key], null);
}
function sameClock(a, b) {
  for (const key of ['physicsTicks', 'simulationElapsedTime', 'guideElapsedTime', 'cameraEye', 'cameraFwd']) assert.deepEqual(a[key], b[key], key);
}
function census(state, count, on) {
  assert.equal(state.N, count); assert.equal(state.aliveN, count); assert.equal(state.census, count);
  assert.equal(state.capacity, 12000); assert.equal(state.material.enabled, on); assert.equal(state.waterControl, 50);
  healthy(state.before); healthy(state.after); sameClock(state.before, state.after);
  assert.equal(state.errors.page.length, 0); assert.equal(state.errors.gpu.length, 0);
  assert.equal(state.privateStageBytes, 48000);
  if (on) {
    assert.equal(state.snapshot.liveCount, count); assert.equal(state.snapshot.epoch, state.material.epoch);
    assert.equal(state.snapshot.simulatedSeconds, 0); assert.equal(state.snapshot.QLive, 0);
    assert.equal(state.snapshot.ids.length, count); assert.equal(new Set(state.snapshot.ids).size, count);
    assert.ok(state.snapshot.ids.every(id => Number.isSafeInteger(id) && id > 0));
    assert.equal(state.snapshot.concentrations.length, count); assert.ok(state.snapshot.concentrations.every(c => c === 0));
  } else assert.equal(state.material.residentBytes, 0);
}
const software = await json(directory + 'green-software-result.json');
const gpu = await json(directory + 'gpu-result.json');
assert.equal(software.ok, true); assert.equal(gpu.ok, true); assert.equal(gpu.coverage.complete, true);
assert.equal(software.sourcesUnchanged, true); assert.equal(gpu.sourcesUnchanged, true);
assert.deepEqual(software.sourceHashesBefore, software.sourceHashesAfter);
assert.deepEqual(gpu.sourceHashesBefore, gpu.sourceHashesAfter);
assert.equal(Object.keys(software.sourceHashesAfter).length, 312);
const product = {};
for (const [file, expected] of Object.entries(software.sourceHashesAfter)) {
  assert.equal(sha(await readFile(root + file)), expected, file);
  assert.equal(gpu.sourceHashesBefore[file], expected, file + ': software/GPU'); product[file] = expected;
}
const executedInputs = [];
const prefix = 'docs/reviews/2026-10-03-reset-telemetry-3d/';
for (const [input, expected] of Object.entries(gpu.sourceHashesBefore)) {
  const file = normalize(input);
  if (!file.startsWith(prefix)) continue;
  const archived = root + 'output/playwright/reset-telemetry-3d/' + gpu.runTag + '/inputs/' + file.slice(prefix.length);
  assert.equal(sha(await readFile(archived)), expected, file + ': exact GPU input');
  executedInputs.push(await artifact(archived));
}
const gpuArtifacts = [...gpu.rawFiles, ...gpu.metadataFiles, ...gpu.sourceArtifacts];
assert.equal(gpu.rawFiles.length, 41); assert.equal(gpu.metadataFiles.length, 58); assert.equal(gpu.sourceArtifacts.length, 51);
assert.equal(new Set(gpuArtifacts.map(a => a.file)).size, 150);
for (const expected of gpuArtifacts) {
  const actual = await artifact(root + expected.file);
  assert.equal(actual.bytes, expected.bytes, expected.file); assert.equal(actual.sha256, expected.sha256, expected.file);
}
assert.equal(gpu.pageErrors.length, 0); assert.equal(gpu.gpuErrors.length, 0);
for (const c of gpu.cases) {
  assert.equal(c.ok, true); assert.equal(c.births.emittedCount, 32);
  assert.equal(c.ordinary.before.liveCount, c.population - 32); assert.equal(c.ordinary.after.liveCount, c.population - 32);
  assert.equal(c.ordinary.before.physicalSha256, c.ordinary.after.physicalSha256);
  assert.equal(c.cleanup.allDestroyed, true); assert.equal(c.cleanup.allUnmapped, true);
  assert.equal(c.cleanup.privateStageBytes, 0); assert.ok(c.privatePeak <= 1048576);
}
const original = await cliResult('25-evidence');
assert.equal(original.states.length, 6); assert.equal(original.pageErrors.length, 0); assert.equal(original.gpuErrors.length, 0);
for (const [index, count] of [[0, 12000], [1, 12000]]) {
  const s = original.states[index]; assert.equal(s.N, count); assert.equal(s.census, count); assert.equal(s.waterControl, 100);
  healthy(s.before); healthy(s.after);
}
for (let i = 2; i < 6; i++) { census(original.states[i], 6000, i >= 4); sameClock(original.states[0].after, original.states[i].after); }
assert.equal(original.states[4].snapshot.epoch, 1); assert.equal(original.states[5].snapshot.epoch, 2);
for (const label of ['17-off-poll-zero', '23-on-poll-zero']) {
  const envelope = await cliResult(label);
  assert.equal(envelope.result.frames, 0); healthy(envelope.before); healthy(envelope.after);
  sameClock(envelope.before, envelope.after);
}
for (const label of ['30-on-objects-poll', '42-off-objects-poll']) assert.equal((await cliResult(label)).frames, 0);
const objectPairs = [];
for (const [on, beforeLabel, afterLabel] of [[true, '27-on-objects-before', '31-on-objects-after'], [false, '39-off-objects-before', '43-off-objects-after']]) {
  const before = await cliResult(beforeLabel), after = await cliResult(afterLabel);
  healthy(before.health); healthy(after.health); sameClock(before.health, after.health);
  for (const state of [before, after]) {
    assert.equal(state.N, 6000); assert.equal(state.aliveN, 6000); assert.equal(state.material.enabled, on);
    assert.equal(state.objects.length, 17); assert.equal(state.bodies.length, 1); assert.equal(state.rockCount, 16);
    assert.equal(state.waterControl, 50);
  }
  for (const key of ['objects', 'bodies', 'rockCount', 'rocks']) assert.deepEqual(before[key], after[key], key);
  if (on) assert.equal(after.material.epoch, before.material.epoch + 1);
  objectPairs.push({ on, beforeLabel, afterLabel, before, after });
}
const off = await cliResult('44-off-final-evidence');
assert.equal(off.pageErrors.length, 0); assert.equal(off.gpuErrors.length, 0);
assert.equal(off.states.length, 1); census(off.states[0], 6000, false);
const ui = { ok: true, original, objectPairs, supplementalOFF: off,
  limits: ['Original six states omitted document.objects; object conservation acquired in distinct supplementary pairs.',
    'Number control filled50 commits on Tab; first uncommitted fill kept100 and12000.',
    'renderProducerCurrent=false after reset; no M5 derivative readiness claimed.',
    'UI privateStageDestroyed is a finally-path declaration, not independent destruction instrumentation.',
    'Supplementary OFF fresh page had a ready/queue-empty timeout during active playback before pause; exact log retained.'] };
await writeFile(directory + output.replace('.json', '-ui.json'), JSON.stringify(ui, null, 2) + '\n', { flag: 'wx' });
const harnesses = {};
for (const name of (await readdir(directory)).filter(name => name.endsWith('.mjs')).sort()) {
  harnesses[name] = sha(await readFile(directory + name));
  execFileSync(process.execPath, ['--check', directory + name], { stdio: 'inherit' });
}
const uiArtifacts = [];
for (const file of await files(uiDirectory.slice(0, -1))) uiArtifacts.push(await artifact(file));
for (const [file, expected] of Object.entries(product)) assert.equal(sha(await readFile(root + file)), expected);
const result = { ok: true, generatedAt: new Date().toISOString(), scope: 'RT3 software/GPU/UI consolidation only',
  productAndTests: product, sourceAndTestFiles: 312, gpuRunTag: gpu.runTag,
  exactGPUInputs: executedInputs, gpuArtifacts, uiArtifacts, harnesses,
  counts: { raw: gpu.rawFiles.length, rawBytes: gpu.rawFiles.reduce((s, a) => s + a.bytes, 0),
    metadata: gpu.metadataFiles.length, wgslArchives: gpu.sourceArtifacts.length,
    distinctWGSL: new Set(gpu.sourceArtifacts.map(a => a.sha256)).size, uiArtifacts: uiArtifacts.length },
  uiEvidence: await artifact(directory + output.replace('.json', '-ui.json')),
  qualification: { software: true, GPU: 'Apple Metal only, four fresh devices', UI: 'PBF SSFR paused, OFF/ON',
    objectConservation: 'supplementary actual reset/poll pairs only', appearance: false, performance: false, G: false, O: false } };
await writeFile(directory + output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ok: true, counts: result.counts, harnesses: Object.keys(harnesses).length, uiPairs: 2 }));
