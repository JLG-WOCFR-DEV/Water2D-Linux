#!/usr/bin/env node
// What is under the water is seen where the water shows it (docs/refonte-2026-10/journal/refraction-2026-12.md). GPU,
// headless, about a minute, on still water. A bubble and a small ball take turns at the same place: the ball is traced
// through the glass and the surface, the bubble is drawn over the picture, and both must be seen at the same pixels.
// Then a larger ball stands behind the bubble, and in front of it: seen, then hidden.
//   node scripts/refraction-check.mjs --base=http://127.0.0.1:4534 [--out=dir]
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  out = option('out', '');
if (out) mkdirSync(out, { recursive: true });
const WIDTH = 960,
  HEIGHT = 640,
  MOST_PIXELS = 3, // between the bubble and the ball
  MOST_HOLLOW = 20; // pixels of the two balls that show something else (their dark rim)
/** Where the eye stands around the middle of the water (degrees, metres), and the axis across what it looks through. */
const TANK = {
  'through the front pane': [0, 4, 0.75, 2],
  'through a pane, aslant': [38, 6, 0.75, 2],
  'through the side pane, aslant': [55, 3, 0.8, 0],
  'through the surface': [20, 48, 0.75, 1],
  'through the surface, grazing': [-15, 30, 0.8, 1],
  'from the air in the tank': [20, 48, 0.24, 1],
};
const CASES = [{ route: 'calme', views: TANK, level: 0.18, place: [0, 0.11, 0.02], target: [0, 0.12, 0] }];

async function measure({ views, width, height, level, place, target }) {
  const { runtime, renderer } = globalThis.__water2dDev,
    { sim } = runtime,
    { device } = sim;
  for (let i = 0; i < 4; i++) runtime.benchFrame(2);
  await device.queue.onSubmittedWorkDone();
  const DRAWN = 24, // the bubbles' count in the indirect draw
    TAGS = 48; // as many sizes of bubble, one over the other: the largest shows
  const bubble = (at) => {
    const data = new Float32Array(8 * TAGS);
    for (let i = 0; i < TAGS; i++) data.set([...at, 2, 0, 0, 0, 2 + (977 * i + 5) / 1048576], 8 * i);
    device.queue.writeBuffer(renderer.diffuse, 0, data);
    device.queue.writeBuffer(
      renderer.diffuseLiveOther,
      0,
      Uint32Array.from({ length: TAGS }, (_, i) => i),
    );
  };
  const show = (bubbles) => {
    device.queue.writeBuffer(renderer.diffuseDraw, DRAWN, new Uint32Array([bubbles ? TAGS : 0]));
    device.queue.writeBuffer(renderer.diffuseDraw, 4, new Uint32Array([0]));
  };
  const picture = async (name) => {
    renderer.taa = false;
    renderer.restartFrameCount();
    const shot = await runtime.captureImage();
    renderer.taa = true;
    if (!shot.ok) throw new Error(shot.detail);
    const bitmap = await createImageBitmap(shot.value),
      canvas = new OffscreenCanvas(width, height),
      context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    return { name, canvas, data: context.getImageData(0, 0, width, height).data };
  };
  // The middle of what differs between two pictures, around where it differs the most.
  const changed = (one, two, value) => {
    const change = new Float32Array(width * height);
    let most = 0,
      at = 0;
    for (let i = 0; i < change.length; i++) {
      change[i] = value(one.data, two.data, 4 * i);
      if (change[i] > most) [most, at] = [change[i], i];
    }
    let x = at % width,
      y = Math.floor(at / width);
    for (let pass = 0; pass < 6; pass++) {
      let sum = 0,
        sx = 0,
        sy = 0;
      for (let v = Math.max(0, Math.round(y) - 70); v < Math.min(height, y + 70); v++)
        for (let u = Math.max(0, Math.round(x) - 70); u < Math.min(width, x + 70); u++) {
          const c = change[v * width + u];
          if (c < 0.3 * most) continue;
          sum += c;
          sx += c * u;
          sy += c * v;
        }
      x = sx / sum;
      y = sy / sum;
    }
    return { most, x, y };
  };
  const any = (a, b, i) =>
    Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  const red = (a, b, i) =>
    Math.max(0, b[i] - Math.max(b[i + 1], b[i + 2]) - Math.max(0, a[i] - Math.max(a[i + 1], a[i + 2])));
  // Pixels that are not the ball's between two that are, on the same line, near (x, y): holes in it.
  const holes = (water, ball, x, y) => {
    let count = 0;
    for (let v = Math.round(y) - 30; v < y + 30; v++) {
      const is = (u) => red(water.data, ball.data, 4 * (v * width + u)) > 12;
      let first = Math.round(x) - 60,
        last = Math.round(x) + 60;
      while (first < last && !is(first)) first++;
      while (last > first && !is(last)) last--;
      for (let u = first; u < last; u++) if (!is(u)) count++;
    }
    return count;
  };
  const ballAt = (centerMetres, radiusMetres) => {
    const added = sim.addBody({ centerMetres, radiusMetres, densityKgPerM3: 1000, colourLinear: [1, 0, 0] });
    if (!added.ok) throw new Error(added.detail);
    return () => sim.updateBody(added.value, { remove: true });
  };
  const jpeg = async ({ canvas }) => {
    const bytes = new Uint8Array(
      await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer(),
    );
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text);
  };
  // The way the light goes in the water from `p` towards the eye, through a flat face across `axis`, reversed.
  const inWater = (eye, p, axis) => {
    const face =
      axis === 1
        ? sim.layout.tank.min[1] + level
        : eye[axis] > 0
          ? sim.layout.tank.max[axis]
          : sim.layout.tank.min[axis];
    let lo = 0,
      hi = 1;
    const up = Math.abs(eye[axis] - face),
      down = Math.abs(p[axis] - face),
      across = Math.hypot(...p.map((c, i) => (i === axis ? 0 : c - eye[i])));
    for (let i = 0; i < 40; i++) {
      const x = ((lo + hi) / 2) * across,
        s = x / Math.hypot(x, up),
        far = x + (down * s) / Math.sqrt(1.333 ** 2 - s * s);
      if (far > across) hi = (lo + hi) / 2;
      else lo = (lo + hi) / 2;
    }
    const met = p.map((c, i) => (i === axis ? face : eye[i] + (c - eye[i]) * lo)),
      way = p.map((c, i) => c - met[i]),
      length = Math.hypot(...way);
    return way.map((c) => c / length);
  };
  const light = runtime.light();
  runtime.setLight({
    ...light,
    sun: { azimuthDeg: 35, elevationDeg: 55, colorTemperatureK: 5600, intensity: 1 },
  });
  const seen = [];
  for (const [name, [yaw, pitch, distance, axis]] of Object.entries(views)) {
    const turn = Math.PI / 180;
    runtime.setViewpoint({
      ...runtime.camera.save(),
      yaw: yaw * turn,
      pitch: pitch * turn,
      distance,
      target,
    });
    bubble(place);
    show(false);
    const water = await picture('water');
    show(true);
    const withBubble = await picture('bubble');
    show(false);
    const small = ballAt(place, 0.76 * sim.layout.dxMetres),
      withBall = await picture('ball');
    await small();
    const b = changed(water, withBubble, any),
      t = changed(water, withBall, red);
    // Along the bent ray, a ball behind the bubble then in front of it.
    const along = inWater(runtime.camera.eye, place, axis),
      hides = [],
      pictures = [];
    let hollow = 0;
    for (const step of [-0.045, 0.045]) {
      const large = ballAt(
        place.map((c, i) => c + step * along[i]),
        0.025,
      );
      show(false);
      const alone = await picture('large ball');
      show(true);
      const both = await picture('large ball and bubble');
      await large();
      hollow += holes(water, alone, t.x, t.y);
      // Seen there: near the pixel where it was seen alone (another pane may still show it elsewhere).
      const now = changed(alone, both, any);
      hides.push({ there: now.most > 25 && Math.hypot(now.x - b.x, now.y - b.y) < 8 });
      pictures.push(await jpeg(both));
    }
    seen.push({
      name,
      bubble: b,
      ball: t,
      apart: Math.hypot(b.x - t.x, b.y - t.y),
      hidden: hides[0],
      shown: hides[1],
      hollow,
      shots: [await jpeg(withBubble), await jpeg(withBall), ...pictures],
    });
  }
  return seen;
}
const lock = defaultLockPath(),
  mission = `refraction-check:${process.pid}`;
