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
  const data = await page.evaluate(async () => {
    const sim = __simRef(),
      r = filmCamera(),
      d = r.device;
    const { descriptor, code } = window.shadeSource(r);
    if (!d.features.has('timestamp-query')) throw Error('GPU timestamps unavailable');
    const hex = (buf) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
    const sha = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
    const start = code.indexOf('@fragment fn fs(');
    if (start < 0) throw Error('Fragment entry absent');
    const head = code.slice(0, start);
    const fragment = code.slice(start);
    const replace = (src, before, after) => {
      if (src.split(before).length !== 2) throw Error('Unexpected marker: ' + before.slice(0, 100));
      return src.replace(before, after);
    };
    function variant(mask) {
      let s = fragment;
      if (mask === 8) {
        const a = s.indexOf('  if (!fromBelow && !invisibleTank()) {');
        const b = s.indexOf('  // L4', a);
        if (a < 0 || b < 0) throw Error('Unknown primary material block');
        const primary = s.slice(a, b);
        const shading = /^(\s*)col = [^;]+;/gm;
        if (Array.from(primary.matchAll(shading)).length !== 7) throw Error('Unknown primary material assignments');
        s = s.slice(0, a) + primary.replace(shading, '$1col = vec3f(0.38, 0.42, 0.44);') + s.slice(b);
      }
      if (mask & 1) {
        s = replace(
          s,
          '  if (!fromBelow && !invisibleTank()) {',
          '  if (false && !fromBelow && !invisibleTank()) {',
        );
        const a = s.indexOf('  let nBody = bodyCount();');
        const b = s.indexOf('  // L4', a);
        if (a < 0 || b < 0) throw Error('Unknown primary hit block');
        s = s.slice(0, a) + '  if(false){\n' + s.slice(a, b) + '  }\n' + s.slice(b);
      }
      if (mask & 2) {
        const a = s.indexOf('    let refr2 = termRefractResolved('),
          b = s.indexOf('\n', a);
        if (a < 0 || b < 0) throw Error('Unknown refraction');
        s = s.slice(0, a) + '    let refr2 = vec3f(0.0);' + s.slice(b);
      }
      if (mask & 4) {
        s = replace(s, 'let spec2 = termSpecular(n, V);', 'let spec2 = vec3f(0.0);');
        const a = s.indexOf('    var ssr: vec3f;'),
          b = s.indexOf('    if (S.view == 21u)', a);
        if (a < 0 || b < 0) throw Error('Unknown reflection block');
        s = s.slice(0, a) + '    let ssr = vec3f(0.0);\n' + s.slice(b);
        s = replace(s, '      wcol += lampSpec(world, n, rd) * Fcl;', '');
      }
      return head + s;
    }
    d.pushErrorScope('validation');
    const pipes = [r.pipeShade];
    for (let mask = 1; mask <= 8; mask++) {
      const module = d.createShaderModule({ label: 'Diagnostic shade ' + mask, code: variant(mask) });
      pipes.push(
        await d.createRenderPipelineAsync({
          ...descriptor,
          label: 'Diagnostic shade ' + mask,
          vertex: { ...descriptor.vertex, module },
          fragment: { ...descriptor.fragment, module },
        }),
      );
    }
    const format = descriptor.fragment.targets[0].format;
    const size = [r.bw, r.bh];
    const colors = Array.from({ length: 2 }, () =>
      d.createTexture({ size, format, usage: GPUTextureUsage.RENDER_ATTACHMENT }),
    );
    const views = colors.map((t) => t.createView());
    const sequence = [0, 1, 6, 3, 8, 4, 5, 2, 7, 0, 7, 2, 5, 4, 8, 3, 6, 1];
    const bytes = sequence.length * 16;
    const qs = d.createQuerySet({ type: 'timestamp', count: sequence.length * 2 });
    const resolve = d.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const staging = d.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const ww = d.createBuffer({
      size: sim.wwBuf.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    async function replay(index) {
      const command = d.createCommandEncoder();
      const masks = sequence.map((_, i) => sequence[(i + index) % sequence.length]);
      for (const [i, mask] of masks.entries()) {
        const p = command.beginRenderPass({
          colorAttachments: views.map((view, j) => ({
            view,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: j === 0 ? [0.02, 0.03, 0.05, 1] : [65504, 0, 0, 0],
          })),
          timestampWrites: { querySet: qs, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 },
        });
        p.setPipeline(pipes[mask]);
        p.setBindGroup(0, r.bgShade);
        p.setBindGroup(1, r.sceneAsset.bindGroup);
        p.draw(4);
        p.end();
      }
      command.resolveQuerySet(qs, 0, masks.length * 2, resolve, 0);
      command.copyBufferToBuffer(resolve, 0, staging, 0, bytes);
      command.copyBufferToBuffer(sim.wwBuf, 0, ww, 0, ww.size);
      d.queue.submit([command.finish()]);
      await Promise.all([staging.mapAsync(GPUMapMode.READ), ww.mapAsync(GPUMapMode.READ)]);
      const stamps = new BigUint64Array(staging.getMappedRange());
      const samples = masks.map((mask, i) => ({ mask, ms: Number(stamps[i * 2 + 1] - stamps[i * 2]) / 1e6 }));
      const records = new Float32Array(ww.getMappedRange());
      let rim = 0;
      for (let i = 0; i < records.length; i += 8) if (records[i + 3] > 0.02 && records[i + 7] < 0) rim++;
      staging.unmap();
      ww.unmap();
      if (samples.some((x) => x.ms <= 0)) throw Error('Invalid timestamps');
      return { samples, rim };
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
      await replay(0); // Compile and warm the diagnostic pipelines before the first measured state.
      const frames = [];
      for (let i = 0; i < 36; i++) {
        await __ink3D.advance(1);
        const native = (await r.readGpuProfile())?.find((x) => x.name === 'shade')?.ms;
        if (!native) throw Error('Production timestamp absent at frame ' + i);
        const { samples, rim } = await replay(i);
        if (size[0] !== r.bw || size[1] !== r.bh) throw Error('Render size changed');
        frames.push({ frame: i + 1, samples, rim, native, board: [board.x, board.y, board.z] });
      }
      const error = await d.popErrorScope();
      if (error) throw Error(error.message);
      const health = __gpuHealth();
      if (health.rendererError || health.simulationError || health.fatalGpuError)
        throw Error(JSON.stringify(health));
      if (!frames.some((x) => x.rim > 0)) throw Error('Board impact not observed');
      return {
        sha,
        adapter: {
          vendor: __gpuAdapter?.info?.vendor,
          architecture: __gpuAdapter?.info?.architecture,
          fallback: __gpuAdapter?.info?.isFallbackAdapter,
        },
        driver: health.rendererKind,
        size,
        level,
        health,
        frames,
      };
    } finally {
      qs.destroy();
      resolve.destroy();
      staging.destroy();
      ww.destroy();
      colors.forEach((t) => t.destroy());
    }
  });
  await writeFile(process.argv[3], JSON.stringify(data, null, 2) + '\n');
} finally {
  await browser.close();
}
