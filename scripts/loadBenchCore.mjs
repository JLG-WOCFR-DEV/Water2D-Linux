/** Pure parts of scripts/load-bench.mjs (A4): options, byte totals before "ready", stage durations, the journal table. */

export function parseLoadBenchArgs(args, now = new Date()) {
  const options = {
    dist: 'dist',
    routes: ['atelier'],
    caches: ['cold', 'warm'],
    repeat: 1,
    gpuIdle: false,
    capture: false,
    prefix: '/',
    server: 'vite',
    out: `output/load-bench/${now.toISOString().replaceAll(':', '-')}`,
  };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === '--help' && args.length === 1) return { ...options, help: true };
    if (key === '--gpu-idle' || key === '--capture') {
      if (seen.has(key)) throw new Error(`Repeated option: ${key}`);
      seen.add(key);
      options[key === '--gpu-idle' ? 'gpuIdle' : 'capture'] = true;
      continue;
    }
    if (
      !['--dist', '--routes', '--caches', '--repeat', '--out', '--prefix', '--server'].includes(key) ||
      seen.has(key)
    )
      throw new Error(`Unknown or repeated option: ${key}`);
    seen.add(key);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value: ${key}`);
    if (key === '--dist') options.dist = value;
    if (key === '--routes') options.routes = value.split(',');
    if (key === '--caches') options.caches = value.split(',');
    if (key === '--repeat') options.repeat = Number(value);
    if (key === '--out') options.out = value;
    if (key === '--prefix') options.prefix = value;
    if (key === '--server') options.server = value;
  }
  if (!Number.isInteger(options.repeat) || options.repeat < 1 || options.repeat > 20)
    throw new Error('repeat must be an integer in [1, 20]');
  if (options.caches.some((cache) => !['cold', 'warm'].includes(cache)))
    throw new Error('caches are cold and/or warm');
  if (!['vite', 'static'].includes(options.server)) throw new Error('server is vite or static');
  if (!/^\/(?:[a-z0-9-]+\/)*$/.test(options.prefix))
    throw new Error('prefix is /, or /a/b/ (lower case, trailing slash)');
  if (options.server === 'vite' && options.prefix !== '/') throw new Error('a prefix needs --server static');
  if (options.routes.some((route) => route !== 'atelier' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(route)))
    throw new Error('Invalid route');
  return options;
}

/** `atelier` is the free workshop the app opens on; any other id is an experience. */
export const routeHash = (route) => (route === 'atelier' ? '#/atelier' : `#/play/${route}`);

/** Asset family of a URL, for the byte table. */
export function resourceKind(url) {
  const path = new URL(url).pathname;
  if (/\.hdr$/.test(path)) return 'hdr';
  if (/\.sdf$/.test(path)) return 'sdf';
  if (/\.glb$/.test(path)) return 'glb';
  if (/table_[a-z]+[^/]*\.jpg$/.test(path)) return 'table';
  if (/\.jpg$/.test(path)) return 'thumbnail';
  if (/\.js$/.test(path)) return 'js';
  if (/\.css$/.test(path)) return 'css';
  return 'other';
}

/**
 * Resource Timing entries (plus the navigation entry) summed per family, split at `readyAt` (performance.now()
 * timebase). `transferSize` is what crossed the network (0 from the HTTP cache, headers only for a 304).
 */
export function bytesBefore(entries, readyAt) {
  const total = { transfer: 0, decoded: 0, count: 0 },
    byKind = {},
    late = { transfer: 0, decoded: 0, count: 0, urls: [] };
  for (const entry of entries) {
    const before = entry.responseEnd <= readyAt;
    const kind = entry.entryType === 'navigation' ? 'html' : resourceKind(entry.name);
    if (!before) {
      late.transfer += entry.transferSize;
      late.decoded += entry.decodedBodySize;
      late.count++;
      late.urls.push(new URL(entry.name).pathname);
      continue;
    }
    total.transfer += entry.transferSize;
    total.decoded += entry.decodedBodySize;
    total.count++;
    byKind[kind] ??= { transfer: 0, decoded: 0, count: 0 };
    byKind[kind].transfer += entry.transferSize;
    byKind[kind].decoded += entry.decodedBodySize;
    byKind[kind].count++;
  }
  return { total, byKind, late };
}

/**
 * Durations of the loading screen: from navigation start to the first stage shown, then each stage to the next,
 * the last one ending at `readyAt`. `transitions` are the stage texts in the order they appeared.
 */
export function stageDurations(transitions, readyAt) {
  const stages = [];
  const seen = transitions.filter((t, i) => i === 0 || t.stage !== transitions[i - 1].stage);
  if (!seen.length) return { beforeLoading: readyAt, stages };
  seen.forEach((t, i) =>
    stages.push({
      stage: t.stage,
      startMs: t.at,
      durationMs: (i + 1 < seen.length ? seen[i + 1].at : readyAt) - t.at,
    }),
  );
  return { beforeLoading: seen[0].at, stages };
}

/** Distinct percentages shown during the longest stage: a frozen bar shows one. */
export function barSteps(transitions) {
  const byStage = new Map();
  for (const t of transitions) {
    const set = byStage.get(t.stage) ?? new Set();
    set.add(t.percent);
    byStage.set(t.stage, set);
  }
  return Object.fromEntries([...byStage].map(([stage, set]) => [stage, set.size]));
}

const mb = (bytes) => (bytes / 1e6).toFixed(2).replace('.', ',');
const s = (ms) => (ms / 1000).toFixed(1).replace('.', ',');

/** One Markdown row per run: route, cache, bytes before ready (transferred / decoded), stage times. */
export function markdownTable(runs, { qualified }) {
  const header =
    '| Scène | Cache | Transféré avant prêt (Mo) | Décodé (Mo) | HDR | SDF | GLB | Table | JS | Pipelines (n) | Prêt (s) |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';
  const rows = runs.map((run) => {
    const k = run.bytes.byKind,
      t = (kind) => (k[kind] ? mb(k[kind].transfer) : '0');
    const time = qualified ? s(run.readyAt) : `non mesuré (${s(run.readyAt)})`;
    return `| ${run.route} | ${run.cache} | ${mb(run.bytes.total.transfer)} | ${mb(run.bytes.total.decoded)} | ${t('hdr')} | ${t('sdf')} | ${t('glb')} | ${t('table')} | ${t('js')} | ${run.pipelines.created} | ${time} |`;
  });
  return [header, ...rows].join('\n');
}
