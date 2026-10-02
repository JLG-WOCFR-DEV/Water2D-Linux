import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const directory = new URL('.', import.meta.url).pathname;
const sources = [
  'src/opticalWorldTransport.ts',
  'src/opticalWorldGeometry.ts',
  'src/opticalWorldGeometryWgsl.ts',
  directory + 'oracle.mjs',
  directory + '../2026-10-01-optical-world-geometry/oracle.mjs',
  directory + '../2026-10-01-optical-world-geometry/gpu-result.json',
  directory + 'pbf-exit-diagnostic.mjs',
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
const frozen = JSON.parse(
  await readFile(directory + '../2026-10-01-optical-world-geometry/gpu-result.json', 'utf8'),
);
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
  report = await page.evaluate(async (frozen) => {
    const { OpticalWorldGeometry } = await import('/src/opticalWorldGeometry.ts');
    const { OpticalWorldTransport } = await import('/src/opticalWorldTransport.ts');
    const { gpuDeviceDescriptor } = await import('/src/renderSafety.ts');
    const { traceCpu, sample, slab, polynomialRoots } =
      await import('/docs/reviews/2026-10-01-optical-world-geometry/oracle.mjs');
    const { transportOracle, isolateOracleSource } =
      await import('/docs/reviews/2026-10-01-optical-world-integration/oracle.mjs');
    const hash = async (data) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
    const source = frozen.scenes.find((scene) => scene.name === frozen.pbf.name);
    if (!source) throw Error('Missing frozen PBF source');
    const snapshotHash = await hash(
      new TextEncoder().encode(
        JSON.stringify({
          positions: source.positions,
          alive: source.alive,
          box: source.box,
          solid: source.solid,
        }),
      ),
    );
    if (snapshotHash !== source.snapshotHash) throw Error('Frozen PBF snapshot hash mismatch');
    const positions = [];
    for (let i = 0; i < source.alive.length; i++)
      if (source.alive[i]) positions.push(...source.positions.slice(i * 4, i * 4 + 4));
    const p = new Float32Array(positions),
      alive = new Uint32Array(p.length / 4).fill(1);
    const grid = { min: source.box.min, max: source.box.max, nodes: 33 };
    const ray = { origin: [-136, 112, 0], direction: [1, 0, 0], tMax: 4096 };
    const settings = {
      nAir: 1,
      nWater: 4 / 3,
      sigmaA: [0.01, 0.0048, 0.0022],
      maxEvents: 8,
      maxDistance: 4096,
      receiver: { min: [-1024, -1024, -1024], max: [1024, 1024, 1024], radiance: [1, 1, 1] },
    };
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw Error('No WebGPU adapter');
    const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
    const gpuErrors = [];
    device.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
    let transport, geometry;
    try {
      transport = await OpticalWorldTransport.createFromSnapshot(
        device,
        grid,
        p,
        alive,
        await hash(p.buffer),
      );
      const [path] = await transport.trace([ray], settings),
        snapshot = transport.fieldSnapshot(),
        bytes = transport.resourceBytes;
      transport.destroy();
      transport = null;
      const field = snapshot.field,
        cpu = transportOracle(field, grid, ray, settings);
      const cpuSource = cpu.events[0],
        cpuPrefix = isolateOracleSource(field, grid, cpuSource.point, cpuSource.direction, cpuSource);
      if (!cpuPrefix || !path.continuations[0]) throw Error('Missing certified secondary seed');
      const gpuRay = {
        origin: path.continuations[0].point,
        direction: path.events[0].optics.direction.map(Math.fround),
        tMax: 512,
      };
      const cpuRay = {
        origin: cpuPrefix.seed,
        direction: cpuSource.direction.map((v) => v / Math.hypot(...cpuSource.direction)),
        tMax: 512,
      };
      geometry = await OpticalWorldGeometry.create(device, grid);
      await geometry.injectField(field);
      const queried = await geometry.trace([gpuRay, cpuRay]);
      const point = (r, t) => r.origin.map((v, i) => v + r.direction[i] * t);
      const gpuExit = path.events[1].hit.point,
        cpuExit = cpu.events[1].point;
      const trilinear = (cell, pos) => {
        const u = pos.map((v, i) => (v - (grid.min[i] + cell[i] * step[i])) / step[i]);
        let value = 0;
        for (let k = 0; k < 8; k++) {
          const bits = [k & 1, (k >> 1) & 1, k >> 2];
          value +=
            field[cell[0] + bits[0] + n * (cell[1] + bits[1] + n * (cell[2] + bits[2]))] *
            (bits[0] ? u[0] : 1 - u[0]) *
            (bits[1] ? u[1] : 1 - u[1]) *
            (bits[2] ? u[2] : 1 - u[2]);
        }
        return value;
      };
      const n = grid.nodes,
        step = grid.min.map((v, i) => (grid.max[i] - v) / (n - 1));
      const initialCells = [gpuRay, cpuRay].map((r) => {
        const packedOrigin = r.origin.map(Math.fround),
          packedDirection = r.direction.map(Math.fround);
        const start = packedOrigin.map((v, i) =>
          Math.fround(Math.fround(v - Math.fround(grid.min[i])) / Math.fround(step[i])),
        );
        const floored = start.map(Math.floor);
        const current = floored.map((v, i) =>
          packedDirection[i] < 0 && Math.abs(start[i] - Math.round(start[i])) < 1e-5 ? v - 1 : v,
        );
        const halfOpen = start.map((v, i) => (packedDirection[i] < 0 ? Math.ceil(v) - 1 : Math.floor(v)));
        return { ray: r, packedOrigin, packedDirection, start, floored, current, halfOpen };
      });
      const cells = [gpuExit, cpuExit].map((p) =>
        p.map((v, i) => Math.max(0, Math.min(n - 2, Math.floor((v - grid.min[i]) / step[i])))),
      );
      const uniqueCells = cells.filter(
        (cell, i) => cells.findIndex((other) => JSON.stringify(other) === JSON.stringify(cell)) === i,
      );
      const polynomials = [];
      for (const r of [gpuRay, cpuRay])
        for (const cell of uniqueCells) {
          const box = {
            min: cell.map((v, i) => grid.min[i] + v * step[i]),
            max: cell.map((v, i) => grid.min[i] + (v + 1) * step[i]),
          };
          const span = slab(r.origin, r.direction, box);
          if (!span) continue;
          const t0 = Math.max(0, span[0]),
            t1 = Math.min(r.tMax, span[1]);
          const values = [0, 1 / 3, 2 / 3, 1].map((u) => trilinear(cell, point(r, t0 + (t1 - t0) * u)));
          const [f0, f1, f2, f3] = values,
            c3 = 4.5 * (f3 - 3 * f2 + 3 * f1 - f0),
            c2 = 4.5 * (f2 - 2 * f1 + f0) - c3,
            c1 = 3 * (f1 - f0) - c2 / 3 - c3 / 9;
          const coefficients = [f0, c1, c2, c3],
            roots = polynomialRoots(coefficients);
          const evalPoly = (u) => ((c3 * u + c2) * u + c1) * u + f0;
          const a = c3,
            b = c2 / a,
            cc = c1 / a,
            dd = f0 / a,
            depressedP = cc - (b * b) / 3,
            depressedQ = (2 * b ** 3) / 27 - (b * cc) / 3 + dd,
            discriminant = depressedQ ** 2 / 4 + depressedP ** 3 / 27,
            discriminantError =
              Number.EPSILON *
              64 *
              Math.max(Math.abs(depressedQ ** 2 / 4), Math.abs(depressedP ** 3 / 27), Number.MIN_VALUE);
          let left = 0,
            right = 1,
            bisected = null;
          if (f0 * f3 < 0) {
            for (let i = 0; i < 80; i++) {
              const middle = (left + right) / 2;
              if (middle === left || middle === right) break;
              if (trilinear(cell, point(r, t0 + (t1 - t0) * middle)) * f0 > 0) left = middle;
              else right = middle;
            }
            const u = (left + right) / 2,
              t = t0 + (t1 - t0) * u,
              position = point(r, t);
            bisected = {
              u,
              t,
              point: position,
              residual: sample(field, grid, position).value,
              polynomialResidual: evalPoly(u),
            };
          }
          polynomials.push({
            ray: r,
            cell,
            box,
            t0,
            t1,
            values,
            coefficients,
            coefficientRatio: Math.max(...coefficients.map(Math.abs)) / Math.abs(c3),
            cardano: { b, cc, dd, depressedP, depressedQ, discriminant, discriminantError },
            roots: roots.map((u) => {
              const t = t0 + (t1 - t0) * u,
                position = point(r, t);
              return {
                u,
                t,
                point: position,
                residual: sample(field, grid, position).value,
                polynomialResidual: evalPoly(u),
                insideCell: u >= 0 && u <= 1,
              };
            }),
            bisected,
          });
        }
      return {
        adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
        grid,
        snapshotHash,
        fieldHash: await hash(field.buffer),
        resourceBytes: bytes,
        ray,
        path,
        cpu,
        gpuRay,
        cpuRay,
        retraces: queried.map((q, i) => ({
          ray: [gpuRay, cpuRay][i],
          gpu: q,
          cpu: traceCpu(field, grid, [gpuRay, cpuRay][i]),
        })),
        samples: {
          gpuExit: { point: gpuExit, sample: sample(field, grid, gpuExit), direct: geometry.point(gpuExit) },
          cpuExit: { point: cpuExit, sample: sample(field, grid, cpuExit), direct: geometry.point(cpuExit) },
        },
        initialCells,
        polynomials,
        gpuErrors,
      };
    } finally {
      transport?.destroy();
      geometry?.destroy();
      device.destroy();
    }
  }, frozen);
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
await writeFile(directory + 'pbf-exit-diagnostic-result.json', JSON.stringify(report, null, 2));
process.stdout.write(JSON.stringify(report) + '\n');
process.exitCode =
  report.failure || pageErrors.length || !report.sourcesUnchanged || report.gpuErrors?.length ? 1 : 0;
