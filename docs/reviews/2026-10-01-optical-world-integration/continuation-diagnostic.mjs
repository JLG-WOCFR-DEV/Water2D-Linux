import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const directory = new URL('.', import.meta.url).pathname;
const sources = [
  'src/opticalWorldTransport.ts',
  'src/opticalWorldGeometry.ts',
  'src/opticalWorldGeometryWgsl.ts',
];
async function hashes() {
  return Object.fromEntries(
    await Promise.all(
      sources.map(async (file) => [
        file,
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex'),
      ]),
    ),
  );
}
const before = await hashes();
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const pageErrors = [];
let report;
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/docs/reviews/2026-10-01-optical-world-integration/probe.html');
  report = await page.evaluate(async () => {
    const { OpticalWorldGeometry } = await import('/src/opticalWorldGeometry.ts');
    const { gpuDeviceDescriptor } = await import('/src/renderSafety.ts');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw Error('No WebGPU adapter');
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
    const gpuErrors = [];
    device.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
    const grid = { min: [-128, -128, -128], max: [128, 128, 128], nodes: 33 };
    let geometry;
    try {
      geometry = await OpticalWorldGeometry.create(device, grid);
      const field = new Float32Array(33 ** 3);
      for (let z = 0; z < 33; z++)
        for (let y = 0; y < 33; y++)
          for (let x = 0; x < 33; x++)
            field[x + 33 * (y + 33 * z)] = Math.min(16 - (-128 + x * 8), -128 + x * 8 + 16);
      await geometry.injectField(field);
      const source = { point: [-15.999995974613057, -11.982620769768346, 0], outwardNormal: [-1, 0, 0] };
      const direction = [-0.707106808139264, 0.7071067542338302, 0].map(Math.fround);
      const center = source.point.map(Math.fround);
      const point = (p, t) => p.map((v, i) => v + direction[i] * t);
      const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
      const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
      const sample = geometry.point(center);
      const derivative = Math.abs(dot(sample.gradient, direction));
      const ulp = Math.max(1, ...source.point.map(Math.abs)) * 2 ** -23;
      const positionErrorBound = Math.abs(sample.value) / derivative + geometry.toleranceT + 8 * ulp;
      const attempts = [];
      for (let attempt = 0; attempt < 4; attempt++) {
        const delta = Math.fround(positionErrorBound * 2 * 2 ** attempt);
        const origin = point(center, -delta).map(Math.fround);
        const tMax = Math.fround(2 * delta);
        const [q] = await geometry.trace([{ origin, direction, tMax }], { injectedInterior: true });
        const endpoint = point(origin, tMax),
          seed = endpoint.map(Math.fround);
        const centerT =
          dot(
            center.map((v, i) => v - origin[i]),
            direction,
          ) / dot(direction, direction);
        const rho =
          distance(source.point, center) +
          distance(center, point(origin, centerT)) +
          distance(endpoint, seed);
        // The entire diagnostic tube lies at x<0, where this sampled field is exactly x+16.
        const magnitude = 112,
          coordinateCondition = 17;
        const derivativeMinimum =
          -direction[0] - (1024 * Number.EPSILON * magnitude * coordinateCondition * 3) / 8;
        const fieldError =
          ((2 * magnitude * 3) / 8) * rho + 1024 * Number.EPSILON * magnitude * coordinateCondition;
        const startSample = geometry.point(origin),
          seedSample = geometry.point(seed);
        const identity =
          q.firstBoundary?.kind === 'airWater' &&
          q.firstBoundary.mediumAfter === 'air' &&
          q.firstBoundary.mediumBefore !== 'air' &&
          dot(q.firstBoundary.outwardNormal, source.outwardNormal) >= 0.999 &&
          Math.abs(q.firstBoundary.t - delta) <= positionErrorBound;
        attempts.push({
          attempt,
          origin,
          direction,
          tMax,
          delta,
          centerT,
          positionErrorBound,
          rho,
          derivativeMinimum,
          fieldError,
          startSample,
          seedSample,
          q,
          identity,
          strictOpposite: startSample.value > fieldError && seedSample.value < -fieldError,
        });
      }
      return {
        adapter: {
          vendor: adapter.info.vendor,
          architecture: adapter.info.architecture,
          description: adapter.info.description,
        },
        resourceBytes: geometry.resourceBytes,
        source,
        sample,
        attempts,
        gpuErrors,
      };
    } finally {
      geometry?.destroy();
      device.destroy();
    }
  });
} catch (error) {
  report = { failure: error.stack || error.message };
} finally {
  await browser.close();
}
const after = await hashes();
Object.assign(report, {
  sourceHashesBefore: before,
  sourceHashesAfter: after,
  sourcesUnchanged: JSON.stringify(before) === JSON.stringify(after),
  pageErrors,
});
await writeFile(directory + 'continuation-diagnostic-result.json', JSON.stringify(report, null, 2));
process.stdout.write(JSON.stringify(report) + '\n');
process.exitCode =
  report.failure || pageErrors.length || !report.sourcesUnchanged || report.gpuErrors?.length ? 1 : 0;
