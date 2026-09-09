#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const captures = join(here, 'captures');
const examples = join(here, '../../contracts/examples/c6');
mkdirSync(captures, { recursive: true });

const base = (process.argv[2] || 'http://127.0.0.1:5198').replace(/\/$/, '');
const executablePath = process.argv[3]
  || '/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

const report = {
  ticket: 'G9',
  ok: false,
  startedAt: new Date().toISOString(),
  base,
  chromium: executablePath,
  checks: [],
  errors: [],
};

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail: detail ?? null });
  if (!ok) report.errors.push(`${name}: ${detail || 'échec'}`);
}

async function waitReady(page, timeout = 60_000) {
  await page.waitForFunction(() => {
    const h = window.__gpuHealth?.();
    return h?.fatalGpuError || h?.rendererError || h?.simulationError || (h?.ready && h.completedFrameCount >= 4);
  }, null, { timeout });
  const health = await page.evaluate(() => window.__gpuHealth?.());
  if (health?.fatalGpuError || health?.rendererError || health?.simulationError) {
    throw new Error(`GPU: ${health.fatalGpuError || health.rendererError || health.simulationError}`);
  }
  return health;
}

async function editState(page) {
  return page.evaluate(() => {
    const doc = window.__sceneDocument?.();
    const hist = window.__editHistory?.();
    const undoBtn = document.getElementById('o_undo');
    const redoBtn = document.getElementById('o_redo');
    const dupBtn = document.getElementById('insp_dup');
    const objects = (doc?.objects ?? []).map(o => ({ id: o.id, kind: o.kind, position: o.position }));
    return {
      undo: hist?.undo ?? 0,
      redo: hist?.redo ?? 0,
      selectedId: hist?.selectedId ?? null,
      undoDisabled: undoBtn?.disabled ?? null,
      redoDisabled: redoBtn?.disabled ?? null,
      dupDisabled: dupBtn?.disabled ?? null,
      objects,
      ids: objects.map(o => o.id),
    };
  });
}

async function pauseSim(page) {
  const paused = await page.evaluate(() => window.__gpuHealth?.()?.paused === true);
  if (!paused) await page.locator('#o_pause').click();
}

