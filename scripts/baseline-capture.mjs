#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { repositoryFiles } from './docLinksCore.mjs';
import { captureStatus, concurrentPortlyLoads, measurementLimits, sourceDifferences, timingSummary } from './baselineCore.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base', null);
const run = Number(option('--run', '1'));
const frames = Number(option('--frames', '600'));
const selected = option('--scene', null);
const out = path.resolve(option('--output', `output/refonte-w0/baseline/run-${run}`));
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(base)) throw new Error('--base must name an existing local Portly server');
if (![1, 2].includes(run) || !Number.isInteger(frames) || frames < 1 || frames > 600) throw new Error('run: 1/2; frames: 1..600 (short runs are unqualified)');
const fixturePath = 'docs/refonte-2026-10/baseline/scenes.json';
const fixtureManifestText = readFileSync(fixturePath, 'utf8');
const scenes = JSON.parse(fixtureManifestText).filter(scene => !selected || selected === scene.id);
if (!scenes.length) throw new Error('Unknown scene');
mkdirSync(out, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceFiles = () => repositoryFiles().filter(file => /^(src|tests|scripts)\//.test(file) || /^(package(-lock)?\.json|vite\.config\.ts|eslint\.config\.js)$/.test(file)
  || file === 'docs/refonte-2026-10/baseline/scenes.json' || /^docs\/.*\.(mjs|js|ts)$/.test(file));
const sourceHashes = () => Object.fromEntries(sourceFiles().map(file => [file, sha(readFileSync(file))]));
const frozen = sourceHashes();
if (sha(Buffer.from(fixtureManifestText)) !== frozen[fixturePath]) {
  throw new Error('RF-03 fixture manifest changed while freezing source hashes');
}
function managedLoads() {
  const data = JSON.parse(execFileSync('portly', ['status', '--json'], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));
  return concurrentPortlyLoads(data, { cwd: process.cwd(), base, selfCommand: process.env.PORTLY_SERVER });
}
const concurrentBefore = managedLoads();
if (args.includes('--isolation-confirmed') && concurrentBefore.length) {
  throw new Error('RF-03 isolation preflight failed: ' + JSON.stringify(concurrentBefore));
}
const isolated = args.includes('--isolation-confirmed') && concurrentBefore.length === 0;
const report = { schema: 1, run, frames, startedAt: new Date().toISOString(), base, seed: 20261004,
  viewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  sources: frozen, fixtureManifestText, concurrentBefore, concurrentDuring: [], isolated, scenes: [], methodology: {
    live: `${frames} successive intervals between actual renderer submissions in the running app; includes rAF pacing and any catch-up work.`,
    gpu: `${frames} controlled product frames, two substeps at 1/120s; existing GpuPassProfiler with a private 128-pass query set accumulating both substeps; per-pass reads occur after each completed frame. Absolute query endpoints are retained as decimal strings; intervals may overlap.`,
    completedWall: 'Controlled frame API wall time, measured before profile readbacks. This is throughput, not user-visible FPS.',
    memory: 'Logical bytes of live createBuffer/createTexture descriptors; excludes swapchain, pipeline/driver/host memory. Query sets reported separately; private diagnostic profiler remains counted.',
    images: `Paused actual canvas after ${frames} controlled frames (${frames * 2} solver substeps), camera frozen; screenshot of the actual app also saved.` } };

function observeLoads(afterScene) {
  try {
    report.concurrentDuring.push({ afterScene, at: new Date().toISOString(), loads: managedLoads() });
  } catch (error) {
    report.concurrentDuring.push({ afterScene, at: new Date().toISOString(), error: String(error) });
  }
}

/** Only descriptors and lifecycle are observed; particle buffers and equations are not changed. */
function installMemoryAudit(seed) {
  let random = seed >>> 0;
  window.__rf03Seed = () => { random = seed >>> 0; };
  Math.random = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; };
  const audit = window.__rf03Memory = { residentBytes: 0, peakBytes: 0, querySlots: 0, unknownFormats: [], buffers: 0, textures: 0 };
  const owned = new Map();
  const sizes = { r8unorm: 1, r8snorm: 1, r8uint: 1, r16float: 2, rg8unorm: 2, r32float: 4, r32uint: 4,
    rg16float: 4, rgba8unorm: 4, 'rgba8unorm-srgb': 4, bgra8unorm: 4, 'bgra8unorm-srgb': 4,
    depth32float: 4, depth24plus: 4, rg32float: 8, rgba16float: 8, rgba32float: 16 };
  const add = (object, bytes, kind, device) => {
    owned.set(object, { bytes, kind, device }); audit.residentBytes += bytes; audit[kind]++;
    audit.peakBytes = Math.max(audit.peakBytes, audit.residentBytes);
  };
  const remove = object => { const item = owned.get(object); if (item) { audit.residentBytes -= item.bytes; audit[item.kind]--; owned.delete(object); } };
  const proto = GPUDevice.prototype;
  const createBuffer = proto.createBuffer;
  proto.createBuffer = function(descriptor) { const object = createBuffer.call(this, descriptor); add(object, object.size, 'buffers', this); return object; };
  const createTexture = proto.createTexture;
  proto.createTexture = function(descriptor) {
    const object = createTexture.call(this, descriptor);
    const size = Array.isArray(descriptor.size) ? descriptor.size : [descriptor.size.width, descriptor.size.height ?? 1, descriptor.size.depthOrArrayLayers ?? 1];
    const bytesPerPixel = sizes[descriptor.format];
    if (!bytesPerPixel && !audit.unknownFormats.includes(descriptor.format)) audit.unknownFormats.push(descriptor.format);
    let texels = 0;
    for (let mip = 0; mip < (descriptor.mipLevelCount ?? 1); mip++) texels += Math.max(1, size[0] >> mip) * Math.max(1, (size[1] ?? 1) >> mip)
      * (descriptor.dimension === '3d' ? Math.max(1, (size[2] ?? 1) >> mip) : (size[2] ?? 1));
    add(object, texels * (bytesPerPixel ?? 0) * (descriptor.sampleCount ?? 1), 'textures', this);
    return object;
  };
  for (const type of [GPUBuffer, GPUTexture]) {
    const destroy = type.prototype.destroy;
    type.prototype.destroy = function() { remove(this); return destroy.call(this); };
  }
  const query = proto.createQuerySet;
  proto.createQuerySet = function(descriptor) { audit.querySlots += descriptor.count; return query.call(this, descriptor); };
  const destroyQuery = GPUQuerySet.prototype.destroy;
  GPUQuerySet.prototype.destroy = function() { audit.querySlots -= this.count; return destroyQuery.call(this); };
  const destroyDevice = proto.destroy;
  proto.destroy = function() { for (const [object, item] of owned) if (item.device === this) remove(object); return destroyDevice.call(this); };
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function(descriptor) {
    const device = await request.call(this, descriptor);
    device.addEventListener('uncapturederror', event => { window.__rf03Errors ??= []; window.__rf03Errors.push(event.error.message); });
    device.lost.then(info => { if (info.reason !== 'destroyed') { window.__rf03Errors ??= []; window.__rf03Errors.push(`device lost: ${info.message}`); } });
    return device;
  };
}

