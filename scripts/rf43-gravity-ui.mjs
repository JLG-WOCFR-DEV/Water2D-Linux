#!/usr/bin/env node
// Bounded UI check using the existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf43-gravity-ui.mjs --base http://localhost:4186 --output path');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('Requires an existing local Portly server');
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
const report = { passed: false, desktop: {}, mobile: {}, pageErrors: [], consoleErrors: [] };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('pageerror', error => report.pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push(message.text()); });
  const ready = async target => target.waitForFunction(() =>
    document.querySelector('button[aria-label="Mettre en pause"], button[aria-label="Pause"]')?.disabled === false,
  null, { timeout: 60000 });
  const packet = async target => target.evaluate(() => JSON.parse(localStorage.getItem('water2d.next.water.gravity-scene.v4') ?? 'null'));
  await page.goto(new URL('/?engine=next&audit#/water', base).href, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await page.getByRole('button', { name: /Propriétés du bassin|Tank properties/ }).click();
  await page.getByRole('tab', { name: /Gravité|Gravity/ }).click();
  await page.getByRole('button', { name: /Ajouter une sphère|Add a sphere/ }).click();
  await page.getByRole('combobox', { name: /Action/ }).selectOption('attractor');
  await page.locator('#gravity-range').focus(); await page.keyboard.press('ArrowLeft');
  await page.locator('#gravity-x').focus(); await page.keyboard.press('ArrowRight');
  const saved = await packet(page);
  if (saved?.version !== 4 || saved.contractVersion !== 2 || saved.gravityFields.length !== 1
    || saved.gravityFields[0].kind !== 'attractor' || saved.gravityFields[0].rangeMetres !== 0.75
    || saved.gravityFields[0].centerMetres[0] !== 0.05 || saved.provenance.legacyMetresPerWorldUnit !== 0.01)
    throw Error(`SceneDoc4 storage mismatch: ${JSON.stringify(saved)}`);
  await page.locator('.ui-gravity-zone[data-kind=attractor]').waitFor({ state: 'visible' });
  const markerBefore = await page.locator('.ui-gravity-zone').boundingBox();
  if (!markerBefore || markerBefore.width < 8 || markerBefore.height < 8)
    throw Error(`Missing field range guide: ${JSON.stringify({ markerBefore,
      markup: await page.locator('.ui-gravity-zone').first().evaluate(element => element.outerHTML) })}`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await ready(page);
  await page.getByRole('button', { name: /Propriétés du bassin|Tank properties/ }).click();
  await page.getByRole('tab', { name: /Gravité|Gravity/ }).click();
  if (await page.getByRole('combobox', { name: /Action/ }).inputValue() !== 'attractor'
    || await page.locator('#gravity-range').inputValue() !== '0.75') throw Error('Field did not survive reload');
  await page.getByRole('button', { name: /Ajouter une sphère|Add a sphere/ }).click();
  const two = await packet(page);
  if (two.gravityFields.length !== 2 || new Set(two.gravityFields.map(field => field.id)).size !== 2)
    throw Error('Second field was not persisted distinctly');
  await page.getByRole('button', { name: /Supprimer cette sphère|Remove this sphere/ }).click();
  if ((await packet(page)).gravityFields.length !== 1) throw Error('Field removal was not persisted');
  const output = page.locator('#water-audit-result');
  await page.getByRole('button', { name: 'Lire le GPU' }).click();
  await page.waitForFunction(() => document.querySelector('#water-audit-result')?.textContent?.startsWith('{'),
    null, { timeout: 60000 });
  const audit = JSON.parse(await output.textContent());
  if (audit.error || audit.errors?.length || !audit.externalGravity || audit.externalGravity.lastTick < 0)
    throw Error(`Runtime did not restore the saved field: ${JSON.stringify(audit)}`);
  report.desktop = { fields: (await packet(page)).gravityFields.length, marker: markerBefore,
    ledger: audit.externalGravity, tick: audit.tick };
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const violations = await page.evaluate(async () => {
    const result = await window.axe.run('.ui-gravity-controls', { runOnly: { type: 'tag',
      values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return result.violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target) }));
  });
  if (violations.length) throw Error(`Gravity controls axe violations: ${JSON.stringify(violations)}`);
  report.desktop.axeViolations = violations.length;
  await page.goto(new URL('/?engine=next#/water', base).href, { waitUntil: 'domcontentloaded' });
  await ready(page);
  await page.getByRole('button', { name: /Propriétés du bassin|Tank properties/ }).click();
  await page.getByRole('tab', { name: /Gravité|Gravity/ }).click();
  await page.screenshot({ path: 'output/refonte-w1/rf43-gravity-desktop-2026-10-11.png' });

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mobile = await mobileContext.newPage();
  mobile.on('pageerror', error => report.pageErrors.push(String(error)));
  await mobile.goto(new URL('/?engine=next#/water', base).href, { waitUntil: 'domcontentloaded' });
  await ready(mobile);
  await mobile.getByRole('button', { name: /Propriétés du bassin|Tank properties/ }).click();
  await mobile.getByRole('tab', { name: /Gravité|Gravity/ }).click();
  await mobile.getByRole('button', { name: /Ajouter une sphère|Add a sphere/ }).click();
  await mobile.locator('#gravity-force').focus(); await mobile.keyboard.press('ArrowRight');
  if ((await packet(mobile)).gravityFields[0]?.maxAccelerationMPerSecond2 !== 3.5)
    throw Error('Mobile keyboard edit was not saved');
  const forceBox = await mobile.locator('#gravity-force').boundingBox();
  if (!forceBox) throw Error('Missing touch target');
  await mobile.touchscreen.tap(forceBox.x + forceBox.width * 0.7, forceBox.y + forceBox.height / 2);
  const touchForce = (await packet(mobile)).gravityFields[0]?.maxAccelerationMPerSecond2;
  if (!(touchForce > 3.5 && touchForce <= 20)) throw Error(`Mobile touch edit was not saved: ${touchForce}`);
  report.mobile = { fields: (await packet(mobile)).gravityFields.length,
    touchForce, horizontalOverflow: await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth) };
  if (report.mobile.horizontalOverflow) throw Error('Mobile horizontal overflow');
  await mobile.screenshot({ path: 'output/refonte-w1/rf43-gravity-mobile-2026-10-11.png' });
  if (report.pageErrors.length || report.consoleErrors.length) throw Error(JSON.stringify(report));
  report.passed = true;
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify({ ...report, observedAt: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ passed: true, output: args[3], desktop: report.desktop, mobile: report.mobile }));
} finally { await browser.close(); }
