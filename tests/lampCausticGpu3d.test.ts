import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import {
  lampRefractedCausticRgb3D,
  type LampCausticInput3D,
  type LampSurfaceField3D,
} from '../src/lampCaustic3d';
import { shade3Program } from '../src/wgsl3d';
import { createEnv3, writeEnv3 } from '../src/envUniform3d';

const n = 17,
  min = -64,
  max = 64,
  cell = (max - min) / (n - 1),
  waterY = 60;
type Point = [number, number, number];
const receivers: Point[] = [
  [0, 0, 0],
  [21, 0, 7],
  [-15, 0, 21],
  [55, 0, 0],
  [60, 0, 0],
  [-66, 0, 0],
  [0, 59.5, 0],
  [0, 68, 0],
];
const white: LampCausticInput3D = {
  x: 2,
  y: 132,
  z: 8,
  intensity: 0.9,
  r: 1,
  g: 1,
  b: 1,
  ax: 0,
  ay: -1,
  az: 0,
  cone: 45,
  kind: 'point',
};

// This opt-in numeric comparison uses the production module and real bindings
// on a browser WebGPU device. The compute entry only selects the receiver
// and copies the output of the same function used for floors and walls.
it.skipIf(!process.env.WATER_LAMP_GPU)(
  'compare les RGB de lampCaustics WGSL au calcul CPU',
  async () => {
    const cases = [
      { wave: false, lod: 0, ior: 1.333, lamp: white },
      { wave: false, lod: 0, ior: 1.01, lamp: white },
      { wave: true, lod: 0, ior: 1.333, lamp: white },
      { wave: true, lod: 0.5, ior: 1.333, lamp: white },
      { wave: true, lod: 0, ior: 1.01, lamp: white },
      { wave: true, lod: 0, ior: 1.45, lamp: { ...white, x: 60, z: 0, kind: 'spot' as const, cone: 38 } },
    ];
    const frames = cases.map(({ wave, lod, ior, lamp }) => {
      const samples: number[] = [];
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = min + i * cell,
            z = min + j * cell;
          samples.push(wave ? Math.fround(5 * Math.exp(-(x * x + 1.7 * z * z) / 850)) : 0, 0);
        }
      const heightAt = (x: number, z: number) => {
        if (x < min || z < min || x > max || z > max) throw new Error('outside heightfield');
        const fx = (x - min) / cell,
          fz = (z - min) / cell;
        const i = Math.min(n - 2, Math.floor(fx)),
          j = Math.min(n - 2, Math.floor(fz));
        const u = fx - i,
          v = fz - j;
        const at = (a: number, b: number) => samples[(b * n + a) * 2];
        return (
          (1 - v) * ((1 - u) * at(i, j) + u * at(i + 1, j)) +
          v * ((1 - u) * at(i, j + 1) + u * at(i + 1, j + 1))
        );
      };
      const field: LampSurfaceField3D = {
        waterY,
        cellSize: cell,
        bounds: { minX: min, minZ: min, maxX: max, maxZ: max },
        renderLod: lod,
        ior,
        heightAt,
        normalAt: (x, z) => {
          const dx = heightAt(x - cell, z) - heightAt(x + cell, z),
            dz = heightAt(x, z - cell) - heightAt(x, z + cell);
          const norm = Math.hypot(dx, 2 * cell, dz);
          return [dx / norm, (2 * cell) / norm, dz / norm];
        },
      };
      return {
        expected: receivers.map((hp) => lampRefractedCausticRgb3D(hp, [lamp], field)),
        samples,
        lod,
        ior,
        lamp: [
          lamp.x,
          lamp.y,
          lamp.z,
          lamp.kind === 'spot' ? 1 : 2,
          lamp.intensity,
          lamp.ax,
          lamp.ay,
          lamp.az,
          lamp.cone,
          lamp.r,
          lamp.g,
          lamp.b,
        ],
      };
    });
    const env = createEnv3();
    writeEnv3(env, {
      tap: [0, 0, 0],
      tapOn: 0,
      bmin: [min, 0, min],
      bmax: [max, 160, max],
      floorOn: 1,
      time: 0,
      sunAz: 0,
      sunEl: 0,
      cutawayOff: 0,
      sel: 0,
      keyI: 0,
      fillI: 0,
      solidPts: 0,
      bloom: 0,
      bodies: 0,
      rocks: 0,
      lights: 1,
      solids: 0,
      hfRes: n,
      hfWater: waterY,
      hfHybrid: 1,
    });
    const code =
      shade3Program +
      `
    @group(0) @binding(19) var<storage,read> probePoints: array<vec4f>;
    @group(0) @binding(20) var<storage,read_write> probeRgb: array<vec4f>;
    @compute @workgroup_size(1) fn probe(@builtin(global_invocation_id) gid: vec3u) {
      probeRgb[gid.x] = vec4f(lampCaustics(probePoints[gid.x].xyz),1.0);
    }`;
    const hardware = process.env.WATER_LAMP_GPU === 'hardware';
    const browser = await chromium.launch({
      headless: !hardware,
      executablePath: process.env.CHROMIUM,
      args: hardware
        ? ['--enable-unsafe-webgpu', '--ozone-platform=wayland']
        : ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader'],
    });
    try {
      const page = await browser.newPage();
      await page.route('https://lamp.test/', (route) =>
        route.fulfill({ body: '<!DOCTYPE html><title>Lamp probe</title>', contentType: 'text/html' }),
      );
      await page.goto('https://lamp.test/');
      const observed = await page.evaluate(
        async ({ code, env, points, frames, hardware }) => {
          const adapter = await navigator.gpu?.requestAdapter();
          if (!adapter) throw new Error('WebGPU adapter unavailable');
          if (
            hardware &&
            (adapter.info.isFallbackAdapter ||
              /swiftshader|llvmpipe|software/i.test(adapter.info.description + adapter.info.architecture))
          )
            throw new Error('Hardware adapter required');
          const device = await adapter.requestDevice();
          try {
            const module = device.createShaderModule({ code });
            const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
            if (errors.length) throw new Error(errors.map((e) => e.message).join('\n'));
            const pipe = await device.createComputePipelineAsync({
              layout: 'auto',
              compute: { module, entryPoint: 'probe' },
            });
            const uniform = GPUBufferUsage.UNIFORM,
              storage = GPUBufferUsage.STORAGE;
            const input = (data: number[], usage: number) => {
              const b = device.createBuffer({
                size: data.length * 4,
                usage: usage | GPUBufferUsage.COPY_DST,
              });
              device.queue.writeBuffer(b, 0, new Float32Array(data));
              return b;
            };
            const output = device.createBuffer({
              size: points.length * 4,
              usage: storage | GPUBufferUsage.COPY_SRC,
            });
            const staging = device.createBuffer({
              size: output.size,
              usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
            });
            const blank = input([0, 0, 0, 0], storage),
              bounds = input(env, uniform),
              pts = input(points, storage);
            const tuples: number[][] = [];
            for (const f of frames) {
              const params = input([...new Array<number>(14).fill(0), f.ior, f.lod], uniform);
              const lamp = input(f.lamp, storage),
                wave = input(f.samples, storage);
              const group = device.createBindGroup({
                layout: pipe.getBindGroupLayout(0),
                entries: [
                  [4, bounds],
                  [5, blank],
                  [6, blank],
                  [8, params],
                  [12, lamp],
                  [17, wave],
                  [19, pts],
                  [20, output],
                ].map(([binding, buffer]) => ({
                  binding: binding as number,
                  resource: { buffer: buffer as GPUBuffer },
                })),
              });
              const enc = device.createCommandEncoder(),
                pass = enc.beginComputePass();
              pass.setPipeline(pipe);
              pass.setBindGroup(0, group);
              pass.dispatchWorkgroups(points.length / 4);
              pass.end();
              enc.copyBufferToBuffer(output, 0, staging, 0, output.size);
              device.queue.submit([enc.finish()]);
              await staging.mapAsync(GPUMapMode.READ);
              tuples.push([...new Float32Array(staging.getMappedRange())]);
              staging.unmap();
              params.destroy();
              lamp.destroy();
              wave.destroy();
            }
            return { tuples, vendor: adapter.info.vendor, architecture: adapter.info.architecture };
          } finally {
            device.destroy();
          }
        },
        { code, env: [...env], points: receivers.flatMap((p) => [...p, 1]), frames, hardware },
      );
      let maxError = 0;
      for (const [i, frame] of frames.entries())
        for (const [j, expected] of frame.expected.entries()) {
          const actual = observed.tuples[i].slice(4 * j, 4 * j + 3);
          for (let c = 0; c < 3; c++) {
            const err = Math.abs(actual[c] - expected[c]);
            expect(err, `fixture ${i} point ${j} channel ${c}`).toBeLessThan(0.00008);
            maxError = Math.max(maxError, err);
          }
        }
      console.info(
        `Lamp WGSL ${observed.vendor}/${observed.architecture}: ${cases.length * receivers.length} RGB comparisons, max error ${maxError}`,
      );
    } finally {
      await browser.close();
    }
  },
  30_000,
);
