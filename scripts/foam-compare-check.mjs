#!/usr/bin/env node
// Deterministic GPU A/B comparison for the bubble-raft foam (the default) against the foam before it (?foam=classic).
// Spawns an ephemeral Vite dev server (so ?gpuProfile=1 and __water2dDev work) and tears it down cleanly.
// With --base it uses a server already running: Vite refuses a second one for the same folder.
//   node scripts/foam-compare-check.mjs --out=/abs/dir [--base=http://127.0.0.1:4534]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const outDir = path.resolve(option('out', 'output/foam-ab'));
mkdirSync(outDir, { recursive: true });

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close(() => resolve(addr.port));
    });
  });
}

async function waitForServer(url, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Vite dev server did not respond at ${url}`);
}

async function acquireWithWait(lockPath, mission, maxWaitMs = 300_000) {
  const end = Date.now() + maxWaitMs;
  while (Date.now() < end) {
    if (acquire(lockPath, mission, { ttlMinutes: 10 }).ok) return true;
    await new Promise((r) => setTimeout(r, 4000));
  }
  return false;
}

const given = option('base', ''),
  port = given ? 0 : await freePort();
const base = given || `http://127.0.0.1:${port}`;
const vite = given ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
const lockPath = defaultLockPath();
let locked = false;
let browser = null;

try {
  await waitForServer(base);
  locked = await acquireWithWait(lockPath, 'foam-compare-check');
  if (!locked) throw new Error('GPU lock stayed busy > 150 s');

  browser = await launchHeadless();
  const context = await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' });

  async function runCase(route, shots, foamQuery) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
    const extra = foamQuery ? `&foam=${foamQuery}` : '';
    const url = `${base}/?opening=0&paused=1&calm=0&dynamicScale=0&frame=0&tier=standard&gpuProfile=1${extra}#/play/${route}`;
    await page.goto(url);
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
      timeout: 90_000,
    });

    const captures = await page.evaluate(async (shotList) => {
      const { runtime, renderer } = globalThis.__water2dDev;
      const sim = runtime.sim;
      const canvas = document.querySelector('canvas.liquid-workshop-canvas');
      const results = [];
      const defaultView = runtime.camera.save();
      let currentTicks = 0;

      const advanceTo = async (targetSeconds) => {
        const targetTicks = Math.round(targetSeconds / sim.quantumSeconds);
        const delta = Math.max(0, targetTicks - currentTicks);
        for (let i = 0; i < delta; i++) {
          runtime.benchFrame(1);
          if (i % 8 === 7) await sim.device.queue.onSubmittedWorkDone();
        }
        currentTicks = Math.max(currentTicks, targetTicks);
        await sim.device.queue.onSubmittedWorkDone();
      };

      const applyCamera = (cam) => {
        // Never call renderer.resetTemporal() here: it clears this.diffuse (all active foam/spray particles).
        // Moving the camera already invalidates TAA history cleanly, and 31 settle frames reconverge it.
        if (cam) {
          runtime.camera.setNoclip(true);
          runtime.camera.target = [...cam.target];
          runtime.camera.distance = cam.distance;
          runtime.camera.yaw = cam.yaw;
          runtime.camera.pitch = cam.pitch;
        } else {
          runtime.camera.restore(defaultView);
        }
      };

      const settleAndCapture = async () => {
        runtime.takeGpuProfile();
        const t0 = performance.now();
        for (let k = 0; k < 31; k++) {
          runtime.benchFrame(0);
          if (k % 8 === 7) await sim.device.queue.onSubmittedWorkDone();
        }
        await sim.device.queue.onSubmittedWorkDone();
        const render31Ms = performance.now() - t0;
        const rawRows = await sim.readProfile?.().catch(() => []) ?? [];
        const profile = runtime.takeGpuProfile();
        // Synchronous capture in the same JS turn as benchFrame(0) so the WebGPU swapchain is still valid.
        const outCanvas = new OffscreenCanvas(canvas.width, canvas.height);
        const outCtx = outCanvas.getContext('2d');
        runtime.benchFrame(0);
        outCtx.drawImage(canvas, 0, 0);
        const blob = await outCanvas.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const dataUrl = `data:image/png;base64,${btoa(binary)}`;
        const foamRows = rawRows.filter((k) => k.label === 'render.water foam layer');
        const foamLayerMs = foamRows.length
          ? foamRows.reduce((s, r) => s + r.ms, 0) / foamRows.length
          : (profile?.kernels.find((k) => k.label === 'render.water foam layer')?.ms ?? null);
        const foamShadeRows = rawRows.filter((k) => k.label === 'render.water foam shade');
        const foamShadeMs = foamShadeRows.length
          ? foamShadeRows.reduce((s, r) => s + r.ms, 0) / foamShadeRows.length
          : (profile?.kernels.find((k) => k.label === 'render.water foam shade')?.ms ?? null);
        return {
          dataUrl,
          width: canvas.width,
          height: canvas.height,
          frameMs: render31Ms / 31,
          foamLayerMs,
          foamShadeMs,
          foamStyle: renderer.foamStyle,
        };
      };

      for (const shot of shotList) {
        await advanceTo(shot.t);
        applyCamera(shot.camera ?? null);
        const shotData = await settleAndCapture();
        results.push({ t: shot.t, tag: shot.tag, ...shotData });
      }
      return results;
    }, shots);

    await page.close();
    return { captures, errors };
  }

  async function buildComparison(route, labelTag, a, b, savePath) {
    const helper = await context.newPage();
    const out = await helper.evaluate(
      async ({ urlA, urlB, labelA, labelB }) => {
        const load = (src) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = src;
          });
        const [imgA, imgB] = await Promise.all([load(urlA), load(urlB)]);
        const w = imgA.width;
        const h = imgA.height;

        const cA = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
        const cB = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
        cA.drawImage(imgA, 0, 0);
        cB.drawImage(imgB, 0, 0);
        const dA = cA.getImageData(0, 0, w, h).data;
        const dB = cB.getImageData(0, 0, w, h).data;

        let diffSum = 0;
        let maxDiff = 0;
        const gridW = 12;
        const gridH = 8;
        const tileScores = new Float64Array(gridW * gridH);
        for (let y = 0; y < h; y++) {
          const gy = Math.min(gridH - 1, Math.floor((y * gridH) / h));
          for (let x = 0; x < w; x++) {
            const gx = Math.min(gridW - 1, Math.floor((x * gridW) / w));
            const i = (y * w + x) * 4;
            const d = (Math.abs(dA[i] - dB[i]) + Math.abs(dA[i + 1] - dB[i + 1]) + Math.abs(dA[i + 2] - dB[i + 2])) / 3;
            diffSum += d;
            if (d > maxDiff) maxDiff = d;
            tileScores[gy * gridW + gx] += d;
          }
        }
        let bestTile = 0;
        for (let i = 1; i < tileScores.length; i++) if (tileScores[i] > tileScores[bestTile]) bestTile = i;
        const bestGx = bestTile % gridW;
        const bestGy = Math.floor(bestTile / gridW);
        const cropW = Math.round(w / 3);
        const cropH = Math.round(h / 3);
        const cx = Math.min(w - cropW, Math.max(0, Math.round(((bestGx + 0.5) / gridW) * w - cropW / 2)));
        const cy = Math.min(h - cropH, Math.max(0, Math.round(((bestGy + 0.5) / gridH) * h - cropH / 2)));

        const panelW = 640;
        const panelH = Math.round((panelW * h) / w);
        const cropPanelH = Math.round((panelW * cropH) / cropW);
        const outCanvas = new OffscreenCanvas(panelW * 2, panelH + cropPanelH + 28);
        const ctx = outCanvas.getContext('2d');
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

        ctx.drawImage(imgA, 0, 28, panelW, panelH);
        ctx.drawImage(imgB, panelW, 28, panelW, panelH);
        ctx.strokeStyle = '#ff6b35';
        ctx.lineWidth = 2;
        const sx = panelW / w;
        const sy = panelH / h;
        ctx.strokeRect(cx * sx, 28 + cy * sy, cropW * sx, cropH * sy);
        ctx.strokeRect(panelW + cx * sx, 28 + cy * sy, cropW * sx, cropH * sy);

        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(imgA, cx, cy, cropW, cropH, 0, 28 + panelH, panelW, cropPanelH);
        ctx.drawImage(imgB, cx, cy, cropW, cropH, panelW, 28 + panelH, panelW, cropPanelH);

        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(labelA, 12, 19);
        ctx.fillText(labelB, panelW + 12, 19);

        const blob = await outCanvas.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return {
          meanDiff: diffSum / (w * h),
          maxDiff,
          crop: { x: cx, y: cy, w: cropW, h: cropH },
          pngBase64: btoa(binary),
        };
      },
      {
        urlA: a.dataUrl,
        urlB: b.dataUrl,
        labelA: `${route} ${labelTag} — Classic R5 (foam=${a.foamLayerMs?.toFixed(3) ?? 'n/a'} ms, shade=${a.foamShadeMs?.toFixed(3) ?? 'n/a'} ms, frame=${a.frameMs.toFixed(2)} ms)`,
        labelB: `${route} ${labelTag} — ?foam=bubbles (foam=${b.foamLayerMs?.toFixed(3) ?? 'n/a'} ms, shade=${b.foamShadeMs?.toFixed(3) ?? 'n/a'} ms, frame=${b.frameMs.toFixed(2)} ms)`,
      },
    );
    await helper.close();
    if (savePath) writeFileSync(savePath, Buffer.from(out.pngBase64, 'base64'));
    return { meanDiff: Number(out.meanDiff.toFixed(4)), maxDiff: Number(out.maxDiff.toFixed(2)), crop: out.crop };
  }

  const summary = { cases: [], errors: [] };

  // 1. Grand splash: wide t=0.7s, wide t=2.2s, macro close-up t=2.2s
  const splashShots = [
    { t: 0.7, tag: '0.7s' },
    { t: 2.2, tag: '2.2s' },
    { t: 2.2, tag: '2.2s-macro', camera: { target: [0.0, 0.19, 0.0], distance: 0.34, yaw: 0.45, pitch: 0.92 } },
  ];
  const splashDefault = await runCase('grand-splash', splashShots, 'classic');
  const splashBubbles = await runCase('grand-splash', splashShots, 'bubbles');
  summary.errors.push(...splashDefault.errors, ...splashBubbles.errors);
  for (let i = 0; i < splashShots.length; i++) {
    const shot = splashShots[i];
    const cmp = await buildComparison(
      'grand-splash',
      shot.tag,
      splashDefault.captures[i],
      splashBubbles.captures[i],
      path.join(outDir, `foam-ab-grand-splash-${shot.tag}.png`),
    );
    summary.cases.push({
      route: 'grand-splash',
      t: shot.t,
      tag: shot.tag,
      classic: {
        foamStyle: splashDefault.captures[i].foamStyle,
        frameMs: Number(splashDefault.captures[i].frameMs.toFixed(2)),
        foamLayerMs: splashDefault.captures[i].foamLayerMs,
        foamShadeMs: splashDefault.captures[i].foamShadeMs,
      },
      bubbles: {
        foamStyle: splashBubbles.captures[i].foamStyle,
        frameMs: Number(splashBubbles.captures[i].frameMs.toFixed(2)),
        foamLayerMs: splashBubbles.captures[i].foamLayerMs,
        foamShadeMs: splashBubbles.captures[i].foamShadeMs,
      },
      ...cmp,
    });
  }

  // 2. La crique (waves breaking on rock): wide t=2.0s, wide t=4.0s, macro close-up t=4.0s
  const criqueShots = [
    { t: 2.0, tag: '2s' },
    { t: 4.0, tag: '4s' },
    { t: 4.0, tag: '4s-macro', camera: { target: [0.16, 0.14, -0.02], distance: 0.38, yaw: -0.25, pitch: 0.85 } },
  ];
  const criqueDefault = await runCase('crique', criqueShots, 'classic');
  const criqueBubbles = await runCase('crique', criqueShots, 'bubbles');
  summary.errors.push(...criqueDefault.errors, ...criqueBubbles.errors);
  for (let i = 0; i < criqueShots.length; i++) {
    const shot = criqueShots[i];
    const cmp = await buildComparison(
      'crique',
      shot.tag,
      criqueDefault.captures[i],
      criqueBubbles.captures[i],
      path.join(outDir, `foam-ab-crique-${shot.tag}.png`),
    );
    summary.cases.push({
      route: 'crique',
      t: shot.t,
      tag: shot.tag,
      classic: {
        foamStyle: criqueDefault.captures[i].foamStyle,
        frameMs: Number(criqueDefault.captures[i].frameMs.toFixed(2)),
        foamLayerMs: criqueDefault.captures[i].foamLayerMs,
        foamShadeMs: criqueDefault.captures[i].foamShadeMs,
      },
      bubbles: {
        foamStyle: criqueBubbles.captures[i].foamStyle,
        frameMs: Number(criqueBubbles.captures[i].frameMs.toFixed(2)),
        foamLayerMs: criqueBubbles.captures[i].foamLayerMs,
        foamShadeMs: criqueBubbles.captures[i].foamShadeMs,
      },
      ...cmp,
    });
  }

  // 3. Calme (no foam -> must match ~0)
  const calmeDefault = await runCase('calme', [{ t: 0.5, tag: '0.5s' }], 'classic');
  const calmeBubbles = await runCase('calme', [{ t: 0.5, tag: '0.5s' }], 'bubbles');
  summary.errors.push(...calmeDefault.errors, ...calmeBubbles.errors);
  const calmeCmp = await buildComparison('calme', '0.5s', calmeDefault.captures[0], calmeBubbles.captures[0], null);
  summary.cases.push({
    route: 'calme',
    t: 0.5,
    tag: '0.5s',
    classic: { frameMs: Number(calmeDefault.captures[0].frameMs.toFixed(2)) },
    bubbles: { frameMs: Number(calmeBubbles.captures[0].frameMs.toFixed(2)) },
    ...calmeCmp,
  });

  // 4. No switch at all must give the bubble foam
  const splashClassic = await runCase('grand-splash', [{ t: 0.7, tag: '0.7s' }], '');
  summary.errors.push(...splashClassic.errors);
  const regCmp = await buildComparison('grand-splash-default-vs-bubbles', '0.7s', splashBubbles.captures[0], splashClassic.captures[0], null);
  summary.defaultVsBubbles = regCmp;

  console.log(JSON.stringify(summary, null, 2));
  if (summary.errors.length > 0) process.exitCode = 1;
} finally {
  await browser?.close();
  if (locked) release(lockPath, 'foam-compare-check');
  vite?.kill('SIGTERM');
}