while (!acquire(lock, mission, { ttlMinutes: 6 }).ok) await new Promise((done) => setTimeout(done, 1500));
const browser = await launchHeadless();
let failed = false;
const check = (ok, text) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
};
const run = async ({ route, ...what }) => {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && check(false, m.text().slice(0, 400)));
  // The list of what is drawn is the GPU's own; the check writes its bubbles there.
  await page.addInitScript(() => {
    const create = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer = function (d) {
      const own = d.label?.startsWith('water diffuse');
      return create.call(this, own ? { ...d, usage: d.usage | GPUBufferUsage.COPY_DST } : d);
    };
  });
  await page.goto(`${base}/?paused=1&calm=0&dynamicScale=0&opening=0&tier=standard#/play/${route}`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  const seen = await page.evaluate(measure, { ...what, width: WIDTH, height: HEIGHT });
  await page.close();
  for (const [i, { name, apart, bubble, ball, hidden, shown, hollow, shots }] of seen.entries()) {
    check(bubble.most > 25 && ball.most > 25, `${route}, ${name}: both are seen`);
    check(apart < MOST_PIXELS, `${route}, ${name}: ${apart.toFixed(1)} pixels apart`);
    check(!hidden.there, `${route}, ${name}: hidden by a ball in front of it`);
    check(shown.there, `${route}, ${name}: seen in front of a ball`);
    check(hollow < MOST_HOLLOW, `${route}, ${name}: no hole in the ball (${hollow} pixels)`);
    if (out)
      shots.forEach((shot, k) => writeFileSync(`${out}/${route}-${i}-${k}.jpg`, Buffer.from(shot, 'base64')));
  }
};
try {
  await Promise.all(CASES.map(run));
} finally {
  await browser.close();
  release(lock, mission);
}
process.exit(failed ? 1 : 0);
