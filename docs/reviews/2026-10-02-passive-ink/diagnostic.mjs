import { chromium } from 'playwright';
import { readFile, writeFile, readdir, access, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
const directory = 'docs/reviews/2026-10-02-passive-ink/';
async function sourceFiles(folder) {
  const out = [];
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const path = folder + '/' + item.name;
    if (item.isDirectory()) out.push(...(await sourceFiles(path)));
    else if (/\.(ts|wgsl)$/.test(item.name)) out.push(path);
  }
  return out;
}
const files = [
  ...(await sourceFiles('src')),
  directory + 'diagnostic.mjs',
  directory + 'browser-diagnostic.mjs',
  directory + 'probe.html',
  'docs/contracts/fluid-material-ink-2026-10-02.md',
];
async function hashes() {
  const out = {};
  for (const path of files)
    out[path] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
  return out;
}
const before = await hashes(),
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] }),
  pageErrors = [];
let report;
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'log') console.log(msg.text());
  });
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/' + directory + 'probe.html');
  report = await page.evaluate(async () => {
    const { runDiagnostic } = await import('/docs/reviews/2026-10-02-passive-ink/browser-diagnostic.mjs');
    return runDiagnostic();
  });
} catch (error) {
  report = { ok: false, failure: error.stack || String(error) };
} finally {
  await browser.close();
}
const after = await hashes();
report.sourceHashesBefore = before;
report.sourceHashesAfter = after;
report.sourcesUnchanged = JSON.stringify(before) === JSON.stringify(after);
report.pageErrors = pageErrors;
report.ok &&= report.sourcesUnchanged && pageErrors.length === 0;
let existing = false;
try {
  await access(directory + 'gpu-diagnostic.json');
  existing = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (existing) {
  let n = 1;
  while (true) {
    try {
      await copyFile(
        directory + 'gpu-diagnostic.json',
        directory + `gpu-diagnostic-history-${n}.json`,
        constants.COPYFILE_EXCL,
      );
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      n++;
    }
  }
}
await writeFile(directory + 'gpu-diagnostic.json', JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    ok: report.ok,
    devices: report.devices,
    sourcesUnchanged: report.sourcesUnchanged,
    failure: report.failure,
    failedFixture: report.failedFixture,
    comparisons: report.comparisons?.map((c) => ({
      label: c.label,
      checkpoints: c.checkpoints.map((s) => ({
        step: s.step,
        physical: s.differences.physical.count,
        sidx: s.differences.sidx.count,
        params: s.differences.params.count,
        gstart: s.differences.gstart.count,
      })),
    })),
    pageErrors,
  }),
);
process.exitCode = report.ok ? 0 : 1;
