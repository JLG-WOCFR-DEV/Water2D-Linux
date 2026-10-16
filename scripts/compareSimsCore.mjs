import { DEFAULT_STARTUP_OPTIONS } from './measureStartupCore.mjs';

export const DEFAULT_COMPARE_OPTIONS = Object.freeze({
  base: 'http://127.0.0.1:4186', chromium: DEFAULT_STARTUP_OPTIONS.chromium,
  settleSeconds: 5, legacyRoute: '/?mode=3d', out: 'output/compare',
});
export class CompareUsageError extends Error {}
export const COMPARE_READY_TIMEOUT_MS = 30_000;

export function parseCompareArgs(args) {
  const options = { ...DEFAULT_COMPARE_OPTIONS, only: [] };
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === '--help') { options.help = true; continue; }
    if (!['--base', '--chromium', '--settle-seconds', '--legacy-route', '--out', '--only'].includes(key)) throw new CompareUsageError(`Option inconnue : ${key}`);
    const value = args[++index];
    if (typeof value !== 'string' || !value.trim() || value.startsWith('--')) throw new CompareUsageError(`Valeur manquante pour ${key}.`);
    if (key === '--base') options.base = value.replace(/\/+$/, '');
    else if (key === '--chromium') options.chromium = value;
    else if (key === '--out') options.out = value;
    else if (key === '--legacy-route') options.legacyRoute = value;
    else if (key === '--only') options.only.push(value);
    else {
      const seconds = Number(value);
      if (!Number.isFinite(seconds) || seconds < 0 || seconds * 1000 > 2 ** 31 - 1) throw new CompareUsageError('--settle-seconds attend une durée positive ou nulle représentable par le navigateur.');
      options.settleSeconds = seconds;
    }
  }
  try { if (!['http:', 'https:'].includes(new URL(options.base).protocol)) throw new Error(); }
  catch { throw new CompareUsageError('--base attend une URL HTTP(S).'); }
  if (!options.legacyRoute.startsWith('/') || options.legacyRoute.startsWith('//')) throw new CompareUsageError('--legacy-route attend un chemin local commençant par /.');
  options.only = [...new Set(options.only)];
  return options;
}

