#!/usr/bin/env node
// What the workshop's interface must keep doing (GPU, headless, two and a half minutes): the keyboard, the menus on small screens,
// a cancelled drag, the sound and the visitor's composition after a restart, and the screens shown when the engine cannot
// start.
//   node scripts/workshop-ui-check.mjs --base=http://127.0.0.1:4394 [--only=composition]
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:4186';
const lock = defaultLockPath();
if (!acquire(lock, 'workshop-ui-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless('--autoplay-policy=no-user-gesture-required');
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });
/** Cases are independent, each in a browser context of its own: three at a time, the longest first. One that throws is a
 * failed case; the next ones still run. */
const cases = [];
const scenario = (name, run) => name.includes(only) && cases.push({ name, run });
const LANES = 3;
const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice(7) ?? '';
async function play({ name, run }) {
  const from = performance.now();
  let limit;
  try {
    // A page that never answers must not hold the others and the GPU: the case fails, by name.
    await Promise.race([
      run(),
      new Promise((_, reject) => {
        limit = setTimeout(() => reject(new Error('no answer in four minutes')), 240_000);
      }),
    ]);
  } catch (error) {
    expect(name, false, String(error).slice(0, 300));
  }
  clearTimeout(limit);
  console.log(`    ${name}: ${((performance.now() - from) / 1000).toFixed(0)} s`);
}
async function open(route, { width = 1280, height = 800, touch = false, ready = true, before = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await context.addInitScript(() => {
    localStorage.setItem('water2d.tour', 'done');
    localStorage.setItem('water2d.gestureHintSeen', '1');
  });
  const page = await context.newPage();
  if (before) await before(page);
  else page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  await page.goto(`${base}/${route}`);
  if (ready)
    await page.waitForFunction(
      () =>
        document.querySelector('.time-bar button:not(:disabled)') && !document.querySelector('.loading-view'),
      null,
      { timeout: 60000 },
    );
  return { page, close: () => context.close() };
}
const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName,
      id: el?.id,
      body: el?.dataset?.body,
      text: el?.textContent?.trim().slice(0, 30),
    };
  });

