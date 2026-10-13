#!/usr/bin/env node
// Bounded Portly job against an existing managed Vite server; no persistent process.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf24-mass-contact-gpu.mjs --base http://localhost:4186 --output path');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('Requires an existing local Portly server');
const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
const pageErrors = [], consoleErrors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.route('**/__rf24-contact-gpu', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><title>RF-24 contact GPU</title>' }));
  await page.goto(new URL('/__rf24-contact-gpu', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { massAwareBodyIntegratorWgsl, resolveMassAwareSphereContact3d } =
      await import('/src/next/water/massAwareBodyCollision.ts');
    const { FLEX_MU } = await import('/src/flex.ts');
    const { isSoftwareAdapterInfo } = await import('/src/renderSafety.ts');
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || isSoftwareAdapterInfo(adapter.info)) throw Error('Hardware WebGPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    try {
      device.pushErrorScope('validation');
      const module = device.createShaderModule({ label: 'rf24.mass-contact', code: massAwareBodyIntegratorWgsl() });
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter(message => message.type === 'error');
      if (errors.length) throw Error(JSON.stringify(errors));
      const layout = device.createBindGroupLayout({ entries: ['uniform', 'read-only-storage', 'storage', 'read-only-storage']
        .map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })) });
      const pipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        compute: { module, entryPoint: 'main' } });
      const makeBuffer = (size, usage) => device.createBuffer({ size, usage });
      const uniform = makeBuffer(128, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
      const accumulation = makeBuffer(8 * 2 * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const state = makeBuffer(8 * 16 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
      const control = makeBuffer(8 * 4 * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const staging = makeBuffer(8 * 16 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
      const group = device.createBindGroup({ layout, entries: [uniform, accumulation, state, control]
        .map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const body = (x, vx, ratio, held = false, vy = 0) => ({
        position: [x, 0, 0], velocity: [vx, vy, 0], angularVelocity: [0, 0, 0],
        radius: 22, densityRatio: ratio, held });
      const cases = [
        { name: 'equal', a: body(0, 2, 1), b: body(43, 0, 1), friction: 0 },
        { name: 'one-to-ten', a: body(0, 2, 1), b: body(43, 0, 10), friction: 0 },
        { name: 'held', a: body(0, 0, 1, true), b: body(43, -2, 1), friction: 0 },
        { name: 'oblique-friction', a: body(0, 2, 1, false, 1), b: body(43, 0, 2), friction: FLEX_MU },
        { name: 'pre-spun', a: { ...body(0, 2, 1), angularVelocity: [0, 0, 0.05] },
          b: { ...body(43, 0, 1), angularVelocity: [0, 0, 0.05] }, friction: FLEX_MU },
      ];
      const results = [];
      for (const fixture of cases) {
        const params = new ArrayBuffer(128), f = new Float32Array(params), u = new Uint32Array(params);
        f[0] = 0; u[22] = 2; f[13] = f[15] = f[17] = -1000; f[14] = f[16] = f[18] = 1000;
        f[26] = 0; // The next preview's body friction is independent of Flex mode.
        const bodies = [fixture.a, fixture.b], input = new Float32Array(8 * 16), controls = new Float32Array(8 * 4);
        bodies.forEach((item, index) => {
          const start = index * 16;
          input.set(item.position, start); input[start + 3] = -item.radius;
          input.set(item.velocity, start + 4); input[start + 7] = item.densityRatio;
          input.set(item.angularVelocity, start + 8);
          input[start + 15] = 1;
          controls[index * 4 + 3] = item.held ? 1 : 0;
        });
        device.queue.writeBuffer(uniform, 0, params);
        device.queue.writeBuffer(accumulation, 0, new Uint8Array(8 * 2 * 16));
        device.queue.writeBuffer(state, 0, input);
        device.queue.writeBuffer(control, 0, controls);
        const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
        pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(1); pass.end();
        encoder.copyBufferToBuffer(state, 0, staging, 0, 8 * 16 * 4);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const actual = new Float32Array(staging.getMappedRange().slice(0)); staging.unmap();
        const oracle = resolveMassAwareSphereContact3d(fixture.a, fixture.b, 0.04, fixture.friction);
        let maxAbsoluteError = 0;
        for (let index = 0; index < 2; index++) {
          const expected = index ? oracle.b : oracle.a, start = index * 16;
          for (let axis = 0; axis < 3; axis++) {
            maxAbsoluteError = Math.max(maxAbsoluteError,
              Math.abs(actual[start + axis] - expected.position[axis]),
              Math.abs(actual[start + 4 + axis] - expected.velocity[axis]),
              Math.abs(actual[start + 8 + axis] - expected.angularVelocity[axis]));
          }
        }
        if (maxAbsoluteError > 1e-3) throw Error(`${fixture.name}: GPU/CPU error ${maxAbsoluteError}`);
        const masses = bodies.map(item => item.densityRatio * item.radius ** 3);
        const beforeMomentum = [0, 1, 2].map(axis => bodies.reduce((sum, item, index) =>
          sum + masses[index] * item.velocity[axis], 0));
        const afterMomentum = [0, 1, 2].map(axis => bodies.reduce((sum, _item, index) =>
          sum + masses[index] * actual[index * 16 + 4 + axis], 0));
        const beforeEnergy = bodies.reduce((sum, item, index) => sum + 0.5 * masses[index]
          * item.velocity.reduce((square, value) => square + value * value, 0), 0);
        const afterEnergy = bodies.reduce((sum, _item, index) => sum + 0.5 * masses[index]
          * [0, 1, 2].reduce((square, axis) => square + actual[index * 16 + 4 + axis] ** 2, 0), 0);
        const beforeRotationalEnergy = bodies.reduce((sum, item, index) => sum + 0.2 * masses[index]
          * item.radius ** 2 * item.angularVelocity.reduce((square, value) => square + value * value, 0), 0);
        const afterRotationalEnergy = bodies.reduce((sum, item, index) => sum + 0.2 * masses[index]
          * item.radius ** 2 * [0, 1, 2].reduce((square, axis) =>
            square + actual[index * 16 + 8 + axis] ** 2, 0), 0);
        const momentumResidual = Math.hypot(...afterMomentum.map((value, axis) => value - beforeMomentum[axis]));
        const momentumScale = Math.max(1, bodies.reduce((sum, item, index) =>
          sum + masses[index] * Math.hypot(...item.velocity), 0));
        // Compare angular momentum across the impulse at the corrected centers;
        // positional depenetration is a separate geometric projection.
        const angularBefore = bodies.reduce((sum, item, index) => {
          const start = index * 16, inertia = 0.4 * masses[index] * item.radius ** 2;
          return sum + masses[index] * (actual[start] * item.velocity[1]
            - actual[start + 1] * item.velocity[0]) + inertia * item.angularVelocity[2];
        }, 0);
        const angularAfter = bodies.reduce((sum, item, index) => {
          const start = index * 16, inertia = 0.4 * masses[index] * item.radius ** 2;
          return sum + masses[index] * (actual[start] * actual[start + 5]
            - actual[start + 1] * actual[start + 4]) + inertia * actual[start + 10];
        }, 0);
        const angularResidualRelative = Math.abs(angularAfter - angularBefore)
          / Math.max(1, Math.abs(angularBefore));
        if (!bodies.some(item => item.held)
          && (momentumResidual / momentumScale > 1e-5
            || angularResidualRelative > 1e-5
            || afterEnergy + afterRotationalEnergy > (beforeEnergy + beforeRotationalEnergy) * (1 + 1e-5)))
          throw Error(`${fixture.name}: invalid momentum/energy balance`);
        results.push({ name: fixture.name, maxAbsoluteError,
          positions: [actual[0], actual[16]], velocities: [actual[4], actual[20]],
          angularVelocitiesZ: [actual[10], actual[26]],
          momentumResidualRelative: bodies.some(item => item.held) ? null : momentumResidual / momentumScale,
          contactAngularMomentumResidualRelative: bodies.some(item => item.held) ? null : angularResidualRelative,
          translationalEnergyChangePercent: 100 * (afterEnergy / beforeEnergy - 1),
          totalEnergyChangePercent: 100 * ((afterEnergy + afterRotationalEnergy)
            / (beforeEnergy + beforeRotationalEnergy) - 1),
          oracleNormalImpulse: oracle.normalImpulse, oracleFrictionImpulse: oracle.frictionImpulse });
      }
      const scoped = await device.popErrorScope();
      if (scoped || gpuErrors.length) throw Error(JSON.stringify({ scoped: scoped?.message, gpuErrors }));
      for (const buffer of [uniform, accumulation, state, control, staging]) buffer.destroy();
      return { passed: true, adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, String(adapter.info[key] ?? '')])), cases: results, gpuErrors };
    } finally { device.destroy(); }
  });
  // The product preview installs this replacement pipeline on its own Sim3D
  // instance. Two balls start overlapping, so the next physics tick dispatches it.
  await page.goto(new URL('/?engine=next&audit#/water', base).href, { waitUntil: 'domcontentloaded', timeout: 15000 });
  const add = page.locator('button[aria-label="Ajouter une balle"], button[aria-label="Add a ball"]').first();
  await add.waitFor({ state: 'visible', timeout: 60000 });
  await page.getByRole('button', { name: /Mettre en pause|Pause/ }).click();
  await page.getByRole('button', { name: /Propriétés du bassin|Tank properties/ }).click();
  await page.getByRole('button', { name: /Remonter la balle|Lift the ball/ }).click();
  await add.click();
  await page.waitForFunction(() => /^2 (balles|balls)/.test(document.querySelector('#water-summary')?.textContent ?? ''),
    null, { timeout: 30000 });
  await page.getByLabel(/Densité de la balle sélectionnée|Selected ball density/).selectOption('2.8');
  const readPreview = async () => {
    await page.getByRole('button', { name: 'Lire le GPU' }).click();
    await page.waitForFunction(() => document.querySelector('#water-audit-result')?.textContent?.startsWith('{'),
      null, { timeout: 60000 });
    return JSON.parse(await page.locator('#water-audit-result').textContent());
  };
  const initial = await readPreview();
  if (initial.bodies?.length !== 2 || initial.bodies[0].ratio !== 0.45 || initial.bodies[1].ratio !== 2.8
    || Math.abs(initial.bodies[1].position[0] - initial.bodies[0].position[0] - 35) > 1e-3
    || Math.abs(initial.bodies[1].position[1] - initial.bodies[0].position[1]) > 1e-3)
    throw Error(JSON.stringify({ initial }));
  await page.getByRole('button', { name: /Reprendre|Resume/ }).click();
  await page.waitForFunction(tick => Number(document.querySelector('canvas')?.dataset.waterTick) >= tick + 4,
    initial.tick, { timeout: 30000 });
  // The audit UI retains its previous JSON until the asynchronous read completes.
  await page.getByRole('button', { name: 'Lire le GPU' }).click();
  await page.waitForFunction(oldTick => {
    try { return JSON.parse(document.querySelector('#water-audit-result')?.textContent ?? '{}').tick > oldTick; }
    catch { return false; }
  }, initial.tick, { timeout: 60000 });
  const preview = JSON.parse(await page.locator('#water-audit-result').textContent());
  if (preview.error || preview.errors?.length || preview.bodies?.length !== 2
    || preview.physical?.finiteBodies !== true || preview.tick <= initial.tick)
    throw Error(JSON.stringify({ preview }));
  const separation = Math.hypot(...preview.bodies[0].position.map((coordinate, axis) =>
    coordinate - preview.bodies[1].position[axis]));
  if (separation < 45.9) throw Error(`Preview pair still overlapping: ${separation}`);
  const report = { ...result, preview: { adapter: preview.adapter, initial: {
    tick: initial.tick, bodies: initial.bodies }, tick: preview.tick, separation,
    bodies: preview.bodies, finiteBodies: preview.physical.finiteBodies, errors: preview.errors },
    base: base.origin, pageErrors, consoleErrors, observedAt: new Date().toISOString(),
    scope: 'RF-24 opt-in next collision kernel, four isolated pair contacts and two-ball preview; no fluid counter-impulse qualification' };
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
  if (pageErrors.length || consoleErrors.length) throw Error(JSON.stringify({ pageErrors, consoleErrors }));
  console.log(JSON.stringify({ passed: true, output: args[3], adapter: result.adapter,
    cases: result.cases.map(item => [item.name, item.maxAbsoluteError]), previewBodies: preview.bodies.length,
    previewTick: preview.tick }));
} finally { await browser.close(); }
