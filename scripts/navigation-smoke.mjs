#!/usr/bin/env node
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { assertNavigationHealth, assertProductionResources } from './navigationSmokeCore.mjs';
import { hardwareAdapterProblem, webgpuLaunchOptions } from './webgpuLaunch.mjs';

const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const base = (args[0] || 'http://127.0.0.1:8000').replace(/\/$/, '');
// Linux: Playwright's headless shell with the full Vulkan feature set (see
// webgpuLaunch.mjs). macOS: headed Chromium on the default Metal backend.
const launch = webgpuLaunchOptions({ executablePath: args[1] || undefined });
const executablePath = launch.executablePath;
const browserArgs = launch.args;
const outputPrefix = args[2] || '/tmp/water-navigation-smoke';
const production = process.argv.includes('--production');
const picking = production || process.argv.includes('--picking');
mkdirSync(dirname(outputPrefix), { recursive: true });

const scenes = [
  { id: 'pbf-ssfr', path: '/?mode=3d&pcount=4000&preset=med&cameraangle=outside&renderer=ssfr' },
  { id: 'pbf-heightfield', path: '/?mode=3d&pcount=4000&preset=med&cameraangle=outside&renderer=heightfield' },
  { id: 'flex-ssfr', path: '/?mode=flex&pcount=4000&preset=med&cameraangle=outside&renderer=ssfr' },
];
if (production) scenes.push({ id: 'pbf-hybrid', path: '/?mode=3d&pcount=4000&preset=med&cameraangle=outside&renderer=hybrid' });

const close = (a, b, eps = 1e-3) =>
  Math.hypot((a?.[0] ?? 0) - (b?.[0] ?? 0), (a?.[1] ?? 0) - (b?.[1] ?? 0), (a?.[2] ?? 0) - (b?.[2] ?? 0)) < eps;

// Controlled fixture via the existing diagnostic handle; actual picks use
// pointer events and the public inspector. No /src import or direct pick call.
async function checkPicking(page, id, health) {
  await health({ idle: true });
  await page.evaluate(() => {
    const sim = window.__simRef();
    // The product now seeds a welcome duck. Replace it through the simulation
    // API so this fixture still tests exactly one rotated duck and one ball.
    while (sim.bodies.length) sim.removeBody(sim.bodies.length - 1);
    const duck = sim.dropBody(1, -90, 150, 70);
    duck.qy = Math.sin(Math.PI / 8);
    duck.qw = Math.cos(Math.PI / 8);
    sim.dropBody(0, 90, 160, 70);
  });
  await page.locator('#o_pause').click();
  const start = await health();
  await page.waitForFunction(frame => window.__gpuHealth().frameCount >= frame + 3, start.frameCount);
  await page.locator('#o_pause').click();
  await health({ idle: true });
  await page.evaluate(() => window.__simRef().syncTelemetry());
  const pose = await health({ idle: true });
  await page.locator('[data-tool="select"]').click();

  const clicks = [];
  for (const target of ['ball', 'duck', 'tap', 'duck-head']) {
    const point = await page.evaluate(target => {
      const sim = window.__simRef(), h = window.__gpuHealth();
      const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
      const dot = (a, b) => a.reduce((sum, v, k) => sum + v*b[k], 0);
      let world, expected, quaternion = null;
      if (target === 'tap') {
        // Stem centre above the actual coping, independent of tap placement code.
        const anchor = sim.holeCenter3();
        world = [anchor[0], sim.boxMax[1] + (sim.boxMax[1]-sim.boxMin[1])*7/300 + 20,
          sim.boxMax[2] + (sim.boxMax[2]-sim.boxMin[2])*8/440];
        expected = 'tap:0';
      } else {
        const index = target === 'ball' ? 1 : 0, b = sim.bodies[index];
        quaternion = [b.qx, b.qy, b.qz, b.qw];
        const local = target === 'duck-head' ? [0, b.r*0.62, b.r*0.42] : [0, 0, 0];
        const q = quaternion.slice(0, 3), t = cross(q, local).map(v => v*2);
        const rotated = cross(q, t).map((v, k) => local[k] + b.qw*t[k] + v);
        world = rotated.map((v, k) => v + [b.x, b.y, b.z][k]);
        expected = `body:${index}`;
      }
      const rect = document.getElementById('c').getBoundingClientRect();
      const rawRight = cross(h.cameraFwd, [0, 1, 0]);
      const right = rawRight.map(v => v/Math.hypot(...rawRight)), up = cross(right, h.cameraFwd);
      const delta = world.map((v, k) => v - h.cameraEye[k]), depth = dot(delta, h.cameraFwd);
      const scale = rect.height / (2*Math.tan(25*Math.PI/180)*depth);
      const x = rect.left + rect.width/2 + dot(delta, right)*scale;
      const y = rect.top + rect.height/2 - dot(delta, up)*scale;
      if (!(depth > 0) || !Number.isFinite(x+y) || document.elementFromPoint(x, y)?.id !== 'c') {
        throw new Error(`cible picking hors canvas : ${target} (${x},${y})`);
      }
      return { x, y, world, quaternion, expected };
    }, target);
    if (await page.locator('#insp_pick').inputValue() === point.expected) {
      throw new Error(`${id}: ${target} était déjà sélectionné avant le clic`);
    }
    await page.mouse.click(point.x, point.y);
    const selected = await page.locator('#insp_pick').inputValue();
    if (selected !== point.expected) throw new Error(`${id}: clic ${target} → ${selected}, attendu ${point.expected}`);
    const after = await health({ idle: true });
    if (after.simulationElapsedTime !== pose.simulationElapsedTime) throw new Error(`${id}: picking a avancé la physique en pause`);
    const screenshot = `${outputPrefix}-${id}-${target}.png`;
    await page.screenshot({ path: screenshot });
    clicks.push({ target, ...point, selected, screenshot });
  }
  return { fixture: 'duck(-90,150,70), yaw=45°; ball(90,160,70); three frames then pause', clicks };
}

