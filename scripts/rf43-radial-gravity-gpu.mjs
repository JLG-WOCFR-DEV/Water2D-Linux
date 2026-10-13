#!/usr/bin/env node
// Bounded hardware check against an existing Portly-managed Vite server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf43-radial-gravity-gpu.mjs --base http://localhost:4186 --output path');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('Requires an existing local Portly server');
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/__rf43-gravity-gpu', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><title>RF-43 gravity GPU</title>' }));
  await page.goto(new URL('/__rf43-gravity-gpu', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { RadialGravityPass, PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT: scale } =
      await import('/src/next/water/radialGravity.ts');
    const { referenceGravityFieldAcceleration } = await import('/src/next/scene-v2/gravity.ts');
    const { isSoftwareAdapterInfo } = await import('/src/renderSafety.ts');
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || isSoftwareAdapterInfo(adapter.info)) throw Error('Hardware WebGPU unavailable');
    const device = await adapter.requestDevice(), controller = new AbortController();
    const errors = []; device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const world = { min: [-220, 0, -220], max: [220, 300, 220] };
    const tank = { min: [-220, 0, -220], max: [10, 300, 220] };
    const boundsToMetres = bounds => ({ min: bounds.min.map(x => x * scale), max: bounds.max.map(x => x * scale) });
    const scene = { dimension: 3, world: { bounds: boundsToMetres(world) }, tank: { bounds: boundsToMetres(tank) } };
    const positions = [[5, 154, 0], [0, 154, 0], [20, 154, 0], [9, 154, 0]];
    const bodyPositions = [[6, 154, 0], [4, 154, 0]];
    const makeBuffer = (size, usage) => device.createBuffer({ size, usage });
    const pvBuf = makeBuffer(positions.length * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const velBuf = makeBuffer(positions.length * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    const aliveBuf = makeBuffer(positions.length * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const bStateBuf = makeBuffer(2 * 64, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
    const bCtlBuf = makeBuffer(2 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
    const velocityStage = makeBuffer(positions.length * 16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const bodyStage = makeBuffer(2 * 64, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const p = new Float32Array(positions.length * 4), v = new Float32Array(positions.length * 4);
    positions.forEach((position, index) => { p.set(position, index * 4); v[index * 4] = 10; });
    const b = new Float32Array(2 * 16), c = new Float32Array(2 * 4);
    bodyPositions.forEach((position, index) => {
      b.set(position, index * 16); b[index * 16 + 3] = -22;
      b[index * 16 + 4] = 5; b[index * 16 + 7] = index ? 2 : 0.45;
      c[index * 4 + 3] = index ? 1 : 0;
    });
    device.queue.writeBuffer(pvBuf, 0, p); device.queue.writeBuffer(velBuf, 0, v);
    device.queue.writeBuffer(aliveBuf, 0, new Uint32Array([1, 1, 1, 1]));
    device.queue.writeBuffer(bStateBuf, 0, b); device.queue.writeBuffer(bCtlBuf, 0, c);
    const sim = { N: positions.length, bodies: [{ r: 22, ratio: 0.45 }, { r: 22, ratio: 2 }],
      boxMin: tank.min, boxMax: tank.max, pvBuf, velBuf, aliveBuf, bStateBuf, bCtlBuf };
    const pass = await RadialGravityPass.create(device, world, controller.signal);
    const read = async () => {
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(velBuf, 0, velocityStage, 0, v.byteLength);
      encoder.copyBufferToBuffer(bStateBuf, 0, bodyStage, 0, b.byteLength);
      device.queue.submit([encoder.finish()]);
      await Promise.all([velocityStage.mapAsync(GPUMapMode.READ), bodyStage.mapAsync(GPUMapMode.READ)]);
      const velocities = new Float32Array(velocityStage.getMappedRange().slice(0));
      const bodies = new Float32Array(bodyStage.getMappedRange().slice(0));
      velocityStage.unmap(); bodyStage.unmap(); return { velocities, bodies };
    };
    const field = { id: 'probe', kind: 'repulsor', centerMetres: [0, 154 * scale, 0],
      rangeMetres: 0.5, softeningMetres: 0.04, maxAccelerationMPerSecond2: 12,
      profile: 'softened-quadratic-v1', contribution: 'external', affectOutsideTank: false,
      affectFluid: true, affectBodies: true, enabled: true };
    const dt = 1 / 120, cases = [];
    try {
      for (const [tick, kind, outside] of [[0, 'repulsor', false], [1, 'attractor', true]]) {
        const active = { ...field, kind, affectOutsideTank: outside };
        const before = await read();
        pass.setFields([active], tank, tick);
        pass.apply(sim, tick, dt);
        const after = await read();
        const ledger = await pass.readExternalLedger(tick, 1);
        let maxVelocityError = 0, expectedImpulse = [0, 0, 0], expectedWork = 0;
        const verify = (position, oldVelocity, actualVelocity, massKg, target) => {
          const acceleration = referenceGravityFieldAcceleration(active, scene,
            position.map(x => x * scale), target);
          const dv = acceleration.map(value => value * dt / scale);
          for (let axis = 0; axis < 3; axis++) {
            maxVelocityError = Math.max(maxVelocityError, Math.abs(actualVelocity[axis] - oldVelocity[axis] - dv[axis]));
            expectedImpulse[axis] += Math.round(massKg * dv[axis] * scale * 1e6) / 1e6;
          }
          expectedWork += Math.round(massKg * (oldVelocity.reduce((sum, value, axis) =>
            sum + (value + 0.5 * dv[axis]) * dv[axis], 0)) * scale * scale * 1e4) / 1e4;
        };
        positions.forEach((position, index) => verify(position,
          Array.from(before.velocities.slice(index * 4, index * 4 + 3)),
          Array.from(after.velocities.slice(index * 4, index * 4 + 3)),
          1000 * (16 * scale) ** 3, 'fluid'));
        bodyPositions.forEach((position, index) => {
          if (index === 1) {
            if (after.bodies[index * 16 + 4] !== before.bodies[index * 16 + 4]) throw Error('Held body moved');
            return;
          }
          verify(position, Array.from(before.bodies.slice(index * 16 + 4, index * 16 + 7)),
            Array.from(after.bodies.slice(index * 16 + 4, index * 16 + 7)),
            0.45 * 1000 * 4 * Math.PI / 3 * (22 * scale) ** 3, 'body');
        });
        const impulseError = Math.hypot(...ledger.impulseKilogramMetresPerSecond.map((value, axis) =>
          value - expectedImpulse[axis]));
        const workError = Math.abs(ledger.workJoules - expectedWork);
        if (maxVelocityError > 0.0003 || impulseError > 0.00001 || workError > 0.0002)
          throw Error(JSON.stringify({ kind, outside, maxVelocityError, impulseError, workError, ledger }));
        cases.push({ kind, outside, maxVelocityError, impulseError, workError,
          centerVelocity: after.velocities[4], outsideVelocity: after.velocities[8],
          heldVelocity: after.bodies[20], ledger });
      }
      await device.queue.onSubmittedWorkDone();
      if (errors.length) throw Error(JSON.stringify({ gpuErrors: errors }));
      return { passed: true, adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, String(adapter.info[key] ?? '')])), cases, gpuErrors: errors };
    } finally {
      pass.destroy(); for (const buffer of [pvBuf, velBuf, aliveBuf, bStateBuf, bCtlBuf, velocityStage, bodyStage]) buffer.destroy();
      device.destroy();
    }
  });
  await page.goto(new URL('/?engine=next&audit#/water', base).href,
    { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('button[aria-label="Mettre en pause"], button[aria-label="Pause"]')?.disabled === false,
    null, { timeout: 60000 });
  const button = page.getByRole('button', { name: 'Tester gravité · 0,5 s' });
  await button.waitFor({ state: 'visible', timeout: 60000 });
  await button.click();
  await page.waitForFunction(() => document.querySelector('#water-audit-result')?.textContent?.startsWith('{'),
    null, { timeout: 120000 });
  const preview = JSON.parse(await page.locator('#water-audit-result').textContent());
  if (preview.error || preview.errors?.length || preview.tick !== 60 || !preview.physical?.finiteBodies
    || preview.externalGravity?.lastTick !== 59
    || Math.hypot(...(preview.externalGravity?.impulseKilogramMetresPerSecond ?? [])) <= 0.0001
    || !Number.isFinite(preview.externalGravity?.workJoules)) throw Error(JSON.stringify({ preview }));
  if (pageErrors.length) throw Error(JSON.stringify({ pageErrors }));
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify({ ...result, preview: { tick: preview.tick,
    externalGravity: preview.externalGravity, bodyProbe: preview.bodyProbe,
    finiteBodies: preview.physical.finiteBodies, errors: preview.errors },
  pageErrors, observedAt: new Date().toISOString() }, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify({ passed: true, output: args[3], adapter: result.adapter,
    cases: result.cases, preview: { tick: preview.tick, externalGravity: preview.externalGravity,
      bodyProbe: preview.bodyProbe } }));
} finally { await browser.close(); }
