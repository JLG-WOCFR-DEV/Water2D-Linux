import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
const evidence = process.env.BASIN_EVIDENCE || '/tmp/water-bottle';
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  headless: false,
  args: ['--ozone-platform=wayland'],
});
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 580 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(() => {
    const create = GPUDevice.prototype.createBuffer;
    GPUDevice.prototype.createBuffer = function (desc) {
      const b = create.call(this, desc);
      if (desc.label === 'Bottle PBF positions') {
        const device = this;
        window.particles = async () => {
          const output = device.createBuffer({
            size: b.size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const encoder = device.createCommandEncoder();
          encoder.copyBufferToBuffer(b, 0, output, 0, b.size);
          device.queue.submit([encoder.finish()]);
          await output.mapAsync(GPUMapMode.READ);
          const p = new Float32Array(output.getMappedRange().slice(0));
          output.destroy();
          return Array.from({ length: p.length / 4 }, (_, i) => Array.from(p.slice(i * 4, i * 4 + 4)));
        };
      }
      return b;
    };
    const write = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (buffer, offset, data, ...rest) {
      if (buffer.label === 'Basin camera and scene' && data.byteLength >= 224) {
        const floats = new Float32Array(
          data.buffer || data,
          (data.byteOffset || 0) + (rest[0] || 0) * (data.BYTES_PER_ELEMENT || 1),
          56,
        );
        window.bottle = { angle: floats[48], liquid: floats[49], mode: floats[53] };
      }
      return write.call(this, buffer, offset, data, ...rest);
    };
  });
  await page.goto(process.env.BASIN_URL || 'http://localhost:4498/');
  await page.waitForFunction(() => window.bottle);
  await page.mouse.click(775, 566);
  await page.waitForFunction(() => window.bottle.mode === 2);
  await page.screenshot({ path: path.join(evidence, 'upright.png') });
  assert.ok((await page.evaluate(() => window.particles())).every((p) => p[3] === 1));
  for (let n = 0; n < 10; n++) await page.mouse.click(782, 110);
  const floor = new Set(),
    rebounded = new Set();
  let escaped = 0;
  for (let sample = 0; sample < 200; sample++) {
    const pos = await page.evaluate(() => window.particles());
    assert.ok(pos.flat().every(Number.isFinite));
    escaped = pos.filter((p) => p[3] === 0).length;
    if (escaped > 5 && !floor.size) await page.screenshot({ path: path.join(evidence, 'jet.png') });
    pos.forEach((p, i) => {
      if (p[3] === 0 && p[2] < -1.435) floor.add(i);
      if (floor.has(i) && p[2] > -1.37) rebounded.add(i);
    });
    if (rebounded.size && floor.size > 30) break;
    await page.waitForTimeout(45);
  }
  console.log({ escaped, impact: floor.size, rebounded: rebounded.size });
  assert.ok(escaped > 30 && floor.size > 30 && rebounded.size > 0);
  await page.screenshot({ path: path.join(evidence, 'web.png') });
  await page.mouse.click(770, 150);
  await page.waitForFunction(() => window.bottle.angle === 0 && Math.abs(window.bottle.liquid) < 0.003);
  await page.mouse.click(770, 240);
  await page.waitForFunction(async () => (await window.particles()).every((p) => p[3] === 1));
  await page.mouse.click(770, 194);
  await page.waitForFunction(() => window.bottle.mode !== 2);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