const pageErrors = [], reports = [];
const report = { ok: false, startedAt: new Date().toISOString(), base, chromium: executablePath ?? '(playwright)', production, reports, errors: pageErrors };
let browser, currentPage;

try {
  browser = await chromium.launch({ executablePath, headless: launch.headless, args: browserArgs });
  report.browserArgs = browserArgs;
  report.browserVersion = browser.version();

  for (const scene of scenes) {
    // A fresh context per scene avoids carrying localStorage camera/objects.
    const sceneContext = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = currentPage = await sceneContext.newPage();
    const resources = [], pendingResources = [];
    page.on('pageerror', error => pageErrors.push(`${scene.id}: ${error.message}`));
    page.on('console', message => { if (message.type() === 'error') pageErrors.push(`${scene.id}: ${message.text()}`); });
    page.on('requestfailed', request => pageErrors.push(`${scene.id}: ${request.url()} ${request.failure()?.errorText}`));
    page.on('response', response => {
      const url = response.url();
      if (response.status() >= 400) pageErrors.push(`${scene.id}: HTTP ${response.status()} ${url}`);
      if (!production || !url.startsWith(base)) return;
      pendingResources.push((async () => {
        const bytes = await response.body();
        resources.push({ url, status: response.status(), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      })().catch(error => pageErrors.push(`${scene.id}: lecture ressource ${url}: ${error.message}`)));
    });
    await page.goto(`${base}${scene.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      // A software fallback adapter never gets the app ready: stop at once.
      if (window.__gpuAdapter?.info?.isFallbackAdapter) return true;
      const h = window.__gpuHealth?.();
      return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.frameCount >= 6);
    }, null, { timeout: 60_000 });
    const adapterProblem = hardwareAdapterProblem(await page.evaluate(() => {
      const info = window.__gpuAdapter?.info;
      return info ? { vendor: info.vendor, architecture: info.architecture, device: info.device,
        description: info.description, isFallbackAdapter: info.isFallbackAdapter } : null;
    }));
    if (adapterProblem) throw new Error(`${scene.id}: ${adapterProblem} ; drapeaux ${browserArgs.join(' ')}`);
    const health = async options => {
      if (!options?.idle) return assertNavigationHealth(await page.evaluate(() => window.__gpuHealth?.()), options);

      // Camera frames continue in pause. Validate the snapshot that observed
      // the idle queue, before a new frame can acquire it.
      const sample = await page.waitForFunction(() => {
        const h = window.__gpuHealth?.();
        if (!h) return false;
        if (h.fatalGpuError || h.rendererError || h.simulationError) return h;
        // A transient not-ready state (rebind, pause transition) is waited out.
        return h.ready && h.paused && h.queuePending === false && h;
      }, null, { polling: 10, timeout: 10_000 });
      try {
        return assertNavigationHealth(await sample.jsonValue(), options);
      } finally {
        await sample.dispose();
      }
    };
    const before = await health();
    const renderer = await page.locator('#o_renderer3d').inputValue();
    const requestedRenderer = new URL(scene.path, base).searchParams.get('renderer');
    if (renderer !== requestedRenderer) throw new Error(`${scene.id}: renderer actif ${renderer}, attendu ${requestedRenderer}`);
    const adapter = await page.evaluate(() => {
      const info = window.__gpuAdapter?.info;
      return info ? { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description } : null;
    });
    if (!adapter?.vendor) throw new Error(`${scene.id}: identité GPU absente`);
    if (!before?.cameraEye) throw new Error(`${scene.id}: pose caméra absente`);

    await page.locator('#camSwim').click();
    await page.waitForTimeout(120);
    const afterSwim = await health();
    if (afterSwim?.cameraMode !== 'swim') throw new Error(`${scene.id}: Nager n’active pas le mode swim`);
    if (!close(afterSwim.cameraEye, before.cameraEye) || !close(afterSwim.cameraFwd, before.cameraFwd)) {
      throw new Error(`${scene.id}: Nager a téléporté la caméra ${JSON.stringify({ before: before.cameraEye, after: afterSwim.cameraEye })}`);
    }

    await page.locator('#camOrbit').click();
    await page.waitForTimeout(80);
    const backOrbit = await health();
    if (backOrbit?.cameraMode !== 'orbit') throw new Error(`${scene.id}: Orbite n’a pas quitté la nage`);
    if (!close(backOrbit.cameraEye, before.cameraEye) || !close(backOrbit.cameraFwd, before.cameraFwd)) {
      throw new Error(`${scene.id}: le retour Orbite a sauté la pose`);
    }
    const afterToggle = assertNavigationHealth(await page.evaluate(() => {
      for (let i = 0; i < 20; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', bubbles: true, cancelable: true }));
      }
      return window.__gpuHealth?.();
    }));
    if (afterToggle?.cameraMode !== 'orbit') {
      throw new Error(`${scene.id}: 20× F n’est pas revenu en orbite (${afterToggle?.cameraMode})`);
    }
    if (!close(afterToggle.cameraEye, before.cameraEye, 2e-3) || !close(afterToggle.cameraFwd, before.cameraFwd, 2e-3)) {
      throw new Error(`${scene.id}: 20× F a modifié la pose`);
    }

    await page.locator('#camSwim').click();
    await page.keyboard.down('w');
    await page.waitForTimeout(400);
    await page.keyboard.up('w');
    const afterMove = await health();
    if (close(afterMove.cameraEye, afterSwim.cameraEye, 0.4)) {
      throw new Error(`${scene.id}: WASD n’a pas déplacé la nage`);
    }

    await page.locator('#o_pause').click();
    await page.waitForTimeout(250);
    const paused = await health();
    if (!paused?.paused) throw new Error(`${scene.id}: pause inactive`);
    const simTime = paused.simulationElapsedTime;
    const frames = paused.frameCount;
    await page.keyboard.down('d');
    await page.waitForTimeout(450);
    await page.keyboard.up('d');
    const pausedMoved = await health();
    if (pausedMoved?.simulationElapsedTime !== simTime) {
      throw new Error(`${scene.id}: la pause a avancé le temps physique ${simTime} → ${pausedMoved?.simulationElapsedTime}`);
    }
    if ((pausedMoved?.frameCount ?? 0) <= frames) {
      throw new Error(`${scene.id}: aucune frame caméra en pause`);
    }
    if (close(pausedMoved.cameraEye, paused.cameraEye, 0.2)) {
      throw new Error(`${scene.id}: caméra immobile pendant la pause`);
    }

    await page.locator('#camRecenter').click();
    await page.waitForTimeout(200);
    const recentered = await health();
    if (recentered?.cameraMode !== 'orbit') throw new Error(`${scene.id}: Recentrer n’est pas revenu en orbite`);
    if (close(recentered.cameraEye, pausedMoved.cameraEye, 5)) {
      throw new Error(`${scene.id}: Recentrer n’a pas changé le cadrage`);
    }

    const shot = `${outputPrefix}-${scene.id}.png`;
    await page.screenshot({ path: shot, fullPage: true });
    const pickingResult = picking ? await checkPicking(page, scene.id, health) : null;
    await health({ idle: true });
    await page.waitForLoadState('networkidle');
    await Promise.all(pendingResources);
    if (production) assertProductionResources(resources);
    reports.push({
      id: scene.id,
      mode: recentered?.mode,
      renderer,
      screenshot: shot,
      startEye: before.cameraEye,
      swimEye: afterSwim.cameraEye,
      movedEye: afterMove.cameraEye,
      pausedEye: pausedMoved.cameraEye,
      recenterEye: recentered.cameraEye,
      simulationElapsedTime: simTime,
      pausedFrames: (pausedMoved?.frameCount ?? 0) - frames,
      adapter,
      picking: pickingResult,
      resources,
    });
    await page.close();
    currentPage = null;
    await sceneContext.close();
    console.error(`${scene.id}: navigation${picking ? ' + 4 clics' : ''} OK`);
  }

  if (pageErrors.length) throw new Error(`erreurs page: ${pageErrors.join(' | ')}`);
  if (reports.length !== scenes.length) throw new Error('campagne incomplète');
  report.ok = true;
} catch (error) {
  pageErrors.push(error instanceof Error ? error.message : String(error));
  if (currentPage) {
    try { await currentPage.screenshot({ path: `${outputPrefix}-failed.png` }); } catch { /* preserve original failure */ }
    try { report.failedHealth = await currentPage.evaluate(() => window.__gpuHealth?.()); } catch { /* failed page */ }
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(`${outputPrefix}-REPORT.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
