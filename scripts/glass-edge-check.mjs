// R22 (docs/refonte-2026-10/journal/R22-aretes-du-verre.md): dotted glass edges. One frame frozen at a simulated time,
// without TAA, interface hidden; along the twelve edges of the glass box, inside and out (11 px wide bands), counts the
// pixels that differ by more than 25/255 on one channel from both their neighbours along the edge (bright or dark).
// The camera of the first run of a route is saved in <outdir>/<route>-camera.json and reused, so that runs compare.
// Writes <route>@<t>-<label>.png and .json (the isolated pixels). Development server only, headless.
//   node scripts/glass-edge-check.mjs <outdir> <label> vagues@4,calme@3,grand-splash@2 [--base=http://127.0.0.1:4394]
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const [out, label, list] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const base = (process.argv.find((a) => a.startsWith('--base=')) ?? '--base=http://127.0.0.1:4394').slice(7);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ],
});
const rows = [];
for (const spec of list.split(',')) {
  const [route, at] = spec.split('@');
  const t = Number(at);
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message.slice(0, 160)));
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text().slice(0, 160));
  });
  await p.goto(`${base}/?calm=0&opening=0#/play/${route}`);
  await p.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', undefined, {
    timeout: 120000,
  });
  await p.evaluate(() => {
    globalThis.__water2dDev.renderer.taa = false;
  });
  const sim = () => p.evaluate(() => globalThis.__water2dDev.runtime.status().simSeconds);
  while ((await sim()) < t - 0.3) await p.waitForTimeout(20);
  await p.evaluate(() => globalThis.__water2dDev.runtime.setTime({ paused: true }));
  while ((await sim()) < t - 1e-6) {
    const b0 = await sim();
    await p.evaluate(() => globalThis.__water2dDev.runtime.step());
    while ((await sim()) === b0) await p.waitForTimeout(5);
  }
  await p
    .getByRole('button', { name: 'Compris' })
    .click({ timeout: 800 })
    .catch(() => {});
  const camFile = `${out}/${route}-camera.json`;
  if (existsSync(camFile))
    await p.evaluate(
      (c) => {
        const r = globalThis.__water2dDev.runtime;
        Object.assign(r.camera, c);
        r.zoom(1);
      },
      JSON.parse(readFileSync(camFile, 'utf8')),
    );
  else
    writeFileSync(
      camFile,
      JSON.stringify(
        await p.evaluate(() => {
          const c = globalThis.__water2dDev.runtime.camera;
          return { target: [...c.target], distance: c.distance, yaw: c.yaw, pitch: c.pitch };
        }),
      ),
    );
  await p.waitForTimeout(300);
  await p.addStyleTag({
    content:
      'body * { visibility: hidden !important; } canvas.liquid-workshop-canvas { visibility: visible !important; }',
  });
  await p.waitForTimeout(500);
  const canvas = p.locator('canvas.liquid-workshop-canvas');
  const png = await canvas.screenshot({ path: `${out}/${route}@${at}-${label}.png` });
  const r = await p.evaluate(async (b64) => {
    const { runtime } = globalThis.__water2dDev;
    const cv = document.querySelector('canvas.liquid-workshop-canvas'),
      W = cv.clientWidth,
      H = cv.clientHeight;
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height),
      g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, img.width, img.height).data,
      w = img.width,
      h = img.height;
    const { viewProj } = runtime.camera.matrices(W / H);
    const proj = (v) => {
      const m = viewProj;
      const x = m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
        y = m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
        ww = m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15];
      return ww > 0 ? [((x / ww) * 0.5 + 0.5) * w, (0.5 - (y / ww) * 0.5) * h] : null;
    };
    const tk = runtime.options.scene.tank,
      lo = tk.bounds.min,
      hi = tk.bounds.max,
      g8 = tk.wallThicknessMetres;
    const boxes = [
      [lo, hi],
      [
        [lo[0] - g8, lo[1] - g8, lo[2] - g8],
        [hi[0] + g8, hi[1], hi[2] + g8],
      ],
    ];
    const lum = (x, y) => {
      const i = (y * w + x) * 4;
      return [px[i], px[i + 1], px[i + 2]];
    };
    const seen = new Map();
    for (const [a, z] of boxes) {
      const c = (i) => [i & 1 ? z[0] : a[0], i & 2 ? z[1] : a[1], i & 4 ? z[2] : a[2]];
      for (let i = 0; i < 8; i++)
        for (const bit of [1, 2, 4]) {
          if (i & bit) continue;
          const A = proj(c(i)),
            B = proj(c(i | bit));
          if (!A || !B) continue;
          const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
          if (L < 4) continue;
          const d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L],
            n = [-d[1], d[0]];
          const step = Math.abs(d[0]) > Math.abs(d[1]) ? [Math.sign(d[0]), 0] : [0, Math.sign(d[1])];
          for (let s = 2; s < L - 2; s += 0.5)
            for (let o = -5; o <= 5; o++) {
              const x = Math.round(A[0] + d[0] * s + n[0] * o),
                y = Math.round(A[1] + d[1] * s + n[1] * o);
              if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
              const key = y * w + x;
              if (seen.has(key)) continue;
              const v = lum(x, y),
                p0 = lum(x - step[0], y - step[1]),
                p1 = lum(x + step[0], y + step[1]);
              let iso = false;
              for (const sgn of [1, -1])
                if ([0, 1, 2].some((k) => sgn * (v[k] - p0[k]) > 25 && sgn * (v[k] - p1[k]) > 25)) iso = true;
              seen.set(key, iso ? (v[0] + v[1] + v[2] > p0[0] + p0[1] + p0[2] ? 1 : 2) : 0);
            }
        }
    }
    let bright = 0,
      dark = 0;
    const where = [];
    for (const [k, v] of seen) {
      if (v === 1) bright++;
      if (v === 2) dark++;
      if (v && where.length < 2000) where.push([k % w, Math.floor(k / w), v]);
    }
    return { band: seen.size, bright, dark, where };
  }, png.toString('base64'));
  writeFileSync(`${out}/${route}@${at}-${label}.json`, JSON.stringify(r.where));
  console.log(
    label,
    route,
    at,
    'band',
    r.band,
    'isolated bright',
    r.bright,
    'dark',
    r.dark,
    'errors',
    errs.length,
    errs[0] ?? '',
  );
  await p.close();
}
await b.close();
