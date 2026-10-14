export const DEFAULT_STARTUP_ROUTES = Object.freeze([
  Object.freeze({ id: 'legacy-3d', path: '/?mode=3d' }),
  Object.freeze({ id: 'legacy-2d', path: '/?mode=2d' }),
  Object.freeze({ id: 'next-water', path: '/?engine=next#/water' }),
]);

export const DEFAULT_STARTUP_OPTIONS = Object.freeze({
  base: 'http://127.0.0.1:4186',
  chromium: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  repeat: 3,
  frames: 600,
  out: 'output/measure-startup',
});

export class StartupUsageError extends Error {}

function optionValue(args, index, option) {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new StartupUsageError(`Valeur manquante pour ${option}.`);
  }
  return value;
}

function positiveInteger(value, option) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || !Number.isSafeInteger(Number(value))) {
    throw new StartupUsageError(`${option} attend un entier strictement positif.`);
  }
  return Number(value);
}

function parseRoute(value) {
  const separator = value.indexOf('=');
  const id = value.slice(0, separator);
  const path = value.slice(separator + 1);
  if (separator < 1 || !/^[a-z0-9][a-z0-9_-]*$/i.test(id) || !path.startsWith('/')) {
    throw new StartupUsageError('--route attend <id>=<chemin>, avec un chemin commençant par /.');
  }
  return { id, path };
}

export function parseStartupArgs(args) {
  const options = { ...DEFAULT_STARTUP_OPTIONS, routes: [] };
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];
    if (option === '--help') {
      options.help = true;
      continue;
    }
    if (!['--base', '--chromium', '--route', '--repeat', '--frames', '--out'].includes(option)) {
      throw new StartupUsageError(`Option inconnue : ${option}`);
    }
    const value = optionValue(args, index, option);
    index += 1;
    if (option === '--base') options.base = value.replace(/\/$/, '');
    else if (option === '--chromium') options.chromium = value;
    else if (option === '--route') options.routes.push(parseRoute(value));
    else if (option === '--repeat') options.repeat = positiveInteger(value, option);
    else if (option === '--frames') options.frames = positiveInteger(value, option);
    else if (option === '--out') options.out = value;
  }
  try {
    const base = new URL(options.base);
    if (!['http:', 'https:'].includes(base.protocol)) throw new Error('protocole');
  } catch {
    throw new StartupUsageError('--base attend une URL HTTP valide.');
  }
  if (!options.out) throw new StartupUsageError('--out ne peut pas être vide.');
  if (!options.chromium) throw new StartupUsageError('--chromium ne peut pas être vide.');
  if (!options.routes.length) options.routes = DEFAULT_STARTUP_ROUTES.map(route => ({ ...route }));
  const ids = options.routes.map(route => route.id);
  if (new Set(ids).size !== ids.length) throw new StartupUsageError('Les identifiants de route doivent être uniques.');
  return options;
}

export function percentile(values, ratio) {
  if (!Array.isArray(values) || !values.length) return null;
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) throw new RangeError('Le percentile doit être compris entre 0 et 1.');
  const sorted = values.filter(Number.isFinite).toSorted((left, right) => left - right);
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position), upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function summarizeNumbers(values) {
  const finite = values.filter(Number.isFinite).toSorted((left, right) => left - right);
  if (!finite.length) return null;
  return {
    count: finite.length,
    min: finite[0],
    median: percentile(finite, 0.5),
    p50: percentile(finite, 0.5),
    p95: percentile(finite, 0.95),
    max: finite.at(-1),
  };
}

export function luminanceStandardDeviation(rgba) {
  if (!rgba || rgba.length === 0 || rgba.length % 4 !== 0) {
    throw new TypeError('Un tableau RGBA non vide est requis.');
  }
  let sum = 0, squared = 0;
  const count = rgba.length / 4;
  for (let index = 0; index < rgba.length; index += 4) {
    const luminance = 0.2126 * rgba[index] + 0.7152 * rgba[index + 1] + 0.0722 * rgba[index + 2];
    sum += luminance;
    squared += luminance * luminance;
  }
  const mean = sum / count;
  return Math.sqrt(Math.max(0, squared / count - mean * mean));
}

