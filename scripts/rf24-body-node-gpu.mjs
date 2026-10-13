#!/usr/bin/env node
// Bounded RF-24 one-body Jacobi GPU check against the existing Portly server.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--base' || args[2] !== '--output')
  throw Error('Usage: rf24-body-node-gpu.mjs --base http://localhost:4186 --output path');
const base = new URL(args[1]);
if (base.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw Error('An existing local Portly server is required');

const browser = await chromium.launch({ headless: false,
  executablePath: process.env.CHROMIUM_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-webgpu'] });
try {
  const session = await browser.newBrowserCDPSession();
  const hardware = (await session.send('SystemInfo.getInfo')).gpu;
  if (!/Metal/i.test(hardware.auxAttributes?.glRenderer ?? '')
    || !/Apple/i.test(JSON.stringify(hardware.devices))) throw Error('Apple Metal hardware adapter not confirmed');
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.route('**/__rf24-body-node-gpu', route => route.fulfill({ status: 200,
    contentType: 'text/html', body: '<!doctype html><title>RF-24 body-node GPU</title>' }));
  await page.goto(new URL('/__rf24-body-node-gpu', base).href, { waitUntil: 'load' });
  const result = await page.evaluate(async () => {
    const { packBodyNodeGpuParams } = await import('/src/next/mpm/bodyNodeGpu.ts');
    const { default: shader } = await import('/src/next/mpm/bodyNodeGpu.wgsl?raw');
    const assert = (condition, message) => { if (!condition) throw Error(message); };
    assert(navigator.gpu, 'WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    assert(adapter, 'GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    for (const kind of ['out-of-memory', 'validation', 'internal']) device.pushErrorScope(kind);
    const buffers = [];
    try {
      const module = device.createShaderModule({ code: shader, label: 'rf24.body-node' });
      const issues = (await module.getCompilationInfo()).messages
        .filter(message => message.type === 'error');
      assert(!issues.length, JSON.stringify(issues));
      const bgl = device.createBindGroupLayout({ entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ] });
      const layout = device.createPipelineLayout({ bindGroupLayouts: [bgl] });
      const clear = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'clear' } });
      const prepare = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'prepare' } });
      const contact = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'contact' } });
      const publish = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'publish' } });
      const resolve = await device.createComputePipelineAsync({ layout, compute: { module, entryPoint: 'resolve' } });
      const make = (size, usage) => {
        const buffer = device.createBuffer({ size, usage }); buffers.push(buffer); return buffer;
      };
      const single = (nodeX, nodeY, velocity, drag) => {
        const width = 9, height = 9, masses = new Float64Array(width * height);
        masses[(nodeY + 4) * width + nodeX + 4] = 2;
        return { fixture: { width, height, channel: 0, origin: [-4, -4], dx: 1,
          massScale: 2 ** 20, impulseScale: 2 ** 18, maxContacts: 32,
          maxImpulse: 8, tangentialDrag: drag, contactBand: 0.01,
          body: { center: [0, 0], radius: 1, mass: 3, inertia: 1.5,
            velocity, angularVelocity: 0 } }, masses,
        velocities: new Float64Array(2 * masses.length) };
      };
      const multi = () => {
        const width = 65, height = 65, dx = 0.02, origin = [-0.64, -0.64];
        const center = [-0.12, -0.12], radius = 0.16;
        const mass = 700 * Math.PI * radius ** 2 * 0.1;
        const masses = Float64Array.from({ length: width * height }, (_, node) => {
          const x = origin[0] + node % width * dx;
          const y = origin[1] + Math.floor(node / width) * dx;
          return Math.hypot(x - center[0], y - center[1]) < radius - 0.002 ? 0 : 0.04;
        });
        return { fixture: { width, height, channel: 0, origin, dx,
          massScale: 2 ** 20, impulseScale: 2 ** 18, maxContacts: 128,
          maxImpulse: 8, tangentialDrag: 0.12, contactBand: 0.0159,
          body: { center, radius, mass, inertia: 0.5 * mass * radius ** 2,
            velocity: [2, 0], angularVelocity: 0 } }, masses,
        velocities: new Float64Array(2 * masses.length) };
      };
      const shell = multi();
      const cases = [['headOn', single(1, 0, [2, 0], 0)],
        ['tangent', single(0, 1, [2, 0], 1)], ['shell', shell],
        ['rejectCap', { ...shell, fixture: { ...shell.fixture, maxContacts: 1 } }],
        ['rejectImpulse', { ...shell, fixture: { ...shell.fixture, maxImpulse: 0.001 } }]];
      const outputs = [];
      for (const [name, setup] of cases) {
        const { fixture, masses, velocities } = setup;
        const count = fixture.width * fixture.height;
        const massScale = fixture.massScale;
        const massValues = Float64Array.from(masses, value => Math.round(value * massScale) / massScale);
        const grid = new Int32Array(count * 2 * 3), gridVelocity = new Float32Array(count * 2 * 2);
        for (let node = 0; node < count; node++) {
          grid[node * 6] = Math.round(masses[node] * massScale);
          gridVelocity[node * 4] = velocities[2 * node];
          gridVelocity[node * 4 + 1] = velocities[2 * node + 1];
        }
        const uniforms = packBodyNodeGpuParams(fixture);
        const gridBuf = make(grid.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const velocityBuf = make(gridVelocity.byteLength,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
        const candidateBuf = make(gridVelocity.byteLength,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const paramsBuf = make(uniforms.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const ledgerBuf = make(20, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const bodyBuf = make(16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const velocityRead = make(gridVelocity.byteLength, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const candidateRead = make(gridVelocity.byteLength, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const ledgerRead = make(20, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        const bodyRead = make(16, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
        device.queue.writeBuffer(gridBuf, 0, grid);
        device.queue.writeBuffer(paramsBuf, 0, uniforms);
        const group = device.createBindGroup({ layout: bgl, entries: [
          gridBuf, velocityBuf, paramsBuf, ledgerBuf, bodyBuf, candidateBuf,
        ].map((buffer, binding) => ({ binding, resource: { buffer } })) });
        const run = async () => {
          device.queue.writeBuffer(velocityBuf, 0, gridVelocity);
          const encoder = device.createCommandEncoder();
          for (const [pipeline, workgroups] of [[clear, 1],
            [prepare, Math.ceil(count * 2 / 64)],
            [contact, Math.ceil(count * 2 / 64)],
            [publish, Math.ceil(count * 2 / 64)], [resolve, 1]]) {
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline); pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(workgroups); pass.end();
          }
          encoder.copyBufferToBuffer(velocityBuf, 0, velocityRead, 0, gridVelocity.byteLength);
          encoder.copyBufferToBuffer(candidateBuf, 0, candidateRead, 0, gridVelocity.byteLength);
          encoder.copyBufferToBuffer(ledgerBuf, 0, ledgerRead, 0, 20);
          encoder.copyBufferToBuffer(bodyBuf, 0, bodyRead, 0, 16);
          device.queue.submit([encoder.finish()]);
          await Promise.all([velocityRead.mapAsync(GPUMapMode.READ), candidateRead.mapAsync(GPUMapMode.READ),
            ledgerRead.mapAsync(GPUMapMode.READ), bodyRead.mapAsync(GPUMapMode.READ)]);
          const velocityBytes = velocityRead.getMappedRange().slice(0);
          const candidateBytes = candidateRead.getMappedRange().slice(0);
          const ledgerBytes = ledgerRead.getMappedRange().slice(0);
          const bodyBytes = bodyRead.getMappedRange().slice(0);
          velocityRead.unmap(); candidateRead.unmap(); ledgerRead.unmap(); bodyRead.unmap();
          return { velocity: Array.from(new Float32Array(velocityBytes)),
            velocityBits: Array.from(new Uint32Array(velocityBytes)),
            candidateBits: Array.from(new Uint32Array(candidateBytes)),
            ledger: Array.from(new Int32Array(ledgerBytes)),
            body: Array.from(new Float32Array(bodyBytes)),
            bodyBits: Array.from(new Uint32Array(bodyBytes)) };
        };
        const first = await run(), second = await run();
        if (name === 'rejectCap' || name === 'rejectImpulse') {
          const requiredBit = name === 'rejectCap' ? 1 : 2;
          assert((first.ledger[4] & requiredBit) !== 0 && (second.ledger[4] & requiredBit) !== 0,
            `${name}: missing rejection status ${first.ledger[4]}/${second.ledger[4]}`);
          const inputBits = new Uint32Array(gridVelocity.buffer);
          assert(first.velocityBits.every((value, index) => value === inputBits[index])
            && second.velocityBits.every((value, index) => value === inputBits[index]),
          `${name}: a rejected grid was published`);
          const originalBody = [fixture.body.velocity[0], fixture.body.velocity[1],
            fixture.body.angularVelocity, 0].map(Math.fround);
          assert(first.body.every((value, index) => value === originalBody[index])
            && second.body.every((value, index) => value === originalBody[index]),
          `${name}: a rejected body was published`);
          const candidateChanged = first.candidateBits.some((value, index) => value !== inputBits[index]);
          if (name === 'rejectCap') assert(candidateChanged, 'Cap rejection did not exercise a partial candidate');
          outputs.push({ name, rejected: true, status: first.ledger[4],
            attemptedContacts: first.ledger[3], candidateChanged,
            publishedGridUnchanged: true, publishedBodyUnchanged: true });
          continue;
        }
        assert(first.ledger[4] === 0 && second.ledger[4] === 0, `${name}: GPU status ${first.ledger[4]}`);
        assert(first.candidateBits.every((value, index) => value === first.velocityBits[index])
          && second.candidateBits.every((value, index) => value === second.velocityBits[index]),
        `${name}: accepted candidate differs from published grid`);
        assert(first.velocityBits.every((value, index) => value === second.velocityBits[index])
          && first.bodyBits.every((value, index) => value === second.bodyBits[index])
          && first.ledger.every((value, index) => value === second.ledger[index]),
        `${name}: nondeterministic GPU result`);
        const { body } = fixture;
        let oracleImpulseX = 0, oracleImpulseY = 0, oracleAngular = 0, oracleContacts = 0;
        let maxNodeError = 0, fluidImpulseX = 0, fluidImpulseY = 0, fluidAngular = 0;
        let energyBefore = 0.5 * body.mass * (body.velocity[0] ** 2 + body.velocity[1] ** 2)
          + 0.5 * body.inertia * body.angularVelocity ** 2;
        let energyAfter = 0.5 * body.mass * (first.body[0] ** 2 + first.body[1] ** 2)
          + 0.5 * body.inertia * first.body[2] ** 2;
        for (let node = 0; node < count; node++) {
          const m = massValues[node];
          const x = fixture.origin[0] + node % fixture.width * fixture.dx;
          const y = fixture.origin[1] + Math.floor(node / fixture.width) * fixture.dx;
          const rx = x - body.center[0], ry = y - body.center[1];
          const distance = Math.hypot(rx, ry), nx = rx / distance, ny = ry / distance;
          const tx = -ny, ty = nx;
          let expectedX = velocities[2 * node], expectedY = velocities[2 * node + 1];
          if (m > 0 && distance > 0 && Math.abs(distance - body.radius) <= fixture.contactBand) {
            const relativeX = expectedX - body.velocity[0] + body.angularVelocity * ry;
            const relativeY = expectedY - body.velocity[1] - body.angularVelocity * rx;
            const inverseMass = 1 / m + 1 / body.mass;
            const normalLever = rx * ny - ry * nx;
            const tangentLever = rx * ty - ry * tx;
            const jn = Math.min(relativeX * nx + relativeY * ny, 0)
              / (inverseMass + normalLever ** 2 / body.inertia);
            const jt = fixture.tangentialDrag * (relativeX * tx + relativeY * ty)
              / (inverseMass + tangentLever ** 2 / body.inertia);
            const jx = jn * nx + jt * tx, jy = jn * ny + jt * ty;
            const appliedX = Math.round(jx * fixture.impulseScale) / fixture.impulseScale;
            const appliedY = Math.round(jy * fixture.impulseScale) / fixture.impulseScale;
            if (appliedX !== 0 || appliedY !== 0) oracleContacts++;
            oracleImpulseX += appliedX; oracleImpulseY += appliedY;
            oracleAngular += Math.round((rx * appliedY - ry * appliedX) * fixture.impulseScale)
              / fixture.impulseScale;
            expectedX -= appliedX / m; expectedY -= appliedY / m;
          }
          const actualX = first.velocity[node * 4], actualY = first.velocity[node * 4 + 1];
          maxNodeError = Math.max(maxNodeError,
            Math.abs(actualX - expectedX), Math.abs(actualY - expectedY));
          const deltaX = m * (actualX - velocities[2 * node]);
          const deltaY = m * (actualY - velocities[2 * node + 1]);
          fluidImpulseX += deltaX; fluidImpulseY += deltaY;
          fluidAngular += rx * deltaY - ry * deltaX;
          energyBefore += 0.5 * m * (velocities[2 * node] ** 2 + velocities[2 * node + 1] ** 2);
          energyAfter += 0.5 * m * (actualX ** 2 + actualY ** 2);
        }
        const bodyExpected = [body.velocity[0] + oracleImpulseX / body.mass,
          body.velocity[1] + oracleImpulseY / body.mass,
          body.angularVelocity + oracleAngular / body.inertia];
        const maxBodyError = Math.max(...bodyExpected.map((value, index) => Math.abs(value - first.body[index])));
        const momentumResidual = [body.mass * (first.body[0] - body.velocity[0]) + fluidImpulseX,
          body.mass * (first.body[1] - body.velocity[1]) + fluidImpulseY];
        const angularResidual = body.inertia * (first.body[2] - body.angularVelocity) + fluidAngular;
        assert(maxNodeError < 0.0001 && maxBodyError < 0.0001,
          `${name}: CPU/GPU error ${maxNodeError}/${maxBodyError}`);
        assert(Math.max(...momentumResidual.map(Math.abs), Math.abs(angularResidual)) < 0.0001,
          `${name}: momentum ${momentumResidual}/${angularResidual}`);
        assert(energyAfter <= energyBefore + 0.0001,
          `${name}: Jacobi contact created energy ${energyBefore} -> ${energyAfter}`);
        assert(first.ledger[3] === oracleContacts, `${name}: contact count ${first.ledger[3]}/${oracleContacts}`);
        if (name === 'headOn') assert(Math.abs(first.body[0] - 1.2) < 0.00001, 'Head-on two-mass oracle');
        outputs.push({ name, contacts: first.ledger[3], status: first.ledger[4],
          maxNodeError, maxBodyError, momentumResidual, angularResidual,
          energyBefore, energyAfter, bodyBefore: [body.velocity[0], body.velocity[1], body.angularVelocity],
          bodyAfter: first.body.slice(0, 3), ledger: first.ledger.slice(0, 3),
          deterministicBits: true });
      }
      const scopeErrors = await Promise.all([device.popErrorScope(), device.popErrorScope(), device.popErrorScope()]);
      assert(!gpuErrors.length && scopeErrors.every(error => !error),
        JSON.stringify({ gpuErrors, scopeErrors: scopeErrors.map(error => error?.message) }));
      return { adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description']
        .map(key => [key, String(adapter.info[key] ?? '')])), cases: outputs,
      gpuErrors, pageErrors: [] };
    } finally {
      for (const buffer of buffers) buffer.destroy();
      device.destroy();
    }
  });
  if (pageErrors.length) throw Error(JSON.stringify({ pageErrors }));
  await mkdir(dirname(args[3]), { recursive: true });
  await writeFile(args[3], `${JSON.stringify({ ...result, pageErrors }, null, 2)}\n`);
  console.log(JSON.stringify({ passed: true, output: args[3], adapter: result.adapter,
    cases: result.cases.map(({ name, contacts, maxNodeError, maxBodyError,
      momentumResidual, angularResidual, energyBefore, energyAfter }) => ({
      name, contacts, maxNodeError, maxBodyError, momentumResidual,
      angularResidual, energyBefore, energyAfter })) }));
} finally { await browser.close(); }
