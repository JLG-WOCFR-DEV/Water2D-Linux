import { createHash } from 'node:crypto';
import { compareRuns, measurementLimits, timingSummary } from './baselineCore.mjs';
import { intervalEnvelope } from './baselineIntervals.mjs';

export const RF03_SCENES = Object.freeze(['2d-repos', '2d-vague', '2d-jet', '2d-objets',
  '3d-repos', '3d-versement', '3d-impact-canard', '3d-nage', '3d-nuit', '3d-rasant', 'flex-ballon', 'flex-planche']);
const FRAMES = 600;
const FIXTURE_PATH = 'docs/refonte-2026-10/baseline/scenes.json';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const empty = value => Array.isArray(value) && value.length === 0;
const positive = value => Number.isFinite(value) && value > 0;
const keys = value => object(value) ? Object.keys(value).sort() : [];
const canonical = value => JSON.stringify(object(value)
  ? Object.fromEntries(keys(value).map(key => [key, JSON.parse(canonical(value[key]))]))
  : Array.isArray(value) ? value.map(item => JSON.parse(canonical(item))) : value ?? null);
const equal = (a, b) => canonical(a) === canonical(b);
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const validSummary = summary => summary?.samples === FRAMES && ['p50', 'p95', 'mean'].every(key => positive(summary[key]));
const summaryMatches = (actual, declared) => actual && declared && actual.samples === declared.samples
  && ['p50', 'p95', 'mean'].every(key => close(actual[key], declared[key]));
const hardwareIdentity = run => ({ devices: run?.hardware?.devices, renderer: run?.hardware?.auxAttributes?.glRenderer });

function fixtureManifest(run, label, failures) {
  const text = run?.fixtureManifestText;
  if (typeof text !== 'string' || text.length === 0 || text.length > 65536) {
    failures.push(label + ': fixture manifest text absent or oversized');
    return null;
  }
  const digest = createHash('sha256').update(text).digest('hex');
  if (run?.sources?.[FIXTURE_PATH] !== digest) {
    failures.push(label + ': fixture manifest SHA-256 differs from frozen source');
  }
  let entries;
  try { entries = JSON.parse(text); }
  catch { failures.push(label + ': fixture manifest JSON invalid'); return null; }
  if (!Array.isArray(entries) || !equal(entries.map(entry => entry?.id).sort(), [...RF03_SCENES].sort())
    || entries.some(entry => !object(entry) || typeof entry.id !== 'string'
      || entry.mode !== (entry.id?.startsWith('2d-') ? '2d' : entry.id?.startsWith('flex-') ? 'flex' : '3d')
      || typeof entry.action !== 'string' || !entry.action || entry.action === 'unavailable'
      || !Number.isSafeInteger(entry.pcount) || entry.pcount <= 0)) {
    failures.push(label + ': twelve executable RF-03 fixtures required in frozen manifest');
    return null;
  }
  return entries;
}

/** Checks raw packets before accepting their summaries; overlap is valid and never added as shader cost. */
export function validateBaselineRaw(scene, packet) {
  if (!object(packet) || !Array.isArray(packet.raw) || packet.raw.length !== FRAMES
    || !Array.isArray(packet.live?.intervals) || packet.live.intervals.length !== FRAMES) return ['600 cadence intervals and controlled packets required'];
  const failures = [];
  if (!summaryMatches(timingSummary(packet.live.intervals), scene?.liveFrameMs)) failures.push('Cadence summary differs from raw intervals');
  if (!summaryMatches(timingSummary(packet.raw.map(frame => frame?.wallMs)), scene?.completedWallMs)) failures.push('Completed wall summary differs from raw packets');
  const samples = Object.create(null);
  let referenceNames;
  for (const [index, frame] of packet.raw.entries()) {
    try {
      const profile = frame?.profile;
      if (profile?.sharedDevice !== true || !profile.envelope) throw Error('shared-device timeline missing');
      const names = [], intervals = [];
      for (const owner of ['simulation', 'renderer']) {
        const timings = profile[owner], endpoints = profile.endpoints?.[owner];
        if (!Array.isArray(timings) || !timings.length || !Array.isArray(endpoints) || endpoints.length !== timings.length) throw Error(`${owner} timestamps incomplete`);
        const ownerNames = new Set();
        timings.forEach((timing, offset) => {
          const edge = endpoints[offset];
          if (typeof timing?.name !== 'string' || !timing.name || ownerNames.has(timing.name)
            || edge?.name !== timing.name || typeof edge.beginNs !== 'string' || typeof edge.endNs !== 'string'
            || !/^\d+$/.test(edge.beginNs) || !/^\d+$/.test(edge.endNs)) throw Error(`${owner} names or endpoints invalid`);
          const begin = BigInt(edge.beginNs), end = BigInt(edge.endNs);
          if (end < begin || !close(timing.ms, Number(end - begin) / 1_000_000)) throw Error(`${owner} duration differs from endpoints`);
          ownerNames.add(timing.name);
          const name = `${owner}.${timing.name}`;
          names.push(name); intervals.push(edge); (samples[name] ??= []).push(timing.ms);
        });
      }
      names.sort();
      if (referenceNames && !equal(referenceNames, names)) throw Error('pass coverage changed during run');
      referenceNames = names;
      const envelope = intervalEnvelope(intervals);
      if (!equal(envelope, profile.envelope)) throw Error('timeline envelope differs from native endpoints');
    } catch (error) {
      failures.push(`Controlled frame ${index + 1}: ${error.message}`);
      return failures;
    }
  }
  if (!equal(keys(samples), keys(scene?.gpuPassMs))) failures.push('Declared pass set differs from raw packets');
  for (const name of keys(samples)) {
    if (!summaryMatches(timingSummary(samples[name], { allowZero: true }), scene?.gpuPassMs?.[name])) failures.push(`Pass summary differs from raw packets: ${name}`);
  }
  return failures;
}

