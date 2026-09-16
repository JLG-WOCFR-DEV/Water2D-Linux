import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const base = process.env.WATER2D_URL ?? 'http://127.0.0.1:4186';
const url = `${base}/?mode=3d&renderer=heightfield`;

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--enable-unsafe-webgpu'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(90_000);

try {
  await page.addInitScript(() => {
    try {
      localStorage.removeItem('water2d.settings3d.scene');
      localStorage.removeItem('water2d.settings3d.cam');
    } catch { /* ignore */ }
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const boot = await page.waitForFunction(() => {
    const phase = window.__bootState?.phase;
    const h = window.__gpuHealth?.();
    if (phase === 'error' || h?.fatalGpuError) {
      return { ok: false, phase, error: window.__bootState?.error || h?.fatalGpuError };
    }
    if (h && h.completedFrameCount > 0 && h.rendererKind === 'heightfield') {
      return { ok: true, frames: h.completedFrameCount };
    }
    return false;
  }, null, { timeout: 90_000 });
  const first = await boot.jsonValue();
  if (!first.ok) throw new Error('boot: ' + JSON.stringify(first));

  const pause = page.locator('#o_pause');
  if ((await pause.innerText()) === 'Pause') await pause.click();
  await page.waitForFunction(() => window.__gpuHealth?.()?.paused === true);

  const before = await page.evaluate(() => window.__pickAudit?.());
  const framesBefore = (await page.evaluate(() => window.__gpuHealth?.()?.completedFrameCount)) ?? 0;
  const pair = await page.evaluate(() => window.__placePickPair?.());
  if (!pair?.frontId || !pair.backId) throw new Error('pair missing: ' + JSON.stringify(pair));
  const alreadyDrawn = ((await page.evaluate(() => window.__gpuHealth?.()?.completedFrameCount)) ?? 0) > framesBefore;
  if (!alreadyDrawn) {
    await page.waitForFunction(n => (window.__gpuHealth?.()?.completedFrameCount ?? 0) > n, framesBefore, { timeout: 15_000 });
  }

  const screen = await page.evaluate(id => window.__objectScreen?.(id) ?? null, pair.frontId);
  if (!screen) throw new Error('front not on screen: ' + JSON.stringify(pair));

  await page.locator('#tools [data-tool="select"]').click();
  const backScreen = await page.evaluate(id => window.__objectScreen?.(id) ?? null, pair.backId);
  if (!backScreen) throw new Error('back not on screen: ' + JSON.stringify(pair));
  await page.mouse.click(backScreen.x, backScreen.y);
  const afterClick = await page.evaluate(() => window.__pickAudit?.());
  if (afterClick?.selectedId !== pair.frontId) {
    throw new Error('expected front through back pixel, got ' + JSON.stringify({ pair, afterClick, screen, backScreen }));
  }

  await page.waitForTimeout(800);
  const afterWait = await page.evaluate(() => window.__pickAudit?.());
  if (afterWait?.simulationElapsedTime !== before?.simulationElapsedTime) {
    throw new Error('sim time moved: ' + before?.simulationElapsedTime + ' → ' + afterWait?.simulationElapsedTime);
  }
  if (afterWait?.physicsTicks !== before?.physicsTicks) {
    throw new Error('ticks moved: ' + before?.physicsTicks + ' → ' + afterWait?.physicsTicks);
  }
  if (afterWait?.heightfieldElapsed !== before?.heightfieldElapsed) {
    throw new Error('heightfield time moved: ' + before?.heightfieldElapsed + ' → ' + afterWait?.heightfieldElapsed);
  }

  await page.screenshot({ path: join(out, 'c7-front.png'), type: 'png' });

  const backKey = `body:${pair.backIndex}`;
  await page.locator('#insp_pick').selectOption(backKey);
  const afterList = await page.evaluate(() => window.__pickAudit?.());
  if (afterList?.selectedId !== pair.backId) {
    throw new Error('inspector did not select back: ' + JSON.stringify({ pair, afterList }));
  }
  await page.screenshot({ path: join(out, 'c7-insp.png'), type: 'png' });

  const summary = {
    ok: true,
    pair,
    screen,
    backScreen,
    before,
    afterClick,
    afterWait,
    afterList,
    note: 'Clic sur le pixel de la balle arrière = balle avant ; liste = balle arrière ; horloge figée en pause.',
  };
  writeFileSync(join(out, 'c7-ui.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify({
    ok: true,
    selectedAfterClick: afterClick?.selectedId,
    selectedAfterList: afterList?.selectedId,
    simTime: afterWait?.simulationElapsedTime,
    ticks: afterWait?.physicsTicks,
  }));
} catch (error) {
  await page.screenshot({ path: join(out, 'c7-ui-fail.png'), type: 'png' }).catch(() => {});
  writeFileSync(join(out, 'c7-ui.json'), JSON.stringify({ ok: false, error: String(error) }, null, 2) + '\n');
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