let browser;
try {
  browser = await chromium.launch({
    executablePath,
    headless: false,
    args: ['--enable-unsafe-webgpu', '--no-sandbox'],
  });
  report.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));

  await page.goto(`${base}/?mode=pbf`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  const health3d = await waitReady(page);
  check('3d-ready', true, `${health3d.rendererKind} · n=${health3d.particleCount}`);
  await pauseSim(page);
  const chrome = await editState(page);
  check('undo-ui', chrome.undoDisabled === true && chrome.redoDisabled === true, chrome);
  check('history-empty', chrome.undo === 0 && chrome.redo === 0, chrome);

  await page.locator('button.tool[data-tool="select"]').click();
  await page.mouse.move(720, 400);
  await page.locator('#c').focus();
  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  const placed = await editState(page);
  const placedDuck = placed.objects.filter(o => o.kind === 'duck' || o.kind === 'ball').at(-1);
  check('place-records', placed.undo >= 1 && !!placedDuck?.id, { undo: placed.undo, id: placedDuck?.id, selected: placed.selectedId });
  check('undo-enabled', placed.undoDisabled === false, placed.undoDisabled);

  const startPos = placedDuck?.position?.slice() ?? null;
  const screen = await page.evaluate(id => window.__objectScreen?.(id), placedDuck.id);
  check('screen-pose', !!screen && Number.isFinite(screen.x) && Number.isFinite(screen.y), screen);
  if (screen) {
    await page.mouse.move(screen.x, screen.y);
    await page.mouse.down();
    await page.mouse.move(screen.x - 110, screen.y + 16, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  const dragged = await editState(page);
  const draggedDuck = dragged.objects.find(o => o.id === placedDuck.id);
  const moved = JSON.stringify(draggedDuck?.position) !== JSON.stringify(startPos);
  check('drag-one-entry', dragged.undo === placed.undo + (moved ? 1 : 0) || dragged.undo === placed.undo + 1, {
    before: placed.undo, after: dragged.undo, startPos, next: draggedDuck?.position,
  });
  check('drag-moved', moved, { startPos, next: draggedDuck?.position });
  if (!moved) throw new Error('drag 3D n’a pas déplacé l’objet');

  const undoCountAfterDrag = dragged.undo;
  await page.locator('#c').focus();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const undoneDrag = await editState(page);
  const undoneDuck = undoneDrag.objects.find(o => o.id === placedDuck.id);
  check('undo-drag', JSON.stringify(undoneDuck?.position) === JSON.stringify(startPos), {
    startPos, restored: undoneDuck?.position, undo: undoneDrag.undo,
  });
  await page.locator('#o_redo').click();
  await page.waitForTimeout(150);
  const redoneDrag = await editState(page);
  const redoneDuck = redoneDrag.objects.find(o => o.id === placedDuck.id);
  check('redo-drag', JSON.stringify(redoneDuck?.position) === JSON.stringify(draggedDuck?.position), {
    moved: draggedDuck?.position, redone: redoneDuck?.position,
  });

  await page.locator('#c').focus();
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(150);
  const duped = await editState(page);
  const uniqueIds = new Set(duped.ids);
  check('duplicate-new-id', duped.ids.length === dragged.ids.length + 1 && uniqueIds.size === duped.ids.length, {
    ids: duped.ids, selected: duped.selectedId,
  });
  check('duplicate-selects-copy', duped.selectedId && duped.selectedId !== placedDuck.id, {
    source: placedDuck.id, selected: duped.selectedId,
  });

  const beforeDelete = duped.ids.length;
  const selectedDup = duped.selectedId;
  await page.keyboard.press('Delete');
  await page.waitForTimeout(120);
  const deleted = await editState(page);
  check('delete-records', deleted.ids.length === beforeDelete - 1 && !deleted.ids.includes(selectedDup), {
    ids: deleted.ids, removed: selectedDup,
  });
  await page.locator('#o_undo').click();
  await page.waitForTimeout(150);
  const undoDelete = await editState(page);
  check('undo-delete', undoDelete.ids.includes(selectedDup) && undoDelete.selectedId === selectedDup, {
    ids: undoDelete.ids, selected: undoDelete.selectedId,
  });

  const beforeImport = await editState(page);
  await page.locator('#sceneFile').setInputFiles(join(examples, 'valid-3d-duck.json'));
  await page.waitForTimeout(180);
  const imported = await editState(page);
  check('import-records', imported.undo === beforeImport.undo + 1 && imported.ids.includes('body-1'), {
    undo: imported.undo, ids: imported.ids,
  });
  await page.locator('#c').focus();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(180);
  const undoImport = await editState(page);
  check('undo-import', JSON.stringify(undoImport.ids) === JSON.stringify(beforeImport.ids), {
    before: beforeImport.ids, after: undoImport.ids,
  });

  const pauseUndo = undoImport.undo;
  await page.locator('#o_pause').click();
  await page.waitForTimeout(200);
  await page.locator('#o_pause').click();
  const afterPause = await editState(page);
  check('pause-no-history', afterPause.undo === pauseUndo, { before: pauseUndo, after: afterPause.undo });

  await page.screenshot({ path: join(captures, 'g9-3d-undo.png') });

  await page.goto(`${base}/?mode=2d`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.removeItem('water2d.settings.scene'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const health2d = await waitReady(page);
  check('2d-ready', true, `${health2d.rendererKind} · n=${health2d.particleCount}`);
  await pauseSim(page);
  await page.locator('button.tool[data-tool="select"]').click();
  await page.mouse.move(720, 400);
  await page.locator('#c').focus();
  await page.keyboard.press('d');
  await page.waitForTimeout(200);
  const p2 = await editState(page);
  const duck2 = p2.objects.filter(o => o.kind === 'duck' || o.kind === 'ball').at(-1);
  check('2d-place', p2.undo >= 1 && !!duck2?.id, { undo: p2.undo, id: duck2?.id });
  const pos2 = duck2?.position?.slice() ?? null;
  const screen2 = await page.evaluate(id => window.__objectScreen?.(id), duck2.id);
  const undoBeforeAbort = p2.undo;
  if (screen2) {
    await page.mouse.move(screen2.x, screen2.y);
    await page.mouse.down();
    await page.mouse.move(screen2.x + 70, screen2.y, { steps: 6 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
    await page.mouse.up();
    await page.waitForTimeout(80);
  }
  const aborted = await editState(page);
  const abortedDuck = aborted.objects.find(o => o.id === duck2.id);
  check('abort-no-ghost', aborted.undo === undoBeforeAbort, { before: undoBeforeAbort, after: aborted.undo });
  check('abort-restores-pose', JSON.stringify(abortedDuck?.position) === JSON.stringify(pos2), {
    start: pos2, after: abortedDuck?.position,
  });

  if (screen2) {
    await page.locator('#c').focus();
    await page.mouse.move(screen2.x, screen2.y);
    await page.mouse.down();
    await page.mouse.move(screen2.x + 80, screen2.y + 8, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(120);
  }
  const moved2 = await editState(page);
  const movedDuck2 = moved2.objects.find(o => o.id === duck2.id);
  check('2d-drag', JSON.stringify(movedDuck2?.position) !== JSON.stringify(pos2), { start: pos2, next: movedDuck2?.position });
  await page.locator('#o_undo').click();
  await page.waitForTimeout(120);
  const undo2 = await editState(page);
  const undoDuck2 = undo2.objects.find(o => o.id === duck2.id);
  check('2d-undo-drag', JSON.stringify(undoDuck2?.position) === JSON.stringify(pos2), {
    start: pos2, restored: undoDuck2?.position,
  });

  await page.screenshot({ path: join(captures, 'g9-2d-abort.png') });

  const requiredFailed = report.checks.filter(c => !c.ok);
  if (requiredFailed.length) throw new Error(requiredFailed.map(c => `${c.name}: ${JSON.stringify(c.detail)}`).join(' | '));
  report.ok = true;
} catch (error) {
  report.errors.push(error instanceof Error ? error.message : String(error));
  report.ok = false;
  process.exitCode = 1;
} finally {
  await browser?.close();
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(here, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