/** A pass means recorded evidence is consistent. Human isolation/fixture/visual review remains required. */
export function qualifyBaselineRuns(first, second, rawByRun = []) {
  const failures = [], scenes = [];
  const check = (condition, detail) => { if (!condition) failures.push(detail); };
  const runs = [first, second], manifests = [];
  runs.forEach((run, index) => {
    const label = `run-${index + 1}`;
    manifests[index] = fixtureManifest(run, label, failures);
    check(object(run) && run.schema === 1 && run.run === index + 1, `${label}: invalid run identity/schema`);
    check(run?.frames === FRAMES && run?.status === 'measured', `${label}: complete measured run required`);
    check(positive(Date.parse(run?.startedAt)) && Date.parse(run?.finishedAt) >= Date.parse(run?.startedAt), `${label}: valid start/finish required`);
    check(run?.isolated === true && empty(run?.concurrentBefore) && empty(run?.concurrentAfter)
      && Array.isArray(run?.concurrentDuring) && run.concurrentDuring.length === RF03_SCENES.length
      && run.concurrentDuring.every((observation, sceneIndex) =>
        observation?.afterScene === run.scenes?.[sceneIndex]?.id && positive(Date.parse(observation?.at))
        && empty(observation?.loads) && !observation?.error), `${label}: isolation false, absent or concurrent loads recorded`);
    check(empty(run?.sourceChanges), `${label}: source changes present or missing inventory check`);
    check(keys(run?.sources).length > 0 && Object.values(run?.sources ?? {}).every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)), `${label}: source hashes absent or invalid`);
    check(typeof run?.sourceCommit === 'string' && /^[a-f0-9]{40,64}$/.test(run.sourceCommit), `${label}: source commit missing`);
    check(typeof run?.chromium === 'string' && !!run.chromium && Array.isArray(run?.hardware?.devices) && run.hardware.devices.length > 0
      && /Apple/i.test(JSON.stringify(run.hardware.devices)) && /Metal/i.test(run?.hardware?.auxAttributes?.glRenderer ?? '')
      && !/swiftshader|software/i.test(JSON.stringify(hardwareIdentity(run))), `${label}: native Apple Metal identity required`);
    check(equal(run?.viewport, { width: 1280, height: 800, deviceScaleFactor: 1 }), `${label}: viewport must be 1280x800 DPR 1`);
    check(Number.isSafeInteger(run?.seed), `${label}: seed missing`);
    const ids = Array.isArray(run?.scenes) ? run.scenes.map(scene => scene?.id).sort() : [];
    check(equal(ids, [...RF03_SCENES].sort()), `${label}: exactly the 12 unique RF-03 scene IDs required`);
  });
  check(equal(first?.sources, second?.sources), 'Source path sets or SHA-256 differ between runs');
  check(first?.fixtureManifestText === second?.fixtureManifestText, 'Fixture manifest text differs between runs');
  check(first?.sourceCommit === second?.sourceCommit, 'Source commits differ between runs');
  check(first?.chromium === second?.chromium && equal(hardwareIdentity(first), hardwareIdentity(second)), 'GPU or Chromium identity differs between runs');
  check(first?.seed === second?.seed && equal(first?.methodology, second?.methodology), 'Seed or methodology differs between runs');
  check(Date.parse(second?.startedAt) >= Date.parse(first?.finishedAt), 'Runs overlap or their chronological order is invalid');

  for (const id of RF03_SCENES) {
    const observations = runs.map(run => Array.isArray(run?.scenes) ? run.scenes.find(scene => scene?.id === id) : undefined);
    const sceneFailures = [];
    observations.forEach((scene, index) => {
      const label = `run-${index + 1}`;
      if (!object(scene)) { sceneFailures.push(`${label}: scene absent`); return; }
      if (scene.status !== 'measured' || scene.fixedFrames !== FRAMES || scene.solverSubsteps !== FRAMES * 2
        || !empty(scene.errors) || !empty(scene.limits) || scene.missingWrites !== 0 || !empty(scene.missingPasses)) sceneFailures.push(`${label}: incomplete scene, missing passes or errors`);
      sceneFailures.push(...measurementLimits(scene).map(limit => `${label}: ${limit}`));
      if (!object(scene.requested) || scene.requested.id !== id || scene.requested.action === 'unavailable'
        || !positive(scene.requested.pcount)) sceneFailures.push(`${label}: executable fixture missing`);
      const expectedFixture = manifests[index]?.find(entry => entry.id === id);
      if (expectedFixture && !equal(scene.requested, expectedFixture)) {
        sceneFailures.push(`${label}: measured fixture differs from frozen manifest`);
      }
      if (scene.image !== `${id}.png` || scene.uiImage !== `${id}-ui.png`) sceneFailures.push(`${label}: expected PNG references missing`);
      if (!validSummary(scene.liveFrameMs) || !validSummary(scene.completedWallMs)
        || Object.values(scene.gpuPassMs ?? {}).some(summary => !validSummary(summary))) sceneFailures.push(`${label}: positive 600-sample timing summaries required`);
      if (!positive(scene.observedFps) || !close(scene.observedFps, 1000 / scene.liveFrameMs?.mean)) sceneFailures.push(`${label}: FPS inconsistent with cadence`);
      if (!Number.isSafeInteger(scene.health?.particleCount) || scene.health.particleCount <= 0
        || scene.health.ready !== true || scene.health.queuePending !== false
        || [scene.health.fatalGpuError, scene.health.rendererError, scene.health.simulationError].some(Boolean)) sceneFailures.push(`${label}: invalid final health/census`);
      if (!positive(scene.memory?.peakBytes) || scene.memory.peakBytes < scene.memory.residentBytes) sceneFailures.push(`${label}: invalid memory peak`);
      sceneFailures.push(...validateBaselineRaw(scene, rawByRun[index]?.[id]).map(detail => `${label}: ${detail}`));
    });
    const [a, b] = observations;
    if (!equal(a?.requested, b?.requested) || !equal(a?.adapter, b?.adapter)) sceneFailures.push('Fixture or adapter differs between runs');
    const repeatability = compareRuns(a, b);
    for (const [name, x, y] of [
      ['fps.mean', a?.observedFps, b?.observedFps],
      ['completedWall.p50', a?.completedWallMs?.p50, b?.completedWallMs?.p50],
      ['completedWall.p95', a?.completedWallMs?.p95, b?.completedWallMs?.p95],
      ['memory.residentBytes', a?.memory?.residentBytes, b?.memory?.residentBytes],
      ['memory.peakBytes', a?.memory?.peakBytes, b?.memory?.peakBytes],
      ['particles.hostCount', a?.health?.particleCount, b?.health?.particleCount],
    ]) repeatability.comparisons.push({ metric: name, first: x ?? null, second: y ?? null,
      relativeDifference: positive(x) && positive(y) ? Math.abs(y - x) / x : null,
      ok: positive(x) && positive(y) && Math.abs(y - x) / x <= 0.1 });
    repeatability.ok = repeatability.comparisons.every(item => item.ok);
    if (!repeatability.ok) sceneFailures.push('One or more declared metrics exceed ±10% or cannot be compared');
    failures.push(...sceneFailures.map(detail => `${id}: ${detail}`));
    scenes.push({ id, status: sceneFailures.length ? 'fail' : 'pass', failures: sceneFailures, repeatability });
  }
  return { schema: 1, status: failures.length ? 'fail' : 'pass', scope: 'recorded-evidence-only', rf03Closed: false,
    frames: FRAMES, tolerance: 0.1, failures, scenes,
    remainingReview: ['Continuous machine isolation beyond Portly scene-boundary snapshots',
      'Approved twelfth fixture and visual/reference review', 'Human RF-03/G0 acceptance; no automatic gate closure'] };
}
