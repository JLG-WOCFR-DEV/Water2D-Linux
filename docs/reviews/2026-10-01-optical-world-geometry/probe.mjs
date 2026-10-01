import { chromium } from 'playwright';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const directory = new URL('.', import.meta.url).pathname;
await mkdir(directory, { recursive: true });
const sources = [
  'src/opticalWorldGeometry.ts',
  'src/opticalWorldGeometryWgsl.ts',
  'docs/reviews/2026-10-01-optical-world-geometry/oracle.mjs',
  'docs/reviews/2026-10-01-optical-world-geometry/probe.mjs',
  'src/sim3d.ts',
  'src/wgsl3d.ts',
  'docs/contracts/optical-world-geometry-r31.md',
];
const sourceHashesBefore = {};
for (const p of sources)
  sourceHashesBefore[p] = createHash('sha256')
    .update(await readFile(p))
    .digest('hex');
const browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
const errors = [];
let report;
try {
  const page = await browser.newPage({ viewport: { width: 1040, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  await page.route('**/@vite/client', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }),
  );
  await page.goto('http://127.0.0.1:4186/docs/reviews/2026-10-01-optical-world-geometry/probe.html');
  report = await page.evaluate(async () => {
    const M = await import('/src/opticalWorldGeometry.ts'),
      O = await import('/docs/reviews/2026-10-01-optical-world-geometry/oracle.mjs');
    const { checkedRenderTargetAllocation3D } = await import('/src/renderTargetAllocation3d.ts');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw Error('No adapter');
    const gpuErrors = [],
      info = adapter.info;
    const identity = {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    };
    const snapshot = async () => {
      const { Sim3D, TUNE3 } = await import('/src/sim3d.ts');
      const dev = await adapter.requestDevice({ requiredLimits: { maxStorageBuffersPerShaderStage: 10 } });
      dev.addEventListener('uncapturederror', (e) => gpuErrors.push('snapshot:' + e.error.message));
      const create = dev.createBuffer.bind(dev),
        allocations = [];
      dev.createBuffer = (d) => {
        allocations.push({ label: d.label || null, bytes: d.size });
        return create(d);
      };
      let staging;
      try {
        const sim = await Sim3D.create(dev, { capacity: 512, aniso: false, flex: false });
        const coordinates = [];
        for (let z = -3; z <= 3; z++)
          for (let y = 0; y < 7; y++)
            for (let x = -3; x <= 3; x++) coordinates.push(x * 16, 80 + y * 16, z * 16, 1);
        const n = coordinates.length / 4;
        sim.N = sim.aliveN = sim.maxN = n;
        sim.tap.on = false;
        sim.bodies = [];
        sim._bodyDirty = true;
        dev.queue.writeBuffer(sim.pvBuf, 0, new Float32Array(coordinates));
        dev.queue.writeBuffer(sim.velBuf, 0, new Float32Array(n * 4));
        dev.queue.writeBuffer(sim.aliveBuf, 0, new Uint32Array(n).fill(1));
        for (let frame = 0; frame < 12; frame++) sim.step(1 / 120, false, false);
        await dev.queue.onSubmittedWorkDone();
        staging = await checkedRenderTargetAllocation3D(
          dev,
          () =>
            dev.createBuffer({
              label: 'R31/PBF snapshot readback',
              size: n * 20,
              usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
            }),
          (candidate) => candidate?.destroy(),
        );
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(sim.pvBuf, 0, staging, 0, n * 16);
        enc.copyBufferToBuffer(sim.aliveBuf, 0, staging, n * 16, n * 4);
        dev.queue.submit([enc.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const bytes = staging.getMappedRange().slice(0),
          positions = new Float32Array(bytes.slice(0, n * 16)),
          alive = new Uint32Array(bytes.slice(n * 16));
        staging.unmap();
        const centroid = (data) =>
            [0, 1, 2].map((axis) => {
              let sum = 0;
              for (let i = 0; i < n; i++) sum += data[i * 4 + axis];
              return sum / n;
            }),
          bounds = (data) => ({
            min: [0, 1, 2].map((a) => Math.min(...Array.from({ length: n }, (_, i) => data[i * 4 + a]))),
            max: [0, 1, 2].map((a) => Math.max(...Array.from({ length: n }, (_, i) => data[i * 4 + a]))),
          });
        let nearestMax = 0,
          nearestSum = 0;
        for (let i = 0; i < n; i++) {
          let nearest = Infinity;
          for (let j = 0; j < n; j++) {
            const d = Math.hypot(
              positions[i * 4] - coordinates[j * 4],
              positions[i * 4 + 1] - coordinates[j * 4 + 1],
              positions[i * 4 + 2] - coordinates[j * 4 + 2],
            );
            nearest = Math.min(nearest, d);
          }
          nearestMax = Math.max(nearestMax, nearest);
          nearestSum += nearest;
        }
        return {
          positionSetChange: {
            centroidInitial: centroid(coordinates),
            centroidFinal: centroid(positions),
            boundsInitial: bounds(coordinates),
            boundsFinal: bounds(positions),
            nearestInitialMax: nearestMax,
            nearestInitialMean: nearestSum / n,
            note: 'gridReorder permutes slots; nearest-set distances and centroid prove change without claiming per-index Lagrangian displacement',
          },
          name: 'PBF réel · 12 pas figés',
          positions: [...positions],
          alive: [...alive],
          grid: { min: [-96, 0, -96], max: [96, 224, 96] },
          capacity: sim.CAP,
          n,
          frames: 12,
          dt: 1 / 120,
          parameters: {
            gravity: TUNE3.grav,
            iterations: sim.iters,
            substepsPerCall: 1,
            spacing: 16,
            support: 28,
            boxMin: sim.boxMin,
            boxMax: sim.boxMax,
            floorOn: sim.floorOn,
            aniso: sim.aniso,
            flex: sim.flex,
            ipbf: sim.ipbf,
          },
          initialPositions: coordinates,
          indexDeltaNotPhysicalMotion: Math.max(
            ...Array.from({ length: n }, (_, i) =>
              Math.hypot(
                positions[i * 4] - coordinates[i * 4],
                positions[i * 4 + 1] - coordinates[i * 4 + 1],
                positions[i * 4 + 2] - coordinates[i * 4 + 2],
              ),
            ),
          ),
          allocationBytes: allocations.reduce((s, a) => s + a.bytes, 0),
          allocations,
          solver: 'PBF Sim3D non modifié',
          source: 'pvBuf + aliveBuf après queue completion',
        };
      } finally {
        staging?.destroy();
        dev.destroy();
        await dev.lost;
      }
    };
    const pbf = await snapshot();
    const prototypeAdapter = await navigator.gpu.requestAdapter();
    if (!prototypeAdapter) throw Error('No prototype adapter');
    const device = await prototypeAdapter.requestDevice();
    device.addEventListener('uncapturederror', (e) => gpuErrors.push(e.error.message));
    const fixtures = [];
    const lattice = (range, center = [0, 0, 0], predicate = () => true) => {
      const p = [];
      for (const z of range)
        for (const y of range)
          for (const x of range)
            if (predicate(x, y, z)) p.push(x + center[0], y + center[1], z + center[2], 1);
      return p;
    };
    const add = (name, positions, box, solid) =>
      fixtures.push({
        name,
        positions: new Float32Array(positions),
        alive: new Uint32Array(positions.length / 4).fill(1),
        box,
        solid,
      });
    add('Réservoir compact', lattice([-32, -16, 0, 16, 32]), { min: [-80, -80, -80], max: [80, 80, 80] });
    add(
      'Poche air fermée',
      lattice(
        [-48, -32, -16, 0, 16, 32, 48],
        [0, 0, 0],
        (x, y, z) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 16,
      ),
      { min: [-80, -80, -80], max: [80, 80, 80] },
    );
    add(
      'Amas et goutte séparés',
      [...lattice([-16, 0, 16], [-64, 0, 0]), ...lattice([-16, 0, 16], [64, 0, 0])],
      { min: [-112, -64, -64], max: [112, 64, 64] },
    );
    add(
      'Paroi opaque séparatrice',
      [...lattice([-16, 0, 16], [-24, 0, 0]), ...lattice([-16, 0, 16], [24, 0, 0])],
      { min: [-80, -64, -64], max: [80, 64, 64] },
      { min: [-4, -48, -48], max: [4, 48, 48] },
    );
    fixtures.push({
      name: pbf.name,
      positions: new Float32Array(pbf.positions),
      alive: new Uint32Array(pbf.alive),
      box: pbf.grid,
    });
    const result = {
      adapter: identity,
      threshold: 0.5,
      support: 28,
      spacing: 16,
      normalizationCpu: O.normalization,
      normalizationGpuF32: Math.fround(M.worldKernelNormalization()),
      limits: {
        maxParticles: 512,
        maxRays: 256,
        maxCells: 192,
        maxEvents: 16,
        refinements: 24,
        candidateBytes: 16 * 1024 ** 2,
        transitionBytes: 32 * 1024 ** 2,
      },
      pbf,
      scenes: [],
      injected: [],
      gpuErrors,
      resources: [],
      images: [],
      imageRayStatuses: [],
      ok: true,
    };
    const canvas = document.getElementById('proof'),
      ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101a24';
    ctx.fillRect(0, 0, 900, 680);
    ctx.font = '16px system-ui';
    ctx.fillStyle = '#dae7ef';
    ctx.fillText(
      'Dessus / côté                 Dessous / côté                 Coupe du champ (z = 0)',
      14,
      22,
    );
    const normalCanvas = document.createElement('canvas');
    normalCanvas.id = 'normals';
    normalCanvas.width = 900;
    normalCanvas.height = 680;
    document.body.append(normalCanvas);
    const normalCtx = normalCanvas.getContext('2d');
    normalCtx.fillStyle = '#101a24';
    normalCtx.fillRect(0, 0, 900, 680);
    normalCtx.fillStyle = '#dae7ef';
    normalCtx.font = '16px system-ui';
    normalCtx.fillText('Normale monde au premier hit : dessus / dessous (RGB = xyz)', 14, 22);
    const imageScene = async (geometry, fixture, row) => {
      const res = 80,
        size = 280,
        box = fixture.box,
        center = box.min.map((v, i) => (v + box.max[i]) / 2),
        width = box.max[0] - box.min[0],
        height = box.max[1] - box.min[1],
        depth = box.max[2] - box.min[2],
        pixels = [],
        normalImages = [];
      for (const camera of ['above', 'below']) {
        const rays = [];
        for (let y = 0; y < res; y++)
          for (let x = 0; x < res; x++) {
            // Parallel oblique views traverse the exact same immutable world field.
            const d = camera === 'above' ? [0, -1, -0.5] : [0, 1, -0.5],
              len = Math.hypot(...d),
              dir = d.map((v) => v / len);
            rays.push({
              origin: [
                center[0] + (x / (res - 1) - 0.5) * width,
                center[1] + (camera === 'above' ? 1 : -1) * height,
                center[2] + (y / (res - 1) - 0.5) * depth + depth * 0.6,
              ],
              direction: dir,
              tMax: height * 3 + depth,
            });
          }
        const values = [];
        for (let start = 0; start < rays.length; start += 256)
          values.push(...(await geometry.trace(rays.slice(start, start + 256))));
        const statuses = { complete: 0, unresolved: 0, overflow: 0, invalidInput: 0 };
        for (const q of values) statuses[q.status]++;
        result.imageRayStatuses.push({ scene: fixture.name, view: camera, rays: values.length, statuses });
        const image = new ImageData(res, res);
        values.forEach((q, i) => {
          const len = q.waterLength || 0,
            a = 1 - Math.exp(-len * 0.022),
            p = i * 4;
          image.data[p] = Math.round(20 + 40 * a);
          image.data[p + 1] = Math.round(31 + 180 * a);
          image.data[p + 2] = Math.round(44 + 205 * a);
          if (q.status !== 'complete') {
            image.data[p] = 255;
            image.data[p + 1] = 0;
          }
          image.data[p + 3] = 255;
        });
        pixels.push(image);
        const normalImage = new ImageData(res, res);
        values.forEach((q, i) => {
          const n = q.firstBoundary?.outwardNormal;
          for (let axis = 0; axis < 3; axis++)
            normalImage.data[i * 4 + axis] = n ? Math.round((n[axis] * 0.5 + 0.5) * 255) : [16, 26, 36][axis];
          normalImage.data[i * 4 + 3] = 255;
        });
        normalImages.push(normalImage);
      }
      const slice = new ImageData(res, res);
      for (let y = 0; y < res; y++)
        for (let x = 0; x < res; x++) {
          const p = [box.min[0] + (width * x) / (res - 1), box.max[1] - (height * y) / (res - 1), center[2]],
            q = geometry.point(p),
            a = q.medium === 'water' ? Math.min(1, 0.5 + q.value) : 0,
            i = (x + res * y) * 4;
          slice.data[i] = q.medium === 'solid' ? 160 : Math.round(18 + 45 * a);
          slice.data[i + 1] = q.medium === 'solid' ? 110 : Math.round(28 + 175 * a);
          slice.data[i + 2] = q.medium === 'solid' ? 70 : Math.round(40 + 205 * a);
          slice.data[i + 3] = 255;
        }
      pixels.push(slice);
      const scratch = document.createElement('canvas');
      scratch.width = scratch.height = res;
      for (let i = 0; i < 3; i++) {
        scratch.getContext('2d').putImageData(pixels[i], 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(scratch, i * 300 + 10, 40 + row * 310, size, size);
      }
      for (let i = 0; i < normalImages.length; i++) {
        scratch.getContext('2d').putImageData(normalImages[i], 0, 0);
        normalCtx.imageSmoothingEnabled = false;
        normalCtx.drawImage(scratch, i * 300 + 10, 40 + row * 310, size, size);
      }
      normalCtx.fillStyle = '#dae7ef';
      normalCtx.fillText(fixture.name + ' · normales du champ', 12, 338 + row * 310);
      ctx.fillStyle = '#dae7ef';
      ctx.fillText(fixture.name + ' · 33³ · τ 0,5', 12, 338 + row * 310);
    };
    try {
      for (let fi = 0; fi < fixtures.length; fi++) {
        const f = fixtures[fi],
          scene = {
            name: f.name,
            particleCount: f.alive.length,
            positions: [...f.positions],
            alive: [...f.alive],
            box: f.box,
            solid: f.solid,
            grids: [],
          };
        for (const nodes of [33, 65]) {
          const grid = { ...f.box, nodes, solid: f.solid };
          const cpu = O.buildCpu(grid, f.positions, f.alive);
          const geometry = await M.OpticalWorldGeometry.create(device, grid);
          try {
            const field = await geometry.reconstruct(f.positions, f.alive);
            let maxAbs = 0,
              maxRelative = 0;
            for (let i = 0; i < field.length; i++) {
              maxAbs = Math.max(maxAbs, Math.abs(field[i] - cpu[i]));
              maxRelative = Math.max(
                maxRelative,
                Math.abs(field[i] - cpu[i]) / Math.max(1e-6, Math.abs(cpu[i])),
              );
            }
            const center = f.box.min.map((v, i) => (v + f.box.max[i]) / 2),
              width = f.box.max[0] - f.box.min[0],
              height = f.box.max[1] - f.box.min[1];
            const rays = [
              { origin: [f.box.min[0] + 1, center[1], center[2]], direction: [1, 0, 0], tMax: width - 2 },
              { origin: [f.box.max[0] - 1, center[1], center[2]], direction: [-1, 0, 0], tMax: width - 2 },
              { origin: [center[0], f.box.max[1] - 1, center[2]], direction: [0, -1, 0], tMax: height - 2 },
              { origin: [center[0], f.box.min[1] + 1, center[2]], direction: [0, 1, 0], tMax: height - 2 },
              { origin: center, direction: [1, 0, 0], tMax: width / 2 - 1 },
            ];
            const traces = await geometry.trace(rays),
              checks = traces.map((gpu, i) => {
                const cpu = O.traceCpu(field, grid, rays[i]);
                return {
                  ray: rays[i],
                  gpu,
                  transmission:
                    gpu.waterLength === null
                      ? null
                      : M.worldBeerTransmission([0.01, 0.02, 0.03], gpu.waterLength),
                  sigmaA: [0.01, 0.02, 0.03],
                  cpu,
                  errors: O.compareTrace(
                    gpu,
                    cpu,
                    Math.max(...grid.min.map((v, i) => (grid.max[i] - v) / (nodes - 1))),
                  ),
                };
              });
            const expected =
              fi === 1
                ? checks[0].gpu.waterIntervals.length === 2 && checks[4].gpu.originMedium === 'air'
                : fi === 2
                  ? checks[0].gpu.waterIntervals.length === 2
                  : fi === 3
                    ? checks[0].gpu.boundaries.at(-1)?.kind === 'solid'
                    : true;
            const passed =
              maxAbs <= 3e-5 &&
              checks.every((q) => q.errors.length === 0) &&
              expected &&
              M.worldHasAirBorder(field, nodes);
            const resources = M.worldResourcePlan(nodes);
            result.resources.push({
              scene: f.name,
              nodes,
              bytes: geometry.resourceBytes,
              buffers: resources,
            });
            scene.grids.push({
              nodes,
              step: grid.min.map((v, i) => (grid.max[i] - v) / (nodes - 1)),
              construction: { maxAbs, maxRelative, toleranceAbs: 3e-5 },
              airBorder: M.worldHasAirBorder(field, nodes),
              checks,
              expected,
              passed,
            });
            if (!passed) result.ok = false;
            if (nodes === 33 && (fi === 1 || fi === 2)) {
              await imageScene(geometry, f, fi === 1 ? 0 : 1);
            }
          } finally {
            geometry.destroy();
          }
        }
        scene.resolutionComparison = scene.grids[0].checks.map((c, i) => ({
          ray: c.ray,
          waterLength33: c.gpu.waterLength,
          waterLength65: scene.grids[1].checks[i].gpu.waterLength,
          deltaLength: scene.grids[1].checks[i].gpu.waterLength - c.gpu.waterLength,
          roots33: c.gpu.boundaries.map((b) => b.t),
          roots65: scene.grids[1].checks[i].gpu.boundaries.map((b) => b.t),
        }));
        result.scenes.push(scene);
      }
      // Injected algebraic fields isolate traversal from reconstruction error.
      const grid = { min: [-1, -1, -1], max: [1, 1, 1], nodes: 33 },
        geo = await M.OpticalWorldGeometry.create(device, grid);
      const injected = async (name, fn, rays, expectedStatus) => {
        const field = new Float32Array(33 ** 3);
        for (let z = 0; z < 33; z++)
          for (let y = 0; y < 33; y++)
            for (let x = 0; x < 33; x++)
              field[x + 33 * (y + 33 * z)] = fn(-1 + x / 16, -1 + y / 16, -1 + z / 16);
        await geo.injectField(field);
        const values = await geo.trace(rays, { injectedInterior: true });
        for (let i = 0; i < rays.length; i++) {
          const cpu = O.traceCpu(field, grid, rays[i]),
            errors = O.compareTrace(values[i], cpu, 1 / 16);
          if (expectedStatus) {
            errors.splice(0, errors.length);
            if (values[i].status !== expectedStatus) errors.push(`expected ${expectedStatus}`);
          }
          result.injected.push({
            name: `${name}/${i}`,
            ray: rays[i],
            gpu: values[i],
            cpu,
            errors,
            passed: errors.length === 0,
          });
          if (errors.length) result.ok = false;
        }
      };
      try {
        await injected('plan / entrée zéro / sortie zéro / eau / parallèle', (x) => x, [
          { origin: [-0.75, 0, 0], direction: [1, 0, 0], tMax: 1.5 },
          { origin: [0, 0, 0], direction: [1, 0, 0], tMax: 0.75 },
          { origin: [0, 0, 0], direction: [-1, 0, 0], tMax: 0.75 },
          { origin: [0.25, 0.25, 0], direction: [0, 1, 0], tMax: 0.5 },
          { origin: [0.75, 0, 0], direction: [-1, 0, 0], tMax: 1.5 },
        ]);
        await injected('parallèle proche strictement eau', (x) => x + 5e-7, [
          { origin: [0, 0, 0], direction: [0, 1, 0], tMax: 0.5 },
        ]);
        await injected(
          'extremum strictement positif proche',
          (x, y) => (x - 0.03125) * (y - 0.03125) + 5e-7,
          [{ origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 }],
        );
        await injected(
          'extremum strictement négatif proche',
          (x, y) => -(x - 0.03125) * (y - 0.03125) - 5e-7,
          [{ origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 }],
        );
        for (const axis of [0, 1, 2]) {
          const origin = [0, 0, 0],
            direction = [0, 0, 0];
          origin[axis] = 1;
          direction[axis] = -1;
          await injected('entrée face max axe' + axis, (...p) => p[axis] - 0.98, [
            { origin, direction, tMax: 0.06 },
          ]);
        }
        await injected('deux faces nodales éloignées', (x) => 0.5 - Math.abs(x), [
          { origin: [-0.75, 0.1, 0.1], direction: [1, 0, 0], tMax: 1.5 },
        ]);
        const separated = result.injected.at(-1);
        if (separated.gpu.boundaries.length !== 2) {
          separated.errors.push('requires entry and exit on distinct nodal faces');
          separated.passed = result.ok = false;
        }
        const d3 = [1, 1, 1].map((v) => v / Math.sqrt(3));
        await injected('trois racines même cellule', (x, y, z) => (x - 0.01) * (y - 0.03) * (z - 0.05), [
          { origin: [0, 0, 0], direction: d3, tMax: 0.105 },
        ]);
        await injected(
          'trois racines rapprochées',
          (x, y, z) => (x - 0.030625) * (y - 0.03125) * (z - 0.031875),
          [{ origin: [0, 0, 0], direction: d3, tMax: 0.105 }],
        );
        const close = result.injected.at(-1);
        if (close.gpu.boundaries.length !== 3) {
          close.errors.push('requires three separated roots');
          close.passed = result.ok = false;
        }
        for (const name of ['parallèle proche', 'extremum strictement'])
          for (const c of result.injected.filter((c) => c.name.startsWith(name))) {
            if (c.gpu.boundaries.length !== 0) {
              c.errors.push('requires no root');
              c.passed = result.ok = false;
            }
          }
        for (const c of result.injected.filter((c) => c.name.startsWith('entrée face max'))) {
          if (c.gpu.boundaries.length !== 1 || Math.abs(c.gpu.firstBoundary.t - 0.02) > 1e-4) {
            c.errors.push('requires root .02 in last cell');
            c.passed = result.ok = false;
          }
        }
        await injected(
          'quadratique faible amplitude normale définie',
          (x, y, z) => 1e-6 * (x - 0.01) * (y - 0.03) + z,
          [{ origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 }],
        );
        const weak = result.injected.at(-1);
        if (weak.gpu.boundaries.length !== 2) {
          weak.errors.push('requires two amplitude-invariant roots');
          weak.passed = result.ok = false;
        }
        await injected(
          'deux racines trop rapprochées explicites',
          (x, y, z) => x * (y - 2e-7) + z,
          [{ origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 }],
          'unresolved',
        );
        const d2 = [1 / Math.sqrt(2), 1 / Math.sqrt(2), 0];
        await injected('tangence normale définie', (x, y, z) => x * y + 0.125 * z, [
          { origin: [-0.025, -0.025, 0], direction: d2, tMax: 0.08 },
        ]);
        await injected(
          'tangence intérieure normale définie',
          (x, y, z) => (x - 0.03125) * (y - 0.03125) + 0.125 * z,
          [{ origin: [0, 0, 0], direction: d2, tMax: 0.08 }],
          'unresolved',
        );
        await injected(
          'gradient nul',
          (x, y) => (x - 0.03125) * (y - 0.03125),
          [{ origin: [0, 0, 0], direction: d2, tMax: 0.08 }],
          'unresolved',
        );
        await injected(
          'intervalle identiquement nul',
          () => 0,
          [{ origin: [0, 0, 0], direction: [1, 0, 0], tMax: 0.5 }],
          'unresolved',
        );
        const bad = await geo.trace([{ origin: [0, 0, 0], direction: [0, 0, 0], tMax: 1 }], {
          injectedInterior: true,
        });
        result.injected.push({
          name: 'entrée invalide',
          gpu: bad[0],
          passed: bad[0].status === 'invalidInput',
        });
        const invalidBorder = await geo.trace([{ origin: [0, 0, 0], direction: [1, 0, 0], tMax: 0.5 }]);
        result.injected.push({
          name: 'bord air absent',
          gpu: invalidBorder[0],
          passed: invalidBorder[0].status === 'unresolved',
        });
        await injected(
          'overflow 16 interfaces',
          (x) => Math.cos(x * Math.PI * 16),
          [{ origin: [-0.9, 0.2, 0.1], direction: [1, 0, 0], tMax: 1.8 }],
          'overflow',
        );
      } finally {
        geo.destroy();
      }
      const badDevice = await M.OpticalWorldGeometry.create(device, grid);
      try {
        await badDevice.injectField(new Float32Array(33 ** 3).fill(1));
        const [gpu] = await badDevice.trace([{ origin: [0, 0, 0], direction: [1, 0, 0], tMax: 2 }], {
          injectedInterior: true,
        });
        result.injected.push({
          name: 'injectedInterior hors domaine',
          gpu,
          passed: gpu.status === 'unresolved',
        });
      } finally {
        badDevice.destroy();
      }
      // Solid priority at a coincident affine interface, incident absorption retained.
      const solidGrid = { ...grid, solid: { min: [0, -0.5, -0.5], max: [0.5, 0.5, 0.5] } },
        solidGeo = await M.OpticalWorldGeometry.create(device, solidGrid);
      try {
        const field = new Float32Array(33 ** 3);
        for (let z = 0; z < 33; z++)
          for (let y = 0; y < 33; y++)
            for (let x = 0; x < 33; x++) field[x + 33 * (y + 33 * z)] = -(-1 + x / 16);
        await solidGeo.injectField(field);
        const [gpu] = await solidGeo.trace([{ origin: [-0.75, 0, 0], direction: [1, 0, 0], tMax: 1.5 }], {
          injectedInterior: true,
        });
        const passed =
          gpu.status === 'complete' &&
          gpu.boundaries.length === 1 &&
          gpu.firstBoundary.kind === 'solid' &&
          gpu.firstBoundary.mediumBefore === 'water' &&
          Math.abs(gpu.waterLength - 0.75) < 1e-5;
        result.injected.push({ name: 'opaque possède interface coïncidente', gpu, passed });
        const [endGpu] = await solidGeo.trace([{ origin: [-0.75, 0, 0], direction: [1, 0, 0], tMax: 0.75 }], {
          injectedInterior: true,
        });
        result.injected.push({
          name: 'opaque au tMax inclus',
          gpu: endGpu,
          passed: endGpu.firstBoundary?.kind === 'solid' && Math.abs(endGpu.firstBoundary.t - 0.75) < 1e-6,
        });
        const [grazing] = await solidGeo.trace(
          [{ origin: [-0.75, 0.5, 0], direction: [1, 0, 0], tMax: 1.5 }],
          { injectedInterior: true },
        );
        result.injected.push({
          name: 'rayon rasant boîte sans entrée',
          gpu: grazing,
          passed: !grazing.boundaries.some((b) => b.kind === 'solid'),
        });
        if (!passed) result.ok = false;
      } finally {
        solidGeo.destroy();
      }
      result.images.push({
        path: 'geometry-normals.png',
        description: 'GPU first-hit normal from same immutable world field',
      });
      result.images.push({
        path: 'geometry-proof.png',
        description:
          'GPU water-length views above/below and stored-field slices of cavity and detached droplet; no production renderer comparison',
      });
      result.ok &&= gpuErrors.length === 0 && result.injected.every((c) => c.passed);
      return result;
    } finally {
      device.destroy();
      await device.lost;
    }
  });
  await page.locator('#proof').screenshot({ path: directory + 'geometry-proof.png' });
  await page.locator('#normals').screenshot({ path: directory + 'geometry-normals.png' });
} catch (error) {
  errors.push(error.stack || String(error));
  report ??= { ok: false };
} finally {
  await browser.close();
}
report.errors = errors;
report.ok &&= errors.length === 0;
report.finishedAt = new Date().toISOString();
report.sourceHashes = {};
for (const p of sources)
  report.sourceHashes[p] = createHash('sha256')
    .update(await readFile(p))
    .digest('hex');
report.sourceHashesBefore = sourceHashesBefore;
report.sourcesUnchanged = sources.every((p) => report.sourceHashes[p] === sourceHashesBefore[p]);
report.ok &&= report.sourcesUnchanged;
if (report.scenes)
  for (const scene of report.scenes)
    scene.snapshotHash = createHash('sha256')
      .update(
        JSON.stringify({
          positions: scene.positions,
          alive: scene.alive,
          box: scene.box,
          solid: scene.solid,
        }),
      )
      .digest('hex');
await writeFile(directory + 'gpu-result.json', JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      ok: report.ok,
      errors,
      scenes: report.scenes?.map((s) => ({
        name: s.name,
        grids: s.grids.map((g) => ({
          nodes: g.nodes,
          passed: g.passed,
          maxAbs: g.construction.maxAbs,
          errors: g.checks.flatMap((c) => c.errors),
        })),
      })),
      injected: report.injected?.map((c) => ({ name: c.name, passed: c.passed, errors: c.errors })),
    },
    null,
    2,
  ),
);
if (!report.ok) process.exitCode = 1;