const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const cdp = await browser.newBrowserCDPSession();
  const hardware = await cdp.send('SystemInfo.getInfo');
  report.hardware = hardware.gpu;
  report.chromium = browser.version();
  const metal = /Metal/i.test(hardware.gpu.auxAttributes?.glRenderer ?? '') && /Apple/i.test(JSON.stringify(hardware.gpu.devices));
  for (const scene of scenes) {
    if (scene.action === 'unavailable') {
      report.scenes.push({ id: scene.id, status: 'unavailable', fixtureException: scene.reason });
      observeLoads(scene.id);
      console.log(JSON.stringify({ scene: scene.id, status: 'unavailable' }));
      continue;
    }
    const context = await browser.newContext({ viewport: report.viewport, deviceScaleFactor: 1 });
    await context.addInitScript(installMemoryAudit, report.seed);
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const result = { id: scene.id, requested: scene, errors, appleMetal: metal, isolated, status: 'incomplete' };
    try {
      const query = new URLSearchParams({ mode: scene.mode, pcount: String(scene.pcount), preset: 'med', benchmark: '', renderer: 'ssfr', iterations: '3' });
      if (scene.cameraangle) query.set('cameraangle', scene.cameraangle);
      if (scene.ambiance) query.set('ambiance', scene.ambiance);
      await page.goto(`${base}/?${query}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__gpuHealth?.().ready, null, { timeout: 60_000 });
      await page.evaluate(() => {
        if (window.__benchmark2D) window.__benchmark2D.setPaused(true);
        else if (!window.__gpuHealth().paused) document.getElementById('o_pause').click();
        const auto = document.getElementById('o_auto');
        if (auto) { auto.checked = false; auto.dispatchEvent(new Event('change')); }
      });
      await page.waitForFunction(() => !window.__gpuHealth().queuePending && !window.__quality?.().pending);
      await page.evaluate(async mode => {
        const module = await import(mode === '2d' ? '/src/renderer.ts' : '/src/render3d.ts');
        const klass = module.Renderer ?? module.Render3D;
        const original = klass.prototype.frame;
        klass.prototype.frame = function(...args) {
          window.__rf03Renderer = this;
          if (window.__rf03Live) window.__rf03Live.push(performance.now());
          return original.apply(this, args);
        };
        if (mode === '2d') await window.__benchmark2D.renderCurrent();
        else await window.__ink3D.capture();
      }, scene.mode);
      // The private profiler records both substeps, rather than relabelling the final substep as a whole frame.
      await page.evaluate(async mode => {
        const sim = window.__simRef(), ren = window.__rf03Renderer;
        const { GpuPassProfiler } = await import('/src/gpuProfiler.ts');
        const profile = new GpuPassProfiler(sim.device, 128);
        await profile.allocate();
        window.__rf03OriginalProfiler = sim._gpuProfiler;
        sim._gpuProfiler = profile;
        const begin = profile.beginFrame.bind(profile);
        profile.beginFrame = () => {
          if (!window.__rf03Measuring || window.__rf03FirstBegin) { window.__rf03FirstBegin = false; return begin(); }
          profile.active = true; return true;
        };
        if (mode === '2d') {
          const step = sim.step.bind(sim);
          sim.step = (dt, poll, profiling) => step(dt, poll, window.__rf03Measuring ? true : profiling);
        }
        window.__rf03MissingWrites = 0;
        window.__rf03MissingPasses = [];
        for (const method of ['beginComputePass', 'beginRenderPass']) {
          const original = GPUCommandEncoder.prototype[method];
          GPUCommandEncoder.prototype[method] = function(descriptor) {
            if (window.__rf03Measuring && (!window.__rf03Lease || window.__rf03Lease.active()) && !descriptor?.timestampWrites) {
              window.__rf03MissingWrites++;
              window.__rf03MissingPasses.push({ method, label: descriptor?.label ?? null,
                stack: new Error().stack.split('\n').slice(2, 6) });
            }
            return original.call(this, descriptor);
          };
        }
        window.__rf03Advance = () => mode === '2d' ? window.__inkDiffusion2D.stepTicks(1) : window.__ink3D.advance(1);
        const { readProfileIntervals, intervalEnvelope } = await import('/scripts/baselineIntervals.mjs');
        window.__rf03Profile = async () => {
          const simulation = await readProfileIntervals(sim._gpuProfiler);
          const renderer = await readProfileIntervals(ren._gpuProfiler);
          const sharedDevice = sim.device === ren.device;
          const complete = sharedDevice && simulation.intervals?.length && renderer.intervals?.length;
          return { simulation: simulation.timings, renderer: renderer.timings,
            endpoints: { simulation: simulation.intervals, renderer: renderer.intervals }, sharedDevice,
            envelope: complete ? intervalEnvelope([...simulation.intervals, ...renderer.intervals]) : null };
        };
        if (mode !== '2d') {
          const { retainFrameForReadback } = await import('/scripts/baselineLease.mjs');
          window.__rf03Lease = retainFrameForReadback(sim.materialGate, () => window.__rf03Measuring);
        }
      }, scene.mode);
      async function resetFixture() {
        return page.evaluate(async fixture => {
          const sim = window.__simRef();
          await sim.device.queue.onSubmittedWorkDone();
          window.__rf03Seed();
          sim.bodies.length = 0; sim._bodyDirty = true; sim._solidDirty = true; sim._solid2Dirty = true;
          if (fixture.mode === '2d') { sim.obstN = 0; sim._rockDirty = true; sim.spawn(1); }
          else { sim.clearRocks(); await window.__ink3D.reset(1); }
          sim.tap.on = fixture.action === 'tap';
          const tap = document.getElementById('o_tapOn');
          if (tap) { tap.checked = sim.tap.on; tap.dispatchEvent(new Event('change')); }
          if (fixture.action === 'objects') { sim.dropBody(0); sim.dropBody(1); }
          if (fixture.action === 'duck') sim.dropBody(1, 0, sim.boxMax[1] - 45, 0);
          if (fixture.action === 'ball') sim.dropBody(0, 0, sim.boxMax[1] - 35, 0);
          if (fixture.action === 'wave') {
            const { GpuSplash } = await import('/src/splash.ts');
            const { S } = await import('/src/sim.ts');
            const impulse = new GpuSplash(sim.device, 2);
            const radius = Math.min(110, (sim.tank.R - sim.tank.L) * 0.2);
            const level = sim.tank.floor - sim.N * S * S / Math.max(sim.tank.R - sim.tank.L, 1);
            impulse.apply(sim.N, sim.pvBuf, sim.aliveBuf, { center: [(sim.tank.L + sim.tank.R) / 2, Math.min(sim.tank.floor - 8, level + radius * 0.35)], radius, strength: 650 });
            await sim.device.queue.onSubmittedWorkDone(); impulse.destroy();
          }
          return { health: window.__gpuHealth(), scene: window.__sceneDocument(), iters: sim.iters, materialEnabled: sim.materialEnabled };
        }, scene);
      }
      result.initial = await resetFixture();
      // Warm shader/pipeline caches, then reset particle/body initial conditions before each sample set.
      for (let warm = 0; warm < 10; warm++) await page.evaluate(() => window.__rf03Advance());
      await resetFixture();
      await page.evaluate(() => {
        window.__rf03Live = [];
        if (window.__benchmark2D) window.__benchmark2D.setPaused(false);
        else document.getElementById('o_pause').click();
      });
      await page.waitForFunction(count => window.__rf03Live.length >= count + 1, frames, { timeout: 300_000, polling: 100 });
      const live = await page.evaluate(count => {
        if (window.__benchmark2D) window.__benchmark2D.setPaused(true);
        else if (!window.__gpuHealth().paused) document.getElementById('o_pause').click();
        const times = window.__rf03Live.slice(0, count + 1); window.__rf03Live = null;
        return { intervals: times.slice(1).map((time, i) => time - times[i]), health: window.__gpuHealth(), metrics: window.__frameMetrics?.() ?? null };
      }, frames);
      await page.waitForFunction(() => !window.__gpuHealth().queuePending);
      result.liveFrameMs = timingSummary(live.intervals);
      result.observedFps = result.liveFrameMs ? 1000 / result.liveFrameMs.mean : null;
      result.liveHealth = live.health;
      await resetFixture();
      const raw = [];
      for (let frame = 0; frame < frames; frame++) {
        raw.push(await page.evaluate(async () => {
          window.__rf03Measuring = true; window.__rf03FirstBegin = true;
          const started = performance.now();
          try {
            await window.__rf03Advance();
            const wallMs = performance.now() - started;
            return { wallMs, profile: await window.__rf03Profile() };
          } finally { window.__rf03Measuring = false; window.__rf03Lease?.finish(); }
        }));
      }
      const passValues = {};
      for (const frame of raw) for (const owner of ['simulation', 'renderer']) for (const timing of frame.profile[owner] ?? []) {
        (passValues[`${owner}.${timing.name}`] ??= []).push(timing.ms);
      }
      result.gpuPassMs = Object.fromEntries(Object.entries(passValues).map(([name, values]) => [name, timingSummary(values, { allowZero: true })]));
      result.returnedZeroTimestamps = Object.fromEntries(Object.entries(passValues).filter(([, values]) => values.includes(0))
        .map(([name, values]) => [name, values.filter(value => value === 0).length]));
      result.completedWallMs = timingSummary(raw.map(frame => frame.wallMs));
      result.gpuTimelineComplete = raw.every(frame => frame.profile.envelope && frame.profile.sharedDevice);
      result.gpuTimelineSpanMs = timingSummary(raw.map(frame => frame.profile.envelope?.spanMs ?? NaN), { allowZero: true });
      result.gpuTimelineOverlapMs = timingSummary(raw.map(frame => frame.profile.envelope?.overlapMs ?? NaN), { allowZero: true });
      const state = await page.evaluate(() => ({ health: window.__gpuHealth(), quality: window.__quality?.(),
        memory: { ...window.__rf03Memory }, missingWrites: window.__rf03MissingWrites,
        missingPasses: window.__rf03MissingPasses, errors: window.__rf03Errors ?? [], scene: window.__sceneDocument(),
        adapter: { vendor: window.__gpuAdapter?.info.vendor, architecture: window.__gpuAdapter?.info.architecture,
          description: window.__gpuAdapter?.info.description },
        elapsedSeconds: window.__simRef().simulatedSeconds, materialEnabled: window.__simRef().materialEnabled }));
      Object.assign(result, state);
      errors.push(...state.errors, ...[state.health.fatalGpuError, state.health.rendererError, state.health.simulationError].filter(Boolean));
      result.errors = [...new Set(errors)];
      result.appleMetal = metal && !/swiftshader|software/i.test(JSON.stringify(state.adapter));
      result.profileComplete = state.missingWrites === 0 && raw.every(frame => frame.profile.simulation?.length && frame.profile.renderer?.length);
      result.memory = { ...state.memory, queryBytesDeclared: state.memory.querySlots * 8 };
      result.fixedFrames = frames; result.solverSubsteps = frames * 2;
      await page.locator('#c').screenshot({ path: path.join(out, `${scene.id}.png`) });
      await page.screenshot({ path: path.join(out, `${scene.id}-ui.png`) });
      result.image = `${scene.id}.png`; result.uiImage = `${scene.id}-ui.png`;
      result.limits = measurementLimits(result);
      result.status = result.limits.length ? 'unqualified' : 'measured';
      writeFileSync(path.join(out, `${scene.id}-raw.json`), JSON.stringify({ live, raw }));
    } catch (error) {
      result.errors = [...new Set([...errors, error.message])]; result.status = 'failed';
    } finally {
      report.scenes.push(result);
      writeFileSync(path.join(out, 'run.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify({ scene: scene.id, status: result.status, fps: result.observedFps, errors: result.errors, limits: result.limits }));
      await context.close();
      observeLoads(scene.id);
    }
  }
} finally { await browser.close(); }
report.concurrentAfter = managedLoads();
const after = sourceHashes();
report.sourceChanges = sourceDifferences(frozen, after);
report.finishedAt = new Date().toISOString();
report.status = captureStatus(report);
writeFileSync(path.join(out, 'run.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ run, status: report.status, scenes: report.scenes.length, sourceChanges: report.sourceChanges }));
if (report.scenes.some(scene => scene.status === 'failed') || report.sourceChanges.length) process.exitCode = 1;
