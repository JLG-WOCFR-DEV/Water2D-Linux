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
    const write = GPUQueue.prototype.writeBuffer;
    GPUQueue.prototype.writeBuffer = function (buffer, offset, data, ...rest) {
      if (buffer.label === 'tap.bvh' && offset === 0 && data instanceof ArrayBuffer) {
        window.auditMeshNodes = data.slice(0);
      }
      return write.call(this, buffer, offset, data, ...rest);
    };
  });
  await page.goto('http://127.0.0.1:9411/?mode=3d&renderer=ssfr&pcount=4000&debug');
  await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 2, null, { timeout: 60000 });
  await page.locator('#o_pause').click();
  await page.waitForFunction(() => __gpuHealth().paused && !__gpuHealth().queuePending);
  const data = await page.evaluate(async () => {
    const renderer = filmCamera(),
      sim = __simRef();
    const [first, end] = renderer.sceneAsset.ranges[1];
    const raw = window.auditMeshNodes;
    if (!raw || !(first < end && end <= raw.byteLength / 32)) throw Error('Missing frame BVH');
    const nodes = new Float32Array(raw);
    const indices = new Uint32Array(raw);
    function split(index, depth, cut) {
      const offset = index * 8;
      if (depth === 0 || indices[offset + 3] !== 0xffffffff) {
        cut.push(offset);
        return;
      }
      const left = index + 1;
      const right = indices[left * 8 + 3] === 0xffffffff ? indices[left * 8 + 7] : left + 1;
      if (right <= left || right >= end) throw Error('Invalid BVH child');
      split(left, depth - 1, cut);
      split(right, depth - 1, cut);
    }
    const original = {
      yaw: renderer.yaw,
      pitch: renderer.pitch,
      flyEye: renderer.flyEye,
      dist: renderer.dist,
    };
    const poses = [];
    for (const [name, pose] of [
      ['lâcher', {}],
      ['face', { yaw: 0, pitch: 0 }],
      ['côté', { yaw: Math.PI / 2, pitch: 0 }],
      ['plongée', { yaw: 0.14, pitch: -0.74, dist: 129 }],
      ['sous l’eau', { yaw: 0, pitch: 0, flyEye: [0, (sim.measuredWaterLevel || 72) - 24, 35] }],
    ]) {
      Object.assign(renderer, original, pose);
      await __ink3D.capture();
      const uniforms = renderer._r3p;
      const transform = renderer.sceneAsset.data;
      const width = renderer.bw,
        height = renderer.bh,
        tileSize = 16;
      const cols = Math.ceil(width / tileSize),
        rows = Math.ceil(height / tileSize);
      const project = (node) => {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        let behind = 0,
          maxDepth = -Infinity;
        for (let mask = 0; mask < 8; mask++) {
          const xyz = [0, 1, 2].map(
            (axis) =>
              nodes[node + axis + (mask & (1 << axis) ? 4 : 0)] * Math.max(0.001, transform[12 + axis]) +
              transform[8 + axis] -
              uniforms[16 + axis],
          );
          const dot = (base) =>
            xyz[0] * uniforms[base] + xyz[1] * uniforms[base + 1] + xyz[2] * uniforms[base + 2];
          const z = dot(28);
          maxDepth = Math.max(maxDepth, z);
          if (z <= 0.01) {
            behind++;
            continue;
          }
          const x = width * 0.5 * (1 + dot(20) / (z * uniforms[19] * uniforms[23]));
          const y = height * 0.5 * (1 - dot(24) / (z * uniforms[19]));
          minX = Math.min(minX, x);
          minY = Math.min(minY, y);
          maxX = Math.max(maxX, x);
          maxY = Math.max(maxY, y);
        }
        if (maxDepth < -0.01) return null;
        if (behind > 0) return [0, 0, cols - 1, rows - 1];
        // Two pixels of margin cover jitter in this exploratory projection.
        return [
          Math.max(0, Math.floor((minX - 2) / tileSize)),
          Math.max(0, Math.floor((minY - 2) / tileSize)),
          Math.min(cols - 1, Math.floor((maxX + 2) / tileSize)),
          Math.min(rows - 1, Math.floor((maxY + 2) / tileSize)),
        ];
      };
      const cuts = [];
      for (const depth of [0, 2, 4, 6, 8]) {
        const cut = [];
        split(first, depth, cut);
        const tiles = new Uint8Array(cols * rows);
        for (const node of cut) {
          const rect = project(node);
          if (!rect) continue;
          for (let y = rect[1]; y <= rect[3]; y++)
            for (let x = rect[0]; x <= rect[2]; x++) tiles[y * cols + x] = 1;
        }
        cuts.push({
          depth,
          boxes: cut.length,
          candidate: tiles.reduce((a, b) => a + b, 0),
          total: tiles.length,
        });
      }
      poses.push({ name, width, height, tileSize, cuts });
    }
    return { nodes: end - first, poses };
  });
  await writeFile(process.argv[3], JSON.stringify(data, null, 2) + '\n');
} finally {
  await browser.close();
}
