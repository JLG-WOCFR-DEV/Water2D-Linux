import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = dirname(fileURLToPath(import.meta.url));
const label = process.env.WATER_AUDIT_LABEL || 'before';
const base = process.env.WATER_AUDIT_BASE || 'http://127.0.0.1:4186';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
let report;
try {
  const page = await browser.newPage();
  // The boot menu does not allocate a simulation or another GPU device.
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  report = await page.evaluate(async () => {
    const { wwBillboardProgram } = await import('/src/shaders/3d/ssfrPass.ts');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter || adapter.info.isFallbackAdapter) throw new Error('Hardware WebGPU adapter required');
    const device = await adapter.requestDevice();
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const shader = device.createShaderModule({ code: wwBillboardProgram });
    const compilation = await shader.getCompilationInfo();
    const compileErrors = compilation.messages.filter(message => message.type === 'error').map(message => message.message);
    if (compileErrors.length) throw new Error(compileErrors.join('\n'));
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto', vertex: { module: shader, entryPoint: 'vs' },
      fragment: { module: shader, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] },
      primitive: { topology: 'triangle-list' },
    });
    const side = 32;
    const stride = side * 16;
    const uniform = device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const words = new Float32Array(32);
    words[0] = 1 / 20; words[9] = 1 / 20; words[14] = 0.5; words[15] = 1;
    words.set([0, 0, 40, 0], 16);
    words.set([1, 0, 0, 0], 20);
    words.set([0, 0, 1, side], 24);
    words.set([0, -1, 0, side], 28);
    device.queue.writeBuffer(uniform, 0, words);
    const particles = device.createBuffer({ size: 32, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const depth = device.createTexture({ size: [1, 1], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: depth }, new Uint16Array(4), { bytesPerRow: 8 }, [1, 1]);
    const texture = device.createTexture({ size: [side, side], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const staging = device.createBuffer({ size: stride * side, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: particles } },
      { binding: 2, resource: device.createSampler() }, { binding: 3, resource: depth.createView() },
    ] });
    const cases = [];
    for (const [kind, name] of [[1, 'spray'], [2, 'foam'], [3, 'bubble']]) {
      for (const life of [1.2, 0.5, 0.03, 0]) {
        device.queue.writeBuffer(particles, 0, new Float32Array([0, 0, 0, life, 0, 0, 0, kind]));
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(pipeline); pass.setBindGroup(0, bind); pass.draw(6, 1); pass.end();
        encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: stride }, [side, side]);
        device.queue.submit([encoder.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const pixels = new Float32Array(staging.getMappedRange());
        let maxAlpha = 0, maxRadiance = 0, minAlpha = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          maxAlpha = Math.max(maxAlpha, pixels[i + 3]); minAlpha = Math.min(minAlpha, pixels[i + 3]);
          maxRadiance = Math.max(maxRadiance, pixels[i], pixels[i + 1], pixels[i + 2]);
        }
        staging.unmap();
        cases.push({ name, life, minAlpha, maxAlpha, maxRadiance, visible: life === 0 ? maxAlpha === 0 : maxAlpha > 0,
          bounded: minAlpha >= 0 && maxAlpha <= 1.00001 });
      }
    }
    await device.queue.onSubmittedWorkDone();
    uniform.destroy(); particles.destroy(); depth.destroy(); texture.destroy(); staging.destroy(); device.destroy();
    return { adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture }, cases, errors,
      ok: cases.every(test => test.bounded && test.visible) && errors.length === 0 };
  });
} catch (error) {
  report = { ok: false, fatal: error.message };
} finally {
  await browser.close();
}
report = { label, browser: browser.version(), ...report };
writeFileSync(join(out, `whitewater-${label}.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
if (!report.ok) process.exitCode = 1;
