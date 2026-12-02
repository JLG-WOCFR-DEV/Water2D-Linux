/** Physical regression for the Splash action, independent of SSFR pixel coverage. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4484';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.argv[3],
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-angle=vulkan'],
});

async function positions(page) {
  return page.evaluate(async () => {
    const snap = await window.__ink3D.snapshot();
    return Array.from(snap.positions.subarray(0, 4 * snap.liveCount));
  });
}

function advanceFrames(page, frames) {
  return page.evaluate(async count => {
    for (let frame = 0; frame < count; frame++) await window.__ink3D.advance(1);
  }, frames);
}

function heights(pos, ball) {
  const values = [];
  for (let i = 0; i < pos.length; i += 4) {
    values.push(ball ? Math.hypot(pos[i], pos[i + 1] - 150, pos[i + 2]) : pos[i + 1]);
  }
  return values;
}

// Flood fill the 3D support graph. A sheet can leave the main mass as one large
// piece, so record isolated particles separately from the attached crest share.
function measure(pos, altitude, threshold) {
  const cells = new Map();
  const h = 28;
  const bins = altitude.map((_, i) => pos.slice(4 * i, 4 * i + 3).map(v => Math.floor(v / h)));
  for (const [i, cell] of bins.entries()) {
    const key = cell.join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  }
  const visited = new Uint8Array(altitude.length);
  let largest = 0, attached = 0, isolated = 0;
  for (let seed = 0; seed < altitude.length; seed++) {
    if (visited[seed]) continue;
    const stack = [seed];
    visited[seed] = 1;
    let size = 0, crest = 0;
    while (stack.length) {
      const i = stack.pop(), [x, y, z] = bins[i];
      size++;
      if (altitude[i] > threshold) crest++;
      for (let u = x - 1; u <= x + 1; u++) {
        for (let v = y - 1; v <= y + 1; v++) {
          for (let w = z - 1; w <= z + 1; w++) {
            for (const j of cells.get([u,v,w].join()) ?? []) {
              if (visited[j]) continue;
              const a = i * 4, b = j * 4;
              if (Math.hypot(pos[a]-pos[b], pos[a+1]-pos[b+1], pos[a+2]-pos[b+2]) >= h) continue;
              visited[j] = 1;
              stack.push(j);
            }
          }
        }
      }
    }
    if (size === 1) isolated++;
    if (size > largest) { largest = size; attached = crest; }
  }
  return { attached, crest: altitude.filter(v => v > threshold).length, isolated };
}

try {
  // The exact count of high particles at 583 and 600 ms in one bath is chaotic:
  // with one tuning it ranges from 4 to 25 at 583 ms and 0 to 4 at 600 ms across
  // settle times. Compare means over eight baths with Particles4All instead.
  // Its three paired baths (60, 90, 120 ticks) have 16, 12, 23 high particles
  // at 583 ms and 2, 0, 2 at 600 ms, so means of 17 and 1.33.
  // The bounds allow ±40% at 583 ms and up to 3 at 600 ms. The thin sheet of
  // the previous tuning (mean 8.75 at 583 ms) fails the lower bound, and the
  // variant without released XSPH mixing (mean 3.9 at 600 ms) fails the upper
  // one. Use the same frame-by-frame telemetry cadence as the films.
  const REFERENCE_583 = 17, REFERENCE_600 = 4 / 3;
  const late = { lower583: 0.6 * REFERENCE_583, upper583: 1.4 * REFERENCE_583, lower600: 0.25, upper600: 3 };
  const cases = [
    { ball: true, settleTicks: 60 },
    { settleTicks: 60, sheetFloor: 80.8, dropFloor: 107.2 },
    { settleTicks: 75 },
    { settleTicks: 90, sheetFloor: 83.3, dropFloor: 108.9 },
    { settleTicks: 105 },
    { settleTicks: 120, sheetFloor: 80.2, dropFloor: 105.3 },
    { settleTicks: 135 },
    { settleTicks: 150 },
    { settleTicks: 180 },
  ];
  const lateCounts = [];
  for (const { ball, settleTicks, sheetFloor, dropFloor } of cases) {
    const scene = ball ? 'waterball' : 'aquarium';
    const count = ball ? 1200 : 6000;
    const page = await browser.newPage({ viewport: { width: 600, height: 440 } });
    await page.addInitScript(() => {
      let seed = 1234567;
      Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    });
    const url = new URL(base);
    url.search = new URLSearchParams({ mode: '3d', renderer: 'ssfr', selftest: String(settleTicks), pcount: String(count),
      ...(ball ? { scene, gravity: 'sphere', container: 'invisible' } : { cameraangle: 'medium' }) });
    await page.goto(url.href);
    await page.waitForFunction(() => window.__done, null, { timeout: 90000 });
    assert(await page.evaluate(() => window.__result.ok && !window.__gpuAdapter.info.isFallbackAdapter));
    assert((await page.evaluate(() => window.__ink3D.enable())).ok);
    const initial = heights(await positions(page), ball).sort((a, b) => a - b);
    assert.equal(initial.length, count);
    const threshold = initial[Math.floor(count * 0.99)] + 16;
    // The compact toolbar can fold water actions behind "Plus" at this size;
    // the smoke checks the splash's physics, not the button's placement.
    await page.evaluate(() => document.getElementById('fluidSplash').click());
    await advanceFrames(page, 12);
    const pos = await positions(page), altitude = heights(pos, ball);
    assert.equal(altitude.length, count);
    assert(altitude.every(Number.isFinite));
    const result = measure(pos, altitude, threshold);
    console.log(scene, result);
    assert(result.crest >= 80, 'The splash must lift a substantial crest');
    assert(result.attached / result.crest > (ball ? 0.8 : 0.4), 'Premature sheet breakup at 200 ms');
    if (!ball) {
      // A crest that has already detached can still look continuous in SSFR.
      const tipIndex = Math.floor(count * 0.995);
      const waterline = initial[Math.floor(count * 0.99)];
      let peakSheet = 0, peakDrop = 0;
      // Sample the apex at 60 Hz. A lone high particle can mask loss of the sheet.
      for (let tick = 13; tick <= 18; tick++) {
        await page.evaluate(() => window.__ink3D.advance(1));
        const y = heights(await positions(page), false).sort((a, b) => a - b);
        assert.equal(y.length, count);
        assert(y.every(Number.isFinite));
        peakSheet = Math.max(peakSheet, y[tipIndex] - waterline);
        peakDrop = Math.max(peakDrop, y[count - 1] - waterline);
      }
      console.log('aquarium peak sheet and droplet above rest', peakSheet, peakDrop);
      // Historical floors exist for the three paired baths only.
      if (sheetFloor !== undefined) assert(peakSheet >= sheetFloor && peakDrop >= dropFloor, 'Loss of jet height during launch');
      await advanceFrames(page, 6);
      const later = await positions(page);
      assert.equal(later.length, 4 * count);
      const elevation = heights(later, false);
      assert(elevation.every(Number.isFinite));
      const sheet = measure(later, elevation, threshold);
      console.log('aquarium at 400 ms', sheet);
      assert(sheet.crest >= 65, 'The lifted aquarium crest collapsed');
      assert(sheet.attached / sheet.crest > 0.75, 'Aquarium sheet detached before 400 ms');
      // Track the 30th highest of 6,000 particles so a single droplet cannot
      // pass the launch check or keep a settled crest classified as airborne.
      const rest = initial[tipIndex];
      const lift = altitude.toSorted((a, b) => a - b)[tipIndex] - rest;
      assert(lift > 50, 'The splash must still launch a jet at 200 ms');
      await advanceFrames(page, 11);
      const at583 = heights(await positions(page), false);
      assert(at583.every(Number.isFinite));
      const count583 = at583.filter(y => y > threshold).length;
      await advanceFrames(page, 1);
      const falling = heights(await positions(page), false);
      assert.equal(falling.length, count);
      assert(falling.every(Number.isFinite));
      const lateCount = falling.filter(y => y > threshold).length;
      const remaining = falling.sort((a, b) => a - b)[tipIndex] - rest;
      console.log('aquarium tip above rest at 200 and 600 ms', lift, remaining);
      assert(remaining < 32 && remaining < lift * 0.45, 'Jet is still suspended at 600 ms');
      console.log('aquarium particles above return level at 583 and 600 ms', settleTicks, count583, lateCount);
      lateCounts.push([count583, lateCount]);
      for (let tick = 37; tick <= 48; tick++) {
        await page.evaluate(() => window.__ink3D.advance(1));
        const tail = heights(await positions(page), false);
        assert.equal(tail.length, count);
        assert(tail.every(y => Number.isFinite(y) && y <= threshold), `Trailing tip above return level at tick ${tick}`);
      }
    }
    await page.close();
  }
  const mean = k => lateCounts.reduce((sum, c) => sum + c[k], 0) / lateCounts.length;
  const mean583 = mean(0), mean600 = mean(1);
  console.log('aquarium mean high particles at 583 and 600 ms', mean583, mean600, 'reference', REFERENCE_583, REFERENCE_600);
  assert(mean583 >= late.lower583, 'Sheet drains too early before 600 ms');
  assert(mean583 <= late.upper583 && mean600 <= late.upper600, 'Trailing tip at 600 ms');
  assert(mean600 >= late.lower600, 'No trailing drop left at 600 ms in any bath');
} finally {
  await browser.close();
}
