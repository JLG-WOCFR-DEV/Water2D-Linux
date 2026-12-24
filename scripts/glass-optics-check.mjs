// Exercise the actual pane and transparent-ball shaders on a headless GPU, without loading a scene.
import { readFileSync, readdirSync } from 'node:fs';
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const directory = 'src/next/render/core/water';
const shader = readdirSync(directory)
  .filter((name) => name.endsWith('.wgsl'))
  .sort()
  .map((name) => readFileSync(directory + '/' + name, 'utf8'))
  .join('\n')
  // Only the inputs are mocked. Set them in WGSL so the probe need not duplicate Frame's byte offsets.
  .replace('@group(0) @binding(0) var<uniform> F:', 'var<private> F:')
  .replace('@group(0) @binding(8) var<storage, read> bodies:', 'var<private> bodies:')
  .replace('@group(0) @binding(16) var<storage, read> poses:', 'var<private> poses:');
const ice = JSON.parse(readFileSync('src/next/content/solids.json', 'utf8')).solids.find(
  (s) => s.id === 'glace',
);
const probe = `
@group(0) @binding(90) var<storage,read_write> result: array<vec4f, 4>;
@compute @workgroup_size(1)
fn checkOptics(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  F.glass.x = 1.5; F.tankMin.w = 0.005; F.particle.w = 1.0; F.sun.y = 1.0;
  let theta = radians(array<f32,4>(0, 60, 80, 55)[i]);
  let ray = vec3f(sin(theta), 0.0, -cos(theta));
  let p = vec3f(0,0,1);
  let pane = throughPane(p,ray,vec3f(-1),vec3f(1),select(1.0,WATER_IOR,i==3u),1.0,0.0);
  bodies[0].posRadius.w = 1.0;
  bodies[0].colour = vec4f(1.0);
  F.bodyLooks[1].x = ${ice.appearance.ior};
  let ball = throughBall(0u,p,ray,true);
  result[i] = vec4f(pane.reflectance,pane.direction.z,ball.transmittance.r,ball.direction.z);
}`;
const mission = 'glass-optics:' + process.pid;
const path = defaultLockPath();
if (!acquire(path, mission).ok) throw new Error('GPU busy');
let browser;
try {
  browser = await launchHeadless();
  const page = await browser.newPage();
  await page.route('http://localhost/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  );
  await page.goto('http://localhost/');
  const { values, vendor, architecture } = await page.evaluate(async (code) => {
    const a = await navigator.gpu.requestAdapter();
    if (!a || a.info.isFallbackAdapter) throw new Error('Hardware WebGPU required');
    const d = await a.requestDevice();
    d.pushErrorScope('validation');
    const module = d.createShaderModule({ code });
    const pipeline = await d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'checkOptics' },
    });
    const output = d.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const stage = d.createBuffer({ size: 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const tex = (dimension, format) =>
      d
        .createTexture({ dimension, format, size: [1, 1, 1], usage: GPUTextureUsage.TEXTURE_BINDING })
        .createView();
    const resources = {
      5: d.createSampler(),
      6: tex('2d', 'rgba8unorm'),
      9: tex('3d', 'rgba8unorm'),
      10: tex('3d', 'r8uint'),
      11: d.createSampler(),
      90: { buffer: output },
    };
    const group = d.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: Object.entries(resources).map(([k, resource]) => ({ binding: Number(k), resource })),
    });
    const encoder = d.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(4);
    pass.end();
    encoder.copyBufferToBuffer(output, 0, stage, 0, 64);
    d.queue.submit([encoder.finish()]);
    const error = await d.popErrorScope();
    if (error) throw new Error(error.message);
    await stage.mapAsync(GPUMapMode.READ);
    const values = [...new Float32Array(stage.getMappedRange())];
    stage.unmap();
    d.destroy();
    return { values, vendor: a.info.vendor, architecture: a.info.architecture };
  }, shader + probe);
  console.log(
    vendor,
    architecture,
    values.map((x) => +x.toFixed(6)),
  );
  // A parallel dry pane: same interface reflectance in both directions. The shader traces two crossings.
  for (const [i, degrees] of [0, 60, 80].entries()) {
    const angle = (degrees * Math.PI) / 180,
      c = Math.cos(angle),
      ct = Math.sqrt(1 - (Math.sin(angle) / 1.5) ** 2);
    const f = 0.5 * (((c - 1.5 * ct) / (c + 1.5 * ct)) ** 2 + ((ct - 1.5 * c) / (ct + 1.5 * c)) ** 2);
    if (Math.abs(values[4 * i] - (1 - (1 - f) ** 2)) > 1e-4 || Math.abs(values[4 * i + 1] + c) > 1e-4)
      throw new Error('Dry pane at ' + degrees);
  }
  if (
    !values.every(Number.isFinite) ||
    values[12] !== 1 ||
    values[13] <= 0 ||
    values[2] <= 0 ||
    values[10] !== 0 ||
    values[11] <= 0
  )
    throw new Error('Invalid internal reflection or transmission through ice');
} finally {
  await browser?.close();
  release(path, mission);
}
