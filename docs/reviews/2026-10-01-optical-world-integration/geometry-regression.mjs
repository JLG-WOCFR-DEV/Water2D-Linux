import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const directory = new URL('.', import.meta.url).pathname;
const frozen = JSON.parse(
  await readFile(new URL('../2026-10-01-optical-world-geometry/gpu-result.json', import.meta.url)),
);
const files = [
  'src/opticalWorldGeometry.ts',
  'src/opticalWorldGeometryWgsl.ts',
  'docs/reviews/2026-10-01-optical-world-geometry/oracle.mjs',
  'docs/reviews/2026-10-01-optical-world-geometry/gpu-result.json',
  'docs/reviews/2026-10-01-optical-world-integration/geometry-regression.mjs',
];
const hashes = async () =>
  Object.fromEntries(
    await Promise.all(
      files.map(async (p) => [
        p,
        createHash('sha256')
          .update(await readFile(p))
          .digest('hex'),
      ]),
    ),
  );
const before = await hashes();
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const pageErrors = [];
let report;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/docs/reviews/2026-10-01-optical-world-integration/probe.html');
  report = await page.evaluate(async (frozen) => {
    const { OpticalWorldGeometry } = await import('/src/opticalWorldGeometry.ts'),
      O = await import('/docs/reviews/2026-10-01-optical-world-geometry/oracle.mjs'),
      { gpuDeviceDescriptor } = await import('/src/renderSafety.ts'),
      adapter = await navigator.gpu.requestAdapter(),
      device = await adapter.requestDevice(gpuDeviceDescriptor(adapter)),
      gpuErrors = [],
      cases = [];
    device.addEventListener('uncapturederror', (e) => gpuErrors.push(e.error.message));
    let peakModuleBytes = 0;
    try {
      // Use existing physical snapshots verbatim: no PBF step or scene mutation.
      for (const scene of frozen.scenes)
        for (const previous of scene.grids) {
          const grid = {
              ...scene.box,
              nodes: previous.nodes,
              ...(scene.solid ? { solid: scene.solid } : {}),
            },
            geo = await OpticalWorldGeometry.create(device, grid);
          try {
            peakModuleBytes = Math.max(peakModuleBytes, geo.resourceBytes);
            const field = await geo.reconstruct(
                Float32Array.from(scene.positions),
                Uint32Array.from(scene.alive),
              ),
              rays = previous.checks.map((c) => c.ray),
              actual = await geo.trace(rays),
              step = Math.max(...previous.step);
            for (let i = 0; i < rays.length; i++) {
              const cpu = O.traceCpu(field, grid, rays[i]),
                errors = O.compareTrace(actual[i], cpu, step);
              if (actual[i].status !== previous.checks[i].gpu.status) errors.push('historical status');
              cases.push({ scene: scene.name, nodes: grid.nodes, ray: rays[i], gpu: actual[i], cpu, errors });
            }
          } finally {
            geo.destroy();
          }
        }
      const grid = { min: [-1, -1, -1], max: [1, 1, 1], nodes: 33 },
        fields = [
          ['plan /', (x) => x],
          ['parallèle proche', (x) => x + 5e-7],
          ['extremum strictement positif', (x, y) => (x - 0.03125) * (y - 0.03125) + 5e-7],
          ['extremum strictement négatif', (x, y) => -(x - 0.03125) * (y - 0.03125) - 5e-7],
          ['entrée face max axe0', (x) => x - 0.98],
          ['entrée face max axe1', (x, y) => y - 0.98],
          ['entrée face max axe2', (x, y, z) => z - 0.98],
          ['deux faces nodales', (x) => 0.5 - Math.abs(x)],
          ['trois racines même', (x, y, z) => (x - 0.01) * (y - 0.03) * (z - 0.05)],
          ['trois racines rapprochées', (x, y, z) => (x - 0.030625) * (y - 0.03125) * (z - 0.031875)],
          ['quadratique faible', (x, y, z) => 1e-6 * (x - 0.01) * (y - 0.03) + z],
          ['deux racines trop', (x, y, z) => x * (y - 2e-7) + z],
          ['tangence normale', (x, y, z) => x * y + 0.125 * z],
          ['tangence intérieure', (x, y, z) => (x - 0.03125) * (y - 0.03125) + 0.125 * z],
          ['gradient nul', (x, y) => (x - 0.03125) * (y - 0.03125)],
          ['intervalle identiquement', () => 0],
          ['overflow 16', (x) => Math.cos(x * Math.PI * 16)],
        ];
      const fieldFor = (fn) => {
        const field = new Float32Array(33 ** 3);
        for (let z = 0; z < 33; z++)
          for (let y = 0; y < 33; y++)
            for (let x = 0; x < 33; x++)
              field[x + 33 * (y + 33 * z)] = fn(-1 + x / 16, -1 + y / 16, -1 + z / 16);
        return field;
      };
      for (const previous of frozen.injected.filter((c) => c.ray)) {
        const fn = fields.find(([prefix]) => previous.name.startsWith(prefix))?.[1];
        if (!fn) throw Error('Missing regression field: ' + previous.name);
        const geo = await OpticalWorldGeometry.create(device, grid),
          field = fieldFor(fn);
        try {
          await geo.injectField(field);
          const [gpu] = await geo.trace([previous.ray], { injectedInterior: true }),
            cpu = O.traceCpu(field, grid, previous.ray),
            errors = [];
          if (gpu.status !== previous.gpu.status) errors.push('historical status');
          if (gpu.status === 'complete') errors.push(...O.compareTrace(gpu, cpu, 0.0625));
          cases.push({ scene: previous.name, ray: previous.ray, gpu, cpu, errors });
        } finally {
          geo.destroy();
        }
      }
      // Remaining lifecycle/domain/opaque fixtures have no recorded ray.
      for (const [name, fieldFn, ray, options, solid, expectedKind] of [
        [
          'entrée invalide',
          () => 0,
          { origin: [0, 0, 0], direction: [0, 0, 0], tMax: 1 },
          { injectedInterior: true },
        ],
        ['bord air absent', () => 0, { origin: [0, 0, 0], direction: [1, 0, 0], tMax: 0.5 }, {}],
        [
          'injectedInterior hors domaine',
          () => 1,
          { origin: [0, 0, 0], direction: [1, 0, 0], tMax: 2 },
          { injectedInterior: true },
        ],
        [
          'opaque possède interface coïncidente',
          (x) => -x,
          { origin: [-0.75, 0, 0], direction: [1, 0, 0], tMax: 1.5 },
          { injectedInterior: true },
          { min: [0, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
          'solid',
        ],
        [
          'opaque au tMax inclus',
          (x) => -x,
          { origin: [-0.75, 0, 0], direction: [1, 0, 0], tMax: 0.75 },
          { injectedInterior: true },
          { min: [0, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
          'solid',
        ],
        [
          'rayon rasant boîte sans entrée',
          (x) => -x,
          { origin: [-0.75, 0.5, 0], direction: [1, 0, 0], tMax: 1.5 },
          { injectedInterior: true },
          { min: [0, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
        ],
      ]) {
        const geo = await OpticalWorldGeometry.create(device, { ...grid, ...(solid ? { solid } : {}) });
        try {
          await geo.injectField(fieldFor(fieldFn));
          const [gpu] = await geo.trace([ray], options),
            previous = frozen.injected.find((c) => c.name === name),
            errors = [];
          if (gpu.status !== previous.gpu.status) errors.push('historical status');
          if (
            expectedKind &&
            (gpu.firstBoundary?.kind !== expectedKind || Math.abs(gpu.waterLength - 0.75) > 1e-5)
          )
            errors.push('opaque ownership or Beer');
          if (name.startsWith('rayon rasant') && gpu.boundaries.some((b) => b.kind === 'solid'))
            errors.push('false opaque entry');
          cases.push({ scene: name, ray, gpu, errors });
        } finally {
          geo.destroy();
        }
      }
      return {
        adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
        cases,
        gpuErrors,
        peakModuleBytes,
        ok: cases.every((c) => c.errors.length === 0) && gpuErrors.length === 0,
      };
    } finally {
      device.destroy();
      await device.lost;
    }
  }, frozen);
} catch (e) {
  report = { ok: false, failure: e.stack || String(e) };
} finally {
  await browser.close();
}
report.sourceHashesBefore = before;
report.sourceHashesAfter = await hashes();
report.sourcesUnchanged = JSON.stringify(before) === JSON.stringify(report.sourceHashesAfter);
report.pageErrors = pageErrors;
report.ok &&= report.sourcesUnchanged && pageErrors.length === 0;
await writeFile(directory + 'geometry-regression-result.json', JSON.stringify(report, null, 2));
console.log(
  JSON.stringify({
    ok: report.ok,
    cases: report.cases?.length,
    gpuErrors: report.gpuErrors,
    failures: report.cases?.filter((c) => c.errors.length).map((c) => ({ scene: c.scene, errors: c.errors })),
    failure: report.failure,
    sourcesUnchanged: report.sourcesUnchanged,
    pageErrors,
  }),
);
if (!report.ok) throw Error('Geometry regressions failed; see geometry-regression-result.json');
