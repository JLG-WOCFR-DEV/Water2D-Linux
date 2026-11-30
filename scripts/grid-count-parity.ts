// Run with vite-node scripts/grid-count-parity.ts on a machine with hardware WebGPU.
import { chromium } from 'playwright';
import { kGridCount, kGridCountSubgroup } from '../src/shaders/3d/kernels';
import { HRAD3, SIMPARAMS3_SIZE } from '../src/shaders/3d/head';

const browser = await chromium.launch({
  headless: false,
  executablePath: process.env.CHROMIUM,
  args: JSON.parse(process.env.CHROMIUM_ARGS || '[]'),
});
try {
  const page = await browser.newPage();
  // Give the blank fixture a secure origin without starting a web server.
  await page.route('http://localhost/parity', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Grid count parity</title>' }));
  await page.goto('http://localhost/parity');
  const result = await page.evaluate(async ({ shaders, width, paramBytes }) => {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter || adapter.info.isFallbackAdapter ||
        /swiftshader|llvmpipe|software/i.test([adapter.info.vendor, adapter.info.architecture, adapter.info.description].join(" ")) ||
        !adapter.features.has('subgroups')) throw Error('Hardware WebGPU with subgroups is required');
    const device = await adapter.requestDevice({ requiredFeatures: ['subgroups'] });
    const errors: string[] = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    device.pushErrorScope('validation');
    const pipelines = await Promise.all(shaders.map(code =>
      device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code }) } })));
    const cases = [
      { name: 'dead', n: 63 }, { name: 'dense', n: 64 }, { name: 'sparse', n: 65 },
      { name: 'mixed', n: 12000 }, { name: 'upper-half', n: 32769 }
    ];
    const gw = 17, gh = 5, gz = 9;
    const cells = gw * gh * gz;
    const bytes = cells * 4;
    for (const { name, n } of cases) {
      const expected = new Uint32Array(cells);
      const params = new Uint32Array(paramBytes / 4);
      params[1] = n;
      params.set([gw, gh, gz], 7);
      // Poison lanes past N so a missing bounds check must change the count.
      const cap = Math.ceil(n / 64) * 64;
      const alive = new Uint32Array(cap).fill(1);
      const positions = new Float32Array(4 * cap);
      for (let i = 0; i < n; ++i) {
        if (name === 'dead' || (name === 'mixed' && i % 5 === 0) ||
            (name === 'upper-half' && (i % 64) < 32)) alive[i] = 0;
        const id = name === 'dense' ? 67 : name === 'mixed' && (i % 7) < 3 ? 20 : i * 73 % cells;
        positions[4 * i] = ((id % gw) + 0.5) * width;
        positions[4 * i + 1] = (Math.floor(id / gw) % gh + 0.5) * width;
        positions[4 * i + 2] = (Math.floor(id / (gw * gh)) + 0.5) * width;
        expected[id] += alive[i];
      }
      const inputs = [params, positions, alive].map((data, i) => {
        const buffer = device.createBuffer({ size: data.byteLength, mappedAtCreation: true,
          usage: i === 0 ? GPUBufferUsage.UNIFORM : GPUBufferUsage.STORAGE });
        new Uint8Array(buffer.getMappedRange()).set(new Uint8Array(data.buffer));
        buffer.unmap();
        return buffer;
      });
      const read = device.createBuffer({ size: 2 * bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const encoder = device.createCommandEncoder();
      const outputs = pipelines.map((pipeline, index) => {
        const output = device.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
        const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
          entries: [...inputs, output].map((buffer, binding) => ({ binding, resource: { buffer } })) });
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(n / 64));
        pass.end();
        encoder.copyBufferToBuffer(output, 0, read, index * bytes, bytes);
        return output;
      });
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const counts = new Uint32Array(read.getMappedRange());
      for (let i = 0; i < counts.length; ++i) {
        if (counts[i] !== expected[i % cells]) {
          throw Error(`${name}, kernel ${Math.floor(i / cells)}, cell ${i % cells}: ${counts[i]} != ${expected[i % cells]}`);
        }
      }
      read.unmap();
      for (const buffer of [...inputs, ...outputs, read]) buffer.destroy();
    }
    const validation = await device.popErrorScope();
    if (validation || errors.length) throw Error([validation?.message, ...errors].join('\n'));
    device.destroy();
    return { vendor: adapter.info.vendor, architecture: adapter.info.architecture,
      description: adapter.info.description, cells, cases };
  }, { shaders: [kGridCount, kGridCountSubgroup], width: HRAD3, paramBytes: SIMPARAMS3_SIZE });
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
