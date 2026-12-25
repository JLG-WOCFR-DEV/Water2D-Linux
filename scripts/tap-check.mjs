// The taps: in every scene that pours, the water leaves the mouth that is drawn, and the commands act on water that is
// already running. Development server only (`?paused=1`). About a minute.
//   node scripts/tap-check.mjs [--base=http://127.0.0.1:4173] [--shots=folder]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4173'),
  shots = option('shots', '');
const lock = defaultLockPath(),
  held = acquire(lock, 'tap-check', { ttlMinutes: 10 });
if (!held.ok) {
  console.error('the GPU is taken: node scripts/gpu-lock.mjs status');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [];
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${JSON.stringify(detail)}`);
};

async function open(route) {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 640 } })).newPage();
  page.on('pageerror', (e) => errors.push(`${route}: ${String(e).slice(0, 300)}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${route}: ${m.text().slice(0, 300)}`));
  await page.goto(`${base}/?paused=1&opening=0#/play/${route}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90_000,
  });
  return page;
}
const run = (page, seconds) =>
  page.evaluate(async (s) => {
    const { runtime } = globalThis.__water2dDev,
      sim = runtime.sim,
      end = sim.completedTicks + Math.round(s / sim.quantumSeconds);
    while (sim.completedTicks < end) {
      runtime.benchFrame(1);
      if (sim.completedTicks % 4 === 0) await sim.device.queue.onSubmittedWorkDone();
    }
  }, seconds);
/** Streams that fall straight down, and the drawn mouths. */
const state = (page) =>
  page.evaluate(() => {
    const { runtime } = globalThis.__water2dDev;
    runtime.benchFrame(0);
    const jets = runtime.sim.jets().map((j) => ({
      id: j.id,
      at: [...j.positionMetres],
      speed: Math.hypot(...j.velocityMPerSecond),
      radius: j.radiusMetres,
      down: Math.hypot(j.velocityMPerSecond[0], j.velocityMPerSecond[2]) < 0.18 * -j.velocityMPerSecond[1],
    }));
    return {
      falling: jets.filter((j) => j.down),
      nozzles: jets.filter((j) => !j.down).length,
      taps: runtime.renderer.taps.map((t) => ({ at: [...t.mouthMetres], radius: t.streamRadiusMetres })),
      remaining: runtime.sim.pourState().remainingParticles,
    };
  });
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const matched = (s) =>
  s.falling.every((j) => s.taps.some((t) => apart(t.at, j.at) < 1e-4 && j.radius <= t.radius * 1.02));
const click = (page, label) =>
  page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    );
    button?.click();
    return Boolean(button) && !button.disabled;
  }, label);
const settle = (page) => page.waitForTimeout(250);
const shoot = async (page, name) => {
  if (shots)
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: `${shots}/${name}.png` });
};

try {
  for (const [route, count] of [
    ['jets-torricelli', 2],
    ['debordement', 1],
    ['miel', 1],
  ]) {
    const page = await open(route);
    await run(page, 0.3);
    let s = await state(page);
    check(
      `${route}: the water leaves the drawn mouths`,
      s.taps.length === count && s.falling.length === count && matched(s),
      {
        taps: s.taps.length,
        streams: s.falling.length,
      },
    );
    await shoot(page, route);
    if (route !== 'jets-torricelli') {
      // The dock's button (the experience's own panel has another « Fermer »).
      await page.evaluate(() =>
        [...document.querySelectorAll('.ui-tool-label')]
          .find((label) => label.textContent === 'Fermer')
          ?.closest('button')
          .click(),
      );
      await settle(page);
      s = await state(page);
      check(`${route}: closed, the tap stays`, s.falling.length === 0 && s.taps.length === count, {
        taps: s.taps.length,
        streams: s.falling.length,
      });
    }
    await page.context().close();
  }

  const page = await open('calme');
  const full = (await state(page)).remaining;
  // A nozzle of the Forces menu runs first: the tap's buttons must not act on it.
  await page.evaluate(() =>
    globalThis.__water2dDev.runtime.pour({
      materialId: 'eau',
      positionMetres: [-0.25, 0.25, 0],
      rateLitresPerSecond: 0.05,
      velocityMPerSecond: [1.5, 0, 0],
    }),
  );
  await settle(page);
  const poured = await click(page, 'Verser');
  await settle(page);
  await run(page, 0.5);
  let s = await state(page);
  check(
    'calme: a dose pours beside a running nozzle',
    poured && s.falling.length === 1 && s.nozzles === 1 && matched(s),
    s,
  );
  const before = s.falling[0]?.at[0];
  await click(page, 'Droite');
  await settle(page);
  s = await state(page);
  check(
    'calme: moving the tap moves its water',
    s.falling.length === 1 && s.falling[0].at[0] > before + 0.05 && matched(s),
    {
      from: before,
      to: s.falling[0]?.at[0],
    },
  );
  await page.evaluate(() => {
    const slider = document.querySelector('.liquid-fluid-slider input');
    slider.value = '0.4';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle(page);
  s = await state(page);
  check(
    'calme: a stronger flow at once, faster and no wider',
    s.falling[0]?.speed > 2 && matched(s),
    s.falling[0],
  );
  // 200 mL in all: 40 mL before the changes, the rest at 0.4 L/s.
  await run(page, 0.7);
  await settle(page);
  s = await state(page);
  const particleMl = await page.evaluate(
      () => (globalThis.__water2dDev.runtime.sim.layout.dxMetres ** 3 / 8) * 1e6,
    ),
    doseMl = (full - s.remaining) * particleMl - 50 * 1.2; // the nozzle's 50 mL/s, 1.2 s
  check(
    'calme: the dose ends, the nozzle runs on',
    s.falling.length === 0 && s.nozzles === 1 && Math.abs(doseMl - 200) < 15,
    {
      streams: s.falling.length,
      nozzles: s.nozzles,
      doseMl: Math.round(doseMl),
    },
  );
  await shoot(page, 'calme');
  check('no error in the page', errors.length === 0, errors.slice(0, 5));
} finally {
  await browser.close();
  release(lock, 'tap-check');
}
process.exitCode = failed ? 1 : 0;
