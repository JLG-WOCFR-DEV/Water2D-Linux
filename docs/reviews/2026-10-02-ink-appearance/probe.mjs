import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const output = root + 'output/playwright/ink-appearance/';
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
async function sourceFiles(folder) {
  const result = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = folder + '/' + entry.name;
    if (entry.isDirectory()) result.push(...await sourceFiles(path));
    else if (/\.(ts|wgsl|mjs|html)$/.test(entry.name)) result.push(path);
  }
  return result.sort();
}
const files = [
  ...await sourceFiles(root + 'src'),
  ...(await sourceFiles(directory)).filter(path => !/\/(?:app-probe|browser-app)\.mjs$/.test(path)),
  root + 'docs/contracts/ink-appearance-m2-2026-10-02.md',
  root + 'docs/contracts/fluid-material-ink-2026-10-02.md',
];
async function hashes() {
  return Object.fromEntries(await Promise.all(files.map(async path => [
    path.replace(root, ''), createHash('sha256').update(await readFile(path)).digest('hex'),
  ])));
}
async function archive(path) {
  try { await access(path); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const suffix = path.slice(0, -5);
  for (let index = 1; ; index++) {
    try { await copyFile(path, suffix + `-history-${index}.json`, constants.COPYFILE_EXCL); return; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
}
await mkdir(output, { recursive: true });
const before = await hashes(), pageErrors = [], gpuErrors = [], imageFiles = [];
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
let report;
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('console', message => { if (message.type() === 'log') process.stdout.write(message.text() + '\n'); });
  await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.exposeFunction('saveM2Image', async (name, dataUrl) => {
    if (!/^[a-z0-9-]+\.png$/.test(name) || !dataUrl.startsWith('data:image/png;base64,')) throw Error('Invalid local M2 image');
    const path = output + name;
    await writeFile(path, Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64'));
    imageFiles.push(path.replace(root, ''));
  });
  await page.exposeFunction('recordM2GpuError', message => gpuErrors.push(message));
  await page.goto(base + '/docs/reviews/2026-10-02-ink-appearance/probe.html');
  report = await page.evaluate(async () => {
    const { runProbe } = await import('/docs/reviews/2026-10-02-ink-appearance/browser-probe.mjs');
    return await runProbe();
  });
} catch (error) {
  report = { ok: false, failure: error.stack || String(error) };
} finally { await browser.close(); }
const after = await hashes();
Object.assign(report, { base, sourceHashesBefore: before, sourceHashesAfter: after,
  sourcesUnchanged: JSON.stringify(before) === JSON.stringify(after), pageErrors, gpuErrors, imageFiles });
report.ok = Boolean(report.ok && report.sourcesUnchanged && pageErrors.length === 0 && gpuErrors.length === 0);
await archive(directory + 'gpu-result.json');
await writeFile(directory + 'gpu-result.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok: report.ok, device: report.device, sourcesUnchanged: report.sourcesUnchanged,
  cases: report.cases?.length, imageFiles: imageFiles.length, failure: report.failure, pageErrors, gpuErrors }));
process.exitCode = report.ok ? 0 : 1;
