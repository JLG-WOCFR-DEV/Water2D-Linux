import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const [label = 'red'] = process.argv.slice(2);
const root = fileURLToPath(new URL('../../..', import.meta.url));
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage();
  // Same origin as Vite, with no app boot or HMR client competing with the fixture.
  await page.route('**/__basin_probe__', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>2D basin optical probe</title>' }));
  await page.goto('http://localhost:4186/__basin_probe__');
  const reports = await page.evaluate(async matrix => {
    const { runBasinContact2dProbe } = await import('/src/diagnostics/basinContact2d.ts');
    const cases = matrix ? [
      ['closed', {}], ['drain', { drain: true }], ['tank-off', { tank: false }],
      ['above-rim', { aboveRim: true }], ['dry-drop', { dryDrop: true }],
      ['dry-drop-off', { dryDrop: true, tank: false }], ['zoom', { zoom: 0.75 }],
    ] : [['single', {}]];
    const result = [];
    for (const [name, options] of cases) result.push({ name, ...await runBasinContact2dProbe(options) });
    return result;
  }, label === 'matrix');
  const dir = `${root}/docs/reviews/2026-09-30-water-audit`;
  await mkdir(dir, { recursive: true });
  for (const report of reports) {
    const dataUrl = report.image.dataUrl;
    delete report.image.dataUrl;
    const suffix = reports.length === 1 ? label : `${label}-${report.name}`;
    await writeFile(`${dir}/basin-${suffix}.json`, JSON.stringify(report, null, 2));
    await writeFile(`${dir}/basin-${suffix}.png`, Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  const drop = reports.find(r => r.name === 'dry-drop');
  const dropOff = reports.find(r => r.name === 'dry-drop-off');
  const dryIdentity = !drop || JSON.stringify(drop.normals) === JSON.stringify(dropOff.normals);
  const summary = { ok: reports.every(r => r.ok) && dryIdentity, dryIdentity, cases: reports };
  await writeFile(`${dir}/basin-${label}.json`, JSON.stringify(reports.length === 1 ? reports[0] : summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) process.exitCode = 1;
} finally { await browser.close(); }
