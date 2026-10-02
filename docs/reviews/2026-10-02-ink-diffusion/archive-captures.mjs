import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const rawReport = await readFile(directory + 'app-result.json');
const report = JSON.parse(rawReport);
if (!report.ok || !report.sourcesUnchanged || report.cases.length !== 4 || !report.cases.every(c => c.ok)) {
  throw Error('Only a complete, unchanged-source app proof may be archived as the final capture selection');
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const selection = /-(?:cpu|gpu)-(?:3200|12000)-(?:rest|after100)-(?:native|concentration)\.png$/;
const extras = /-gpu-12000-(?:neutral-(?:on|off)|stir-native|emitter-colored-(?:native|concentration))\.png$|\-gpu-3200-(?:budget-hud|reset-fresh-epoch)\.png$/;
await mkdir(directory + 'captures', { recursive: true });
const images = [];
for (const source of report.imageFiles) {
  const bytes = await readFile(root + source);
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('Invalid PNG: ' + source);
  const entry = { source, sha256: sha(bytes), bytes: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (selection.test(source) || extras.test(source)) {
    const name = source.split('/').at(-1).replace(/^app-\d+-/, '');
    await copyFile(root + source, directory + 'captures/' + name);
    entry.savedAs = 'docs/reviews/2026-10-02-ink-diffusion/captures/' + name;
  }
  images.push(entry);
}
const manifest = {
  schema: 1, appReportSha256: sha(rawReport), appStartedAt: report.startedAt,
  appFinishedAt: report.finishedAt, sourcesUnchanged: true,
  scope: 'Unmodified native and diagnostic PNGs from the final real-app run. Raw unselected PNGs remain local; no image processing.',
  images,
};
await writeFile(directory + 'captures-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
const campaigns = [];
for (const name of ['cpu-result.json', 'gpu-result.json', 'gpu-followup-result.json']) {
  const bytes = await readFile(directory + name), result = JSON.parse(bytes);
  if (!result.ok || !result.sourcesUnchanged) throw Error('Incomplete numeric campaign: ' + name);
  const before = result.sourceHashesBefore || result.productSourceHashesBefore;
  const after = result.sourceHashesAfter || result.productSourceHashesAfter;
  const compared = [], differences = [];
  for (const [path, previousSha256] of Object.entries(before)) {
    if (!path.startsWith('src/')) continue;
    if (after[path] !== previousSha256) throw Error('Source changed inside numeric campaign: ' + path);
    const currentSha256 = sha(await readFile(root + path));
    compared.push(path);
    if (currentSha256 !== previousSha256) differences.push({ path, previousSha256, currentSha256 });
  }
  if (!compared.length || differences.length !== 1 || differences[0].path !== 'src/main.ts') {
    throw Error('Unexpected numeric/app source difference: ' + JSON.stringify({ name, differences }));
  }
  campaigns.push({ report: name, reportSha256: sha(bytes), productFilesCompared: compared.length, differences });
}
await writeFile(directory + 'campaign-source-proof.json', JSON.stringify({
  schema: 1, ok: true, finalAppReportSha256: manifest.appReportSha256, campaigns,
  interpretation: 'Every numeric campaign froze its own sources. Against the final app, src/main.ts alone changed: telemetry is scheduled after render in the development advance API. All numerical operators, physical kernels, Sim classes and material owners are byte-identical. This is a source comparison, not a replay or new hardware qualification.',
}, null, 2) + '\n');
console.log(JSON.stringify({ images: images.length, saved: images.filter(i => i.savedAs).length, appReportSha256: manifest.appReportSha256, campaignSourceComparisons: campaigns.map(c => ({ report: c.report, files: c.productFilesCompared, changed: c.differences.map(d => d.path) })) }));
