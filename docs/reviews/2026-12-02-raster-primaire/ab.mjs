// A/B of primary-ray raster vs BVH. Usage: node ab.mjs <outdir> ; run from repo root with dist built.
import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
const repo = process.cwd();
const { chromium } = createRequire(repo + '/package.json')('playwright');
const { webgpuLaunchOptions, hardwareAdapterProblem } = await import(repo + '/scripts/webgpuLaunch.mjs');
const out = process.argv[2]; await mkdir(out, { recursive: true });
const { adapter, ...opts } = webgpuLaunchOptions({});
const browser = await chromium.launch(opts);
const results = [];
try {
  for (const [run, raster] of (process.env.RUNS ? JSON.parse(process.env.RUNS) : [[1, '0'], [2, '1'], [3, '1'], [4, '0']])) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    page.on('pageerror', e => errors.push('PAGE ' + e.message.slice(0, 200)));
    await page.route('http://127.0.0.1:9411/**', async route => {
      const u = new URL(route.request().url()); const rel = decodeURIComponent(u.pathname).slice(1) || 'index.html';
      try {
        let data = await readFile(path.join(repo, 'dist', rel));
        if (rel.startsWith('assets/main3d-') && rel.endsWith('.js')) {
          const js = data.toString(); const rx = js.match(/([\w$]+)\.yaw=\.08,[\w$]+\.pitch=\.36/); if (!rx) throw Error('camera lookup');
          data = Buffer.from(js.replace('window.__simRef=()=>', 'window.filmCamera=()=>' + rx[1] + ';window.__simRef=()=>'));
        }
        const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(rel)];
        await route.fulfill({ body: data, contentType: mime || 'application/octet-stream' });
      } catch (e) { await route.fulfill({ status: 404 }); }
    });
    await page.addInitScript(() => { let x = 123456789; Math.random = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; });
    await page.goto(`http://127.0.0.1:9411/?mode=3d&renderer=${process.env.RENDERER || 'ssfr'}&pcount=4000&debug&prof=1&primaryraster=${raster}${process.env.EXTRA || ''}`);
    await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 12, null, { timeout: 90000 });
    const info = await page.evaluate(() => { const i = window.__gpuAdapter?.info; return i && { vendor: i.vendor, isFallbackAdapter: i.isFallbackAdapter }; });
    const problem = hardwareAdapterProblem(info); if (problem) throw Error(problem);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => __gpuHealth().paused && !__gpuHealth().queuePending);
    const setup = await page.evaluate(async () => {
      const sim = __simRef(), r = filmCamera(); window.r = r; window.sim = sim;
      sim.tap.on = false; sim.pour = null; sim.bodies.length = 0; sim._bodyDirty = true; sim.clearRocks();
      await __ink3D.reset(1); await __ink3D.advance(24); await sim.syncTelemetry();
      const level = sim.measuredWaterLevel;
      const board = sim.dropBody(2, 0, level + 37, -19);
      Object.assign(board, { vy: -160, vz: 138, qz: Math.sin(25 * Math.PI / 360), qw: Math.cos(25 * Math.PI / 360) });
      return { size: [r.bw, r.bh], primaryRaster: r.primaryRaster, hasRasterPipe: !!r.pipeSceneRaster, bg: !!r.bgSceneRaster, views: !!r.rasterViews, rangeBuf: !!r.sceneRasterRangeBuf, layout: !!r.L_sceneRaster, ranges: r.sceneAsset?.triangleRanges, level };
    });
    const frames = [];
    for (let i = 1; i <= 36; i++) {
      const f = await page.evaluate(async () => {
        await __ink3D.advance(1);
        const prof = await r.readGpuProfile();
        const get = n => prof?.filter(x => x.name === n).reduce((s, x) => s + x.ms, 0) ?? null;
        return { shade: get('shade'), raster: get('sceneRaster'), total: prof?.reduce((s, x) => s + x.ms, 0) ?? null, names: prof?.length ?? 0 };
      });
      frames.push(f);
      if ([1, 12, 36].includes(i)) {
        const png = await page.evaluate(async () => { const { width, height, rgba } = await __ink3D.capture(); const c = document.createElement('canvas'); c.width = width; c.height = height; c.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0); return c.toDataURL().split(',')[1]; });
        await writeFile(`${out}/run${run}-raster${raster}-f${i}.png`, Buffer.from(png, 'base64'));
      }
    }
    const health = await page.evaluate(() => { const h = __gpuHealth(); return { rendererError: h.rendererError, simulationError: h.simulationError, fatal: h.fatalGpuError, lastErr: r.lastErr }; });
    const med = k => { const v = frames.map(f => f[k]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
    const p95 = k => { const v = frames.map(f => f[k]).filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(0.95 * v.length))] : null; };
    const res = { run, raster, setup, health, errors, shadeMedian: med('shade'), shadeP95: p95('shade'), rasterMedian: med('raster'), totalMedian: med('total'), totalP95: p95('total'), passes: frames[0].names };
    results.push(res); console.log(JSON.stringify(res));
    await page.close();
  }
} finally {
  await writeFile(`${out}/ab.json`, JSON.stringify(results, null, 1));
  await browser.close();
}