try {
  scenario('a chosen gesture acts while pressed', async () => {
    const { page, close } = await open('#/play/calme', { width: 390, height: 844, touch: true });
    await page.tap('.liquid-brush-menu summary');
    await page.tap('.liquid-brush-choices button:nth-child(3)');
    await page.tap('.liquid-brush-menu .liquid-menu-close');
    const held = () => page.evaluate(() => globalThis.__water2dDev.runtime.sim.brushClock.held);
    const send = (type) =>
      page.evaluate((type) => {
        const { runtime } = globalThis.__water2dDev,
          canvas = document.querySelector('canvas.liquid-workshop-canvas'),
          rect = canvas.getBoundingClientRect(),
          [x, y] = runtime.screenPoint([0, 0.18, 0]);
        canvas.dispatchEvent(
          new PointerEvent(type, {
            clientX: rect.left + x,
            clientY: rect.top + y,
            pointerId: 1,
            pointerType: 'mouse',
            bubbles: true,
          }),
        );
      }, type);
    await send('pointerdown');
    await page.waitForTimeout(300);
    const ring = await page.getAttribute('.liquid-brush-ring polygon', 'points'),
      during = await held();
    await send('pointercancel');
    expect('a chosen gesture acts while pressed', during && ring && !(await held()), { during, ring });
    await close();
  });
  scenario('keyboard on a phone', async () => {
    const { page, close } = await open('#/play/canard', { width: 390, height: 844, touch: true });
    await page.waitForSelector('[data-body]');
    const id = await page.evaluate(() => {
      const button = document.querySelector('[data-body]');
      button.focus();
      return button.dataset.body;
    });
    await page.waitForTimeout(300);
    expect('the focus alone opens no sheet', (await focused(page)).body === id, await focused(page));
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    expect('Tab goes past the object', (await focused(page)).body !== id, await focused(page));
    await page.evaluate(() => document.querySelector('[data-body]').focus());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const inSheet = await focused(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const after = await focused(page);
    expect('Enter opens the sheet, Escape gives the focus back', inSheet.body !== id && after.body === id, {
      inSheet,
      after,
    });
    await close();
  });
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [360, 640],
    [1280, 800],
  ])
    scenario(`menus at ${width} × ${height}`, async () => {
      const { page, close } = await open('#/atelier', { width, height, touch: width < 1000 });
      const bad = await page.evaluate(async () => {
        const out = [];
        for (const menu of document.querySelectorAll('.liquid-workshop-dock details.liquid-menu')) {
          const summary = menu.querySelector('summary');
          if (!summary.getClientRects().length) continue;
          summary.click();
          await new Promise((done) => setTimeout(done, 250));
          const panel = [...menu.children].find(
            (child) => child !== summary && child.getClientRects().length,
          );
          if (!panel) {
            out.push({ menu: menu.className, closed: true });
            continue;
          }
          const box = panel.getBoundingClientRect();
          const controls = [...panel.querySelectorAll('button, input, select, a')].filter(
            (el) => el.getClientRects().length,
          );
          const last = controls.at(-1);
          last?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          await new Promise((done) => setTimeout(done, 60));
          const r = last?.getBoundingClientRect();
          const hit =
            r && document.elementFromPoint(r.x + r.width / 2, Math.min(r.y + r.height / 2, innerHeight - 1));
          if (
            box.left < -1 ||
            box.top < -1 ||
            box.right > innerWidth + 1 ||
            box.bottom > innerHeight + 1 ||
            (last &&
              !(
                hit === last ||
                last.contains(hit) ||
                hit?.contains(last) ||
                hit?.closest('label')?.contains(last)
              ))
          )
            out.push({
              menu: menu.className,
              box: [box.left, box.top, box.right, box.bottom].map(Math.round),
              last: last?.textContent?.slice(0, 30) || last?.type,
              hit: hit?.className,
            });
          summary.click();
          await new Promise((done) => setTimeout(done, 60));
        }
        return out;
      });
      expect(`every menu fits at ${width} × ${height}, down to its last control`, bad.length === 0, bad);
      await close();
    });
  scenario('keyboard in the menus', async () => {
    const { page, close } = await open('#/atelier');
    await page.evaluate(() => document.querySelector('.liquid-view-menu > summary').click());
    await page.waitForTimeout(200);
    const slider = await page.evaluate(() => {
      const input = document.querySelector('.liquid-view-menu input');
      input?.focus();
      return input?.type;
    });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const closed = await page.evaluate(() => ({
      open: document.querySelector('.liquid-view-menu').open,
      onSummary: document.activeElement === document.querySelector('.liquid-view-menu > summary'),
    }));
    expect(
      'Escape closes the menu from one of its fields',
      slider && !closed.open && closed.onSummary,
      closed,
    );
    const moved = await page.evaluate(async () => {
      document.querySelector('.liquid-add-menu > summary').click();
      await new Promise((done) => setTimeout(done, 100));
      const items = [...document.querySelectorAll('.liquid-add-menu [role=menuitem]')];
      items[0].focus();
      const press = (key) =>
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      press('ArrowDown');
      const second = document.activeElement === items[1];
      press('End');
      const last = document.activeElement === items.at(-1);
      press('ArrowDown');
      return { second, last, around: document.activeElement === items[0] };
    });
    expect('the arrows, End and the way round in a menu', moved.second && moved.last && moved.around, moved);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-body]'), null, { timeout: 8000 });
    expect(
      'adding an object gives the focus back to the menu',
      await page.evaluate(
        () => document.activeElement === document.querySelector('.liquid-add-menu > summary'),
      ),
      await focused(page),
    );
    await close();
  });
  scenario('cancelled drag', async () => {
    const { page, close } = await open('#/atelier');
    const drag = async (end) => {
      await page.evaluate(() => (document.querySelector('.liquid-add-menu').open = true));
      const chip = await page.locator('.liquid-add-menu [role=menuitem]').first().boundingBox();
      const from = [chip.x + chip.width / 2, chip.y + chip.height / 2];
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(640, 330, { steps: 6 });
      if (end === 'cancel')
        await page.evaluate(() => dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
      if (end === 'back') {
        const bar = await page.locator('.liquid-add-menu > summary').boundingBox(); // the open menu closes with the drag
        await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2, { steps: 6 });
      }
      await page.mouse.up();
      // Half a simulated second: a busy card slows the water, and the object with it.
      await page.evaluate(async () => {
        const seconds = () => globalThis.__water2dDev.runtime.status().simSeconds,
          end = seconds() + 0.5;
        while (seconds() < end) await new Promise(requestAnimationFrame);
      });
      return page.locator('[data-body]').count();
    };
    const cancelled = await drag('cancel'),
      back = await drag('back'),
      dropped = await drag('drop');
    expect('a cancelled drag or one brought back drops nothing', !cancelled && !back && dropped === 1, {
      cancelled,
      back,
      dropped,
    });
    await close();
  });
  scenario('sound after a restart', async () => {
    const { page, close } = await open('#/play/ecume-bulles');
    const listeners = () => page.evaluate(() => globalThis.__water2dDev.runtime.eventListeners?.size ?? null);
    const silent = await listeners();
    const button = page.getByRole('button', { name: 'Son', exact: true }).first();
    if (!(await button.count()))
      return expect('sound after a restart', false, 'no sound button on this scene');
    await button.click();
    await page.waitForTimeout(300);
    const on = await listeners();
    await page.evaluate(() => (globalThis.previous = globalThis.__water2dDev.runtime));
    await page.getByRole('button', { name: 'Recommencer' }).first().click();
    await page.waitForFunction(
      () =>
        globalThis.__water2dDev.runtime !== globalThis.previous &&
        globalThis.__water2dDev.runtime?.status?.().phase === 'ready',
      null,
      { timeout: 60000 },
    );
    await page.waitForTimeout(300);
    const after = await listeners();
    expect('the sound follows a restart', on === silent + 1 && after === on, { silent, on, after });
    await close();
  });
  // U4: three objects, a lamp and a jet, put back where they are by « Recommencer » and by another quality.
  scenario('the composition is kept', async () => {
    const { page, close } = await open('#/atelier');
    const state = () =>
      page.evaluate(() => {
        const { runtime, renderer } = globalThis.__water2dDev,
          status = runtime.status();
        return {
          seconds: status.simSeconds,
          tier: runtime.stats().tier,
          bodies: runtime
            .bodyPlacements()
            .map(({ kind, sizeMetres, centerMetres }) => ({ kind, sizeMetres, at: centerMetres })),
          jets: (status.jets ?? []).filter((jet) => jet.active).map((jet) => jet.positionMetres),
          lamp: Boolean(renderer.lamp),
          view: [runtime.camera.yaw, runtime.camera.pitch, runtime.camera.distance],
        };
      });
    /** A new solver, ready, `seconds` after its start. */
    const renewed = async (act, seconds) => {
      await page.evaluate(() => (globalThis.previous = globalThis.__water2dDev.runtime));
      await act();
      await page.waitForFunction(
        (seconds) => {
          const { runtime } = globalThis.__water2dDev;
          return (
            runtime &&
            runtime !== globalThis.previous &&
            runtime.status().phase === 'ready' &&
            runtime.status().simSeconds >= seconds
          );
        },
        seconds,
        { timeout: 60000 },
      );
      return state();
    };
    const run = (seconds) =>
      page.waitForFunction((end) => globalThis.__water2dDev.runtime.status().simSeconds >= end, seconds, {
        timeout: 60000,
      });
    const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
    const chips = await page.locator('.liquid-add-menu [role=menuitem]').count();
    for (const index of [0, 1, 2])
      await page.evaluate(
        (i) => document.querySelectorAll('.liquid-add-menu [role=menuitem]')[i].click(),
        index,
      );
    await page.evaluate(() =>
      [...document.querySelectorAll('.liquid-add-menu [role=menuitem]')].at(-1).click(),
    );
    await click('.liquid-light-menu > summary');
    await page.waitForSelector('.liquid-lamp input');
    await click('.liquid-lamp input');
    await run(4);
    const made = await state();
    const away = (a, b) =>
      Math.max(...a.map((body, i) => Math.hypot(...body.at.map((v, k) => v - b[i]?.at[k]))));
    const same = (a, b) =>
      a.bodies.length === 3 &&
      b.bodies.length === 3 &&
      a.bodies.every(
        (body, i) =>
          body.kind === b.bodies[i].kind && Math.abs(body.sizeMetres - b.bodies[i].sizeMetres) < 1e-6,
      ) &&
      b.jets.length === a.jets.length &&
      a.jets.length === 1 &&
      a.jets.every((at, i) => Math.hypot(...at.map((v, k) => v - b.jets[i][k])) < 1e-3) &&
      a.lamp &&
      b.lamp;
    const restart = () => click('.liquid-restart');
    const again = await renewed(restart, 0.1);
    expect(
      '« Recommencer » puts objects, lamp and jet back',
      same(made, again) && away(made.bodies, again.bodies) < 0.03,
      {
        chips,
        made,
        again,
      },
    );
    const told = await page.evaluate(() => document.querySelector('.ui-toast')?.textContent ?? '');
    expect('it says so and offers the original', /gardés/.test(told) && /origine/.test(told), told);
    // Twice in a row, before the card has told where the objects are.
    await renewed(restart, 0);
    const twice = await renewed(restart, 0.1);
    expect('twice in a row as well', same(made, twice), { made, twice });
    await run(1.5);
    const firstView = (await state()).view;
    await page.mouse.move(1150, 200);
    await page.mouse.down();
    await page.mouse.move(1050, 240, { steps: 5 });
    await page.mouse.up();
    const before = await state();
    await click('.liquid-perf-chip');
    await page.waitForSelector('.liquid-perf-pills [role=radio]:text("Légère")');
    const lighter = await renewed(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.liquid-perf-pills [role=radio]')]
            .find((el) => /^Légère/.test(el.textContent))
            .click(),
        ),
      0.1,
    );
    expect(
      'another quality puts them back too',
      lighter.tier === 'low' && same(before, lighter) && away(before.bodies, lighter.bodies) < 0.03,
      { before, lighter },
    );
    const alike = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-9);
    expect(
      'another quality looks from the same place',
      !alike(before.view, firstView) && alike(lighter.view, before.view),
      { firstView, before: before.view, lighter: lighter.view },
    );
    const original = await renewed(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.ui-toast button')]
            .find((el) => /origine/.test(el.textContent))
            .click(),
        ),
      0.3,
    );
    expect(
      'the original comes back on request',
      !original.bodies.length &&
        !original.jets.length &&
        !original.lamp &&
        alike(original.view.slice(0, 2), firstView), // the distance follows the panels
      original,
    );
    await close();
  });
  // Its own objects and nozzles, changed or taken away, stay so; twice, as the second time starts from the first.
  scenario('the composition of an experience', async () => {
    const restarted = async (page, bodies) => {
      await page.evaluate(() => {
        globalThis.previous = globalThis.__water2dDev.runtime;
        document.querySelector('.liquid-restart').click();
      });
      await page.waitForFunction(
        (bodies) => {
          const { runtime } = globalThis.__water2dDev;
          return (
            runtime &&
            runtime !== globalThis.previous &&
            runtime.status().phase === 'ready' &&
            runtime.status().simSeconds > 0.5 &&
            (bodies === null || runtime.bodyPlacements().length === bodies)
          );
        },
        bodies,
        { timeout: 20000 },
      );
      // Past the second during which a new « Recommencer » would keep the same list.
      await page.waitForTimeout(1200);
      return page.evaluate(() => {
        const { runtime } = globalThis.__water2dDev;
        return {
          bodies: runtime.bodyPlacements().map(({ id, materialId, densityKgPerM3 }) => ({
            id,
            materialId,
            density: Math.round(densityKgPerM3),
          })),
          jets: (runtime.status().jets ?? []).filter((jet) => jet.active).length,
        };
      });
    };
    const wood = await open('#/play/bois-pierre');
    await wood.page.waitForFunction(() => globalThis.__water2dDev.runtime.bodyPlacements().length > 1);
    const own = await wood.page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev,
        own = runtime.bodyPlacements().map(({ id }) => id);
      runtime.setBody(own[0], { densityKgPerM3: 1234 });
      runtime.removeBody(own[1]);
      await new Promise((done) => setTimeout(done, 1500));
      return own;
    });
    for (const time of ['once', 'twice']) {
      const { bodies } = await restarted(wood.page, own.length - 1);
      expect(
        `its own objects stay as changed (${time})`,
        bodies.find(({ id }) => id === own[0])?.density === 1234 && !bodies.some(({ id }) => id === own[1]),
        { own, bodies },
      );
    }
    await wood.close();
    const jet = await open('#/atelier/jet');
    const flowing = (await restarted(jet.page, null)).jets;
    await jet.page.evaluate(() => document.querySelector('.liquid-nozzle-remove').click());
    const taken = (await restarted(jet.page, null)).jets;
    expect('a nozzle of the start is not doubled, nor back once removed', flowing === 1 && taken === 0, {
      flowing,
      taken,
    });
    await jet.close();
  });
  scenario('search in the drawer', async () => {
    const { page, close } = await open('#/play/calme', { width: 390, height: 844, touch: true });
    const listed = () =>
      page.evaluate(() => ({
        rows: [...document.querySelectorAll('dialog[open] .play-drawer-list strong')].map(
          (el) => el.textContent,
        ),
        said: document.querySelector('.play-drawer-count')?.textContent,
        wide:
          document.querySelector('dialog[open]').scrollWidth >
          document.querySelector('dialog[open]').clientWidth,
      }));
    await page.tap('.play-drawer-trigger');
    const all = await listed();
    await page.tap('.play-drawer-groups button:nth-child(3)');
    const group = await listed();
    await page.fill('.play-drawer-field input', 'maree');
    const typed = await listed();
    expect(
      'groups and words shorten the list',
      all.rows.length > 42 && group.rows.length > 2 && group.rows.length < 12 && typed.rows[0] === 'Marées',
      { all: all.rows.length, group, typed },
    );
    expect('the drawer does not overflow', !all.wide && !group.wide && !typed.wide);
    await page.fill('.play-drawer-field input', 'zeppelin');
    const none = await page.textContent('.play-drawer-empty');
    await page.keyboard.press('Escape');
    const emptied = await listed();
    expect(
      'nothing found is said, Escape empties the field',
      /Rien/.test(none) && emptied.rows.length === all.rows.length,
      {
        none,
        rows: emptied.rows.length,
      },
    );
    await page.fill('.play-drawer-field input', 'marée');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const at = await page.evaluate(() => [location.hash, document.querySelector('dialog[open]') === null]);
    expect('Enter opens the first answer', at[0] === '#/play/marees' && at[1], at);
    await close();
  });
  scenario('the water alone', async () => {
    const { page, close } = await open('#/atelier');
    const seen = () =>
      page.evaluate(() => {
        const visible = (selector) =>
          [...document.querySelectorAll(selector)].some((el) =>
            el.checkVisibility({ visibilityProperty: true }),
          );
        const { camera } = globalThis.__water2dDev.runtime,
          button = document.querySelector('.liquid-bare-exit');
        return {
          panels: [
            '.play-experience-banner button',
            '.liquid-workshop-dock button',
            '.liquid-perf-chip',
            '.liquid-menu summary',
          ].filter(visible),
          canvas: visible('canvas.liquid-workshop-canvas'),
          button: button && Number(getComputedStyle(button).opacity),
          focus: document.activeElement === button,
          view: [camera.yaw, camera.pitch, camera.distance].map((value) => value.toFixed(3)),
        };
      });
    const before = await seen();
    await page.keyboard.press('h');
    await page.waitForTimeout(700);
    const hidden = await seen();
    await page.waitForTimeout(3200);
    const still = await seen();
    expect(
      'H leaves the water alone, seen from the same place',
      before.panels.length === 4 &&
        !hidden.panels.length &&
        hidden.canvas &&
        String(hidden.view) === String(before.view),
      { before, hidden },
    );
    expect('the way back shows, then fades', hidden.button === 1 && still.button === 0, { hidden, still });
    await page.keyboard.press('Escape');
    // The page is drawn again just after the key, not during it.
    await page.waitForTimeout(300);
    expect('Escape brings the interface back', (await seen()).panels.length === 4);
    await page.click('.liquid-view-menu > summary');
    await page.click('.liquid-view-bare');
    await page.waitForTimeout(500);
    const byMenu = await seen();
    await page.click('.liquid-bare-exit');
    await page.waitForTimeout(300);
    const back = await seen();
    expect(
      'the View menu hides it too, the focus on the way back',
      byMenu.focus && !byMenu.panels.length && back.panels.length === 4,
      {
        byMenu,
        back,
      },
    );
    await close();
  });
  scenario('one quality setting', async () => {
    const { page, close } = await open('#/atelier');
    // By name: the closed menus hold other groups of the same look.
    const pick = (name) =>
      page.evaluate((name) => {
        const quality = '.liquid-perf-pills[aria-label="Qualité"]';
        if (!document.querySelector(quality)) document.querySelector('.liquid-perf-chip').click();
        return new Promise((done) =>
          setTimeout(() => {
            const pills = [...document.querySelector(quality).children],
              checked = pills.filter((el) => el.ariaChecked === 'true').map((el) => el.textContent);
            globalThis.previous = globalThis.__water2dDev.runtime;
            pills.find((el) => el.textContent.startsWith(name)).click();
            done(checked);
          }, 200),
        );
      }, name);
    const after = () =>
      page.evaluate(() => ({
        same: globalThis.previous === globalThis.__water2dDev.runtime,
        kept: localStorage.getItem('water2d.tier'),
      }));
    const first = await pick('Standard');
    await page.waitForTimeout(800);
    const same = await after();
    const second = await pick('Auto');
    // Another quality makes a new engine: waited for, a loaded machine takes its time.
    await page
      .waitForFunction(
        () => globalThis.__water2dDev.runtime && globalThis.__water2dDev.runtime !== globalThis.previous,
        null,
        { timeout: 30000 },
      )
      .catch(() => {});
    const auto = await after();
    expect(
      'automatic first; the quality it already has is kept without starting again; automatic again',
      String(first) === 'Auto' &&
        same.same &&
        same.kept === 'default' &&
        /^Standard/.test(second) &&
        !auto.same &&
        auto.kept === null,
      { first, same, second, auto },
    );
    await close();
  });
  scenario('the water without a pointer', async () => {
    const { page, close } = await open('#/play/calme');
    await page.focus('canvas.liquid-workshop-canvas');
    const seen = () =>
      page.evaluate(() => {
        const { camera } = globalThis.__water2dDev.runtime;
        return { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance };
      });
    const hold = async (keys, milliseconds) => {
      for (const key of keys) await page.keyboard.down(key);
      await page.waitForTimeout(milliseconds);
      for (const key of keys.toReversed()) await page.keyboard.up(key);
      await page.waitForTimeout(100);
    };
    const first = await seen();
    await hold(['ArrowRight'], 400);
    const right = await seen();
    await hold(['ArrowUp'], 300);
    const up = await seen();
    await hold(['z'], 400);
    const near = await seen();
    await page.waitForTimeout(400);
    const still = await seen();
    await hold(['Shift', 'Z'], 400);
    const back = await seen();
    expect(
      'arrows turn, Z comes closer, Shift-Z goes back, and it stops with the key',
      right.yaw > first.yaw + 0.05 &&
        right.pitch === first.pitch &&
        up.pitch > right.pitch + 0.03 &&
        near.distance < up.distance * 0.95 &&
        back.distance > near.distance * 1.05 &&
        JSON.stringify(still) === JSON.stringify(near),
      { first, right, up, near, still, back },
    );
    // The gesture as the engine receives it, and the water it moves.
    await page.evaluate(() => {
      const { runtime } = globalThis.__water2dDev,
        { sim } = runtime,
        impulse = sim.impulse.bind(sim);
      globalThis.pushes = [];
      sim.impulse = (point, radius, velocity) => {
        globalThis.pushes.push([...point, ...velocity]);
        return impulse(point, radius, velocity);
      };
    });
    await page.keyboard.down('Shift');
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(250);
    const during = await page.evaluate(() => ({
      gesture: document.querySelector('canvas.liquid-workshop-canvas').dataset.gesture,
      finger: document.querySelector('.liquid-key-finger').hasAttribute('data-on'),
    }));
    // Shift let go first: the arrow still held must not leave the finger in the water.
    await page.keyboard.up('Shift');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(200);
    const stirred = await page.evaluate(() => ({
      pushes: globalThis.pushes.length,
      fastest: Math.max(...globalThis.pushes.map((p) => Math.hypot(p[3], p[5]))),
      gesture: document.querySelector('canvas.liquid-workshop-canvas').dataset.gesture,
      finger: document.querySelector('.liquid-key-finger').hasAttribute('data-on'),
    }));
    expect(
      'Shift and an arrow stir, then let go',
      during.gesture === 'stir' &&
        during.finger &&
        stirred.pushes > 2 &&
        stirred.fastest > 0.3 &&
        stirred.gesture === 'idle' &&
        !stirred.finger,
      { during, stirred },
    );
    // From a menu's slider an arrow moves the slider, not the view.
    const before = await seen();
    await page.click('.liquid-view-menu > summary');
    await page.focus('.liquid-view-menu input[type=range]');
    await hold(['ArrowLeft'], 200);
    expect('a slider keeps its arrows', JSON.stringify(await seen()) === JSON.stringify(before));
    await close();
  });
  scenario('one pebble button', async () => {
    const { page, close } = await open('#/play/aquarium-table');
    const buttons = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('button')]
          .filter((el) => el.checkVisibility() && /galet/.test(el.textContent))
          .map((el) => el.textContent.trim()),
      );
    await page.waitForSelector('.liquid-release-hint button');
    const opening = await buttons();
    await page.click('.liquid-release-hint button');
    await page.waitForSelector('.liquid-release', { timeout: 10000 });
    await page.waitForTimeout(500);
    const fallen = await buttons();
    expect(
      'one button lets the pebble go, one takes it back',
      String(opening) === 'Lâcher le galet' && String(fallen) === 'Reprendre le galet',
      { opening, fallen },
    );
    await close();
  });
  scenario('a late card', async () => {
    const { page, close } = await open('?gpuThrottleMs=60#/atelier');
    // Counted in frames, not in milliseconds: another program on the card changes the time, not the number.
    const waiting = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev;
      let frames = runtime.framesInFlight,
        most = 0;
      // A picture is several submissions since the smooth view: the runtime counts pictures.
      Object.defineProperty(runtime, 'framesInFlight', {
        get: () => frames,
        set: (value) => (most = Math.max(most, (frames = value))),
      });
      await new Promise((resolve) => setTimeout(resolve, 6000));
      return most;
    });
    expect('a late card has three frames waiting at most', waiting > 0 && waiting <= 3, { waiting });
    await close();
  });
  scenario('no engine', async () => {
    for (const [name, script] of [
      ['a refused card', () => (GPU.prototype.requestAdapter = async () => null)],
      ['no WebGPU', () => Object.defineProperty(Navigator.prototype, 'gpu', { value: undefined })],
    ]) {
      const { page, close } = await open('#/atelier', {
        ready: false,
        before: (target) => target.addInitScript(script),
      });
      await page.waitForSelector('#loading-gpu-title', { timeout: 20000 });
      await page.waitForTimeout(300);
      const seen = await page.evaluate(() => ({
        title: document.querySelector('#loading-gpu-title').textContent,
        focused: document.activeElement?.id === 'loading-gpu-title',
        reload: [...document.querySelectorAll('.loading-actions button')].map((el) => el.textContent),
        dockInert: document.querySelector('.liquid-workshop-dock')?.inert ?? true,
      }));
      expect(
        `${name}: said, focused, the dock out of reach`,
        seen.focused && seen.dockInert && seen.reload.length === (name === 'no WebGPU' ? 0 : 1),
        seen,
      );
      await close();
    }
    const { page, close } = await open('#/atelier', {
      ready: false,
      before: (target) => target.route(/LiquidWorkshop/, (route) => route.abort()),
    });
    await page.waitForSelector('.ui-water-state[role=alert] button', { timeout: 20000 });
    expect('a workshop that cannot be loaded says so', true);
    await close();
  });
  cases.sort((a, b) => b.name.includes('composition') - a.name.includes('composition'));
  const lane = async () => {
    for (let next = cases.shift(); next; next = cases.shift()) await play(next);
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  expect('no page error', errors.length === 0, errors);
  for (const { name, ok, detail } of results)
    console.log(`${ok ? 'OK ' : 'NOT'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
  if (results.some(({ ok }) => !ok)) process.exitCode = 1;
} finally {
  await browser.close();
  release(lock, 'workshop-ui-check');
}