/** Read the literal contract without evaluating the TS module and its GPU-related imports. */
export function gateSceneIdsFromSource(source) {
  const match = source.match(/export\s+const\s+GATE_SCENE_IDS\s*=\s*\[([\s\S]*?)\]\s*as\s+const/);
  if (!match) throw new CompareUsageError('GATE_SCENE_IDS doit rester un tableau littéral.');
  const body = match[1].replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  const ids = [...body.matchAll(/(['"])([a-z0-9]+(?:-[a-z0-9]+)*)\1/g)].map(item => item[2]);
  const remainder = body.replace(/(['"])([a-z0-9]+(?:-[a-z0-9]+)*)\1/g, '').replace(/[\s,]/g, '');
  if (!ids.length || remainder || new Set(ids).size !== ids.length) throw new CompareUsageError('Identifiants de porte invalides ou dupliqués.');
  return ids;
}

export function capturePlan(options, ids, experiences) {
  for (const id of options.only) if (!ids.includes(id)) throw new CompareUsageError(`Scène inconnue : ${id}`);
  const selected = ids.filter(id => !options.only.length || options.only.includes(id));
  const plan = selected.map(id => {
    const experience = experiences.find(item => item.id === id);
    if (!experience?.title?.fr?.trim()) throw new CompareUsageError(`Titre français absent : ${id}`);
    return { kind: 'next', id, title: experience.title.fr, route: `/?engine=next#/play/${encodeURIComponent(id)}`, file: `next-${id}.png` };
  });
  return [...plan, { kind: 'legacy', id: 'legacy-reference', title: 'Référence historique, scène non équivalente', route: options.legacyRoute, file: 'legacy-reference.png' }];
}

export function comparisonExitCode(plan, captures) {
  if (plan.filter(target => target.kind === 'legacy').length !== 1 || !plan.some(target => target.kind === 'next') || captures.length !== plan.length) return 1;
  return plan.every(target => {
    const matches = captures.filter(capture => capture.kind === target.kind && capture.id === target.id);
    const capture = matches[0];
    return matches.length === 1 && capture.ready === true && capture.file === target.file
      && Number.isFinite(capture.readyMs) && capture.readyMs >= 0 && capture.readyMs <= COMPARE_READY_TIMEOUT_MS
      && capture.visibility === 'visible' && !capture.error && capture.errors.length === 0;
  }) ? 0 : 1;
}

export function createComparisonReport(metadata, plan, captures) {
  return { schemaVersion: 1, ...metadata, viewport: { width: 1280, height: 800 }, legacyEquivalent: false,
    plan, captures, exitCode: comparisonExitCode(plan, captures) };
}
export const comparisonJson = report => `${JSON.stringify(report, null, 2)}\n`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function captureCell(target, capture, delay) {
  const image = capture?.file ? `<img src="${escape(capture.file)}" alt="${escape(target.title)}">` : '<p>Capture indisponible.</p>';
  const errors = [...(capture?.errors ?? []), ...(capture?.error ? [capture.error] : [])];
  return `<figure>${image}<figcaption><code>${escape(target.route)}</code><br>Délai après prêt : ${escape(delay)} s · visibilité : ${escape(capture?.visibility ?? 'inconnue')}<br>Erreurs : ${errors.length}${errors.length ? `<ul>${errors.map(error => `<li>${escape(error)}</li>`).join('')}</ul>` : ''}</figcaption></figure>`;
}

export function createComparisonHtml(report) {
  const legacy = report.plan.find(target => target.kind === 'legacy');
  const legacyCapture = report.captures.find(capture => capture.kind === 'legacy');
  const rows = report.plan.filter(target => target.kind === 'next').map(target => {
    const capture = report.captures.find(item => item.kind === 'next' && item.id === target.id);
    return `<tr data-scene-row="${escape(target.id)}"><th scope="row">${escape(target.title)}</th><td>${captureCell(target, capture, report.settleSeconds)}</td><td>${captureCell(legacy, legacyCapture, report.settleSeconds)}</td></tr>`;
  }).join('\n');
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comparaison des bassins</title>
<style>body{margin:24px auto;padding:0 16px;max-width:1600px;font:14px/1.5 system-ui,sans-serif;color:#203039;background:#f7f9fa}h1{font-size:26px;letter-spacing:-.02em}table{width:100%;table-layout:fixed;border-collapse:collapse;background:white}th,td{padding:12px;border-bottom:1px solid #cbd6db;vertical-align:top}thead th{text-align:left}tbody th{font-weight:600;text-align:left}figure{margin:0}img{display:block;width:100%;height:auto}figcaption{margin-top:8px;color:#40535e}code,li{overflow-wrap:anywhere}a{color:#12647b}ul{padding-left:20px}col.scene{width:192px}col.image{width:calc((100% - 192px)/2)}</style></head>
<body><h1>Comparaison des bassins</h1><p>Référence historique, scène non équivalente : la même capture de l’ancien bassin 3D est réutilisée pour chaque ligne.</p>
<p>Date : ${escape(report.startedAt)} · Navigateur : ${escape(report.browserVersion ?? 'non disponible')} · Copie CLI : ${escape(report.commandCommit ?? 'non identifiée')}</p>
<p>Campagne technique ${report.exitCode === 0 ? 'terminée sans erreur' : 'incomplète ou en erreur'}. Aucun verdict visuel ni équivalence physique n’est déduit de ces captures. <a href="report.json">Métadonnées JSON</a></p>
<table><colgroup><col class="scene"><col class="image"><col class="image"></colgroup><thead><tr><th>Scène</th><th>Nouveau moteur</th><th>Référence historique, scène non équivalente</th></tr></thead><tbody>${rows}</tbody></table></body></html>\n`;
}
