import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROMIUM,
  args: JSON.parse(process.env.CHROMIUM_ARGS || '[]'),
});
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 580 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    const buffers = {};
    let device;
    const create = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer = function (desc) {
      if (!this._observed) {
        this._observed = true;
        this.addEventListener('uncapturederror', (e) => console.error(e.error.message));
      }
      const b = create.call(this, desc);
      if (['Tank gauge history', 'Basin particle surface heights'].includes(desc.label)) {
        buffers[desc.label] = b;
        device = this;
      }
      return b;
    };
    const original = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (b, offset, data, ...args) {
      if (b.label === 'Basin camera and scene') {
        const v = ArrayBuffer.isView(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data);
        const view = new DataView(v.buffer, v.byteOffset + (args[0] || 0) * (data.BYTES_PER_ELEMENT || 1));
        window.step = view.getUint32(204, true);
        window.tank = view.getFloat32(212, true) < 0;
      }
      return original.call(this, b, offset, data, ...args);
    };
    window.sampleTank = async () => {
      async function read(name) {
        const b = buffers[name],
          staging = device.createBuffer({
            size: b.size,
            usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
          });
        try {
          const e = device.createCommandEncoder();
          e.copyBufferToBuffer(b, 0, staging, 0, b.size);
          device.queue.submit([e.finish()]);
          await staging.mapAsync(GPUMapMode.READ);
          return new Float32Array(staging.getMappedRange().slice(0));
        } finally {
          staging.destroy();
        }
      }
      const history = await read('Tank gauge history'),
        surface = await read('Basin particle surface heights');
      const samples = Array.from({ length: 241 }, (_, i) => [history[2 * i], history[2 * i + 1]]);
      let volume = 0;
      for (let z = 0; z < 57; z++)
        for (let x = 0; x < 81; x++) {
          volume +=
            (surface[81 * z + x] + 0.48) * (x === 0 || x === 80 ? 0.5 : 1) * (z === 0 || z === 56 ? 0.5 : 1);
        }
      return {
        peakNode: Array.from(surface.subarray(0,4617)).indexOf(Math.max(...surface.subarray(0,4617))),
        nodesAboveRim: surface.subarray(0,4617).filter(y=>y>.2).length,
        extrema: [Math.min(...surface.slice(0, 4617)), Math.max(...surface.slice(0, 4617))],
        samples,
        surface: [surface[28 * 81 + 8], surface[28 * 81 + 72]],
        volume: (volume * 4.4 * 3) / (80 * 56),
      };
    };
  });
  await page.goto(process.env.BASIN_URL || 'http://127.0.0.1:4498/');
  assert.equal(
    await page.evaluate(async () => (await navigator.gpu.requestAdapter()).info.isFallbackAdapter),
    false,
  );
  const click = async (x, y, cmd) => {
    const event = page.waitForEvent('console', {
      predicate: (m) => m.text().startsWith('commande ' + cmd + ' '),
    });
    await page.mouse.move(x, y);
    await page.waitForTimeout(100);
    await page.mouse.click(x, y);
    await event;
  };
  await page.waitForFunction(() => window.step > 0);
  await click(770, 529, 'Slosh');
  await page.waitForFunction(() => window.tank && window.step > 12);
  await click(780, 241, 'TogglePause');
  await page.waitForTimeout(150);
  const paused = await page.evaluate(() => window.step);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.step), paused);
  await click(780, 241, 'TogglePause');
  const dir = process.env.BASIN_EVIDENCE;
  if (dir) await page.screenshot({ path: path.join(dir, 'tank-start.png') });
  await page.waitForFunction(() => window.step === 1440, null, { timeout: 120000 });
  const report = await page.evaluate(() => window.sampleTank());
  console.log('surface extrema', report.extrema);
  assert.ok(report.extrema[1] <= 0.195001);
  assert.equal(report.nodesAboveRim, 0);
  assert.deepEqual(report.samples.at(-1), report.surface);
  assert.ok(report.samples.flat().every(Number.isFinite));
  assert.ok(Math.abs(report.volume / 6.6 - 1) < 0.015);
  for (const side of [0, 1]) {
    const h = report.samples.map((p) => p[side]);
    assert.ok(Math.max(...h) - Math.min(...h) > 0.03);
    assert.ok(
      Math.abs(h[240] - h[175]) > 0.0001 || Math.max(...h.slice(175)) - Math.min(...h.slice(175)) > 0.003,
    );
  }
  if (dir) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(dir, 'tank-web.png') });
    await writeFile(path.join(dir, 'tank-web.json'), JSON.stringify(report));
  }
  if (process.env.SLOSH_NATIVE) {
    const native = JSON.parse(await readFile(process.env.SLOSH_NATIVE, 'utf8'));
    assert.equal(native.length, report.samples.length, 'nombre de paires de sondes natives');
    assert.ok(native.every((pair) => pair.length === 2 && pair.every(Number.isFinite)));
    // Rust prints the shortest decimal that round-trips to the original f32.
    const differences = report.samples.flatMap((pair, i) =>
      pair.map((h, j) => Math.abs(h - Math.fround(native[i][j]))),
    );
    const rms = Math.sqrt(differences.reduce((s, v) => s + v * v, 0) / differences.length);
    console.log({ max: Math.max(...differences), rms });
    assert.ok(Math.max(...differences) < 1e-5, 'écart natif/web pour une sonde sur ce GPU');
  }
  await click(780, 285, 'ReplaySlosh');
  await page.waitForFunction(() => window.tank && window.step < 240);
  await click(780, 328, 'Slosh');
  await page.waitForFunction(() => !window.tank);
  assert.deepEqual(errors, []);
  console.log('241 paires mesurées, volume final', report.volume);
} finally {
  await browser.close();
}
