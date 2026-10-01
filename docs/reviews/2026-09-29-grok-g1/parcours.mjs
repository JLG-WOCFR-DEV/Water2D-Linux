import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const base = (process.env.G29_BASE || 'http://127.0.0.1:4319').replace(/\/$/, '');
const outDir = dirname(new URL(import.meta.url).pathname);
const captureDir = join(outDir, 'captures');
mkdirSync(captureDir, { recursive: true });

const report = {
  mission: 'G29-1',
  startedAt: new Date().toISOString(),
  base,
  browser: null,
  adapter: null,
  bundle: [],
  scenarios: [],
  setHeadless: {
    status: 'NOT RUN',
    reason: 'Le parcours utilisateur capture via #o_capturePng et __lastPngCapture. setHeadless n’est pas appelé par ce bouton. Aucune page diagnostic n’a été ouverte.',
  },
  runnersNotRun: [
    'scripts/navigation-smoke.mjs',
    'scripts/production-lifecycle-smoke.mjs',
  ],
};

function hashFile(path) {
  const bytes = readFileSync(path);
  return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function bundleFingerprints() {
  const root = '/Volumes/Dev/Code/Water2D-Linux';
  const indexPath = join(root, 'dist/index.html');
  const html = readFileSync(indexPath, 'utf8');
  const files = [indexPath];
  for (const match of html.matchAll(/assets\/[^"']+\.js/g)) files.push(join(root, 'dist', match[0]));
  report.bundle = [...new Set(files)].map(hashFile);
}

function attachErrors(page) {
  const errors = [];
  page.on('pageerror', error => errors.push({ type: 'pageerror', message: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') errors.push({ type: 'console', message: message.text() });
  });
  page.on('requestfailed', request => {
    errors.push({ type: 'requestfailed', url: request.url(), message: request.failure()?.errorText ?? '' });
  });
  return errors;
}

function relevantErrors(errors) {
  return errors.filter(error => !/favicon\.ico/i.test(`${error.url ?? ''} ${error.message ?? ''}`));
}

async function shot(page, name) {
  const path = join(captureDir, `${name}.png`);
  await page.screenshot({ path, animations: 'disabled' });
  return path;
}

async function openPanel(page) {
  const toggle = page.locator('#panelToggle');
  const expanded = await toggle.getAttribute('aria-expanded');
  if (expanded !== 'true') await toggle.click();
  await page.locator('#pbody').waitFor({ state: 'visible' });
}

async function waitWorkshop(page, mode, timeout = 90_000) {
  await page.waitForFunction(expected => {
    const boot = window.__bootState;
    if (boot?.phase === 'error') return true;
    const health = window.__gpuHealth?.();
    return health?.mode === expected && health.ready && health.completedFrameCount >= 2 && !health.fatalGpuError;
  }, mode, { timeout });
  return page.evaluate(() => ({
    boot: window.__bootState ?? null,
    load: document.getElementById('loadMessage')?.textContent ?? '',
    loadHidden: document.getElementById('loadStatus')?.hidden ?? true,
    canvas: (() => {
      const canvas = document.getElementById('c');
      if (!(canvas instanceof HTMLCanvasElement)) return null;
      const box = canvas.getBoundingClientRect();
      return { width: canvas.width, height: canvas.height, clientWidth: box.width, clientHeight: box.height };
    })(),
    pause: (() => {
      const button = document.getElementById('o_pause');
      if (!(button instanceof HTMLButtonElement)) return null;
      const box = button.getBoundingClientRect();
      return { disabled: button.disabled, text: button.textContent, width: box.width, height: box.height };
    })(),
    gpu: window.__gpuHealth?.() ?? null,
  }));
}

async function readAdapter(page) {
  return page.evaluate(async () => {
    const adapter = window.__gpuAdapter;
    if (!adapter) return null;
    let info = adapter.info ?? null;
    if (!info && adapter.requestAdapterInfo) info = await adapter.requestAdapterInfo();
    return info ? {
      vendor: info.vendor ?? '',
      architecture: info.architecture ?? '',
      device: info.device ?? '',
      description: info.description ?? '',
    } : { vendor: '', architecture: '', device: '', description: '' };
  });
}

async function pose(page) {
  return page.evaluate(() => {
    const health = window.__gpuHealth?.() ?? {};
    const sim = window.__simRef?.();
    const bodies = Array.isArray(sim?.bodies) ? sim.bodies.map(body => ({
      type: body.type,
      radius: body.r,
      position: [body.x, body.y, body.z],
      quaternion: [body.qx, body.qy, body.qz, body.qw],
    })) : null;
    const value = id => {
      const element = document.getElementById(id);
      return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.value : null;
    };
    return {
      kind: health.rendererKind ?? null,
      mode: health.mode ?? null,
      paused: health.paused ?? null,
      time: health.simulationElapsedTime ?? null,
      particles: health.particleCount ?? null,
      capacity: health.capacity ?? null,
      yaw: health.cameraYaw ?? null,
      pitch: health.cameraPitch ?? null,
      cameraMode: health.cameraMode ?? null,
      eye: health.cameraEye ?? null,
      transition: health.rendererTransition ?? null,
      rendererSwitchError: health.rendererSwitchError ?? null,
      rendererError: health.rendererError ?? null,
      simulationError: health.simulationError ?? null,
      fatalGpuError: health.fatalGpuError ?? null,
      controls: {
        depthRadiusScale: value('o_depthRadiusScale'),
        depthMaxRadiusPx: value('o_depthMaxRadiusPx'),
        thicknessBlur: value('o_thicknessBlur'),
        preset: value('o_preset'),
      },
      bodies,
      hud: document.getElementById('hud')?.textContent ?? '',
    };
  });
}

function closeNumbers(a, b, epsilon) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && a.every((value, index) => Math.abs(value - b[index]) <= epsilon);
}

function poseDelta(before, after) {
  const bodyCount = { before: before.bodies?.length ?? null, after: after.bodies?.length ?? null };
  let maxPosition = 0;
  if (before.bodies && after.bodies && before.bodies.length === after.bodies.length) {
    for (let index = 0; index < before.bodies.length; index += 1) {
      const from = before.bodies[index].position;
      const to = after.bodies[index].position;
      maxPosition = Math.max(maxPosition, Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]));
    }
  }
  return {
    kind: after.kind,
    time: after.time,
    particles: after.particles,
    cameraMode: after.cameraMode,
    yawDelta: before.yaw == null || after.yaw == null ? null : Math.abs(after.yaw - before.yaw),
    pitchDelta: before.pitch == null || after.pitch == null ? null : Math.abs(after.pitch - before.pitch),
    eyeDelta: before.eye && after.eye ? Math.hypot(...before.eye.map((value, index) => value - after.eye[index])) : null,
    bodyCount,
    maxBodyPositionDelta: maxPosition,
    controls: after.controls,
    transition: after.transition,
    errors: [after.rendererSwitchError, after.rendererError, after.simulationError, after.fatalGpuError].filter(Boolean),
  };
}

async function ensureExpertRenderer(page) {
  await openPanel(page);
  await page.locator('#uiExpert').click();
  await page.locator('#sec_ssfr > summary').click();
  await page.locator('#o_renderer3d').waitFor({ state: 'visible' });
}

async function switchRenderer(page, kind) {
  await page.locator('#o_renderer3d').selectOption(kind);
  await page.waitForFunction(expected => {
    const select = document.getElementById('o_renderer3d');
    const health = window.__gpuHealth?.();
    if (health?.rendererSwitchError) return true;
    return select instanceof HTMLSelectElement && !select.disabled
      && health?.rendererKind === expected && health.ready && !health.queuePending;
  }, kind, { timeout: 90_000 });
  await page.waitForTimeout(250);
  return pose(page);
}

async function clickMode(page, id) {
  if (!await page.locator(`#${id}`).isVisible()) {
    await page.locator('#modebarMore').click();
    await page.locator(`#${id}`).waitFor({ state: 'visible' });
  }
  await page.locator(`#${id}`).click();
}

async function scenarioModes(browser) {
  const entry = { id: '1-modes-produit', status: 'NOT RUN', steps: [], expected: 'Trois modes successifs, rendu visible, pause utilisable, aucune erreur page.', observed: null };
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = attachErrors(page);
  try {
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#boot3d').waitFor({ state: 'visible' });
    const modes = [
      ['boot3d', '3d-pbf', 'bassin-3d'],
      ['boot2d', '2d', 'eau-2d'],
      ['bootflex', '3d-flex', 'eau-objets'],
    ];
    const observed = [];
    for (const [button, mode, name] of modes) {
      const from = errors.length;
      await page.locator(`#${button}`).click();
      const state = await waitWorkshop(page, mode);
      const controlsOk = !!state.pause && !state.pause.disabled && state.pause.width > 0;
      if (controlsOk) await page.locator('#o_pause').click();
      await page.waitForTimeout(200);
      const paused = await page.evaluate(() => window.__gpuHealth?.()?.paused ?? null);
      const image = await shot(page, `s1-${name}`);
      observed.push({
        button, mode, boot: state.boot, canvas: state.canvas, pause: state.pause, pausedAfterClick: paused,
        frames: state.gpu?.completedFrameCount ?? null, particles: state.gpu?.particleCount ?? null,
        renderer: state.gpu?.rendererKind ?? null, image, errors: relevantErrors(errors.slice(from)),
      });
      if (!report.adapter) report.adapter = await readAdapter(page);
      await page.locator('#bootHome').click();
      await page.locator('#boot3d').waitFor({ state: 'visible', timeout: 30_000 });
    }
    entry.observed = observed;
    const failed = observed.filter(item => item.boot?.phase === 'error' || !item.canvas || item.canvas.clientWidth < 8
      || !item.pause || item.pause.disabled || item.pausedAfterClick !== true || item.errors.length);
    entry.status = failed.length ? 'FAIL' : 'PASS';
    entry.steps = ['Ouvrir chaque bouton du menu', 'Attendre deux frames', 'Cliquer Pause', 'Revenir à l’accueil avant le mode suivant'];
  } catch (error) {
    entry.status = 'FAIL';
    entry.observed = { error: error instanceof Error ? error.message : String(error), errors: relevantErrors(errors) };
    try { await shot(page, 's1-error'); } catch { /* page may already be closed */ }
  } finally {
    await context.close();
  }
  return entry;
}

async function scenarioRenderersAndCapture(browser) {
  const renderers = { id: '2-transitions-rendu', status: 'NOT RUN', steps: [], expected: 'Pause stable, quatre bascules, caméra/objets/réglages conservés, puis reprise.', observed: null };
  const capture = { id: '3-capture-resize-modes', status: 'NOT RUN', steps: [], expected: 'PNG 1280×720 décodable et non vide, canvas suivi du viewport, reprise, puis 3D→2D→3D.', observed: null };
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await context.newPage();
  const errors = attachErrors(page);
  let alive = false;
  try {
    await page.goto(`${base}/?mode=3d&preset=low`, { waitUntil: 'domcontentloaded' });
    const booted = await waitWorkshop(page, '3d-pbf');
    if (!report.adapter) report.adapter = await readAdapter(page);
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true && !window.__gpuHealth().queuePending, null, { timeout: 20_000 });
    const first = await pose(page);
    await page.waitForTimeout(400);
    const second = await pose(page);
    await ensureExpertRenderer(page);
    await page.locator('#o_thicknessBlur').fill('2');
    const baseline = await pose(page);
    const switches = [];
    for (const kind of ['ssfr', 'heightfield', 'billboard', 'hybrid']) {
      const after = await switchRenderer(page, kind);
      switches.push({ requested: kind, delta: poseDelta(baseline, after), pose: after, image: await shot(page, `s2-${kind}`) });
    }
    const resumedFrom = baseline.time;
    await page.locator('#o_pause').click();
    await page.waitForFunction(time => {
      const health = window.__gpuHealth?.();
      return health && health.paused === false && health.simulationElapsedTime > time + 0.05;
    }, resumedFrom, { timeout: 20_000 });
    const resumed = await pose(page);
    alive = true;
    const problems = [];
    if (Math.abs((second.time ?? 0) - (first.time ?? 0)) > 0.001) problems.push('le temps avance encore après la pause');
    if (baseline.controls.thicknessBlur !== '2') problems.push(`lissage d’épaisseur ${baseline.controls.thicknessBlur}`);
    for (const item of switches) {
      if (item.pose.kind !== item.requested) problems.push(`renderer ${item.requested} observé ${item.pose.kind}`);
      if (item.delta.errors.length) problems.push(`${item.requested}: ${item.delta.errors.join(' | ')}`);
      if (!item.pose.paused) problems.push(`${item.requested} n’est plus en pause`);
      if (Math.abs((item.pose.time ?? 0) - (baseline.time ?? 0)) > 0.001) problems.push(`${item.requested} avance le temps`);
      if (item.delta.bodyCount.before !== item.delta.bodyCount.after) problems.push(`${item.requested} change le nombre d’objets`);
      if (item.delta.maxBodyPositionDelta > 0.05) problems.push(`${item.requested} déplace un objet de ${item.delta.maxBodyPositionDelta}`);
      if ((item.delta.yawDelta ?? 1) > 0.001 || (item.delta.pitchDelta ?? 1) > 0.001 || (item.delta.eyeDelta ?? 99) > 0.05) problems.push(`${item.requested} change la caméra`);
      if (item.pose.controls.thicknessBlur !== '2' || item.pose.controls.depthRadiusScale !== baseline.controls.depthRadiusScale || item.pose.controls.depthMaxRadiusPx !== baseline.controls.depthMaxRadiusPx) {
        problems.push(`${item.requested} change un réglage de reconstruction affiché`);
      }
      const transition = item.pose.transition;
      if (!transition?.sameSimulation || !transition.sameParticleBuffer || !transition.countConserved) problems.push(`${item.requested} ne conserve pas la simulation`);
    }
    renderers.status = problems.length ? 'FAIL' : 'PASS';
    renderers.steps = ['Pause', 'Lissage d’épaisseur à 2', 'SSFR, heightfield, billboards, hybride', 'Reprise'];
    renderers.observed = { booted: { canvas: booted.canvas, particles: booted.gpu?.particleCount, preset: baseline.controls.preset }, baseline, switches: switches.map(({ pose: _pose, ...rest }) => rest), resumedTime: resumed.time, problems };

    const captureFrom = errors.length;
    await page.locator('#o_pause').click();
    await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true, null, { timeout: 20_000 });
    const downloadPromise = page.waitForEvent('download', { timeout: 25_000 }).catch(() => null);
    await page.locator('#o_capturePng').click();
    await page.waitForFunction(() => window.__lastPngCapture?.png === true || window.__lastCaptureError, null, { timeout: 25_000 });
    const captured = await page.evaluate(async () => {
      const last = window.__lastPngCapture;
      const error = window.__lastCaptureError ?? null;
      if (!last?.dataUrl) return { error, status: document.getElementById('libraryStatus')?.textContent ?? '' };
      const image = new Image();
      image.src = last.dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context2d = canvas.getContext('2d');
      context2d.drawImage(image, 0, 0);
      const pixels = context2d.getImageData(0, 0, canvas.width, canvas.height).data;
      let opaque = 0;
      let min = 255;
      let max = 0;
      const samples = Math.floor(pixels.length / 64);
      for (let index = 0; index < pixels.length; index += 64) {
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        const alpha = pixels[index + 3];
        if (alpha > 0 && (red | green | blue)) opaque += 1;
        min = Math.min(min, red, green, blue);
        max = Math.max(max, red, green, blue);
      }
      return {
        error,
        status: document.getElementById('libraryStatus')?.textContent ?? '',
        png: last.png,
        bytes: last.bytes,
        width: image.width,
        height: image.height,
        samples,
        opaque,
        min,
        max,
        dataUrl: last.dataUrl,
      };
    });
    let pngPath = null;
    if (captured.dataUrl) {
      const bytes = Buffer.from(captured.dataUrl.split(',')[1], 'base64');
      pngPath = join(captureDir, 's3-capture-utilisateur.png');
      writeFileSync(pngPath, bytes);
    }
    const download = await downloadPromise;
    let downloadPath = null;
    if (download) {
      downloadPath = join(captureDir, 's3-telechargement.png');
      await download.saveAs(downloadPath);
    }
    delete captured.dataUrl;
    if (await page.locator('#libraryClose').isVisible()) await page.locator('#libraryClose').click();
    await page.setViewportSize({ width: 980, height: 660 });
    await page.waitForFunction(() => {
      const canvas = document.getElementById('c');
      return canvas instanceof HTMLCanvasElement && canvas.getBoundingClientRect().width > 800 && canvas.getBoundingClientRect().width < 1100;
    }, null, { timeout: 20_000 });
    const resized = await page.evaluate(() => {
      const canvas = document.getElementById('c');
      const box = canvas.getBoundingClientRect();
      return { width: canvas.width, height: canvas.height, clientWidth: box.width, clientHeight: box.height };
    });
    const beforeResume = await pose(page);
    await page.locator('#o_pause').click();
    await page.waitForFunction(time => {
      const health = window.__gpuHealth?.();
      return health && health.paused === false && health.simulationElapsedTime > time + 0.05;
    }, beforeResume.time, { timeout: 20_000 });
    const afterResume = await pose(page);
    await shot(page, 's3-apres-reprise');
    await clickMode(page, 'mode2d');
    const mode2d = await waitWorkshop(page, '2d');
    await shot(page, 's3-mode-2d');
    await clickMode(page, 'mode3d');
    const mode3d = await waitWorkshop(page, '3d-pbf');
    await shot(page, 's3-retour-3d');
    const captureProblems = [];
    if (!captured.png || captured.width !== 1280 || captured.height !== 720) captureProblems.push(`PNG ${captured.width}×${captured.height}`);
    if (!(captured.opaque > 10) || captured.max === captured.min) captureProblems.push('PNG sans contenu exploitable');
    if (!pngPath) captureProblems.push('fichier PNG absent');
    if (resized.clientWidth < 900 || resized.clientWidth > 1040) captureProblems.push(`canvas CSS ${resized.clientWidth}`);
    if (!(afterResume.time > beforeResume.time + 0.05)) captureProblems.push('pas de reprise après resize');
    if (mode2d.boot?.phase !== 'running' || mode3d.boot?.phase !== 'running') captureProblems.push('retour de mode incomplet');
    if (mode3d.canvas.clientWidth < 900) captureProblems.push('canvas 3D final non redimensionné');
    const lateErrors = relevantErrors(errors.slice(captureFrom));
    if (lateErrors.length) captureProblems.push('erreurs navigateur');
    capture.status = captureProblems.length ? 'FAIL' : 'PASS';
    capture.steps = ['Pause', 'Capturer', 'Viewport 980×660', 'Reprendre', '2D', 'Bassin 3D'];
    capture.observed = { captured, pngPath, downloadPath, resized, beforeResumeTime: beforeResume.time, afterResumeTime: afterResume.time, mode2d: { canvas: mode2d.canvas, particles: mode2d.gpu?.particleCount }, mode3d: { canvas: mode3d.canvas, particles: mode3d.gpu?.particleCount, paused: mode3d.gpu?.paused }, problems: captureProblems, errors: lateErrors };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (renderers.status === 'NOT RUN') {
      renderers.status = 'FAIL';
      renderers.observed = { error: message, errors: relevantErrors(errors) };
    }
    if (capture.status === 'NOT RUN') {
      capture.status = alive ? 'FAIL' : 'NOT RUN';
      capture.observed = { error: message, errors: relevantErrors(errors) };
    }
    try { await shot(page, 's2-error'); } catch { /* ignore */ }
  } finally {
    await context.close();
  }
  return [renderers, capture];
}

