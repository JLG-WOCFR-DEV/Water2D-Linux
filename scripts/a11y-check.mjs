// P15 accessibility audit in a real headed Chromium: axe-core (WCAG 2.1 A/AA + best practice) on the key screens.
import { launchHeadless } from './headless-gpu.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';
const require = createRequire(import.meta.url),
  axePath = require.resolve('axe-core/axe.min.js');
const base = process.argv.includes('--base')
    ? process.argv[process.argv.indexOf('--base') + 1]
    : 'http://127.0.0.1:4186',
  out = 'output/p15-a11y';
mkdirSync(out, { recursive: true });
const lockPath = defaultLockPath(),
  mission = `a11y-check:${process.pid}`,
  lock = acquire(lockPath, mission, { ttlMinutes: 20 });
if (!lock.ok) {
  console.error('GPU lock held');
  process.exit(3);
}
const results = [];
const browser = await launchHeadless();
const screens = [
  { name: 'atelier-tour', url: '/#/atelier', clear: true },
  { name: 'galet', url: '/', hint: true }, // the address alone opens the pebble held above the aquarium
  { name: 'galet-telephone', url: '/', hint: true, phone: true },
  { name: 'accueil', url: '/#/play' },
  { name: 'accueil-telephone', url: '/#/play', phone: true }, // A2: the compact list, title links over the rows
  { name: 'calme', url: '/#/play/calme', hint: true },
  { name: 'forces-ouvert', url: '/#/atelier', hint: true, open: '.liquid-forces-menu' },
  { name: 'vue-ouvert', url: '/#/play/vagues', hint: true, open: '.liquid-view-menu' },
  { name: 'aspect-ouvert', url: '/#/play/vagues', hint: true, open: '.liquid-aspect-menu' },
  { name: 'fluides-ouvert', url: '/#/atelier', hint: true, open: '.liquid-fluids-menu' },
  { name: 'tiroir', url: '/#/play/eureka', hint: true, drawer: true },
  { name: 'sombre', url: '/?theme=dark#/play/fontaines-croisees', hint: true, open: '.liquid-forces-menu' },
  { name: 'telephone', url: '/#/play/satellite', hint: true, phone: true },
  // A5 (B6): the nozzles of the free workshop drain their shared reservoir (the fountains recirculate since B6 and
  // never run dry): four of them empty it in about two simulated minutes; the notice and its button.
  {
    name: 'reserve-vide',
    url: '/#/atelier/jet',
    hint: true,
    nozzles: 3,
    waitFor: '.liquid-reserve-empty',
    waitMs: 420_000,
  },
];
// --only=name,name: the empty reserve alone takes several minutes.
const only = process.argv
  .find((arg) => arg.startsWith('--only='))
  ?.slice(7)
  .split(',');
try {
  for (const screen of screens.filter(({ name }) => !only || only.includes(name))) {
    const context = await browser.newContext({
      viewport: screen.phone ? { width: 375, height: 812 } : { width: 1280, height: 800 },
      isMobile: !!screen.phone,
      hasTouch: !!screen.phone,
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    if (!screen.clear)
      await page.addInitScript(() => {
        try {
          localStorage.setItem('water2d.tour', 'done');
          localStorage.setItem('water2d.gestureHintSeen', '1');
        } catch {}
      });
    await page.goto(base + screen.url);
    if (screen.url !== '/#/play')
      await page.waitForFunction(
        () =>
          !!document.querySelector('.time-bar button:not(:disabled)') &&
          !document.querySelector('.loading-view'),
        null,
        { timeout: 90_000 },
      );
    else await page.waitForTimeout(1500);
    await page.waitForTimeout(1200);
    for (let i = 0; i < (screen.nozzles ?? 0); i++) {
      await page.locator('.liquid-add-menu > summary').click();
      await page.getByRole('menuitem', { name: 'Buse' }).click();
      await page.waitForTimeout(400);
    }
    if (screen.waitFor) await page.waitForSelector(screen.waitFor, { timeout: screen.waitMs ?? 120_000 });
    if (screen.open)
      await page.evaluate(
        (selector) => document.querySelector(selector)?.setAttribute('open', ''),
        screen.open,
      );
    if (screen.drawer) await page.getByRole('button', { name: 'Expériences' }).click();
    await page.waitForTimeout(600);
    await page.addScriptTag({ path: axePath });
    const report = await page.evaluate(async () => {
      const r = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
      });
      return {
        violations: r.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes
            .slice(0, 6)
            .map((n) => ({ target: n.target.join(' '), summary: n.failureSummary?.slice(0, 220) })),
        })),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    // Keyboard: the first twelve tab stops have an accessible name.
    const tabs = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      tabs.push(
        await page.evaluate(() => {
          const el = document.activeElement;
          return el
            ? `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}`
            : 'none';
        }),
      );
    }
    await page.screenshot({ path: `${out}/${screen.name}.png` });
    results.push({
      screen: screen.name,
      errors,
      ...report,
      unnamedTabStops: tabs.filter((t) => /:$/.test(t)),
      tabs,
    });
    await context.close();
  }
} finally {
  await browser.close();
  release(lockPath, mission);
  writeFileSync(`${out}/report.json`, JSON.stringify(results, null, 2));
}
console.log(
  JSON.stringify(
    results.map((r) => ({
      screen: r.screen,
      violations: r.violations.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}`),
      overflow: r.overflow,
      unnamed: r.unnamedTabStops,
      errors: r.errors,
    })),
    null,
    1,
  ),
);
