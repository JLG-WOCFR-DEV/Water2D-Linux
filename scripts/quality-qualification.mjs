#!/usr/bin/env node
// Run through Portly, against an existing production preview. One GPU job only.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const get = (key, fallback) => {
  const i = args.indexOf(key);
  return i < 0 ? fallback : args[i + 1];
};
const base = get('--base', 'http://127.0.0.1:5194');
const output = resolve(get('--output', 'benchmarks/2026-09-08-c3/quality'));
const executablePath = get('--chromium', chromium.executablePath());
const smoke = args.includes('--smoke');
const seconds = Number(get('--seconds', '60')),
  repeats = Number(get('--repeats', '3'));
const visual = get('--quality', 'low'),
  fps = Number(get('--fps', '30'));
const renderer = get('--renderer', 'ssfr');
const automatic = args.includes('--auto');
if (
  ![30, 60].includes(fps) ||
  !(seconds >= 5 && seconds <= 120) ||
  !(repeats >= 1 && repeats <= 5) ||
  !['low', 'med', 'high', 'ultra'].includes(visual)
)
  throw new Error('invalid qualification options');
mkdirSync(output, { recursive: true });
const report = {
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  smoke,
  seconds,
  repeats,
  visual,
  fps,
  renderer,
  automatic,
  runs: [],
  errors: [],
};
const browser = await chromium.launch({
  executablePath,
  headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
report.browser = browser.version();
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const save = () => writeFileSync(`${output}/REPORT.json`, JSON.stringify(report, null, 2));

// Instrument logical allocation descriptors only in the resource smoke. These
// bytes exclude driver overhead, swapchain and deferred physical reclamation.
function allocationInstrument() {
  const live = new Map();
  let next = 0,
    peakBytes = 0,
    peakCount = 0;
  const bytesPerTexel = {
    r8unorm: 1,
    rg8unorm: 2,
    r16float: 2,
    r32float: 4,
    rg16float: 4,
    rg32float: 8,
    rgba8unorm: 4,
    'rgba8unorm-srgb': 4,
    bgra8unorm: 4,
    'bgra8unorm-srgb': 4,
    rgba16float: 8,
    rgba32float: 16,
    depth24plus: 4,
    depth32float: 4,
  };
  const sizeOf = (d) => {
    const s = d.size,
      w = s.width ?? s[0],
      h = s.height ?? s[1] ?? 1,
      layers = s.depthOrArrayLayers ?? s[2] ?? 1;
    const b = bytesPerTexel[d.format];
    if (!b) return null;
    let size = 0;
    for (let mip = 0; mip < (d.mipLevelCount ?? 1); mip++) {
      size +=
        Math.max(1, w >> mip) *
        Math.max(1, h >> mip) *
        (d.dimension === '3d' ? Math.max(1, layers >> mip) : layers) *
        b *
        (d.sampleCount ?? 1);
    }
    return size;
  };
  for (const [method, kind] of [
    ['createBuffer', 'buffer'],
    ['createTexture', 'texture'],
  ]) {
    const original = GPUDevice.prototype[method];
    GPUDevice.prototype[method] = function (descriptor) {
      const resource = original.call(this, descriptor),
        id = ++next;
      live.set(id, {
        kind,
        label: descriptor.label ?? '',
        bytes: kind === 'buffer' ? descriptor.size : sizeOf(descriptor),
        format: descriptor.format ?? null,
      });
      const destroy = resource.destroy.bind(resource);
      resource.destroy = () => {
        live.delete(id);
        destroy();
      };
      const bytes = [...live.values()].reduce((sum, r) => sum + (r.bytes ?? 0), 0);
      peakBytes = Math.max(peakBytes, bytes);
      peakCount = Math.max(peakCount, live.size);
      return resource;
    };
  }
  window.__allocation = () => ({ live: [...live.values()], peakBytes, peakCount });
}

async function setup(mode, resourceAudit = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    let seed = 0x20260904;
    Math.random = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x100000000;
    };
  });
  if (resourceAudit) await context.addInitScript(allocationInstrument);
  const page = await context.newPage(),
    assets = [],
    pending = [];
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.url().startsWith(base) && /\.(js|glb)(?:\?|$)/.test(response.url())) {
      pending.push(
        response
          .body()
          .then((bytes) =>
            assets.push({ url: response.url(), sha256: createHash('sha256').update(bytes).digest('hex') }),
          ),
      );
    }
  });
  await page.goto(
    `${base}/?mode=${mode}&renderer=${renderer}&preset=med&pcount=6000&cameraangle=outside&fps=${fps}`,
  );
  await page.waitForFunction(
    () => window.__gpuHealth?.().completedFrameCount >= 4 || window.__bootState?.phase === 'error',
    null,
    { timeout: 90_000 },
  );
  assert((await page.evaluate(() => window.__bootState.phase)) === 'running', 'boot failed');
  await page.locator('#o_pause').click();
  await idle(page);
  // Simple démarre le panneau fermé ; #o_preset reste au premier niveau.
  const panel = page.locator('#panel');
  if (await panel.evaluate(el => el.classList.contains('closed'))) {
    await page.locator('#panelToggle').click();
    await page.waitForFunction(() => !document.getElementById('panel')?.classList.contains('closed'));
  }
  await page.locator('#o_preset').waitFor({ state: 'visible' });
  await page.locator('#o_preset').selectOption(visual);
  await page.waitForTimeout(350);
  await idle(page);
  await Promise.all(pending);
  return { context, page, assets };
}
async function idle(page) {
  await page.waitForFunction(
    () => {
      const h = window.__gpuHealth?.();
      return h?.paused && !h.queuePending;
    },
    null,
    { timeout: 60_000 },
  );
  const h = await page.evaluate(() => window.__gpuHealth());
  assert(!h.fatalGpuError && !h.rendererError && !h.simulationError, `GPU error ${JSON.stringify(h)}`);
}
async function physicalDigest(page) {
  return page.evaluate(async () => {
    const s = window.__simRef(),
      queue = s.device.queue,
      keys = ['pvBuf', 'velBuf', 'aliveBuf', 'bStateBuf', 'bodyBuf'];
    await queue.onSubmittedWorkDone();
    const hashes = {};
    for (const key of keys) {
      const source = s[key];
      if (!source) continue;
      const read = s.device.createBuffer({
        size: source.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      try {
        const encoder = s.device.createCommandEncoder();
        encoder.copyBufferToBuffer(source, 0, read, 0, source.size);
        queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const data = read.getMappedRange().slice(0);
        read.unmap();
        hashes[key] = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (x) =>
          x.toString(16).padStart(2, '0'),
        ).join('');
      } finally {
        read.destroy();
      }
    }
    return {
      hashes,
      count: s.N,
      maxN: s.maxN,
      elapsed: window.__gpuHealth().simulationElapsedTime,
      bodies: s.bodies.map((b) => ({ ...b })),
      substeps: document.getElementById('o_sub').value,
      vort: document.getElementById('o_vort').value,
      ww: document.getElementById('o_ww').value,
    };
  });
}
async function allocations(page) {
  return page.evaluate(() => {
    const s = window.__allocation();
    return {
      ...s,
      bytes: s.live.reduce((sum, r) => sum + (r.bytes ?? 0), 0),
      buffers: s.live.filter((r) => r.kind === 'buffer').length,
      textures: s.live.filter((r) => r.kind === 'texture').length,
    };
  });
}
const stats = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] ?? null;
  return { n: sorted.length, p50: q(0.5), p95: q(0.95), max: sorted.at(-1) ?? null };
};