async function scenarioPopulation(browser) {
  const entry = { id: '4-population', status: 'NOT RUN', steps: [], expected: 'Demande UI au-dessus de la capacité observée, effectif lisible, reprise, reset graphique. Buffers internes non mesurés.', observed: null };
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = attachErrors(page);
  try {
    await page.goto(`${base}/?mode=3d&preset=low`, { waitUntil: 'domcontentloaded' });
    await waitWorkshop(page, '3d-pbf');
    const before = await pose(page);
    await openPanel(page);
    await page.locator('#uiExpert').click();
    await page.locator('details[data-reset-group="Physique"] > summary').click();
    const limit = await page.evaluate(() => {
      const input = document.getElementById('o_pcount');
      return input instanceof HTMLInputElement ? { max: Number(input.max), value: Number(input.value), step: Number(input.step) } : null;
    });
    if (!limit || !(before.capacity > 0) || !(limit.max > before.capacity)) {
      entry.status = 'BLOCKED';
      entry.observed = { before, limit, reason: 'La capacité n’est pas dépassable par le curseur Particules, ou elle n’est pas exposée.' };
      entry.steps = ['Lire __gpuHealth.capacity', 'Lire max du curseur'];
      return entry;
    }
    const requested = before.capacity + 100;
    await page.locator('#o_pcount').focus();
    await page.evaluate(target => {
      const input = document.getElementById('o_pcount');
      input.value = String(target);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, requested);
    await page.waitForFunction(capacity => {
      const health = window.__gpuHealth?.();
      const hud = document.getElementById('hud')?.textContent ?? '';
      return (health && health.capacity > capacity && !health.queuePending) || hud.startsWith('Échec');
    }, before.capacity, { timeout: 60_000 });
    await page.waitForTimeout(300);
    const grown = await pose(page);
    const label = await page.locator('#v_pcount').textContent();
    const timeBefore = grown.time;
    await page.waitForTimeout(500);
    const moving = await pose(page);
    await page.locator('#o_resetAll').click();
    await page.waitForFunction(() => {
      const status = document.getElementById('qualityStatus')?.textContent ?? '';
      const health = window.__gpuHealth?.();
      return health && !health.queuePending && !status.startsWith('Application');
    }, null, { timeout: 30_000 });
    const reset = await pose(page);
    entry.steps = [`Curseur à ${requested}`, 'Attendre la capacité', 'Observer la reprise', 'Réinit. graphique'];
    entry.observed = {
      requested,
      label,
      before: { capacity: before.capacity, particles: before.particles, time: before.time },
      grown: { capacity: grown.capacity, particles: grown.particles, hud: grown.hud, paused: grown.paused },
      resumed: moving.time > timeBefore + 0.02,
      reset: { capacity: reset.capacity, particles: reset.particles, preset: reset.controls.preset, hud: reset.hud },
      bufferCopyMeasured: false,
      errors: relevantErrors(errors),
    };
    const problems = [];
    if (!(grown.capacity > before.capacity)) problems.push('capacité inchangée');
    if (label?.replace(/\s/g, '') !== String(requested)) problems.push(`libellé ${label}`);
    if (grown.hud.startsWith('Échec')) problems.push(grown.hud);
    if (!entry.observed.resumed) problems.push('temps non repris');
    if (relevantErrors(errors).length) problems.push('erreurs navigateur');
    entry.observed.problems = problems;
    entry.status = problems.length ? 'FAIL' : 'PASS';
    await shot(page, 's4-population');
  } catch (error) {
    entry.status = 'FAIL';
    entry.observed = { error: error instanceof Error ? error.message : String(error), errors: relevantErrors(errors) };
    try { await shot(page, 's4-error'); } catch { /* ignore */ }
  } finally {
    await context.close();
  }
  return entry;
}

async function qualityView(page, name) {
  await openPanel(page);
  await page.waitForFunction(() => {
    const status = document.getElementById('qualityStatus')?.textContent ?? '';
    return status.length > 0 && !status.startsWith('Application');
  }, null, { timeout: 30_000 });
  await page.locator('#o_preset').focus();
  await page.keyboard.press('Tab');
  const state = await page.evaluate(() => {
    const status = document.getElementById('qualityStatus');
    const detail = document.getElementById('qualityEffective');
    const preset = document.getElementById('o_preset');
    const automatic = document.getElementById('o_auto');
    const active = document.activeElement;
    return {
      status: status?.textContent ?? '',
      detailHidden: detail?.hidden ?? null,
      detail: detail?.textContent ?? '',
      preset: preset instanceof HTMLSelectElement ? preset.value : null,
      presetDescribedBy: preset?.getAttribute('aria-describedby') ?? null,
      autoDescribedBy: automatic?.getAttribute('aria-describedby') ?? null,
      activeId: active instanceof HTMLElement ? active.id : null,
      activeTag: active?.tagName ?? null,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
  state.image = await shot(page, name);
  return state;
}

async function scenarioQuality(browser) {
  const entry = { id: '5-qualite-focus', status: 'NOT RUN', steps: [], expected: 'Statut qualité lisible et Tab du sélecteur vers la case automatique, à 320×568 puis 1280×720.', observed: null };
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = attachErrors(page);
  try {
    await page.goto(`${base}/?mode=3d&preset=low`, { waitUntil: 'domcontentloaded' });
    await waitWorkshop(page, '3d-pbf');
    const narrow = await qualityView(page, 's5-320');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForFunction(() => window.innerWidth === 1280, null, { timeout: 10_000 });
    const wide = await qualityView(page, 's5-1280');
    const problems = [];
    for (const view of [narrow, wide]) {
      if (!view.status) problems.push('statut vide');
      if (view.presetDescribedBy !== 'qualityHelp' || view.autoDescribedBy !== 'qualityHelp') problems.push('aide non reliée');
      if (view.activeId !== 'o_auto') problems.push(`focus ${view.viewport.width}: ${view.activeId || view.activeTag}`);
    }
    if (relevantErrors(errors).length) problems.push('erreurs navigateur');
    entry.status = problems.length ? 'FAIL' : 'PASS';
    entry.steps = ['320×568', 'Ouvrir Réglages', 'Focus sélecteur', 'Tab', '1280×720', 'Même focus'];
    entry.observed = { narrow, wide, problems, errors: relevantErrors(errors), resizeRefusal: 'NOT RUN — refus de resize laissé aux tests logiciels, GPU non saturé' };
  } catch (error) {
    entry.status = 'FAIL';
    entry.observed = { error: error instanceof Error ? error.message : String(error), errors: relevantErrors(errors) };
    try { await shot(page, 's5-error'); } catch { /* ignore */ }
  } finally {
    await context.close();
  }
  return entry;
}

const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  bundleFingerprints();
  report.browser = browser.version();
  report.scenarios.push(await scenarioModes(browser));
  report.scenarios.push(...await scenarioRenderersAndCapture(browser));
  report.scenarios.push(await scenarioPopulation(browser));
  report.scenarios.push(await scenarioQuality(browser));
} catch (error) {
  report.fatal = error instanceof Error ? error.message : String(error);
} finally {
  await browser.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, 'resultats.json'), JSON.stringify(report, null, 2));
  console.log(report.scenarios.map(item => `${item.id} ${item.status}`).join('\n'));
  if (report.fatal) {
    console.error(report.fatal);
    process.exitCode = 1;
  }
}
