import { OpticalWorldGeometry } from '/src/opticalWorldGeometry.ts';
import { OpticalWorldTransport, resolveWorldOpticalInterface } from '/src/opticalWorldTransport.ts';
import { Render3D } from '/src/render3d.ts';
import { HeightfieldSurface3D } from '/src/heightfieldSurface3d.ts';
import { createEnv3, writeEnv3, estimateWaterLevel3 } from '/src/envUniform3d.ts';
import { camBasis } from '/src/camera3d.ts';
import { checkedRenderTargetAllocation3D } from '/src/renderTargetAllocation3d.ts';
import { gpuDeviceDescriptor } from '/src/renderSafety.ts';
import { shade3Program } from '/src/shaders/3d/shade.ts';
import { compareLayer, tirLayerOracle, transportOracle, compareTransport } from './oracle.mjs';

const SIZE = 192,
  TRANSPORT_SIZE = 96,
  BUDGET = 64 * 1024 ** 2;
const point = (p, d, t) => p.map((v, i) => v + d[i] * t);
const normalize = (v) => v.map((x) => x / Math.hypot(...v));
const hash = async (array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', array.buffer)))
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
function budgetDevice(device, label, resources) {
  let live = 0,
    peak = 0,
    cumulative = 0;
  const entries = [],
    formats = {
      rgba8unorm: 4,
      'rgba8unorm-srgb': 4,
      bgra8unorm: 4,
      'bgra8unorm-srgb': 4,
      rgba16float: 8,
      rg32float: 8,
      r32float: 4,
      depth24plus: 4,
    };
  const own = (object, bytes, type, name) => {
    live += bytes;
    cumulative += bytes;
    peak = Math.max(peak, live);
    const entry = { type, label: name || null, bytes, destroyed: false };
    entries.push(entry);
    const destroy = object.destroy.bind(object);
    object.destroy = () => {
      if (!entry.destroyed) {
        entry.destroyed = true;
        live -= bytes;
      }
      destroy();
    };
    return object;
  };
  const reserve = (bytes) => {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || live + bytes > BUDGET)
      throw Error('R31-b explicit 64MiB budget before allocation');
  };
  const createBuffer = device.createBuffer.bind(device);
  device.createBuffer = (d) => {
    reserve(d.size);
    return own(createBuffer(d), d.size, 'buffer', d.label);
  };
  const createTexture = device.createTexture.bind(device);
  device.createTexture = (d) => {
    const size = d.size;
    const width = size.width ?? size[0],
      height = size.height ?? size[1] ?? 1,
      layers = size.depthOrArrayLayers ?? size[2] ?? 1,
      bpp = formats[d.format];
    if (!bpp) throw Error('Unbudgeted format ' + d.format);
    let bytes = 0;
    for (let mip = 0; mip < (d.mipLevelCount ?? 1); mip++)
      bytes += Math.max(1, width >> mip) * Math.max(1, height >> mip) * layers * bpp * (d.sampleCount ?? 1);
    reserve(bytes);
    return own(createTexture(d), bytes, 'texture', d.label);
  };
  return () => {
    const report = {
      label,
      peakRequestedBytes: peak,
      cumulativeRequestedBytes: cumulative,
      remainingBeforeDeviceDestroy: live,
      budgetBytes: BUDGET,
      entries,
      pipelineBytes: 'unknown',
      swapchainBytes: 'unknown',
      depth24plusBytes: 'conservative 4 bytes/texel request estimate',
    };
    resources.push(report);
  };
}
async function newDevice(label, report) {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error('No WebGPU adapter');
  report.adapter = {
    vendor: adapter.info.vendor,
    architecture: adapter.info.architecture,
    device: adapter.info.device,
    description: adapter.info.description,
  };
  const descriptor = gpuDeviceDescriptor(adapter);
  report.deviceDescriptors ??= {}; report.deviceDescriptors[label] = descriptor;
  const device = await adapter.requestDevice(descriptor);
  device.addEventListener('uncapturederror', (e) => report.gpuErrors.push(label + ': ' + e.error.message));
  return { device, finish: budgetDevice(device, label, report.resources) };
}
function pixelsData(rgba, size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), size, size), 0, 0);
  return c.toDataURL('image/png');
}
function worldPixels(traces, mode) {
  const bytes = new Uint8ClampedArray(traces.length * 4);
  traces.forEach((q, i) => {
    let color = [220, 0, 220];
    if (q.status === 'complete') {
      if (mode === 'mask') color = q.firstBoundary?.kind === 'airWater' ? [235, 235, 235] : [10, 18, 26];
      if (mode === 'normal') {
        const n = q.firstBoundary?.outwardNormal;
        color = n ? n.map((v) => Math.round((v * 0.5 + 0.5) * 255)) : [10, 18, 26];
      }
      if (mode === 'length')
        color = [
          255 * (1 - Math.exp(-q.waterLength / 64)),
          255 * (1 - Math.exp(-q.waterLength / 128)),
          255 * (1 - Math.exp(-q.waterLength / 256)),
        ];
    }
    bytes.set([...color, 255], 4 * i);
  });
  return bytes;
}
function camera(scene, pose) {
  const center = scene.grid.min.map((v, i) => (v + scene.grid.max[i]) / 2);
  const span = Math.max(...scene.grid.min.map((v, i) => scene.grid.max[i] - v));
  const base = { yaw: 0.7, pitch: -0.28, dist: span * 1.25, target: center, flyEye: null };
  if (pose === 'below') return { ...base, pitch: 0.22, dist: span * 1.05 };
  if (pose === 'grazing') return { ...base, yaw: 1.25, pitch: -0.02, dist: span * 1.35 };
  if (pose === 'inside') return { ...base, yaw: 0, pitch: 0, dist: 0, flyEye: center };
  return base;
}
function cameraRays(cam, size, distance = 4096) {
  const basis = camBasis(cam.yaw, cam.pitch, cam.dist, cam.target, cam.flyEye),
    tan = Math.tan((50 * Math.PI) / 360),
    rays = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (((x + 0.5) / size) * 2 - 1) * tan,
        v = (1 - ((y + 0.5) / size) * 2) * tan;
      rays.push({
        origin: basis.eye.map(Math.fround),
        direction: normalize(basis.fwd.map((f, i) => f + u * basis.right[i] + v * basis.up[i])).map(
          Math.fround,
        ),
        tMax: distance,
      });
    }
  return rays;
}
const countStatuses = (results) => results.reduce((s, q) => ((s[q.status] = (s[q.status] || 0) + 1), s), {});
async function traceBatches(geometry, rays) {
  const results = [];
  for (let i = 0; i < rays.length; i += 256) results.push(...(await geometry.trace(rays.slice(i, i + 256))));
  return results;
}
async function readColor(device, texture, size) {
  const row = Math.ceil((size * 4) / 256) * 256;
  const staging = await checkedRenderTargetAllocation3D(
    device,
    () =>
      device.createBuffer({
        label: 'R31-b native PNG staging',
        size: row * size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      }),
    (b) => b?.destroy(),
  );
  try {
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer(
      { texture },
      { buffer: staging, bytesPerRow: row },
      { width: size, height: size },
    );
    device.queue.submit([enc.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const source = new Uint8Array(staging.getMappedRange()),
      bytes = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) bytes.set(source.subarray(y * row, y * row + size * 4), y * size * 4);
    staging.unmap();
    if (texture.format.startsWith('bgra'))
      for (let i = 0; i < bytes.length; i += 4) [bytes[i], bytes[i + 2]] = [bytes[i + 2], bytes[i]];
    return bytes;
  } finally {
    staging.destroy();
  }
}
function buildScene(name, source, grid, translation) {
  const positions = [],
    appearance = [];
  for (let i = 0; i < source.positions.length / 4; i++)
    if (source.alive[i]) {
      positions.push(
        ...source.positions.slice(4 * i, 4 * i + 3).map((v, a) => Math.fround(v + translation[a])),
        source.positions[4 * i + 3],
      );
      appearance.push(...positions.slice(-4, -1), Math.max(0.28, Math.min(1, source.positions[4 * i + 3])));
    }
  return {
    name,
    positions: new Float32Array(positions),
    appearance: new Float32Array(appearance),
    alive: new Uint32Array(positions.length / 4).fill(1),
    sourcePositions: new Float32Array(source.positions),
    sourceAlive: new Uint32Array(source.alive),
    translation,
    grid: {
      min: grid.min.map((v, i) => v + translation[i]),
      max: grid.max.map((v, i) => v + translation[i]),
      nodes: 33,
    },
  };
}
async function scenesFromFrozen(a) {
  const definitions = [
    ['cavity', 'Poche air fermée', [0, 128, 0]],
    ['two-clusters', 'Amas et goutte séparés', [0, 128, 0]],
    ['PBF343', a.pbf.name, [0, 0, 0]],
  ];
  const scenes = [];
  for (const [name, sourceName, translation] of definitions) {
    const source = a.scenes.find((s) => s.name === sourceName);
    if (!source) throw Error('Missing frozen R31-a source ' + sourceName);
    const serialized = JSON.stringify({
      positions: source.positions,
      alive: source.alive,
      box: source.box,
      solid: source.solid,
    });
    const frozenHash = await hash(new TextEncoder().encode(serialized));
    if (frozenHash !== source.snapshotHash) throw Error('R31-a frozen snapshot hash mismatch ' + name);
    const scene = buildScene(name, source, source.box, translation);
    scene.hashes = {
      frozenSnapshot: frozenHash,
      expectedR31aSnapshot: source.snapshotHash,
      sourcePositions: await hash(scene.sourcePositions),
      sourceAlive: await hash(scene.sourceAlive),
      transformedPositions: await hash(scene.positions),
      compactedAlive: await hash(scene.alive),
      appearancePacket: await hash(scene.appearance),
    };
    scene.hfLevel = estimateWaterLevel3(scene.alive.length, 16, scene.grid.min, scene.grid.max);
    scene.poses = ['above', 'below', 'grazing', ...(scene.name === 'cavity' ? ['inside'] : [])];
    scenes.push(scene);
  }
  return scenes;
}
async function nativeComparison(scenes, report) {
  for (const kind of ['ssfr', 'hybrid']) {
    const { device, finish } = await newDevice('native-' + kind, report);
    let renderer, hf, particles;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    try {
      renderer = await checkedRenderTargetAllocation3D(
        device,
        () => Render3D.create(canvas, device, { aniso: false, hybrid: kind === 'hybrid' }),
        (r) => r?.destroy(),
      );
      renderer.temporalWeight = 0;
      renderer.bloomAmt = 0;
      renderer.wallAdhesion = 0;
      renderer.ssfr.ior = 4 / 3;
      renderer.ssfr.sigmaR = 0.01;
      renderer.ssfr.sigmaG = 0.0048;
      renderer.ssfr.sigmaB = 0.0022;
      await renderer.resize(SIZE, SIZE, 1);
      await renderer.setHeadless();
      for (const scene of scenes) {
        particles?.destroy();
        hf?.destroy();
        particles = await checkedRenderTargetAllocation3D(
          device,
          () =>
            device.createBuffer({
              label: 'R31-b compact real render packet',
              size: scene.appearance.byteLength,
              usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
            }),
          (b) => b?.destroy(),
        );
        device.queue.writeBuffer(particles, 0, scene.appearance);
        renderer.attachParticles(particles);
        hf = await HeightfieldSurface3D.create(device, {
          resolution: 32,
          minX: scene.grid.min[0],
          maxX: scene.grid.max[0],
          minZ: scene.grid.min[2],
          maxZ: scene.grid.max[2],
          waterLevel: scene.hfLevel,
        });
        hf.reset();
        renderer.attachHeightfield(hf.renderSource());
        const env = createEnv3();
        writeEnv3(env, {
          tap: [0, 0, 0],
          tapOn: 0,
          bmin: scene.grid.min,
          bmax: scene.grid.max,
          floorOn: 0,
          time: 0,
          sunAz: 129,
          sunEl: 59,
          cutawayOff: 1,
          sel: 0,
          keyI: 1,
          fillI: 0.42,
          solidPts: 0,
          bloom: 0,
          bodies: 0,
          rocks: 0,
          lights: 0,
          solids: 0,
          hfRes: 32,
          hfWater: scene.hfLevel,
          hfHybrid: kind === 'hybrid' ? 1 : 0,
          waterY: scene.hfLevel,
        });
        for (const pose of scene.poses) {
          Object.assign(renderer, camera(scene, pose));
          const record = {
            scene: scene.name,
            pose,
            kind,
            camera: camera(scene, pose),
            views: {},
            ptR: renderer.ptR,
            wallAdhesion: renderer.wallAdhesion,
            terms: { ...renderer.ssfr },
            hfLevel: scene.hfLevel,
            hfReset: true,
            count: scene.alive.length,
          };
          for (const [name, view] of [
            ['final', 0],
            ['mask', 11],
            ['normal', 4],
            ...(pose === 'above'
              ? [
                  ['rawDepth', 1],
                  ['filteredDepth', 2],
                  ['beer', 6],
                  ['refraction', 8],
                ]
              : []),
          ]) {
            renderer.ssfr.view = view;
            renderer.temporalValid = false;
            renderer.frame(scene.alive.length, 0, env);
            await device.queue.onSubmittedWorkDone();
            const bytes = await readColor(device, renderer.offTex, SIZE);
            record.views[name] = pixelsData(bytes, SIZE);
            if (name === 'mask' || name === 'normal') record['_' + name] = bytes;
          }
          if (renderer.lastErr) throw Error(renderer.lastErr);
          report.native.push(record);
        }
      }
    } finally {
      particles?.destroy();
      hf?.destroy();
      renderer?.destroy();
      finish();
      device.destroy();
      await device.lost;
    }
  }
}
async function worldComparison(scenes, report) {
  const { device, finish } = await newDevice('world-comparison', report);
  let geometry;
  try {
    for (const scene of scenes) {
      geometry = await OpticalWorldGeometry.create(device, scene.grid);
      await geometry.reconstruct(scene.positions, scene.alive);
      for (const pose of scene.poses) {
        const rays = cameraRays(camera(scene, pose), SIZE),
          traces = await traceBatches(geometry, rays);
        const comparisons = [];
        for (const kind of ['ssfr', 'hybrid']) {
          const native = report.native.find(
            (n) => n.scene === scene.name && n.pose === pose && n.kind === kind,
          );
          let intersection = 0,
            union = 0,
            nativeOnly = 0,
            worldOnly = 0,
            angleSum = 0,
            angleMax = 0,
            normalCount = 0,
            nearClipHits = 0;
          for (let i = 0; i < traces.length; i++) {
            const q = traces[i],
              world = q.status === 'complete' && q.firstBoundary?.kind === 'airWater';
            const mask = native._mask,
              visible = mask[4 * i] > 240 && mask[4 * i + 1] > 240 && mask[4 * i + 2] > 240;
            if (world || visible) union++;
            if (world && visible) intersection++;
            if (visible && !world) nativeOnly++;
            if (world && !visible) worldOnly++;
            if (world && q.firstBoundary.t < 5) nearClipHits++;
            if (world && visible && q.firstBoundary.outwardNormal) {
              let n = q.firstBoundary.outwardNormal;
              if (n.reduce((sum, v, j) => sum + v * rays[i].direction[j], 0) > 0) n = n.map((v) => -v);
              const rgb = native._normal,
                other = normalize([
                  (rgb[4 * i] / 255) * 2 - 1,
                  (rgb[4 * i + 1] / 255) * 2 - 1,
                  (rgb[4 * i + 2] / 255) * 2 - 1,
                ]);
              const angle =
                (Math.acos(
                  Math.max(
                    -1,
                    Math.min(
                      1,
                      n.reduce((sum, v, j) => sum + v * other[j], 0),
                    ),
                  ),
                ) *
                  180) /
                Math.PI;
              angleSum += angle;
              angleMax = Math.max(angleMax, angle);
              normalCount++;
            }
          }
          comparisons.push({
            kind,
            intersection,
            union,
            iou: union ? intersection / union : 1,
            nativeOnly,
            worldOnly,
            normalCount,
            meanNormalAngleDegrees: normalCount ? angleSum / normalCount : null,
            maxNormalAngleDegrees: normalCount ? angleMax : null,
            nearClipHits,
            interpretation:
              'diagnostic differences, not equality gate; native mask includes product opaque occlusion and native normals are oriented to incident ray',
          });
        }
        report.world.push({
          scene: scene.name,
          pose,
          camera: camera(scene, pose),
          comparisons,
          hitCount: traces.filter((q) => q.status === 'complete' && q.firstBoundary?.kind === 'airWater')
            .length,
          statuses: countStatuses(traces),
          views: Object.fromEntries(
            ['mask', 'normal', 'length'].map((mode) => [mode, pixelsData(worldPixels(traces, mode), SIZE)]),
          ),
          centerRays: [
            traces[Math.floor(traces.length / 2)],
            traces[Math.floor(traces.length / 2) + SIZE / 2],
          ],
        });
      }
      geometry.destroy();
      geometry = null;
    }
  } finally {
    geometry?.destroy();
    finish();
    device.destroy();
    await device.lost;
  }
}
async function parityProbe(device, report) {
  const extract = (name) => {
    const start = shade3Program.indexOf('fn ' + name + '('),
      end = shade3Program.indexOf('\n}', start);
    if (start < 0 || end < 0) throw Error('Missing production helper ' + name);
    return shade3Program.slice(start, end + 2);
  };
  const start = shade3Program.indexOf('struct WaterInterface {'),
    end = shade3Program.indexOf('\n}', start);
  const structure = shade3Program.slice(start, end + 2);
  const helpers = ['waterInterfaceForSide', 'F0FromIor', 'termFresnel', 'termFresnelSide']
    .map(extract)
    .join('\n');
  report.paritySource = {
    helpers: await hash(new TextEncoder().encode(helpers)),
    note: 'Exact functions extracted from current shade3Program; parameter explicitly injected, no production source changes',
  };
  for (const ior of [1.33, 1.333, 4 / 3]) {
    const cases = [
      ['air', 0],
      ['air', 30],
      ['air', 45],
      ['water', 40],
      ['water', 50],
      ['water', 80],
    ];
    const input = new Float32Array(cases.length * 8);
    cases.forEach(([before, angle], i) => {
      const a = (angle * Math.PI) / 180;
      input.set([Math.sin(a), 0, -Math.cos(a), before === 'water' ? 1 : 0, 0, 0, 1, 0], i * 8);
    });
    let buffers = [];
    try {
      const allocation = await checkedRenderTargetAllocation3D(
        device,
        async () => {
          const make = (d) => {
            const b = device.createBuffer(d);
            buffers.push(b);
            return b;
          };
          const inp = make({
            label: 'R31-b helper parity input',
            size: input.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          });
          const out = make({
            label: 'R31-b helper parity output',
            size: cases.length * 32,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
          });
          const staging = make({
            label: 'R31-b helper parity readback',
            size: cases.length * 32,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const code = `struct Terms {ior:f32}; const S=Terms(${ior});\n${structure}\n${helpers}\n@group(0)@binding(0)var<storage,read>input:array<vec4f>;@group(0)@binding(1)var<storage,read_write>output:array<vec4f>;@compute@workgroup_size(1)fn main(@builtin(global_invocation_id)id:vec3u){let a=input[id.x*2u];let b=input[id.x*2u+1u];let w=a.w>0.5;let h=waterInterfaceForSide(b.xyz,a.xyz,w);output[id.x*2u]=vec4f(h.direction,termFresnelSide(h.normal,-a.xyz,w,h.k));output[id.x*2u+1u]=vec4f(h.eta,h.cosI,h.k,0.0);}`;
          const module = device.createShaderModule({ code });
          const pipeline = await device.createComputePipelineAsync({
            layout: 'auto',
            compute: { module, entryPoint: 'main' },
          });
          return { inp, out, staging, pipeline };
        },
        () => buffers.forEach((b) => b.destroy()),
      );
      device.queue.writeBuffer(allocation.inp, 0, input);
      const enc = device.createCommandEncoder(),
        pass = enc.beginComputePass();
      pass.setPipeline(allocation.pipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: allocation.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: allocation.inp } },
            { binding: 1, resource: { buffer: allocation.out } },
          ],
        }),
      );
      pass.dispatchWorkgroups(cases.length);
      pass.end();
      enc.copyBufferToBuffer(allocation.out, 0, allocation.staging, 0, cases.length * 32);
      device.queue.submit([enc.finish()]);
      await allocation.staging.mapAsync(GPUMapMode.READ);
      const values = new Float32Array(allocation.staging.getMappedRange().slice(0));
      allocation.staging.unmap();
      cases.forEach(([before, angle], i) => {
        const d = Array.from(input.slice(i * 8, i * 8 + 3)),
          cpu = resolveWorldOpticalInterface(
            d,
            [0, 0, 1],
            before,
            before === 'air' ? 'water' : 'air',
            1,
            ior,
          ),
          expected = [...cpu.direction, cpu.fresnel, cpu.eta, cpu.cosI, cpu.k],
          actual = Array.from(values.slice(i * 8, i * 8 + 7)),
          error = Math.max(...actual.map((v, j) => Math.abs(v - expected[j])));
        report.parity.push({ ior, before, angle, expected, actual, error, ok: error <= 2e-5 });
      });
    } finally {
      buffers.forEach((b) => b.destroy());
    }
  }
}
function sampledField(grid, value) {
  const n = grid.nodes,
    field = new Float32Array(n ** 3);
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        field[x + n * (y + n * z)] = value(
          ...[x, y, z].map((v, i) => grid.min[i] + (v * (grid.max[i] - grid.min[i])) / (n - 1)),
        );
  return field;
}
async function analyticTransport(device, report) {
  const grid = { min: [-128, -128, -128], max: [128, 128, 128], nodes: 33 };
  const base = {
    nAir: 1,
    nWater: 4 / 3,
    sigmaA: [0.01, 0.0048, 0.0022],
    maxEvents: 8,
    maxDistance: 1024,
    receiver: { min: [-120, -120, -120], max: [120, 120, 120], radiance: [1, 1, 1] },
  };
  const layer = sampledField(grid, (x) => Math.min(16 - x, x + 16));
  let transport = await OpticalWorldTransport.createFromField(device, grid, layer, 'analytic-layer-frozen');
  try {
    for (const angle of [0, 30, 45]) {
      const a = (angle * Math.PI) / 180,
        ray = { origin: [48, -64, 0], direction: [-Math.cos(a), Math.sin(a), 0], tMax: 1024 },
        [path] = await transport.trace([ray], base);
      report.analytic.push({ name: 'layer-' + angle, ray, path, check: compareLayer(path, angle) });
    }
    for (const angle of [0, 45]) {
      const a = (angle * Math.PI) / 180,
        ray = { origin: [48, -64, 0], direction: [-Math.cos(a), Math.sin(a), 0], tMax: 1024 },
        [path] = await transport.trace([ray], { ...base, nWater: 1 });
      const water = 32 / Math.cos(a);
      report.analytic.push({
        name: 'equal-IOR-' + angle,
        path,
        check: {
          ok:
            path.status === 'complete' &&
            Math.abs(path.waterLength - water) < 0.002 &&
            Math.abs(path.energyTransmission - 1) < 1e-10 &&
            Math.abs(path.iorFactor - 1) < 1e-10 &&
            path.events.every(
              (e) => Math.hypot(...e.optics.direction.map((v, i) => v - ray.direction[i])) < 2e-5,
            ) &&
            path.radiance.every((v, i) => Math.abs(v - Math.exp(-base.sigmaA[i] * water)) < 2e-5),
        },
      });
    }
    const [noAbsorption] = await transport.trace(
      [{ origin: [48, -64, 0], direction: [-1, 0, 0], tMax: 1024 }],
      { ...base, sigmaA: [0, 0, 0] },
    );
    report.analytic.push({
      name: 'layer-sigma0',
      path: noAbsorption,
      check: {
        ok: noAbsorption.status === 'complete' && Math.abs(noAbsorption.radiance[0] - (48 / 49) ** 2) < 2e-5,
      },
    });
    const [black] = await transport.trace([{ origin: [48, -64, 0], direction: [-1, 0, 0], tMax: 1024 }], {
      ...base,
      receiver: { ...base.receiver, radiance: [0, 0, 0] },
    });
    report.analytic.push({
      name: 'black-receiver',
      path: black,
      check: { ok: black.status === 'complete' && black.radiance.every((v) => v === 0) },
    });
    const a = (50 * Math.PI) / 180,
      [tir] = await transport.trace(
        [{ origin: [0, -80, 0], direction: [Math.cos(a), Math.sin(a), 0], tMax: 1024 }],
        base,
      ),
      expected = tirLayerOracle();
    report.analytic.push({
      name: 'TIR-followed',
      path: tir,
      check: {
        ok:
          tir.status === 'complete' &&
          tir.events.length > 1 &&
          tir.events.every((e) => e.optics.tir) &&
          Math.abs(tir.waterLength - expected.length) < 0.003 &&
          Math.hypot(...tir.terminalPoint.map((v, i) => v - expected.terminalPoint[i])) < 0.005,
        expected,
      },
    });
    const critical = Math.asin(0.75),
      [criticalPath] = await transport.trace(
        [{ origin: [0, -80, 0], direction: [Math.cos(critical), Math.sin(critical), 0], tMax: 1024 }],
        base,
      );
    report.analytic.push({
      name: 'critical-angle-f32',
      path: criticalPath,
      check: {
        ok:
          (criticalPath.status === 'complete' &&
            criticalPath.events[0].optics.tir &&
            criticalPath.events[0].optics.k <= 0) ||
          ['unresolvedContinuation', 'unresolvedGeometry'].includes(criticalPath.status),
      },
    });
    const [inside] = await transport.trace([{ origin: [0, 0, 0], direction: [1, 0, 0], tMax: 1024 }], base);
    report.analytic.push({
      name: 'origin-water',
      path: inside,
      check: {
        ok:
          inside.status === 'complete' &&
          inside.events.length === 1 &&
          inside.events[0].mediumBefore === 'water' &&
          Math.abs(inside.waterLength - 16) < 0.002 &&
          Math.abs(inside.iorFactor - 16 / 9) < 2e-5,
      },
    });
    const [zero] = await transport.trace([{ origin: [16, 0, 0], direction: [-1, 0, 0], tMax: 1024 }], base);
    report.analytic.push({
      name: 'exact-origin-boundary',
      path: zero,
      check: {
        ok:
          zero.status === 'complete' &&
          zero.events.length === 2 &&
          zero.events[0].hit.t === 0 &&
          Math.abs(zero.waterLength - 32) < 0.002,
      },
    });
    const [limited] = await transport.trace([{ origin: [48, 0, 0], direction: [-1, 0, 0], tMax: 1024 }], {
      ...base,
      maxEvents: 0,
    });
    report.analytic.push({
      name: 'event-limit',
      path: limited,
      check: { ok: limited.status === 'pathLimit' && limited.radiance === null },
    });
    const [invalid] = await transport.trace([{ origin: [48, 0, 0], direction: [-1, 0, 0], tMax: NaN }], base);
    report.analytic.push({
      name: 'invalid-tMax',
      path: invalid,
      check: { ok: invalid.status === 'invalidInput' && invalid.queries === 0 },
    });
    const [nearReceiver] = await transport.trace(
      [{ origin: [48, 0, 0], direction: [-1, 0, 0], tMax: 1024 }],
      { ...base, receiver: { min: [15.9999, -120, -120], max: [120, 120, 120], radiance: [1, 1, 1] } },
    );
    report.analytic.push({
      name: 'receiver-within-prefix',
      path: nearReceiver,
      check: {
        ok: nearReceiver.status === 'unresolvedContinuation' || nearReceiver.status === 'unresolvedGeometry',
      },
    });
  } finally {
    transport.destroy();
  }
  const originSolidGrid = { ...grid, solid: { min: [40, -16, -16], max: [48, 16, 16] } };
  transport = await OpticalWorldTransport.createFromField(device, originSolidGrid, layer, 'origin-solid');
  try {
    const [path] = await transport.trace([{ origin: [44, 0, 0], direction: [1, 0, 0], tMax: 1024 }], base);
    const [before] = await transport.trace([{ origin: [64, 0, 0], direction: [-1, 0, 0], tMax: 1024 }], base);
    report.analytic.push({
      name: 'opaque-before-water',
      path: before,
      check: {
        ok:
          before.status === 'complete' &&
          before.events.length === 0 &&
          before.radiance.every((v) => v === 0) &&
          Math.abs(before.terminalPoint[0] - 48) < 0.001,
      },
    });
    report.analytic.push({
      name: 'origin-solid-opaque',
      path,
      check: { ok: path.status === 'complete' && path.radiance.every((v) => v === 0) && path.distance === 0 },
    });
  } finally {
    transport.destroy();
  }
  const opaqueGrid = { ...grid, solid: { min: [-48, -16, -16], max: [-40, 16, 16] } };
  transport = await OpticalWorldTransport.createFromField(device, opaqueGrid, layer, 'opaque-after-layer');
  try {
    const [path] = await transport.trace([{ origin: [48, 0, 0], direction: [-1, 0, 0], tMax: 1024 }], base);
    report.analytic.push({
      name: 'opaque-before-receiver',
      path,
      check: {
        ok:
          path.status === 'complete' &&
          path.events.length === 2 &&
          path.radiance.every((v) => v === 0) &&
          Math.abs(path.terminalPoint[0] + 40) < 0.001,
      },
    });
  } finally {
    transport.destroy();
  }
  // One-cell near-tangent ambiguity and two closely spaced roots must not acquire
  // a fake continuation. These fixtures permit explicit unresolved statuses.
  const smallGrid = { min: [0, 0, 0], max: [2, 2, 2], nodes: 33 };
  for (const [name, fun, ray] of [
    [
      'interior-tangent',
      (x, y, z) => (x - 0.03125) * (y - 0.03125) + 0.125 * z,
      { origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 },
    ],
    [
      'close-roots',
      (x, y, z) => x * (y - 2e-7) + z,
      { origin: [0, 0, 0], direction: [Math.SQRT1_2, Math.SQRT1_2, 0], tMax: 0.08 },
    ],
  ]) {
    transport = await OpticalWorldTransport.createFromField(
      device,
      smallGrid,
      sampledField(smallGrid, fun),
      name,
    );
    try {
      const [path] = await transport.trace([ray], {
        ...base,
        receiver: { min: [0, 0, 0], max: [0.056, 0.056, 0.056], radiance: [1, 1, 1] },
      });
      report.analytic.push({
        name,
        path,
        check: {
          ok:
            ['unresolvedGeometry', 'unresolvedContinuation'].includes(path.status) && path.radiance === null,
        },
      });
    } finally {
      transport.destroy();
    }
  }
}
async function transmissionImages(scenes, report) {
  const { device, finish } = await newDevice('world-transmission', report);
  let transport;
  try {
    await parityProbe(device, report);
    await analyticTransport(device, report);
    for (const scene of scenes) {
      transport = await OpticalWorldTransport.createFromSnapshot(
        device,
        scene.grid,
        scene.positions,
        scene.alive,
        scene.hashes.transformedPositions,
      );
      const snapshot = transport.fieldSnapshot();
      const oracleSettings = {
        nAir: 1,
        nWater: 4 / 3,
        sigmaA: [0.01, 0.0048, 0.0022],
        maxEvents: 8,
        maxDistance: 4096,
        receiver: { min: [-1024, -1024, -1024], max: [1024, 1024, 1024], radiance: [1, 1, 1] },
      };
      const center = scene.grid.min.map((v, j) => (v + scene.grid.max[j]) / 2),
        raysOracle = [];
      for (const [y, z, dy, dz] of [
        [0, 0, 0, 0],
        [6, 4, 0.02, -0.01],
        [10, 3, -0.015, 0.02],
      ])
        raysOracle.push({
          origin: [scene.grid.min[0] - 40, center[1] + y, center[2] + z],
          direction: normalize([1, dy, dz]),
          tMax: 4096,
        });
      if (scene.name === 'cavity')
        raysOracle.push({ origin: center, direction: normalize([1, 0.05, 0.02]), tMax: 4096 });
      const oraclePaths = await transport.trace(raysOracle, oracleSettings);
      for (let i = 0; i < oraclePaths.length; i++) {
        const cpu = transportOracle(snapshot.field, snapshot.grid, raysOracle[i], oracleSettings),
          check = compareTransport(
            oraclePaths[i],
            cpu,
            Math.max(...scene.grid.min.map((v, j) => (scene.grid.max[j] - v) / 32)),
          );
        report.pathOracles.push({
          scene: scene.name,
          ray: raysOracle[i],
          fieldHash: await hash(snapshot.field),
          generation: snapshot.generation,
          path: oraclePaths[i],
          cpu,
          check,
        });
      }
      for (const pose of ['above', ...(scene.name === 'cavity' ? ['inside'] : [])]) {
        const rays = cameraRays(camera(scene, pose), TRANSPORT_SIZE),
          paths = [];
        const settings = {
          nAir: 1,
          nWater: 4 / 3,
          sigmaA: [0.01, 0.0048, 0.0022],
          maxEvents: 8,
          maxDistance: 4096,
          receiver: {
            min: [-1024, -1024, -1024],
            max: [1024, 1024, 1024],
            radiance: [1, 0.9, 0.8],
            checker: true,
          },
        };
        for (let i = 0; i < rays.length; i += 256)
          paths.push(...(await transport.trace(rays.slice(i, i + 256), settings)));
        const pixels = new Uint8ClampedArray(paths.length * 4),
          lengthPixels = new Uint8ClampedArray(paths.length * 4),
          statusPixels = new Uint8ClampedArray(paths.length * 4);
        paths.forEach((p, i) => {
          const color =
            p.status === 'complete'
              ? p.radiance.map((v) => 255 * Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2))
              : [220, 0, 220];
          pixels.set([...color, 255], 4 * i);
          lengthPixels.set(
            [
              Math.min(255, p.waterLength * 2),
              Math.min(255, p.waterLength),
              Math.min(255, p.waterLength * 0.5),
              255,
            ],
            4 * i,
          );
          statusPixels.set(
            [
              ...(p.status === 'complete'
                ? [25, 130, 80]
                : p.status === 'pathLimit'
                  ? [245, 140, 25]
                  : [220, 0, 220]),
              255,
            ],
            4 * i,
          );
        });
        const reasons = paths
          .filter((p) => p.status !== 'complete')
          .reduce((r, p) => ((r[p.reason] = (r[p.reason] || 0) + 1), r), {});
        report.transmission.push({
          scene: scene.name,
          pose,
          statuses: countStatuses(paths),
          reasons,
          queryCount: paths.reduce((s, p) => s + p.queries, 0),
          maxQueries: Math.max(...paths.map((p) => p.queries)),
          maxEvents: Math.max(...paths.map((p) => p.events.length)),
          settings,
          views: {
            transmitted: pixelsData(pixels, TRANSPORT_SIZE),
            length: pixelsData(lengthPixels, TRANSPORT_SIZE),
            status: pixelsData(statusPixels, TRANSPORT_SIZE),
          },
          witnesses: [
            0,
            TRANSPORT_SIZE / 2,
            (TRANSPORT_SIZE / 2) * TRANSPORT_SIZE + TRANSPORT_SIZE / 2,
            paths.length - 1,
          ].map((i) => ({ index: i, path: paths[i] })),
        });
      }
      transport.destroy();
      transport = null;
    }
  } finally {
    transport?.destroy();
    finish();
    device.destroy();
    await device.lost;
  }
}
async function gallery(report) {
  const render = async (name, rows, columns, size) => {
    const canvas = document.createElement('canvas');
    canvas.width = columns.length * (size + 12) + 12;
    canvas.height = rows.length * (size + 44) + 44;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#101a24';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = '13px system-ui';
    ctx.fillStyle = '#dae7ef';
    columns.forEach((c, i) => ctx.fillText(c.label, 12 + i * (size + 12), 20));
    for (let row = 0; row < rows.length; row++) {
      const r = rows[row];
      ctx.fillStyle = '#dae7ef';
      ctx.fillText(r.label, 12, 42 + row * (size + 44));
      for (let col = 0; col < columns.length; col++) {
        const src = columns[col].image(r);
        if (!src) continue;
        const img = new Image();
        img.src = src;
        await img.decode();
        ctx.drawImage(img, 12 + col * (size + 12), 52 + row * (size + 44), size, size);
      }
    }
    canvas.id = name;
    document.querySelector('#images').append(canvas);
    return canvas.toDataURL('image/png');
  };
  const rows = report.world.map((w) => ({
    label: w.scene + ' · ' + w.pose,
    world: w,
    ssfr: report.native.find((n) => n.scene === w.scene && n.pose === w.pose && n.kind === 'ssfr'),
    hybrid: report.native.find((n) => n.scene === w.scene && n.pose === w.pose && n.kind === 'hybrid'),
  }));
  for (const mode of ['final', 'mask', 'normal'])
    report.images.push({
      name: 'comparison-' + mode + '.png',
      data: await render(
        'comparison-' + mode,
        rows,
        [
          { label: 'SSFR réel', image: (r) => r.ssfr.views[mode] },
          { label: 'Hybride réel (HF reset)', image: (r) => r.hybrid.views[mode] },
          {
            label:
              mode === 'final'
                ? 'Monde · longueur eau (diagnostic)'
                : mode === 'normal'
                  ? 'Monde · normale extérieure'
                  : 'Monde · première interface',
            image: (r) => r.world.views[mode === 'final' ? 'length' : mode],
          },
        ],
        SIZE,
      ),
    });
  report.images.push({
    name: 'transmission.png',
    data: await render(
      'transmission',
      report.transmission.map((t) => ({ label: t.scene + ' · ' + t.pose, data: t })),
      [
        { label: 'Composant transmis (η²)', image: (r) => r.data.views.transmitted },
        { label: 'Longueur du trajet eau', image: (r) => r.data.views.length },
        { label: 'Statut : vert complet', image: (r) => r.data.views.status },
      ],
      TRANSPORT_SIZE * 2,
    ),
  });
}
export async function runProbe(frozen) {
  const report = {
    adapter: null,
    gpuErrors: [],
    resources: [],
    scenes: [],
    native: [],
    world: [],
    transmission: [],
    analytic: [],
    pathOracles: [],
    parity: [],
    images: [],
    ok: false,
    laws: {
      productWaterIor: 1.33,
      productSsfrDefaultIor: 1.333,
      diagnosticSsfrOverride: 4 / 3,
      transportWaterIor: 4 / 3,
      transportAirIor: 1,
      sigmaWorld: [0.01, 0.0048, 0.0022],
      nativeUniformSigma: [0.01, 0.0048, 0.0022],
      nativeGeometricBeerEffective: [0.01 * 0.18, 0.0048 * 0.18, 0.0022 * 0.18],
      nativeViewBeerEffective: [
        0.01 * 1.4 * 0.022 * 14,
        0.0048 * 1.05 * 0.022 * 14,
        0.0022 * 0.62 * 0.022 * 14,
      ],
      nativeBeerModel: 'viewBeer differs from field geometric termBeer; native materials kept',
      transport:
        'CPU orchestration + real GPU intersections; transmitted component; TIR followed; non-TIR reflected lobes excluded and accounted',
    },
    limits: {
      nativeSize: SIZE,
      worldSize: SIZE,
      transportImageSize: TRANSPORT_SIZE,
      maxParticles: 512,
      maxEvents: 8,
      maxQueries: 32,
      maxContinuationAttempts: 4,
      maxConcurrentRequestedBytes: BUDGET,
      worldCandidateBytes: 16 * 1024 ** 2,
      worldTransitionBytes: 32 * 1024 ** 2,
    },
    cpuMemory: {
      positionsPerSceneMaxBytes: 512 * 16,
      alivePerSceneMaxBytes: 512 * 4,
      privateFieldBytes: 33 ** 3 * 4,
      imagePrimaryRaysMax: SIZE ** 2,
      transportRayBatchMax: 256,
      transportRetainedPathsMax: TRANSPORT_SIZE ** 2,
      jsObjectBytes: 'not specified by JS engine; counts bounded; separate from GPU requested-byte cap',
    },
  };
  const scenes = await scenesFromFrozen(frozen);
  report.scenes = scenes.map((s) => ({
    name: s.name,
    count: s.alive.length,
    translation: s.translation,
    grid: s.grid,
    hashes: s.hashes,
    hfLevel: s.hfLevel,
    physicalFourthComponent:
      'source pv.w preserved in field input; render packet clamps w to [.28,1] per actual kRenderPack; neither is solver mass',
    appearanceRange: [
      Math.min(...Array.from(s.appearance).filter((_, i) => i % 4 === 3)),
      Math.max(...Array.from(s.appearance).filter((_, i) => i % 4 === 3)),
    ],
    poses: s.poses,
  }));
  try {
    console.log('B1 native start');
    await nativeComparison(scenes, report);
    console.log('B1 world start');
    await worldComparison(scenes, report);
    for (const n of report.native) {
      delete n._mask;
      delete n._normal;
    }
    console.log('B2 transmission start');
    await transmissionImages(scenes, report);
    const finitePath = (p) =>
      p.status !== 'complete' ||
      [
        p.waterLength,
        p.distance,
        p.energyTransmission,
        p.iorFactor,
        ...p.throughput,
        ...p.radiance,
        ...p.terminalPoint,
        ...p.events.flatMap((e) => [...e.optics.direction, e.optics.fresnel, e.hit.t]),
      ].every(Number.isFinite);
    report.finiteCompleteResults =
      report.analytic.every((a) => finitePath(a.path)) &&
      report.pathOracles.every(
        (o) =>
          finitePath(o.path) &&
          (o.cpu.status !== 'complete' ||
            [
              o.cpu.waterLength,
              o.cpu.energy,
              o.cpu.iorFactor,
              ...o.cpu.radiance,
              ...o.cpu.terminalPoint,
              ...o.cpu.events.flatMap((e) => [...e.point, ...e.direction, e.fresnel]),
            ].every(Number.isFinite)),
      );
    await gallery(report);
    report.ok =
      report.finiteCompleteResults &&
      report.gpuErrors.length === 0 &&
      report.parity.every((p) => p.ok) &&
      report.analytic.every((a) => a.check.ok) &&
      report.pathOracles.every((o) => o.check.ok) &&
      report.pathOracles.some(
        (o) => o.scene === 'cavity' && o.path.status === 'complete' && o.path.events.length >= 4,
      ) &&
      report.pathOracles.some(
        (o) => o.scene === 'two-clusters' && o.path.status === 'complete' && o.path.events.length >= 4,
      ) &&
      report.pathOracles.some(
        (o) => o.scene === 'PBF343' && o.path.status === 'complete' && o.path.events.length >= 2,
      ) &&
      report.world.every((w) => w.hitCount > 0);
  } catch (error) {
    report.failure = error.stack || error.message;
  }
  return report;
}
