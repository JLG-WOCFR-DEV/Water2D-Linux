// Selftest GPU local via Chromium + SwiftShader (WebGPU logiciel).
// Usage : node scripts/gpu-selftest.mjs [url ...]   (défaut : smoke 2D+3D avec corps/rochers)
import { chromium } from 'playwright';
import { validateGpuSelftestResult } from './gpuSelftest.mjs';

if (process.argv[2] === '--validate-json'){
  try {
    const result = JSON.parse(process.argv[3] ?? 'null');
    const validation = validateGpuSelftestResult(result);
    console.log(validation.ok ? 'Contrat GPU valide.' : 'Raisons: ' + validation.reasons.join(' | '));
    process.exit(validation.ok ? 0 : 1);
  } catch (error) {
    console.error('JSON de self-test invalide: ' + (error instanceof Error ? error.message : String(error)));
    process.exit(2);
  }
}

const BASE = process.env.BASE || 'http://localhost:8001';
const pages = process.argv.length > 2
  ? process.argv.slice(2)
  : [
      '/?force&selftest=3&duck&rock',
      '/?mode=3d&force&selftest=3&duck&ball&rock',
      '/?mode=flex&force&selftest=3&duck&ball&rock'
    ];

const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--use-angle=swiftshader',
    '--use-webgpu-adapter=swiftshader',
    '--enable-features=SkiaGraphite',
    '--no-sandbox'
  ]
});

let fail = 0;
for (const path of pages){
  const url = BASE + path;
  const page = await browser.newPage();
  const logs = [];
  page.on('console', m => { const t = m.text(); if (t) logs.push('[console] ' + t.slice(0, 300)); });
  page.on('pageerror', e => logs.push('[pageerror] ' + String(e).slice(0, 400)));
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => window.__done === true, null, { timeout: 90000 });
    await page.waitForFunction(() => !!window.__getLog, null, { timeout: 5000 }).catch(() => {});
    const result = await page.evaluate(() => ({
      result: window.__result || null,
      log: window.__getLog ? window.__getLog() : '(pas de log)',
      shot: typeof window.__shot === 'string' ? window.__shot.slice(0, 32) : window.__shot || null
    }));
    const r = result.result;
    const validation = validateGpuSelftestResult(r);
    if (!validation.ok) fail++;
    console.log('\n=== ' + path + ' → ' + (validation.ok ? 'OK' : 'ÉCHEC') + ' ===');
    console.log(validation.ok ? 'Contrat GPU valide.' : 'Raisons: ' + validation.reasons.join(' | '));
    console.log(JSON.stringify(r || null).slice(0, 600));
    if (result.log) console.log(result.log.split('\n').filter(Boolean).slice(-12).join('\n'));
    for (const l of logs.filter(l => /error|fail|lost|warn|GPU/i.test(l)).slice(0, 8)) console.log(l);
  } catch (e){
    fail++;
    console.log('\n=== ' + path + ' → EXCEPTION ===');
    console.log(String(e).slice(0, 400));
    for (const l of logs.slice(-6)) console.log(l);
  }
  await page.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
