#!/usr/bin/env node
// « La crique » and the debug views (GPU, headless, about a minute) on the live product:
// - The waves neither push water into the rock nor pack it against it, lose none, and run up the gully above the sea.
// - The high, spaced waves of the Forces menu each climb the rock and top up the pool.
// - Rewinding across a stir gives the same particle bits, whatever the batches.
// - Once the waves stop, the foam left gathers in islands and threads instead of paling evenly.
// - Each debug view draws its own picture, and looking at one leaves the water's bits alone; left of the divider the
//   picture is the plain water's.
//   node scripts/cove-check.mjs --base=http://127.0.0.1:4534 [--tier=standard] [--shots=folder] [--only=waves,spaced,rewind,gather,views]
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const option = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const base = option('base', 'http://127.0.0.1:4186'),
  tier = option('tier', 'standard'),
  shots = option('shots', ''),
  only = option('only', 'waves,spaced,rewind,gather,views').split(',');

const lock = defaultLockPath();
if (!acquire(lock, 'cove-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}
const browser = await launchHeadless();
const errors = [],
  results = [];
const expect = (name, ok, detail) => results.push({ name, ok: Boolean(ok), detail });

async function open() {
  const page = await (
    await browser.newContext({ viewport: { width: 960, height: 600 }, locale: 'fr-FR' })
  ).newPage();
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 300)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 300)));
  await page.goto(`${base}/?paused=1&opening=0&calm=0&dynamicScale=0&tier=${tier}#/play/crique`);
  await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status?.().phase === 'ready', null, {
    timeout: 90000,
  });
  await page.evaluate(async () => {
    const { runtime } = globalThis.__water2dDev,
      { rockDistance } = await import('/src/next/liquid/apic/rockField.ts'),
      sim = runtime.sim,
      { originMetres, dxMetres: dx, dims } = sim.layout;
    globalThis.run = async (seconds, batch = 2) => {
      const end = sim.completedTicks + Math.round(seconds / sim.quantumSeconds);
      while (sim.completedTicks < end) {
        runtime.benchFrame(Math.min(batch, end - sim.completedTicks));
        if (sim.completedTicks % 16 < batch) await sim.device.queue.onSubmittedWorkDone();
      }
      await sim.device.queue.onSubmittedWorkDone();
    };
    globalThis.look = async () => {
      const p = new Float32Array((await sim.snapshot()).particles),
        words = new Uint32Array(p.buffer),
        cells = new Uint16Array(dims[0] * dims[1] * dims[2]);
      let digest = 0x811c9dc5,
        water = 0,
        inRock = 0,
        deepest = 0,
        above = 0,
        shore = 0,
        pool = 0,
        highest = 0;
      for (let i = 0; i < sim.count; i++) {
        const o = i * 20;
        if (p[o + 3] < 0) continue;
        water++;
        for (let k = 0; k < 7; k++) digest = Math.imul(digest ^ words[o + k], 0x01000193);
        const d = rockDistance(sim.rock, [p[o], p[o + 1], p[o + 2]]); // cells
        if (d < -0.1) inRock++;
        deepest = Math.min(deepest, d);
        const y = originMetres[1] + p[o + 1] * dx;
        highest = Math.max(highest, y);
        if (y > 0.2) above++;
        const x = originMetres[0] + p[o] * dx,
          z = originMetres[2] + p[o + 2] * dx;
        if (x > 0.3 && y > 0.16) shore++;
        if (((x - 0.41) / 0.085) ** 2 + ((z - 0.2) / 0.07) ** 2 < 1 && y > 0.125 && y < 0.2) pool++;
        const c = [p[o], p[o + 1], p[o + 2]].map(Math.floor);
        if (c.every((v, a) => v >= 0 && v < dims[a])) cells[c[0] + dims[0] * (c[1] + dims[1] * c[2])]++;
      }
      return {
        digest: digest >>> 0,
        water,
        inRock,
        deepestCells: +deepest.toFixed(3),
        /** Particles in cells holding over twice the rest count (8). */
        packed: cells.reduce((sum, n) => sum + (n > 16 ? n : 0), 0),
        fullest: cells.reduce((a, b) => Math.max(a, b), 0),
        above20cm: above,
        shore,
        pool,
        highestCm: +(highest * 100).toFixed(1),
      };
    };
  });
  return page;
}
const cases = {
  async waves() {
    const page = await open(),
      seen = [];
    for (let i = 0; i < 6; i++) seen.push(await page.evaluate(async () => (await run(2, 4), look())));
    expect(
      'twelve seconds of waves: no water in the rock, none packed or lost, and the gully lifts it above 20 cm',
      seen.every(
        (s) =>
          s.inRock < s.water * 1e-3 &&
          s.packed < s.water * 0.02 &&
          s.fullest <= 60 &&
          s.water === seen[0].water,
      ) && Math.max(...seen.map((s) => s.highestCm)) > 20,
      seen,
    );
    await page.close();
  },
  async spaced() {
    const page = await open(),
      seen = await page.evaluate(async () => {
        const { runtime } = globalThis.__water2dDev,
          { COVE_SPACED_WAVES } = await import('/src/next/content/scenes/coveScene.ts');
        if (!runtime.setWaveMaker(COVE_SPACED_WAVES).ok) throw new Error('The piston refused the waves');
        await run(3.75, 4);
        const waves = [];
        for (let wave = 0; wave < 3; wave++) {
          const quarters = [];
          for (let i = 0; i < 8; i++) {
            await run(0.25, 4);
            quarters.push(await look());
          }
          const of = (key) => quarters.map((q) => q[key]);
          waves.push({
            shore: [Math.min(...of('shore')), Math.max(...of('shore'))],
            pool: [Math.min(...of('pool')), Math.max(...of('pool'))],
            fullest: Math.max(...of('fullest')),
            inRock: Math.max(...of('inRock')),
            water: quarters[7].water,
          });
        }
        return waves;
      });
    // Counts of particles, for the Standard's 65 k and the High's four times as many.
    const scale = seen[0].water / 65000;
    expect(
      'spaced waves: each climbs the rock, runs off it and tops up the pool',
      seen.every(
        (w) =>
          w.shore[1] > 1300 * scale &&
          w.shore[0] < 0.4 * w.shore[1] &&
          w.pool[1] > 1.3 * w.pool[0] &&
          w.fullest <= 60 &&
          w.inRock < w.water * 1e-3 &&
          w.water === seen[0].water,
      ),
      seen,
    );
    await page.close();
  },
  async rewind() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev,
        { COVE_SPACED_WAVES } = await import('/src/next/content/scenes/coveScene.ts');
      await run(2, 2);
      runtime.setWaveMaker(COVE_SPACED_WAVES); // recorded: the replay must send the same waves
      await run(1.2, 5);
      const first = await look(),
        back = runtime.rewind(1.5).ok;
      await run(1.5, 7);
      return { back, first: first.digest, again: (await look()).digest };
    });
    expect(
      'a rewind gives the same bits, whatever the batches',
      seen.back && seen.first === seen.again,
      seen,
    );
    await page.close();
  },
  async gather() {
    const page = await open(),
      seen = await page.evaluate(async () => {
        const { runtime, renderer } = globalThis.__water2dDev,
          { device } = runtime.sim;
        const half = (bits) => {
          const exponent = (bits >> 10) & 31,
            part = (bits & 1023) / 1024;
          return exponent ? 2 ** (exponent - 15) * (1 + part) : 2 ** -14 * part;
        };
        /** Share of the foam in the twentieth of the water that holds the most, and its mean thickness. */
        const foam = async () => {
          const { fields, current, dims } = renderer.foamField,
            row = Math.ceil((dims[0] * 8) / 256) * 256,
            read = device.createBuffer({
              size: row * dims[1],
              usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
            }),
            encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer({ texture: fields[current] }, { buffer: read, bytesPerRow: row }, dims);
          device.queue.submit([encoder.finish()]);
          await read.mapAsync(GPUMapMode.READ);
          const words = new Uint16Array(read.getMappedRange()),
            thick = [];
          for (let y = 0; y < dims[1]; y++)
            for (let x = 0; x < dims[0]; x++) {
              const at = (y * row) / 2 + 4 * x;
              if (!(words[at + 2] & 32768)) thick.push(half(words[at])); // the height is negative in the rock
            }
          read.destroy();
          const total = thick.reduce((sum, d) => sum + d, 0),
            most = thick.sort((a, b) => b - a).slice(0, thick.length / 20);
          return {
            mean: +(total / thick.length).toFixed(4),
            share: +(most.reduce((sum, d) => sum + d, 0) / total).toFixed(3),
          };
        };
        await run(8, 1);
        runtime.setWaveMaker(null);
        await run(5, 1);
        const early = await foam();
        await run(4, 1);
        return { early, late: await foam() };
      });
    // Paling evenly, the twentieth held 0.11 then 0.11; gathered, 0.23 then 0.49 (29 December, Standard).
    expect(
      'after the waves the foam gathers in islands and threads, and goes on fading',
      seen.late.share > 0.35 &&
        seen.late.share > 1.4 * seen.early.share &&
        seen.late.mean < 0.5 * seen.early.mean,
      seen,
    );
    await page.close();
  },
  async views() {
    const page = await open();
    const seen = await page.evaluate(async () => {
      const { runtime } = globalThis.__water2dDev;
      await run(3, 4);
      const before = (await look()).digest;
      const picture = async (viz, split = 0) => {
        runtime.setView({ ...runtime.view(), viz, split });
        // The view's pipelines are made on demand: draw until they are there and the picture has settled.
        for (let i = 0; i < 60; i++) {
          runtime.benchFrame(0);
          await new Promise((done) => setTimeout(done, 25));
        }
        const { value } = await runtime.captureImage(),
          bitmap = await createImageBitmap(value),
          canvas = new OffscreenCanvas(240, 150),
          pen = canvas.getContext('2d');
        pen.drawImage(bitmap, 0, 0, 240, 150);
        const reader = new FileReader();
        reader.readAsDataURL(value);
        await new Promise((done) => (reader.onload = done));
        return { data: pen.getImageData(0, 0, 240, 150).data, url: reader.result };
      };
      /** Mean difference per channel, over the columns from..to. */
      const apart = (a, b, from = 0, to = 240) => {
        let sum = 0;
        for (let y = 0; y < 150; y++)
          for (let x = from; x < to; x++)
            for (let c = 0; c < 3; c++) sum += Math.abs(a[(y * 240 + x) * 4 + c] - b[(y * 240 + x) * 4 + c]);
        return +(sum / (150 * (to - from) * 3)).toFixed(2);
      };
      const water = await picture('water'),
        out = { shots: { eau: water.url }, against: {}, left: {}, right: {} };
      for (const mode of ['clay', 'particles', 'mesh', 'wetness']) {
        const full = await picture(mode),
          half = await picture(mode, 0.5);
        out.shots[mode] = full.url;
        out.shots[`${mode}-moitie`] = half.url;
        out.against[mode] = apart(full.data, water.data);
        out.left[mode] = apart(half.data, water.data, 0, 116);
        out.right[mode] = apart(half.data, full.data, 124, 240);
      }
      const again = await picture('water');
      out.back = apart(again.data, water.data);
      out.sameWater = (await look()).digest === before;
      return out;
    });
    if (shots) {
      mkdirSync(path.resolve(shots), { recursive: true });
      for (const [name, url] of Object.entries(seen.shots))
        writeFileSync(
          path.join(path.resolve(shots), `${name}.png`),
          Buffer.from(url.split(',')[1], 'base64'),
        );
    }
    delete seen.shots;
    expect(
      'each view draws its own picture, the divider keeps the plain water on its left, and the water itself is untouched',
      seen.sameWater &&
        seen.back < 1.5 &&
        Object.values(seen.against).every((d) => d > 8) &&
        [...Object.values(seen.left), ...Object.values(seen.right)].every((d) => d < 2),
      seen,
    );
    await page.close();
  },
};
try {
  for (const name of only) await cases[name]();
} finally {
  await browser.close();
  release(lock, 'cove-check');
}
for (const { name, ok, detail } of results)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}\n     ${JSON.stringify(detail)}`);
if (errors.length) console.log('errors', [...new Set(errors)]);
process.exit(errors.length || results.some((r) => !r.ok) ? 1 : 0);
