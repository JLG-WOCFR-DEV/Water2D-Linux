import { createRequire } from 'node:module';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
const local = createRequire(process.cwd() + '/package.json');
const { chromium } = local('playwright');
const { webgpuLaunchOptions } = await import(process.cwd() + '/scripts/webgpuLaunch.mjs');
const builds = process.argv[2];
const browser = await chromium.launch(webgpuLaunchOptions({}));
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.route('http://127.0.0.1:9411/**', async (route) => {
    const file = new URL(route.request().url()).pathname.slice(1) || 'index.html';
    const mime = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.webp': 'image/webp',
      '.glb': 'model/gltf-binary',
    };
    try {
      await route.fulfill({
        body: await readFile(path.join(builds, file)),
        contentType: mime[path.extname(file)] || 'application/octet-stream',
      });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  const assert = (test, reason) => {
    if (!test) throw Error(reason);
  };
  await page.goto('http://127.0.0.1:9411/?mode=3d&renderer=ssfr&pcount=4000');
  await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 2, null, { timeout: 60000 });
  const more = page.locator('#modebarMore'),
    help = page.locator('#helpBtn'),
    tips = page.locator('#contextHints');
  const nav = page.locator('#modebar'),
    fluid = page.locator('#fluidBar'),
    step = page.locator('#o_step'),
    pause = page.locator('#o_pause');
  const navHeight = async () => Math.round((await nav.boundingBox()).height);
  const heightRunning = await navHeight();
  assert(
    heightRunning <= 64 && !(await fluid.isVisible()) && !(await step.isVisible()),
    'Barre mobile au repos',
  );
  await pause.click();
  await page.waitForFunction(() => __gpuHealth().paused);
  assert((await step.isVisible()) && (await navHeight()) <= 64, 'Pas visible, sur la même rangée');
  await more.click();
  const expanded = await navHeight();
  assert(
    (await fluid.isVisible()) &&
      (await page.locator('#o_slow').isVisible()) &&
      (await page.locator('#camRecenter').isVisible()),
    'Commandes avancées',
  );
  await help.click();
  assert(
    (await page.locator('#helpDialog').evaluate((e) => e.open)) && !(await tips.isChecked()),
    'Aide désactivée initialement',
  );
  await tips.check();
  await page.keyboard.press('Escape');
  assert(await help.evaluate((e) => document.activeElement === e), 'Retour du focus');
  const piston = page.locator('#fluidPistonMenu summary');
  await piston.click();
  assert(await page.locator('#fluidPistonHelp').isVisible(), 'Conseils de poussée actifs');
  await page.reload();
  await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 2, null, { timeout: 60000 });
  await more.click();
  await help.click();
  assert(await tips.isChecked(), 'Préférence persistante');
  await tips.uncheck();
  await page.keyboard.press('Escape');
  await piston.click();
  assert(
    !(await page.locator('#fluidPistonHelp').isVisible()) && (await page.locator('#fluidPiston').isVisible()),
    'Conseil masqué et réglage accessible',
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  assert(await fluid.isVisible(), 'Commandes accessibles sur ordinateur');
  await page.goto('http://127.0.0.1:9411/?experience=float&cpu');
  await page.locator('#guidedCoach').waitFor();
  assert(await page.locator('#guidedExit').isVisible(), 'Parcours guidé volontaire conservé');
  if (failures.length) throw Error(JSON.stringify(failures));
  await writeFile(
    process.argv[3],
    JSON.stringify(
      {
        heightRunning,
        expanded,
        verified: ['pause', 'plus', 'aide', 'focus', 'persistance', 'piston', 'bureau', 'coach'],
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser.close();
}
