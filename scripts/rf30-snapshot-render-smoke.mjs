#!/usr/bin/env node
// RF-30: load the saved binary snapshots and draw their positions/velocities on WebGPU.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw Error(`Missing ${name} value`);
  return value;
};
const base = new URL(option('--base', 'http://127.0.0.1:4186'));
const directory = option('--dir', 'output/snapshots/rf30-2026-10-11');
const outputDir = option('--output-dir', directory);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname) || base.protocol !== 'http:') {
  throw Error('A local Portly-managed HTTP server is required');
}
for (let index = 0; index < args.length; index += 2) {
  if (!['--base', '--dir', '--output-dir'].includes(args[index]) || !args[index + 1] || args[index + 1].startsWith('--')) {
    throw Error('Unknown or incomplete option');
  }
}
const sha256 = data => createHash('sha256').update(data).digest('hex');
const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
if (manifest.schemaVersion !== 1 || manifest.entries?.length !== 6) throw Error('Expected six RF-30 snapshots');
const files = new Map();
for (const entry of manifest.entries) {
  if (!/^[a-z0-9-]+\.bin$/.test(entry.file) || files.has(entry.file)) throw Error('Invalid/duplicate snapshot file');
  const bytes = await readFile(join(directory, entry.file));
  if (bytes.byteLength !== entry.byteLength || sha256(bytes) !== entry.sha256) {
    throw Error(`Snapshot identity mismatch: ${entry.file}`);
  }
  files.set(entry.file, bytes);
}
const browser = await chromium.launch({ headless: true,
  executablePath: process.env.CHROMIUM_BIN || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
  args: ['--enable-unsafe-webgpu'] });
