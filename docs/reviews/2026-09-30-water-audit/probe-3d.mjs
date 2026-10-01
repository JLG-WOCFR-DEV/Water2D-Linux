import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.argv[2] || 'http://127.0.0.1:4186';
const output = process.argv[3] || 'docs/reviews/2026-09-30-water-audit/probe-3d-result.json';
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage();
  await page.route('**/@vite/client', route => route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.goto(`${base}/docs/reviews/2026-09-30-water-audit/probe-3d.html`);
  const report = await page.evaluate(async () => {
    const { shade3Program } = await import('/src/shaders/3d/shade.ts');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('WebGPU adapter unavailable');
    const device = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: 10 } });
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    // Keep the production fragment's actual surface selection and fallback.
    // Only replace the opaque scene input by one known hit/radiance, and omit
    // glass/tonemap output transforms. No water decision is replaced here.
    const start = shade3Program.indexOf('  // Opaques d\'abord');
    const end = shade3Program.indexOf('  // Une caméra immergée', start);
    let code = shade3Program.slice(0, start) + `
      tHit = R.vp[0].x; col = vec3f(0.6, 0.5, 0.4);
      var contactBodyDepth = 1e7; var contactBodyMask = 0.0;
      let tOpaque = tHit; let colOpaque = col;
    ` + shade3Program.slice(end);
    code = code.replace('col = applyGlass(ro, rd, bmin, bmax, tGlass, tHit, col);', '')
      .replace('if (S.view == 0u) { col = filmicOut(col); }', '');
    const module = device.createShaderModule({ code });
    const diagnostics = [...(await module.getCompilationInfo()).messages].filter(m => m.type === 'error').map(m => m.message);
    if (diagnostics.length) throw new Error(diagnostics.join('\n'));
    // Explicit layouts match the renderer. Dummy scene data has zero counts;
    // none of those allocations substitutes a decision in the water shader.
    const bindingSpecs = [...code.matchAll(/@group\((\d+)\) @binding\((\d+)\) var(?:<([^>]+)>)?\s+\w+\s*:\s*([^;]+);/g)];
    const groups = [[], []];
    const resources = [[], []];
    const owned = [];
    const buf = (data, usage) => {
      const b = device.createBuffer({ size: Math.max(256, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, data); owned.push(b); return b;
    };
    const camera = new Float32Array(36); camera[0] = 300; camera.set([200, 50, 0, 0.5], 16);
    camera.set([0, 0, 1, 1], 20); camera.set([0, 1, 0, 1], 24); camera.set([-1, 0, 0, 1], 28);
    const env = new Float32Array(32); env.set([-100, 0, -100, 1], 4); env.set([100, 200, 100, 0], 8);
    env.set([0, 45, 1, 0], 12); env.set([1, 0.4, 0, 0], 16); env.set([2, 100, 1, 100], 24);
    const params = new Float32Array(16); params.set([0, 0, 20, 15, 1, 1, 1, 1, 1, 0, 1, 0.01, 0.0048, 0.0022, 1.33, 0]);
    const uniforms = { 0: camera, 4: env, 8: params };
    const fields = new Map();
    for (const spec of bindingSpecs) {
      const group = Number(spec[1]), binding = Number(spec[2]), storage = spec[3], type = spec[4];
      const entry = { binding, visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE };
      let resource;
      if (storage) {
        entry.buffer = { type: storage === 'uniform' ? 'uniform' : 'read-only-storage' };
        resource = { buffer: buf(group === 0 && uniforms[binding] ? uniforms[binding] : new Float32Array(256), storage === 'uniform' ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE) };
      } else if (type === 'sampler') {
        entry.sampler = {}; resource = device.createSampler();
      } else {
        const array = type.includes('array');
        entry.texture = { viewDimension: array ? '2d-array' : '2d' };
        const texture = device.createTexture({ size: [1, 1, array ? 2 : 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        resource = texture.createView({ dimension: array ? '2d-array' : '2d' });
        owned.push(texture);
        if (group === 0) fields.set(binding, texture);
      }
      groups[group].push(entry); resources[group].push({ binding, resource });
    }
    const layouts = groups.map(entries => device.createBindGroupLayout({ entries }));
    const pipeline = await device.createRenderPipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: layouts }), vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] }, primitive: { topology: 'triangle-strip' } });
    const bindGroups = resources.map((entries, i) => device.createBindGroup({ layout: layouts[i], entries }));
    const target = device.createTexture({ size: [1, 1], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const readback = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const pixel = async depth => {
      // 150 and zero are exactly representable half floats.
      for (const binding of [2, 3]) device.queue.writeTexture({ texture: fields.get(binding) }, new Uint16Array([depth ? 0x58b0 : 0, 0, 0, 0]), { bytesPerRow: 8 }, [1, 1]);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.draw(4); pass.end();
      encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow: 256 }, [1, 1]);
      device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const result = [...new Float32Array(readback.getMappedRange().slice(0, 16))]; readback.unmap(); return result;
    };
    const candidate = await pixel(150), empty = await pixel(0);
    const expected = [0.6, 0.5, 0.4].map((c, i) => c * Math.exp(-[0.010, 0.0048, 0.0022][i] * 200) + [0.018, 0.085, 0.145][i] * (1 - Math.exp(-[0.010, 0.0048, 0.0022][i] * 200)));
    const difference = Math.max(...candidate.slice(0, 3).map((c, i) => Math.abs(c - empty[i])));
    const oracleError = Math.max(...empty.slice(0, 3).map((c, i) => Math.abs(c - expected[i])));
    camera[0] = 125; device.queue.writeBuffer(resources[0].find(e => e.binding === 0).resource.buffer, 0, camera);
    const occludedCandidate = await pixel(150), occludedEmpty = await pixel(0);
    const occludedExpected = [0.6, 0.5, 0.4].map((c, i) => c * Math.exp(-[0.010, 0.0048, 0.0022][i] * 25) + [0.018, 0.085, 0.145][i] * (1 - Math.exp(-[0.010, 0.0048, 0.0022][i] * 25)));
    const occludedError = Math.max(...occludedExpected.map((v, i) => Math.max(Math.abs(occludedCandidate[i] - v), Math.abs(occludedEmpty[i] - v))));
    // Execute the exact optical prefix from production termRefract, without
    // replacing any medium/normal/eta decision by a fixture implementation.
    const refractStart = code.indexOf('fn termRefract(');
    const opticalPrefix = code.includes('fn resolveWaterInterface(')
      ? `let optical = resolveWaterInterface(world, n, rd, bmin, bmax); let rdir = optical.direction; let k = optical.k; let eta = optical.eta; let ndi = optical.cosI; let waterToAir = optical.waterToAir;`
      : code.slice(code.indexOf('{', refractStart) + 1, code.indexOf('  if (fromBelow) {', refractStart));
    const opticalCode = code + `
      @group(2) @binding(0) var<storage, read_write> probeResult: array<vec4f>;
      fn opticalProbe(world: vec3f, n: vec3f, rd: vec3f, bmin: vec3f, bmax: vec3f, uv: vec2f) -> vec4f {
        ${opticalPrefix}
        probeResult[1] = vec4f(eta, ndi, select(0.0, 1.0, waterToAir), select(0.0, 1.0, camUnderwater(R.camPos.xyz, bmin, bmax)));
        return vec4f(rdir, k);
      }
      @compute @workgroup_size(1) fn probe() {
        probeResult[0] = opticalProbe(R.right.xyz, R.up.xyz, R.fwd.xyz, ENV.bmin.xyz, ENV.bmax.xyz, vec2f(0.5));
      }
    `;
    const opticalModule = device.createShaderModule({ code: opticalCode });
    const opticalLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }] });
    const opticalPipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [...layouts, opticalLayout] }), compute: { module: opticalModule, entryPoint: 'probe' } });
    const opticalBuffer = buf(new Float32Array(8), GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
    const opticalGroup = device.createBindGroup({ layout: opticalLayout, entries: [{ binding: 0, resource: { buffer: opticalBuffer } }] });
    const opticalFixtures = [];
    for (const side of ['above', 'reconstructed-top', 'inside-below', 'outside-below', 'airborne-below']) for (const angle of [0, 40, 50, 80]) {
      const below = side !== 'above' && side !== 'reconstructed-top', theta = angle * Math.PI / 180;
      camera.set([side === 'outside-below' ? 200 : 0, below ? 50 : 150, 0, 0.5], 16);
      camera.set([0, side === 'airborne-below' ? 150 : side === 'reconstructed-top' ? 95 : 100, 0, 1], 20);
      camera.set([0, below ? -1 : 1, 0, 1], 24);
      camera.set([Math.sin(theta), (below ? 1 : -1) * Math.cos(theta), 0, 1], 28);
      device.queue.writeBuffer(resources[0].find(e => e.binding === 0).resource.buffer, 0, camera);
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(opticalPipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.setBindGroup(2, opticalGroup); pass.dispatchWorkgroups(1); pass.end();
      encoder.copyBufferToBuffer(opticalBuffer, 0, readback, 0, 32); device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ);
      const actual = [...new Float32Array(readback.getMappedRange().slice(0, 32))]; readback.unmap();
      const expectedEta = below && side !== 'airborne-below' ? 1.33 : 1 / 1.33;
      const expectedK = 1 - expectedEta ** 2 * Math.sin(theta) ** 2;
      // Independent Snell oracle: conserve tangential wave vector; derive the
      // perpendicular component from unit length, or reflect under TIR.
      const tangent = expectedK >= 0 ? expectedEta * Math.sin(theta) : Math.sin(theta);
      const perpendicular = expectedK >= 0 ? Math.sqrt(expectedK) : Math.cos(theta);
      const expectedRay = [tangent, (expectedK >= 0 ? (below ? 1 : -1) : (below ? -1 : 1)) * perpendicular, 0];
      const error = Math.max(Math.abs(actual[4] - expectedEta), Math.abs(actual[3] - expectedK), ...expectedRay.map((v, i) => Math.abs(v - actual[i])));
      opticalFixtures.push({ side, angle, actual, expectedEta, expectedK, expectedRay, error, passed: error < 1e-5 });
    }
    const cameraFixtures = [];
    for (const waveHeight of [0, 10]) for (const delta of [-0.001, 0, 0.001]) {
      const surfaceY = 100 + waveHeight;
      const state = new Float32Array(8); for (const offset of [0, 2, 4, 6]) state[offset] = waveHeight;
      device.queue.writeBuffer(resources[0].find(e => e.binding === 17).resource.buffer, 0, state);
      camera.set([0, surfaceY + delta, 0, 0.5], 16); camera.set([0, surfaceY, 0, 1], 20);
      camera.set([0, -1, 0, 1], 24); camera.set([0, 1, 0, 1], 28);
      device.queue.writeBuffer(resources[0].find(e => e.binding === 0).resource.buffer, 0, camera);
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(opticalPipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.setBindGroup(2, opticalGroup); pass.dispatchWorkgroups(1); pass.end();
      encoder.copyBufferToBuffer(opticalBuffer, 0, readback, 0, 32); device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const actual = [...new Float32Array(readback.getMappedRange().slice(0, 32))]; readback.unmap();
      cameraFixtures.push({ waveHeight, delta, actualUnderwater: actual[7] === 1, expectedUnderwater: delta < 0, passed: (actual[7] === 1) === (delta < 0) });
    }
    device.queue.writeBuffer(resources[0].find(e => e.binding === 17).resource.buffer, 0, new Float32Array(8));
    // Geometry witness through the REAL termRefract. Neutral diagnostic
    // materials identify its first hit independently of lighting aesthetics.
    const replaceFunctionBody = (source, name, body) => {
      const begin = source.indexOf('{', source.indexOf(`fn ${name}(`));
      let depth = 1, end = begin + 1;
      while (depth) { if (source[end] === '{') depth++; if (source[end] === '}') depth--; end++; }
      return source.slice(0, begin + 1) + body + source.slice(end - 1);
    };
    let transmissionCode = replaceFunctionBody(code, 'sky', ' return vec3f(0.02, 0.03, 0.04); ');
    transmissionCode = replaceFunctionBody(transmissionCode, 'pbrMaterialView', ' return vec3f(0.8, 0.2, 0.1); ');
    transmissionCode = replaceFunctionBody(transmissionCode, 'sceneAssetMaterial', ' return hit.color; ');
    transmissionCode += `
      @group(2) @binding(0) var<storage, read_write> probeResult: array<vec4f>;
      @compute @workgroup_size(1) fn transmissionProbe() {
        probeResult[0] = vec4f(termRefract(vec3f(0.0, 100.0, 0.0), vec3f(0.0, -1.0, 0.0), vec3f(0.0, 1.0, 0.0), ENV.bmin.xyz, ENV.bmax.xyz, vec2f(0.5)), 1.0);
      }
    `;
    const transmissionModule = device.createShaderModule({ code: transmissionCode });
    const transmissionPipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [...layouts, opticalLayout] }), compute: { module: transmissionModule, entryPoint: 'transmissionProbe' } });
    const sceneBuffer = (group, binding) => resources[group].find(e => e.binding === binding).resource.buffer;
    const body = new Float32Array(16); body.set([0, 150, 0, -10]); body[15] = 1;
    device.queue.writeBuffer(sceneBuffer(0, 5), 0, body);
    camera.set([0, 50, 0, 0.5], 16); env[20] = 1; env[16] = 0; env[17] = 0;
    device.queue.writeBuffer(sceneBuffer(0, 0), 0, camera); device.queue.writeBuffer(sceneBuffer(0, 4), 0, env);
    const transmissionFixtures = [];
    for (const frameY of [null, 120, 180]) {
      const tap = new Float32Array(24); tap.set([0, 0, 0, frameY === null ? 0 : 1], 8); tap.set([1, 1, 1, 0], 12); tap.set([0, 0, 0, 1], 16);
      device.queue.writeBuffer(sceneBuffer(1, 2), 0, tap);
      if (frameY !== null) {
        const node = new ArrayBuffer(32); new Float32Array(node).set([-20, frameY, -20, 0, 20, frameY, 20, 0]); new DataView(node).setUint32(28, 1, true);
        const tri = new Float32Array(32); tri.set([-20, frameY, -20, 1]); tri.set([20, frameY, -20, 1], 4); tri.set([0, frameY, 20, 1], 8);
        for (const offset of [12, 16, 20]) tri.set([0, -1, 0, 0], offset); tri.set([0.1, 0.7, 0.2, 0.5], 24);
        device.queue.writeBuffer(sceneBuffer(1, 0), 0, node); device.queue.writeBuffer(sceneBuffer(1, 1), 0, tri);
      }
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(transmissionPipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.setBindGroup(2, opticalGroup); pass.dispatchWorkgroups(1); pass.end();
      encoder.copyBufferToBuffer(opticalBuffer, 0, readback, 0, 16); device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const actual = [...new Float32Array(readback.getMappedRange().slice(0, 16))]; readback.unmap();
      // Independent geometric oracle: sphere's first ray hit at y=140;
      // triangle plane competes at y=120 or y=180. Both are in the air.
      const expected = frameY === 120 ? [0.1, 0.7, 0.2] : [0.8, 0.2, 0.1];
      const error = Math.max(...expected.map((v, i) => Math.abs(actual[i] - v)));
      transmissionFixtures.push({ frameY, sphereFirstHitY: 140, actual, expected, error, passed: error < 1e-5 });
    }
    const foamModule = device.createShaderModule({ code: code + `
      @group(2) @binding(0) var<storage, read_write> probeResult: array<vec4f>;
      @compute @workgroup_size(1) fn foamProbe() {
        probeResult[0] = vec4f(cutPlaneFoam(R.right.xyz, ENV.bmin.xyz, ENV.bmax.xyz), 0.0, 0.0, 1.0);
      }
    ` });
    const foamPipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [...layouts, opticalLayout] }), compute: { module: foamModule, entryPoint: 'foamProbe' } });
    camera.set([-200, 50, 0, 0.5], 16); env[14] = 0;
    device.queue.writeBuffer(sceneBuffer(0, 4), 0, env);
    const foamFixtures = [];
    for (const waveHeight of [0, 10]) for (const relativeY of [-95, -50, -18, -5, 0, 5, 18, 50]) {
      const worldY = 100 + waveHeight + relativeY;
      const state = new Float32Array(8); for (const offset of [0, 2, 4, 6]) state[offset] = waveHeight;
      device.queue.writeBuffer(sceneBuffer(0, 17), 0, state);
      camera.set([-100, worldY, 0, 1], 20); device.queue.writeBuffer(sceneBuffer(0, 0), 0, camera);
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(foamPipeline); bindGroups.forEach((g, i) => pass.setBindGroup(i, g)); pass.setBindGroup(2, opticalGroup); pass.dispatchWorkgroups(1); pass.end();
      encoder.copyBufferToBuffer(opticalBuffer, 0, readback, 0, 16); device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const actual = new Float32Array(readback.getMappedRange().slice(0, 16))[0]; readback.unmap();
      const u = Math.max(0, Math.min(1, (Math.abs(relativeY) - 5) / 13));
      const expected = 1 - u * u * (3 - 2 * u), error = Math.abs(actual - expected);
      foamFixtures.push({ waveHeight, worldY, relativeY, actual, expected, error, passed: error < 1e-5 });
    }
    await device.queue.onSubmittedWorkDone();
    owned.forEach(o => o.destroy()); target.destroy(); readback.destroy(); device.destroy();
    return { source: shade3Program, adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture, device: adapter.info.device, description: adapter.info.description, isFallbackAdapter: adapter.info.isFallbackAdapter }, errors, fixture: { eye: [200, 50, 0], ray: [-1, 0, 0], opaqueDistance: 300, expectedPath: 200, candidate, empty, expected, difference, oracleError }, occludedFixture: { opaqueDistance: 125, particleDistance: 150, expectedPath: 25, candidate: occludedCandidate, empty: occludedEmpty, expected: occludedExpected, error: occludedError, passed: occludedError < 1e-5 }, opticalFixtures, cameraFixtures, transmissionFixtures, foamFixtures, passed: difference < 1e-5 && oracleError < 1e-5 && occludedError < 1e-5 && opticalFixtures.every(f => f.passed) && cameraFixtures.every(f => f.passed) && transmissionFixtures.every(f => f.passed) && foamFixtures.every(f => f.passed) && errors.length === 0 };
  });
  report.shaderSha256 = createHash('sha256').update(report.source).digest('hex'); delete report.source;
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); process.exitCode = report.passed ? 0 : 1;
} finally { await browser.close(); }