try {
  if (smoke) {
    for (const mode of ['3d', '2d']) {
      const { context, page, assets } = await setup(mode, true);
      const entry = { mode, assets, transitions: [] };
      report.runs.push(entry);
      entry.before = await physicalDigest(page);
      entry.resourcesBefore = await allocations(page);
      for (let index = 0; index < 20; index++) {
        const preset = ['med', 'high', 'ultra', 'low'][index % 4];
        await page.locator('#o_preset').selectOption(preset);
        await page.waitForTimeout(300);
        await idle(page);
        const state = await physicalDigest(page),
          resources = await allocations(page);
        assert(
          JSON.stringify(state) === JSON.stringify(entry.before),
          `${mode} ${preset}: visual quality changed physics`,
        );
        const quality = await page.evaluate(() => window.__quality());
        assert(
          quality.effective.width === Math.floor(1280 * quality.effective.dpr),
          'effective resolution mismatch',
        );
        entry.transitions.push({
          preset,
          quality,
          bytes: resources.bytes,
          buffers: resources.buffers,
          textures: resources.textures,
        });
      }
      entry.resourcesAfter = await allocations(page);
      assert(
        entry.resourcesAfter.bytes === entry.resourcesBefore.bytes &&
          entry.resourcesAfter.buffers === entry.resourcesBefore.buffers &&
          entry.resourcesAfter.textures === entry.resourcesBefore.textures,
        `${mode}: allocations did not return to baseline`,
      );
      // Force the real regulator to adapt a demanding requested resolution,
      // then check restoration without touching any physical control.
      await page.locator('#o_res').evaluate((el) => {
        el.value = '200';
        el.dispatchEvent(new Event('input'));
      });
      await page.waitForFunction(() => !window.__quality().pending);
      const beforeAuto = await page.evaluate(() => window.__quality());
      await page.locator('#o_auto').check();
      await page.locator('#o_pause').click();
      await page.waitForFunction(
        (width) => !window.__quality().pending && window.__quality().effective.width < width,
        beforeAuto.effective.width,
        { timeout: 45_000 },
      );
      entry.adapted = await page.evaluate(() => window.__quality());
      await page.locator('#o_pause').click();
      await idle(page);
      const paused = await physicalDigest(page);
      await page.locator('#o_auto').uncheck();
      await page.waitForTimeout(350);
      await page.waitForFunction(() => !window.__quality().pending);
      await idle(page);
      entry.restored = await page.evaluate(() => window.__quality());
      assert(
        entry.restored.automaticScale === 1 &&
          entry.restored.effective.width === beforeAuto.effective.width &&
          entry.restored.effective.height === beforeAuto.effective.height &&
          entry.restored.effective.blur === entry.restored.requested.blur &&
          entry.restored.effective.cf === entry.restored.requested.cf,
        'auto-off did not restore requested quality',
      );
      assert(
        JSON.stringify(await physicalDigest(page)) === JSON.stringify(paused),
        'auto-off changed physics',
      );
      await page.screenshot({ path: `${output}/${mode}-restored.png` });
      if (mode === '3d') {
        entry.frameTargets = [];
        const beforeTargets = await physicalDigest(page);
        for (const target of ['30', '60']) {
          await page.locator('#o_fps').selectOption(target);
          const quality = await page.evaluate(() => window.__quality());
          assert(quality.targetFps === Number(target), 'frame target not applied');
          assert(JSON.stringify(await physicalDigest(page)) === JSON.stringify(beforeTargets), 'frame target changed paused physics');
          entry.frameTargets.push(quality.targetFps);
        }
        await page.locator('#o_preset').selectOption('med');
        await page.waitForTimeout(350);
        await idle(page);
        const stable = await physicalDigest(page);
        entry.temporal = [];
        const capture = async (name) => {
          await idle(page);
          const h = await page.evaluate(() => window.__gpuHealth());
          assert(
            JSON.stringify(await physicalDigest(page)) === JSON.stringify(stable),
            `${name}: paused camera/render action changed physics`,
          );
          await page.screenshot({ path: `${output}/temporal-${name}.png` });
          entry.temporal.push({ name, health: h });
        };
        await capture('before');
        await page.mouse.move(710, 340);
        await page.mouse.down({ button: 'right' });
        await page.mouse.move(900, 420, { steps: 8 });
        await page.mouse.up({ button: 'right' });
        await page.waitForTimeout(350);
        await capture('camera');
        assert(
          entry.temporal[1].health.cameraYaw !== entry.temporal[0].health.cameraYaw,
          'camera gesture did not move the camera',
        );
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.waitForTimeout(400);
        await capture('resize');
        await page.locator('#sec_ssfr').evaluate((el) => {
          el.open = true;
        });
        for (const next of ['ssfr', 'hybrid']) {
          await page.locator('#o_renderer3d').selectOption(next);
          await page.waitForFunction(
            (next) => window.__gpuHealth()?.rendererKind === next && window.__gpuHealth()?.ready,
            next,
            { timeout: 60_000 },
          );
          await capture(next);
        }
        for (let frame = 0; frame < 8; frame++)
          await page.evaluate(() => window.__renderSsfrDiagnostic('final'));
        await capture('settled');
      }
      await page.evaluate((mode) => {
        const key = mode === '2d' ? 'water2d.settings' : 'water2d.settings3d';
        localStorage.setItem(
          key,
          JSON.stringify({
            o_preset: 'high',
            o_pcount: '1800',
            o_sub: '1',
            o_res: '80',
            futurePreference: 'keep',
          }),
        );
      }, mode);
      await page.reload();
      await page.waitForFunction(() => window.__gpuHealth?.().completedFrameCount >= 4, null, {
        timeout: 90_000,
      });
      await page.locator('#o_pause').click();
      await idle(page);
      assert(
        (await page.locator('#o_pcount').inputValue()) === '6000' &&
          (await page.locator('#o_sub').inputValue()) === '2',
        'URL did not override saved physics',
      );
      await page.locator('#o_auto').evaluate((el) => {
        el.checked = false;
        el.dispatchEvent(new Event('change'));
      });
      await page.waitForTimeout(400);
      entry.savedPreferences = await page.evaluate(
        (mode) => JSON.parse(localStorage.getItem(mode === '2d' ? 'water2d.settings' : 'water2d.settings3d')),
        mode,
      );
      assert(
        entry.savedPreferences.o_pcount === '1800' &&
          entry.savedPreferences.o_sub === '1' &&
          entry.savedPreferences.o_res === '80' &&
          entry.savedPreferences.futurePreference === 'keep',
        'URL visit erased saved preferences',
      );
      entry.ok = true;
      save();
      console.log(`${mode}: 20 quality transitions and auto restoration OK`);
      await context.close();
    }
  } else {
    for (let run = 1; run <= repeats; run++) {
      const { context, page, assets } = await setup('3d');
      const fixture = await page.evaluate(() => window.__prepareQualityAudit());
      const requestedQuality = await page.evaluate(() => window.__quality());
      // Exact warm-up ticks, then live runtime. The clock's cumulative counters
      // are sampled at both ends; no GPU readbacks during acquisition.
      await page.evaluate(() => window.__advanceWaterAudit(120));
      if (automatic) await page.locator('#o_auto').check();
      await page.locator('#o_pause').click();
      await page.waitForTimeout(10_000);
      const start = await page.evaluate(() => ({
        at: performance.now(),
        h: window.__gpuHealth(),
        q: window.__quality(),
        id: window.__frameMetrics().lastId,
        adapter: {
          vendor: window.__gpuAdapter.info.vendor,
          architecture: window.__gpuAdapter.info.architecture,
          device: window.__gpuAdapter.info.device,
          description: window.__gpuAdapter.info.description,
        },
      }));
      const qualitySamples = [];
      for (let elapsed = 0; elapsed < seconds; elapsed++) {
        await page.waitForTimeout(1000);
        qualitySamples.push(
          await page.evaluate(() => ({
            at: performance.now(),
            quality: window.__quality(),
            health: window.__gpuHealth(),
          })),
        );
      }
      const end = await page.evaluate(
        (id) => ({
          at: performance.now(),
          h: window.__gpuHealth(),
          q: window.__quality(),
          metrics: window.__frameMetrics(id),
        }),
        start.id,
      );
      await page.locator('#o_pause').click();
      await idle(page);
      const frames = end.metrics.frames.filter((f) => f.startedAt >= start.at && f.completedAt <= end.at);
      const durationMs = end.at - start.at;
      const completed = stats(frames.map((f) => f.totalMs));
      const clockDelta = Object.fromEntries(
        ['activeSeconds', 'scheduledSeconds', 'overloadSeconds', 'suspensionSeconds'].map((k) => [
          k,
          end.h.clock[k] - start.h.clock[k],
        ]),
      );
      const entry = {
        run,
        assets,
        fixture,
        requestedQuality,
        start,
        end,
        qualitySamples,
        durationMs,
        completedFps: (frames.length * 1000) / durationMs,
        completed,
        cpuEncode: stats(frames.map((f) => f.cpuEncodeMs)),
        physicsWall: stats(frames.map((f) => f.physicsWallMs)),
        telemetryWait: stats(frames.map((f) => f.telemetryWaitMs)),
        raf: stats(end.metrics.raf.filter((f) => f.at >= start.at).map((f) => f.ms)),
        clockDelta,
        simulationDelta: end.h.simulationElapsedTime - start.h.simulationElapsedTime,
        targetMs: fps === 30 ? 33.3 : 16.7,
        physicalDiagnostics: await page.evaluate(() => window.__simRef().getPhysicalDiagnostics()),
      };
      entry.budgetPass = completed.p95 <= entry.targetMs;
      entry.healthPass =
        !end.h.fatalGpuError &&
        !end.h.rendererError &&
        !end.h.simulationError &&
        entry.physicalDiagnostics.finitePositions &&
        entry.physicalDiagnostics.finiteVelocities &&
        entry.physicalDiagnostics.finiteBodies;
      assert(entry.healthPass, 'physical/GPU health failure');
      if (automatic) {
        await page.locator('#o_auto').uncheck();
        await page.waitForFunction(() => !window.__quality().pending);
        await idle(page);
        entry.restoredQuality = await page.evaluate(() => window.__quality());
        assert(
          entry.restoredQuality.automaticScale === 1 &&
            ['width', 'height', 'cf', 'blur'].every(
              (key) => entry.restoredQuality.effective[key] === requestedQuality.effective[key],
            ),
          'automatic quality did not restore the requested allocation/CF/blur',
        );
      }
      report.runs.push(entry);
      save();
      try {
        await page.screenshot({ path: `${output}/run-${run}.png` });
      } catch (error) {
        // Keep the artifact failure visible, but preserve all scheduled
        // measurements instead of losing repeats after a screenshot timeout.
        report.errors.push(`run ${run} screenshot: ${error.message}`);
        save();
      }
      console.log(
        `run ${run}: completed p95 ${completed.p95.toFixed(2)}ms, ${entry.completedFps.toFixed(2)}fps, budget ${entry.budgetPass ? 'PASS' : 'FAIL'}`,
      );
      await context.close();
    }
  }
  assert(report.errors.length === 0, `browser errors: ${report.errors.join('; ')}`);
  report.ok = smoke ? report.runs.every((r) => r.ok) : report.runs.every((r) => r.budgetPass && r.healthPass);
} catch (error) {
  report.errors.push(error.stack ?? String(error));
} finally {
  report.finishedAt = new Date().toISOString();
  save();
  await browser.close();
}
process.exitCode = report.ok ? 0 : 1;