export function hasRenderedImage(rgba, threshold = 4) {
  return luminanceStandardDeviation(rgba) > threshold;
}

export function detectRenderedImage(canvasPixels, screenshotPixels, threshold = 4) {
  if (canvasPixels?.length && hasRenderedImage(canvasPixels, threshold)) return 'canvas';
  if (screenshotPixels?.length && hasRenderedImage(screenshotPixels, threshold)) return 'screenshot';
  return null;
}

export function summarizeRouteRuns(runs) {
  const valid = runs.filter(run => run.valid === true);
  const summary = { validRuns: valid.length, totalRuns: runs.length };
  for (const [name, select] of Object.entries({
    firstImageMs: run => run.firstImageMs,
    readyMs: run => run.readyMs,
    frameP50Ms: run => run.frameTiming?.p50,
    frameP95Ms: run => run.frameTiming?.p95,
    frameMaxMs: run => run.frameTiming?.max,
  })) summary[name] = summarizeNumbers(valid.map(select));
  return summary;
}

function rounded(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : value;
}

function formatMs(value) {
  return Number.isFinite(value) ? `${rounded(value).toFixed(2)} ms` : '—';
}

function formatRange(statistic) {
  return statistic ? `${formatMs(statistic.min)}–${formatMs(statistic.max)}` : '—';
}

function runState(run) {
  if (run.timeout) return 'timeout';
  if (run.invalid) return `invalid: ${run.invalid}`;
  if (!run.valid) return `invalid: ${run.error ?? 'measurement'}`;
  return 'valid';
}

export function createStartupMarkdown(report) {
  const lines = [
    '# Mesure du démarrage et de la cadence',
    '',
    `- Date : ${report.startedAt ?? '—'}`,
    `- Commit : ${report.commit ?? '—'}`,
    `- Chromium : ${report.browserVersion ?? '—'}`,
    `- Adaptateur WebGPU : ${report.adapter ? JSON.stringify(report.adapter) : 'non exposé'}`,
    '',
    '| Route | Répétitions valides | État |',
    '| --- | ---: | --- |',
  ];
  for (const route of report.routes ?? []) {
    const summary = route.summary ?? summarizeRouteRuns(route.runs ?? []);
    const states = (route.runs ?? []).map(runState);
    lines.push(`| ${route.id} | ${summary.validRuns}/${summary.totalRuns} | ${states.join(', ') || 'aucune mesure'} |`);
  }
  for (const route of report.routes ?? []) {
    const summary = route.summary ?? summarizeRouteRuns(route.runs ?? []);
    lines.push('', `## ${route.id}`, '', `\`${route.path}\``, '',
      '| Mesure | Médiane | Étendue |', '| --- | ---: | ---: |');
    for (const [label, key] of [
      ['Première image', 'firstImageMs'], ['Prêt', 'readyMs'], ['Cadence p50', 'frameP50Ms'],
      ['Cadence p95', 'frameP95Ms'], ['Cadence max', 'frameMaxMs'],
    ]) {
      lines.push(`| ${label} | ${formatMs(summary[key]?.median)} | ${formatRange(summary[key])} |`);
    }
    lines.push('', '| Répétition | État | Détection | Première image | Prêt | p50 | p95 | max | Erreurs page | Messages GPU |',
      '| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const run of route.runs ?? []) {
      lines.push(`| ${run.repeat} | ${runState(run)} | ${run.detection ?? '—'} | ${formatMs(run.firstImageMs)} | ${formatMs(run.readyMs)} | ${formatMs(run.frameTiming?.p50)} | ${formatMs(run.frameTiming?.p95)} | ${formatMs(run.frameTiming?.max)} | ${run.pageErrorCount ?? 0} | ${run.gpuMessageCount ?? 0} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}
