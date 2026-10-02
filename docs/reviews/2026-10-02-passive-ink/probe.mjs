import { chromium } from 'playwright';
import { readFile, writeFile, readdir, copyFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
const directory = 'docs/reviews/2026-10-02-passive-ink/';
async function sources(folder) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = folder + '/' + entry.name;
    if (entry.isDirectory()) files.push(...(await sources(path)));
    else if (/\.(ts|wgsl)$/.test(entry.name)) files.push(path);
  }
  return files;
}
const files = [
  ...(await sources('src')),
  directory + 'probe.mjs',
  directory + 'browser-probe.mjs',
  directory + 'scatter-replay.mjs',
  directory + 'probe.html',
  'docs/contracts/fluid-material-ink-2026-10-02.md',
];
async function hashes() {
  const result = {};
  for (const path of files)
    result[path] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
  return result;
}
const before = await hashes(),
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] }),
  pageErrors = [];
let report;
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'log') process.stdout.write(message.text() + '\n');
  });
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/' + directory + 'probe.html');
  report = await page.evaluate(async () => {
    const { runProbe } = await import('/docs/reviews/2026-10-02-passive-ink/browser-probe.mjs');
    return await runProbe();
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
  await access(directory + 'gpu-result.json');
  existing = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (existing) {
  let index = 1;
  while (true) {
    try {
      await copyFile(
        directory + 'gpu-result.json',
        directory + `gpu-result-history-${index}.json`,
        constants.COPYFILE_EXCL,
      );
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      index++;
    }
  }
}
await writeFile(directory + 'gpu-result.json', JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    ok: report.ok,
    device: report.device,
    sourcesUnchanged: report.sourcesUnchanged,
    failure: report.failure,
    redFailure: report.redFailure,
    campaignFailure: report.campaignFailure,
    campaigns: report.campaigns?.map((c) => ({
      population: c.population,
      steps: c.steps,
      finalLiveCount: c.finalLiveCount,
      emittedCount: c.emittedCount,
      removedCount: c.removedCount,
    })),
    pageErrors,
  }),
);
process.exitCode = report.ok ? 0 : 1;