let deadline;
const pageErrors = [], consoleErrors = [], networkErrors = [];
let result;
try {
  const page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('requestfailed', request => networkErrors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => { if (response.status() >= 400) networkErrors.push(`${response.status()} ${response.url()}`); });
  await page.route('**/__rf30-render', route => route.fulfill({ status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body>RF-30 WebGPU renderer</body></html>' }));
  await page.route('**/__rf30-data/*', route => {
    const file = decodeURIComponent(new URL(route.request().url()).pathname.split('/').at(-1));
    const bytes = files.get(file);
    return bytes ? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: bytes })
      : route.fulfill({ status: 404, body: 'unknown snapshot' });
  });
  await page.goto(new URL('/__rf30-render', base).href, { waitUntil: 'load', timeout: 15000 });
  result = await Promise.race([page.evaluate(async names => {
    const { decodeParticleSnapshot } = await import('/src/next/dev/particleSnapshot.ts');
    if (!navigator.gpu) throw Error('WebGPU unavailable');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw Error('GPU adapter unavailable');
    const device = await adapter.requestDevice();
    const gpuErrors = [];
    device.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
    device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
    let scopes = 2;
    try {
      const shader = device.createShaderModule({ code: `
struct Bounds { lo: vec4f, hi: vec4f }
@group(0) @binding(0) var<uniform> bounds: Bounds;
struct VertexOut { @builtin(position) position: vec4f, @location(0) speed: f32 }
@vertex fn vertex(@location(0) p: vec3f, @location(1) radius: f32,
  @location(2) velocity: vec3f) -> VertexOut {
  var output: VertexOut;
  let uv = (p.xy - bounds.lo.xy) / (bounds.hi.xy - bounds.lo.xy);
  output.position = vec4f(uv * vec2f(1.8, 1.8) + vec2f(-0.9, -0.9), 0.0, 1.0);
  output.speed = clamp(length(velocity) / 500.0 + radius / 1000.0, 0.0, 1.0);
  return output;
}
@fragment fn fragment(@location(0) speed: f32) -> @location(0) vec4f {
  return vec4f(0.1 + speed * 0.8, 0.7 - speed * 0.4, 1.0, 1.0);
}` });
      const info = await shader.getCompilationInfo();
      if (info.messages.some(message => message.type === 'error')) {
        throw Error(info.messages.map(message => message.message).join('\n'));
      }
      const pipeline = await device.createRenderPipelineAsync({ layout: 'auto',
        vertex: { module: shader, entryPoint: 'vertex', buffers: [{ arrayStride: 28, stepMode: 'vertex', attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32' },
          { shaderLocation: 2, offset: 16, format: 'float32x3' } ] }] },
        fragment: { module: shader, entryPoint: 'fragment', targets: [{ format: 'rgba8unorm' }] },
        primitive: { topology: 'point-list' } });
      const summaries = [];
      for (const file of names) {
        const response = await fetch(`/__rf30-data/${file}`);
        if (!response.ok) throw Error(`Failed to load ${file}`);
        const snapshot = decodeParticleSnapshot(await response.arrayBuffer());
        const vertex = device.createBuffer({ size: snapshot.records.byteLength,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
        const uniform = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        const target = device.createTexture({ size: [256, 256, 1], format: 'rgba8unorm',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
        const readback = device.createBuffer({ size: 256 * 256 * 4,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        try {
          device.queue.writeBuffer(vertex, 0, snapshot.records);
          device.queue.writeBuffer(uniform, 0, new Float32Array([
            ...snapshot.bounds.min, 0, ...snapshot.bounds.max, 0]));
          const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: { buffer: uniform } }] });
          const encoder = device.createCommandEncoder();
          const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
          pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup); pass.setVertexBuffer(0, vertex);
          pass.draw(snapshot.particleCount); pass.end();
          encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow: 1024 },
            { width: 256, height: 256, depthOrArrayLayers: 1 });
          device.queue.submit([encoder.finish()]);
          await readback.mapAsync(GPUMapMode.READ);
          const pixels = new Uint8ClampedArray(readback.getMappedRange().slice(0));
          readback.unmap();
          let litPixels = 0;
          for (let index = 0; index < pixels.length; index += 4) if (pixels[index + 2] > 0) litPixels++;
          if (litPixels < 1) throw Error(`Empty RF-30 render: ${file}`);
          const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
          canvas.getContext('2d').putImageData(new ImageData(pixels, 256, 256), 0, 0);
          const preview = canvas.toDataURL('image/png').split(',')[1];
          summaries.push({ file, sceneId: snapshot.sceneId, particleCount: snapshot.particleCount,
            litPixels, pointRadius: snapshot.pointRadius, simulatedSeconds: snapshot.simulatedSeconds,
            byteLength: response.headers.get('content-length'), preview });
        } finally { await device.queue.onSubmittedWorkDone(); vertex.destroy(); uniform.destroy(); target.destroy(); readback.destroy(); }
      }
      const validation = await device.popErrorScope(); scopes--;
      const memory = await device.popErrorScope(); scopes--;
      for (const error of [validation, memory]) if (error) gpuErrors.push(error.message);
      if (gpuErrors.length) throw Error(JSON.stringify(gpuErrors));
      return { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
        device: adapter.info.device, description: adapter.info.description }, summaries, gpuErrors };
    } finally {
      await device.queue.onSubmittedWorkDone();
      while (scopes) { await device.popErrorScope(); scopes--; }
      device.destroy();
    }
  }, manifest.entries.map(entry => entry.file)),
  new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('RF-30 render smoke exceeded 120 seconds')), 120000); })]);
} finally { clearTimeout(deadline); await browser.close(); }
if (JSON.stringify(result.adapter) !== JSON.stringify(manifest.adapter)
  || result.summaries.length !== manifest.entries.length || pageErrors.length || consoleErrors.length || networkErrors.length) {
  throw Error('RF-30 render validation failed');
}
await mkdir(outputDir, { recursive: true });
for (const summary of result.summaries) {
  const entry = manifest.entries.find(item => item.file === summary.file);
  if (!entry || summary.particleCount !== entry.fixture.finalParticles || summary.sceneId !== entry.fixture.sceneId) {
    throw Error(`RF-30 decoded identity mismatch: ${summary.file}`);
  }
  await writeFile(join(outputDir, summary.file.replace(/\.bin$/, '.png')),
    Buffer.from(summary.preview, 'base64'), { flag: 'wx' });
  delete summary.preview;
}
const report = { schemaVersion: 1, status: 'passed', adapter: result.adapter, summaries: result.summaries,
  gpuErrors: result.gpuErrors, pageErrors, consoleErrors, networkErrors,
  observedAt: new Date().toISOString(), sourceManifestSha256: sha256(await readFile(join(directory, 'manifest.json'))) };
await writeFile(join(outputDir, 'render-validation.json'), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify({ directory, outputDir, status: report.status,
  scenes: report.summaries.map(summary => [summary.sceneId, summary.particleCount, summary.litPixels]) }));
