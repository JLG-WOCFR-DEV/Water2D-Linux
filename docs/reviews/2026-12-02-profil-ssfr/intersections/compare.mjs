import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
const local = createRequire(process.cwd() + '/package.json');
const { chromium } = local('playwright');
const { webgpuLaunchOptions } = await import(process.cwd() + '/scripts/webgpuLaunch.mjs');
const opts = webgpuLaunchOptions({});
const browser = await chromium.launch(opts);

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => {
    let x = 3275483;
    Math.random = () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  });
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) console.log(m.type(), m.text().slice(0, 200));
  });
  page.on('pageerror', (err) => console.log('PAGE', err.message));
  await page.route('http://127.0.0.1:9411/**', async (route) => {
    const u = new URL(route.request().url());
    const rel = decodeURIComponent(u.pathname).slice(1) || 'index.html';
    try {
      let data = await readFile(path.join(process.argv[2], rel));
      if (rel.startsWith('assets/main3d-') && rel.endsWith('.js')) {
        const js = data.toString();
        const rx = js.match(/([\w$]+)\.yaw=\.08,[\w$]+\.pitch=\.36/);
        if (!rx) throw Error('camera lookup');
        data = Buffer.from(
          js.replace('window.__simRef=()=>', 'window.filmCamera=()=>' + rx[1] + ';window.__simRef=()=>'),
        );
      }
      const mime = {
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.html': 'text/html',
        '.json': 'application/json',
        '.glb': 'model/gltf-binary',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
      }[path.extname(rel)];
      await route.fulfill({ body: data, contentType: mime || 'application/octet-stream' });
    } catch (e) {
      console.log('asset', rel, String(e));
      await route.fulfill({ status: 404 });
    }
  });
  await page.addInitScript(() => {
    const device = GPUDevice.prototype;
    const modules = new WeakMap();
    const pipelines = new WeakMap();
    const makeModule = device.createShaderModule,
      makePipe = device.createRenderPipeline;
    device.createShaderModule = function (descriptor) {
      const result = makeModule.call(this, descriptor);
      if (descriptor.label === 'ssfr.shade') modules.set(result, descriptor.code);
      return result;
    };
    device.createRenderPipeline = function (descriptor) {
      const result = makePipe.call(this, descriptor);
      if (descriptor.label === 'ssfr.shade') {
        const code = modules.get(descriptor.fragment.module);
        if (!code) throw Error('Missing production shader');
        pipelines.set(result, { descriptor, code });
      }
      return result;
    };
    window.shadeSource = (renderer) => pipelines.get(renderer.pipeShade);
  });
  await page.goto('http://127.0.0.1:9411/?mode=3d&renderer=ssfr&pcount=4000&debug&prof=1');
  await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 12, null, { timeout: 60000 });
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => __gpuHealth().paused && !__gpuHealth().queuePending);
  const previous = await readFile(process.argv[4], 'utf8');
  const data = await page.evaluate(async (previous) => {
    const sim = __simRef();
    const renderer = filmCamera();
    const device = renderer.device;
    const { descriptor, code } = window.shadeSource(renderer);
    if (!device.features.has('timestamp-query')) throw Error('GPU timestamps unavailable');
    const start = code.indexOf('fn tapBoxHit');
    const end = code.indexOf('fn tapSurface(', start);
    if (start < 0 || end < 0 || code.slice(start, end) === previous) throw Error('Inactive A/B replacement');
    const baseline = code.slice(0, start) + previous + code.slice(end);
    const hash = async (input) =>
      Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))),
        (value) => value.toString(16).padStart(2, '0'),
      ).join('');
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ label: 'Previously shipped mesh traversal', code: baseline });
    const oldPipeline = await device.createRenderPipelineAsync({
      ...descriptor,
      label: 'Previously shipped shade',
      vertex: { ...descriptor.vertex, module },
      fragment: { ...descriptor.fragment, module },
    });
    const pipelines = [oldPipeline, renderer.pipeShade];
    const format = descriptor.fragment.targets[0].format;
    const size = [renderer.bw, renderer.bh];
    const colors = Array.from({ length: 4 }, () =>
      device.createTexture({
        size,
        format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      }),
    );
    const views = colors.map((texture) => texture.createView());
    const comparison = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    const comparator = device.createComputePipeline({
      layout: 'auto',
      compute: {
        entryPoint: 'main',
        module: device.createShaderModule({
          code: `@group(0) @binding(0) var beforeCol: texture_2d<f32>;
       @group(0) @binding(1) var beforeDepth: texture_2d<f32>;
       @group(0) @binding(2) var afterCol: texture_2d<f32>;
       @group(0) @binding(3) var afterDepth: texture_2d<f32>;
       @group(0) @binding(4) var<storage, read_write> stats: array<atomic<u32>,4>;
       @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id: vec3u) {
         if (any(id.xy >= textureDimensions(beforeCol))) { return; }
         let xy = vec2i(id.xy);
         let a = textureLoad(beforeCol,xy,0);
         let b = textureLoad(afterCol,xy,0);
         let c = textureLoad(beforeDepth,xy,0);
         let d = textureLoad(afterDepth,xy,0);
         if (any(bitcast<vec4u>(a) != bitcast<vec4u>(b))) {
           atomicAdd(&stats[0],1);
           let e = abs(a-b);
           atomicMax(&stats[1],bitcast<u32>(max(max(e.x,e.y),max(e.z,e.w))));
         }
         if (any(bitcast<vec4u>(c) != bitcast<vec4u>(d))) {
           atomicAdd(&stats[2],1);
           atomicMax(&stats[3],bitcast<u32>(abs(c.x-d.x)));
         }
       }`,
        }),
      },
    });
    const compareGroup = device.createBindGroup({
      layout: comparator.getBindGroupLayout(0),
      entries: [
        ...views.map((view, binding) => ({ binding, resource: view })),
        { binding: 4, resource: { buffer: comparison } },
      ],
    });
    const sequence = [0, 1, 1, 0, 1, 0, 0, 1];
    const bytes = sequence.length * 16;
    const queries = device.createQuerySet({ type: 'timestamp', count: sequence.length * 2 });
    const resolved = device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const staging = device.createBuffer({
      size: bytes + 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const foam = device.createBuffer({
      size: sim.wwBuf.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    async function replay(index) {
      const command = device.createCommandEncoder();
      const order = sequence.map((_, i) => sequence[(i + index) % sequence.length]);
      for (const [i, version] of order.entries()) {
        const attachment = version * 2;
        const pass = command.beginRenderPass({
          colorAttachments: [
            { view: views[attachment], loadOp: 'clear', storeOp: 'store', clearValue: [0.02, 0.03, 0.05, 1] },
            { view: views[attachment + 1], loadOp: 'clear', storeOp: 'store', clearValue: [65504, 0, 0, 0] },
          ],
          timestampWrites: {
            querySet: queries,
            beginningOfPassWriteIndex: i * 2,
            endOfPassWriteIndex: i * 2 + 1,
          },
        });
        pass.setPipeline(pipelines[version]);
        pass.setBindGroup(0, renderer.bgShade);
        pass.setBindGroup(1, renderer.sceneAsset.bindGroup);
        pass.draw(4);
        pass.end();
      }
      command.clearBuffer(comparison);
      const cmp = command.beginComputePass();
      cmp.setPipeline(comparator);
      cmp.setBindGroup(0, compareGroup);
      cmp.dispatchWorkgroups(Math.ceil(size[0] / 8), Math.ceil(size[1] / 8));
      cmp.end();
      command.resolveQuerySet(queries, 0, order.length * 2, resolved, 0);
      command.copyBufferToBuffer(resolved, 0, staging, 0, bytes);
      command.copyBufferToBuffer(comparison, 0, staging, bytes, 16);
      command.copyBufferToBuffer(sim.wwBuf, 0, foam, 0, foam.size);
      device.queue.submit([command.finish()]);
      await Promise.all([staging.mapAsync(GPUMapMode.READ), foam.mapAsync(GPUMapMode.READ)]);
      const mapped = staging.getMappedRange();
      const times = new BigUint64Array(mapped, 0, order.length * 2);
      const stats = new Uint32Array(mapped, bytes, 4),
        errors = new Float32Array(mapped, bytes, 4);
      const frames = order.map((version, i) => ({
        version,
        ms: Number(times[2 * i + 1] - times[2 * i]) / 1e6,
      }));
      if (frames.some((frame) => frame.ms <= 0)) throw Error('Invalid timestamps');
      const vertices = new Float32Array(foam.getMappedRange());
      let rim = 0;
      for (let i = 0; i < vertices.length; i += 8) if (vertices[i + 3] > 0.02 && vertices[i + 7] < 0) rim++;
      const parity = {
        colorPixels: stats[0],
        colorMax: errors[1],
        depthPixels: stats[2],
        depthMax: errors[3],
      };
      staging.unmap();
      foam.unmap();
      return { frames, rim, parity };
    }
    async function compareFinalImage() {
      const images = [];
      try {
        for (const pipeline of pipelines) {
          renderer.pipeShade = pipeline;
          renderer.temporalValid = false;
          renderer.temporalFrame = 0;
          images.push(await __ink3D.capture());
        }
      } finally {
        renderer.pipeShade = pipelines[1];
      }
      const [a, b] = images;
      if (a.width !== b.width || a.height !== b.height) throw Error('Mismatched final image dimensions');
      let pixels = 0,
        maximum = 0;
      for (let i = 0; i < a.rgba.length; i += 4) {
        let diff = 0;
        for (let c = 0; c < 4; c++) diff = Math.max(diff, Math.abs(a.rgba[i + c] - b.rgba[i + c]));
        if (diff > 0) pixels++;
        maximum = Math.max(maximum, diff);
      }
      return { pixels, maximum };
    }
    try {
      sim.tap.on = false;
      sim.pour = null;
      sim.bodies.length = 0;
      sim._bodyDirty = true;
      sim.clearRocks();
      await __ink3D.reset(1);
      await __ink3D.advance(24);
      await sim.syncTelemetry();
      const level = sim.measuredWaterLevel;
      const board = sim.dropBody(2, 0, level + 37, -19);
      Object.assign(board, {
        vy: -160,
        vz: 138,
        qz: Math.sin((25 * Math.PI) / 360),
        qw: Math.cos((25 * Math.PI) / 360),
      });
      await replay(0);
      const states = [],
        finalImages = [];
      for (let i = 0; i < 36; i++) {
        await __ink3D.advance(1);
        const native = (await renderer.readGpuProfile())?.find((x) => x.name === 'shade')?.ms;
        if (!native || renderer.bw !== size[0] || renderer.bh !== size[1])
          throw Error('Invalid production frame');
        states.push({ frame: i + 1, native, ...(await replay(i)) });
        if ([8, 11, 15, 34].includes(i)) finalImages.push({ frame: i + 1, ...(await compareFinalImage()) });
      }
      const originalCamera = { yaw: renderer.yaw, pitch: renderer.pitch, flyEye: renderer.flyEye };
      const cameraChecks = [];
      for (const [name, pose] of [
        ['face', { yaw: 0, pitch: 0 }],
        ['côté', { yaw: Math.PI / 2, pitch: 0 }],
        ['depuis l’eau', { yaw: 0, pitch: 0, flyEye: [0, level - 24, 35] }],
      ]) {
        Object.assign(renderer, originalCamera, pose);
        await __ink3D.capture();
        cameraChecks.push({ name, shade: (await replay(0)).parity, final: await compareFinalImage() });
      }
      Object.assign(renderer, originalCamera);
      const validation = await device.popErrorScope();
      if (validation) throw Error(validation.message);
      const health = __gpuHealth();
      if (
        health.rendererError ||
        health.simulationError ||
        health.fatalGpuError ||
        !states.some((state) => state.rim > 0)
      )
        throw Error(JSON.stringify(health));
      const info = __gpuAdapter?.info;
      return {
        shaBefore: await hash(baseline),
        shaAfter: await hash(code),
        adapter: info && {
          vendor: info.vendor,
          architecture: info.architecture,
          fallback: info.isFallbackAdapter,
        },
        size,
        level,
        health,
        states,
        finalImages,
        cameraChecks,
      };
    } finally {
      colors.forEach((texture) => texture.destroy());
      queries.destroy();
      resolved.destroy();
      staging.destroy();
      comparison.destroy();
      foam.destroy();
    }
  }, previous);
  await writeFile(process.argv[3], JSON.stringify(data, null, 2) + '\n');
} finally {
  await browser.close();
}
