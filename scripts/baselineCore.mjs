import path from 'node:path';

/** Keep only the measured server and this Portly capture out of the load census. */
export function concurrentPortlyLoads(status, { cwd, base, selfCommand } = {}) {
  const directory = path.resolve(cwd);
  const port = Number(new URL(base).port);
  const running = [...(status?.projects ?? []).flatMap(project => project.servers ?? []),
    ...(status?.temporaryServers ?? [])].filter(server => server.state === 'running');
  const local = server => typeof server.directory === 'string' && path.resolve(server.directory) === directory;
  const target = running.filter(server => local(server) && server.port === port);
  const self = selfCommand ? running.filter(server => local(server) && server.command === selfCommand && !target.includes(server)) : [];
  const excluded = new Set(target.length === 1 ? target : []);
  if (self.length === 1) excluded.add(self[0]);
  const loads = running.filter(server => !excluded.has(server))
    .map(({ id, projectName, name, state }) => ({ id, projectName, name, state }));
  if (target.length !== 1) loads.push({ id: 'baseline-target-ambiguous', projectName: 'RF-03',
    name: `Expected one managed server on port ${port}; found ${target.length}`, state: 'running' });
  return loads.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/** Baseline statistics never turn missing measurements into zero milliseconds. */
export function timingSummary(values, { allowZero = false } = {}) {
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0 || (!allowZero && value === 0))) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(p * sorted.length) - 1];
  return { samples: values.length, p50: percentile(0.5), p95: percentile(0.95), mean: values.reduce((a, b) => a + b, 0) / values.length };
}

export function compareRuns(first, second, tolerance = 0.1) {
  const comparisons = [];
  const compare = (metric, a, b) => comparisons.push({ metric, first: a ?? null, second: b ?? null,
    relativeDifference: a > 0 && b > 0 ? Math.abs(b - a) / a : null,
    ok: a > 0 && b > 0 && Math.abs(b - a) / a <= tolerance });
  for (const key of ['p50', 'p95']) compare(`frame.${key}`, first?.liveFrameMs?.[key], second?.liveFrameMs?.[key]);
  const names = [...new Set([...Object.keys(first?.gpuPassMs ?? {}), ...Object.keys(second?.gpuPassMs ?? {})])].sort();
  for (const name of names) for (const key of ['p50', 'p95']) compare(`${name}.${key}`, first?.gpuPassMs?.[name]?.[key], second?.gpuPassMs?.[name]?.[key]);
  return { tolerance, ok: names.length > 0 && comparisons.every(item => item.ok), comparisons };
}

export function measurementLimits(scene, requiredFrames = 600) {
  const limits = [];
  if (scene.fixtureException) limits.push(scene.fixtureException);
  if (!scene.appleMetal) limits.push('Apple Metal non confirmé');
  if (!scene.isolated) limits.push('Machine avec charges concurrentes ou isolation non confirmée');
  if (scene.errors?.length) limits.push('Erreurs GPU/page présentes');
  if (scene.liveFrameMs?.samples !== requiredFrames) limits.push('Échantillons de cadence incomplets');
  if (!scene.profileComplete || Object.keys(scene.gpuPassMs ?? {}).length === 0
      || Object.values(scene.gpuPassMs ?? {}).some(item => !item || item.samples !== requiredFrames)) limits.push('Timestamps ou couverture des passes incomplets');
  if (scene.gpuTimelineComplete !== true) limits.push('Bornes temporelles GPU absentes ou appareils distincts');
  if (scene.memory?.unknownFormats?.length || !(scene.memory?.residentBytes > 0)) limits.push('Mémoire logique incomplète');
  return limits;
}

/** Include files added during a capture, not only those present at its start. */
export function sourceDifferences(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(file => before[file] !== after[file]).sort();
}

/** A successful script exit is not a qualified RF-03 measurement. */
export function captureStatus(report) {
  return report.frames === 600 && report.scenes?.length === 12
    && report.scenes.every(scene => scene.status === 'measured')
    && report.isolated === true && report.concurrentBefore?.length === 0
    && report.concurrentAfter?.length === 0 && report.sourceChanges?.length === 0
    && Array.isArray(report.concurrentDuring) && report.concurrentDuring.length === report.scenes.length
    && report.concurrentDuring.every((observation, index) => observation.afterScene === report.scenes[index].id
      && Number.isFinite(Date.parse(observation.at)) && Array.isArray(observation.loads)
      && observation.loads.length === 0 && !observation.error)
    ? 'measured' : 'unqualified';
}
