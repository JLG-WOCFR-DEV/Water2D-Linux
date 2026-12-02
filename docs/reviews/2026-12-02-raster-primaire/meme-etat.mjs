// Same-state comparison of the raster and BVH shade pipelines. node same.mjs <out.json>
import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
const repo = process.cwd();
const { chromium } = createRequire(repo + '/package.json')('playwright');
const { webgpuLaunchOptions } = await import(repo + '/scripts/webgpuLaunch.mjs');
const { adapter, ...opts } = webgpuLaunchOptions({});
const browser = await chromium.launch(opts);
const BVH = `  if (!invisibleTank() || ENV.extra.z < 0.5) {
    if (!invisibleTank()) {
      let frameHit = tankAssetSurface(ro, rd, tHit);
      if (frameHit.distance > 0.02) {
        col = sceneAssetMaterial(frameHit, rd, sunDir(), keyI(), fillI());
        tHit = frameHit.distance;
      }
    }
    if (!invisibleTank() || ENV.tap.w > 0.5) {
      let tapHit = tapSurface(ro, rd, tHit);
      if (tapHit.distance > 0.02) {
        col = tapMaterial(tapHit, rd, sunDir(), keyI(), fillI());
        tHit = tapHit.distance;
      }
    }
  }`;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  await page.route('http://127.0.0.1:9411/**', async route => {
    const u = new URL(route.request().url()); const rel = decodeURIComponent(u.pathname).slice(1) || 'index.html';
    try {
      let data = await readFile(path.join(repo, 'dist', rel));
      if (rel.startsWith('assets/main3d-') && rel.endsWith('.js')) {
        const js = data.toString(); const rx = js.match(/([\w$]+)\.yaw=\.08,[\w$]+\.pitch=\.36/);
        data = Buffer.from(js.replace('window.__simRef=()=>', 'window.filmCamera=()=>' + rx[1] + ';window.__simRef=()=>'));
      }
      const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.glb': 'model/gltf-binary' }[path.extname(rel)];
      await route.fulfill({ body: data, contentType: mime || 'application/octet-stream' });
    } catch { await route.fulfill({ status: 404 }); }
  });
  await page.addInitScript(() => {
    const makeModule = GPUDevice.prototype.createShaderModule, makePipe = GPUDevice.prototype.createRenderPipeline;
    const modules = new Map(), pipelines = new Map();
    GPUDevice.prototype.createShaderModule = function (d) { const m = makeModule.call(this, d); if (d.label === 'ssfr.shade') modules.set(m, d.code); return m; };
    GPUDevice.prototype.createRenderPipeline = function (d) { const p = makePipe.call(this, d); if (d.label === 'ssfr.shade') pipelines.set(p, { descriptor: d, code: modules.get(d.fragment.module) }); return p; };
    window.shadeSource = r => pipelines.get(r.pipeShade);
  });
  const cams = process.argv[3] ? process.argv[3].split(',') : ['outside'];
  const all = [];
  for (const cam of cams) {
    await page.goto(`http://127.0.0.1:9411/?mode=3d&renderer=ssfr&pcount=4000&debug&prof=1&cameraangle=${cam}`);
    await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 12, null, { timeout: 90000 });
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => __gpuHealth().paused && !__gpuHealth().queuePending);
    const res = await page.evaluate(async BVH => {
      const sim = __simRef(), r = filmCamera(), d = r.device;
      const { descriptor, code } = window.shadeSource(r);
      const a = code.indexOf('  // The raster pass applied the same visibility rules');
      const b = code.indexOf('    tHit = raster.x;\n  }', a);
      if (a < 0 || b < 0) throw Error('raster block not found');
      const bvhCode = code.slice(0, a) + BVH + code.slice(b + '    tHit = raster.x;\n  }'.length);
      const module = d.createShaderModule({ code: bvhCode });
      const bvhPipe = await d.createRenderPipelineAsync({ ...descriptor, label: 'bvh', vertex: { ...descriptor.vertex, module }, fragment: { ...descriptor.fragment, module } });
      const size = [r.bw, r.bh];
      const format = descriptor.fragment.targets[0].format;
      const mk = () => d.createTexture({ size, format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      const out = [mk(), mk()], aux = d.createTexture({ size, format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      const rowBytes = Math.ceil(size[0] * 8 / 256) * 256;
      const read = [0, 1].map(() => d.createBuffer({ size: rowBytes * size[1], usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }));
      const qs = d.createQuerySet({ type: 'timestamp', count: 4 });
      const qr = d.createBuffer({ size: 32, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      const qm = d.createBuffer({ size: 32, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      sim.tap.on = true; await __ink3D.reset(1); await __ink3D.advance(60);
      const level = await sim.syncTelemetry().then(() => sim.measuredWaterLevel);
      const board = sim.dropBody(2, 0, level + 37, -19);
      Object.assign(board, { vy: -160, vz: 138, qz: Math.sin(25 * Math.PI / 360), qw: Math.cos(25 * Math.PI / 360) });
      const frames = [];
      for (let f = 0; f < 24; f++) {
        await __ink3D.advance(1);
        const enc = d.createCommandEncoder();
        if (true) {
          const [tap, tank] = r.sceneAsset.triangleRanges, z = [0, 0, 0, 0];
          const pr = enc.beginRenderPass({ colorAttachments: [r.rasterViews.hit, r.rasterViews.normal, r.rasterViews.albedo].map(view => ({ view, loadOp: 'clear', storeOp: 'store', clearValue: z })),
            depthStencilAttachment: { view: r.rasterViews.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' } });
          pr.setPipeline(r.pipeSceneRaster); pr.setBindGroup(0, r.bgSceneRaster); pr.setBindGroup(1, r.sceneAsset.rasterBindGroup);
          pr.draw(tank[1] * 3, 1, 0, 0); pr.draw(tap[1] * 3, 1, 0, 1); pr.end();
        }
        [r.pipeShade, bvhPipe].forEach((pipe, i) => {
          const p = enc.beginRenderPass({ colorAttachments: [
            { view: out[i].createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] },
            { view: aux.createView(), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
            timestampWrites: { querySet: qs, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } });
          p.setPipeline(pipe); p.setBindGroup(0, r.bgShade); p.setBindGroup(1, r.sceneAsset.bindGroup); p.draw(4); p.end();
          enc.copyTextureToBuffer({ texture: out[i] }, { buffer: read[i], bytesPerRow: rowBytes }, size);
        });
        enc.resolveQuerySet(qs, 0, 4, qr, 0); enc.copyBufferToBuffer(qr, 0, qm, 0, 32);
        d.queue.submit([enc.finish()]);
        await Promise.all([...read.map(x => x.mapAsync(GPUMapMode.READ)), qm.mapAsync(GPUMapMode.READ)]);
        const t = new BigUint64Array(qm.getMappedRange()); const ms = [Number(t[1] - t[0]) / 1e6, Number(t[3] - t[2]) / 1e6]; qm.unmap();
        if (f % 4 === 3) {
          const A = new Uint16Array(read[0].getMappedRange()), B = new Uint16Array(read[1].getMappedRange());
          const h2f = h => { const s = h >> 15, e = (h >> 10) & 31, m = h & 1023; const v = e === 0 ? m / 1024 * 2 ** -14 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15); return s ? -v : v; };
          let n = 0, over1 = 0, over5 = 0, maxd = 0, differentHit = 0; const stride = rowBytes / 2;
          for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
            const o = y * stride + x * 4; let dm = 0;
            for (let c = 0; c < 3; c++) { const va = Math.min(1, Math.max(0, h2f(A[o + c]))), vb = Math.min(1, Math.max(0, h2f(B[o + c]))); dm = Math.max(dm, Math.abs(va - vb) * 255); }
            n++; if (dm > 1) over1++; if (dm > 5) over5++; if (dm > maxd) maxd = dm;
          }
          if (f === 3 || f === 7) {
            const c = document.createElement('canvas'); c.width = size[0]; c.height = size[1];
            const img = new ImageData(size[0], size[1]);
            for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
              const o = y * stride + x * 4; let dm = 0;
              for (let k = 0; k < 3; k++) dm = Math.max(dm, Math.abs(Math.min(1, Math.max(0, h2f(A[o + k]))) - Math.min(1, Math.max(0, h2f(B[o + k])))) * 255);
              const g = Math.min(1, Math.max(0, h2f(B[o]))) * 90;
              const q = (y * size[0] + x) * 4; img.data[q] = dm > 5 ? 255 : g; img.data[q + 1] = dm > 5 ? 40 : g; img.data[q + 2] = dm > 5 ? 40 : g; img.data[q + 3] = 255;
            }
            c.getContext('2d').putImageData(img, 0, 0); (window.diffs ??= []).push(c.toDataURL().split(',')[1]);
            for (const [label, src] of [['raster', A], ['bvh', B]]) {
              const ci = new ImageData(size[0], size[1]);
              for (let y = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++) {
                const o = y * stride + x * 4, q = (y * size[0] + x) * 4;
                for (let k = 0; k < 3; k++) ci.data[q + k] = Math.min(1, Math.max(0, h2f(src[o + k]))) * 255;
                ci.data[q + 3] = 255;
              }
              const cc = document.createElement('canvas'); cc.width = size[0]; cc.height = size[1]; cc.getContext('2d').putImageData(ci, 0, 0);
              window.diffs.push(cc.toDataURL().split(',')[1]);
            }
          }
          frames.push({ f, rasterMs: ms[0], bvhMs: ms[1], over1: over1 / n, over5: over5 / n, max: maxd });
          read.forEach(x => x.unmap());
        } else { read.forEach(x => x.unmap()); frames.push({ f, rasterMs: ms[0], bvhMs: ms[1] }); }
      }
      [out[0], out[1], aux].forEach(x => x.destroy()); read.forEach(x => x.destroy()); qs.destroy(); qr.destroy(); qm.destroy();
      return { size, frames };
    }, BVH);
    const imgs = await page.evaluate(() => { const d = window.diffs ?? []; window.diffs = []; return d; });
    for (const [i, b64] of imgs.entries()) await writeFile(`${process.argv[2]}.${cam}.${i}.png`, Buffer.from(b64, 'base64'));
    const med = k => { const v = res.frames.map(f => f[k]).filter(x => x != null).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
    const diffs = res.frames.filter(f => f.over1 != null);
    const summary = { cam, rasterShadeMs: med('rasterMs'), bvhShadeMs: med('bvhMs'), over1: diffs.map(f => +(f.over1 * 100).toFixed(4)), over5: diffs.map(f => +(f.over5 * 100).toFixed(4)), max: diffs.map(f => +f.max.toFixed(1)) };
    console.log(JSON.stringify(summary)); all.push(summary);
  }
  console.log('errors', JSON.stringify(errors));
  await writeFile(process.argv[2], JSON.stringify(all, null, 1));
} finally { await browser.close(); }
