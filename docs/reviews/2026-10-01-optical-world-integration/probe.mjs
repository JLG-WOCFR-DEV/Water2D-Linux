import { chromium } from 'playwright';
import { readFile, writeFile, readdir, access, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const directory = new URL('.', import.meta.url).pathname;
const proofDirectory = 'docs/reviews/2026-10-01-optical-world-integration/';
async function sourceFiles(folder) {
  const result = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = folder + '/' + entry.name;
    if (entry.isDirectory()) result.push(...(await sourceFiles(path)));
    else if (/\.(ts|wgsl)$/.test(entry.name)) result.push(path);
  }
  return result;
}
const files = [
  ...(await sourceFiles('src')),
  proofDirectory + 'probe.mjs',
  proofDirectory + 'browser-probe.mjs',
  proofDirectory + 'oracle.mjs',
  proofDirectory + 'probe.html',
  'docs/contracts/optical-world-integration-r31b.md',
  'docs/contracts/optical-world-geometry-r31.md',
  'docs/reviews/2026-10-01-optical-world-geometry/gpu-result.json',
];
async function hashes() {
  const result = {};
  for (const path of files)
    result[path] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
  return result;
}
const sourceHashesBefore = await hashes();
const frozen = JSON.parse(
  await readFile('docs/reviews/2026-10-01-optical-world-geometry/gpu-result.json', 'utf8'),
);
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const pageErrors = [];
let report;
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'log') process.stdout.write(message.text() + '\n');
  });
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/' + proofDirectory + 'probe.html');
  report = await page.evaluate(async (snapshot) => {
    const { runProbe } = await import('/docs/reviews/2026-10-01-optical-world-integration/browser-probe.mjs');
    return runProbe(snapshot);
  }, frozen);
} catch (error) {
  report ??= { ok: false, failure: error.stack || error.message, images: [] };
} finally {
  await browser.close();
}
const sourceHashesAfter = await hashes();
report.sourceHashesBefore = sourceHashesBefore;
report.sourceHashesAfter = sourceHashesAfter;
report.sourcesUnchanged = JSON.stringify(sourceHashesBefore) === JSON.stringify(sourceHashesAfter);
report.pageErrors = pageErrors;
report.ok &&= report.sourcesUnchanged && pageErrors.length === 0;
// Preserve every preceding result and its images before overwriting the candidate.
try {
  await access(directory + 'gpu-result.json');
  const old = JSON.parse(await readFile(directory + 'gpu-result.json', 'utf8'));
  let index = 1;
  while (true) {
    try {
      await access(directory + `gpu-result-${old.ok ? 'green' : 'red'}-${index}.json`);
      index++;
    } catch {
      break;
    }
  }
  await copyFile(
    directory + 'gpu-result.json',
    directory + `gpu-result-${old.ok ? 'green' : 'red'}-${index}.json`,
  );
  for (const name of old.imageFiles || [])
    try {
      await copyFile(
        directory + name,
        directory + name.replace('.png', `-${old.ok ? 'green' : 'red'}-${index}.png`),
      );
    } catch {}
} catch {}
report.imageFiles = [];
for (const image of report.images || []) {
  await writeFile(directory + image.name, Buffer.from(image.data.split(',')[1], 'base64'));
  report.imageFiles.push(image.name);
}
delete report.images;
// Native diagnostic thumbnails remain referenced as individual proof files;
// JSON records geometry/status/parameters, without retaining base64 duplicates.
for (const family of ['native', 'world', 'transmission'])
  for (const row of report[family] || []) {
    for (const [name, data] of Object.entries(row.views || {})) {
      const file = `${family}-${row.kind ? row.kind + '-' : ''}${row.scene}-${row.pose}-${name}.png`;
      await writeFile(directory + file, Buffer.from(data.split(',')[1], 'base64'));
      row.views[name] = file;
      report.imageFiles.push(file);
    }
  }
await writeFile(directory + 'gpu-result.json', JSON.stringify(report, null, 2));
process.stdout.write(
  JSON.stringify({
    ok: report.ok,
    failure: report.failure,
    pageErrors,
    unchanged: report.sourcesUnchanged,
    nativeCases: report.native?.length,
    worldCases: report.world?.length,
    transportCases: report.transmission?.length,
    analytic: report.analytic?.map((a) => ({ name: a.name, status: a.path.status, ok: a.check.ok })),
    parityCases: report.parity?.length,
    resources: report.resources?.map((r) => ({ label: r.label, peak: r.peakRequestedBytes })),
    gpuErrors: report.gpuErrors,
  }) + '\n',
);
// Fail explicitly after the saved report as well as exposing its JSON verdict.
// The supervisor's status alone is not the geometry/transport acceptance gate.
if (!report.ok) throw Error('R31-b acceptance failed; see gpu-result.json');
