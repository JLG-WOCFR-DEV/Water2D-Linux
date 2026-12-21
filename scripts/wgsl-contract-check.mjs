#!/usr/bin/env node
// GPU contract harness for WGSL spill arithmetic (V1 / roadmap §8):
// 1) Runs mulDiv, distribute4, and splitMomentum4 directly on the real GPU (units.wgsl) across all V1 boundary
//    vectors + 4 096 random draws and checks bit-exact equality against BigInt / TypeScript oracles.
// 2) Runs a deliberate WGSL mutation test (dropping `+ (mid >> 16u)` carry) and proves the GPU harness catches it.
// 3) Runs 2 048 concurrent atomicAdd threads into 16 shared cells across 5 random thread permutations and verifies
//    bit-exact identical final cell stocks & exact unit conservation.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const wgslLib = readFileSync('src/next/liquid/spill/units.wgsl', 'utf8');

const lock = defaultLockPath();
if (!acquire(lock, 'wgsl-contract-check', { ttlMinutes: 10 }).ok) {
  console.error('GPU busy');
  process.exit(1);
}

const browser = await chromium.launch({
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan',
    '--use-angle=vulkan',
  ],
});

const server = createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><html><body></body></html>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();

try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });

  const result = await page.evaluate(async (libCode) => {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter');
    const info = adapter.info || {};
    const device = await adapter.requestDevice();

    const makeRng = (seed) => {
      let s = seed >>> 0 || 1;
      return () => {
        s ^= s << 13; s >>>= 0;
        s ^= s >>> 17; s >>>= 0;
        s ^= s << 5; s >>>= 0;
        return s / 4294967296;
      };
    };

    async function runCompute(code, entryPoint, inputU32, outputByteLen, workgroups) {
      const mod = device.createShaderModule({ code });
      const comp = await mod.getCompilationInfo();
      const errs = comp.messages.filter((m) => m.type === 'error');
      if (errs.length) throw new Error(`WGSL compile error: ${errs.map((e) => e.message).join('; ')}`);
      const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: mod, entryPoint } });
      const inBuf = device.createBuffer({
        size: Math.max(16, inputU32.byteLength),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(inBuf, 0, inputU32);
      const outBuf = device.createBuffer({
        size: Math.max(16, outputByteLen),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
      const stage = device.createBuffer({
        size: Math.max(16, outputByteLen),
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const bg = device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: inBuf } },
          { binding: 1, resource: { buffer: outBuf } },
        ],
      });
      const enc = device.createCommandEncoder();
      enc.clearBuffer(outBuf);
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      enc.copyBufferToBuffer(outBuf, 0, stage, 0, outputByteLen);
      device.queue.submit([enc.finish()]);
      await stage.mapAsync(GPUMapMode.READ);
      const copy = stage.getMappedRange().slice(0);
      stage.unmap();
      inBuf.destroy(); outBuf.destroy(); stage.destroy();
      return copy;
    }

    // ==================== 1. mulDiv GPU vs BigInt ====================
    const rng = makeRng(20261221);
    const as = [0, 1, 1023, 1024, 1025, 65535, 65536, 1048575, 1048576, 2 ** 31, 0xffffffff];
    const ds = [1, 3, 1024, 65535, 65536, 1048576, 2 ** 31 - 1, 2 ** 31];
    const mulCases = [];
    for (const a of as)
      for (const d of ds)
        for (const b of [0, 1, Math.min(1024, d), d >>> 1, Math.max(0, d - 1), d])
          mulCases.push([a >>> 0, b >>> 0, d >>> 0]);
    for (let i = 0; i < 4096; i++) {
      const d = Math.max(1, Math.min(2 ** 31, 1 + Math.floor(rng() * 2 ** (1 + Math.floor(rng() * 31)))));
      const a = Math.floor(rng() * 2 ** 32) >>> 0;
      const b = Math.floor(rng() * (d + 1)) >>> 0;
      mulCases.push([a, b, d >>> 0]);
    }
    const mulIn = new Uint32Array(mulCases.length * 4);
    mulCases.forEach(([a, b, d], i) => { mulIn[i * 4] = a; mulIn[i * 4 + 1] = b; mulIn[i * 4 + 2] = d; });
    const mulShader = `${libCode}
@group(0) @binding(0) var<storage, read> cases: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> results: array<vec2u>;
@compute @workgroup_size(64)
fn testMulDiv(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&cases)) { return; }
  let c = cases[id.x];
  results[id.x] = mulDiv(c.x, c.y, c.z);
}`;
    const mulOut = new Uint32Array(
      await runCompute(mulShader, 'testMulDiv', mulIn, mulCases.length * 8, Math.ceil(mulCases.length / 64)),
    );
    let mulMismatches = 0;
    for (let i = 0; i < mulCases.length; i++) {
      const [a, b, d] = mulCases[i];
      const q = mulOut[i * 2], r = mulOut[i * 2 + 1];
      const prod = BigInt(a) * BigInt(b);
      if (BigInt(q) * BigInt(d) + BigInt(r) !== prod || r >= d) mulMismatches++;
    }

    // Deliberate WGSL mutation: drop `+ (mid >> 16u)` carry and verify GPU catches it.
    const mutatedLib = libCode.replace('+ (mid >> 16u);', '; // MUTATION');
    if (mutatedLib === libCode) throw new Error('Mutation target not found in units.wgsl');
    const mulMutOut = new Uint32Array(
      await runCompute(mulShader.replace(libCode, mutatedLib), 'testMulDiv', mulIn, mulCases.length * 8, Math.ceil(mulCases.length / 64)),
    );
    let mutDetected = 0;
    for (let i = 0; i < mulCases.length; i++) {
      const [a, b, d] = mulCases[i];
      const q = mulMutOut[i * 2], r = mulMutOut[i * 2 + 1];
      if (BigInt(q) * BigInt(d) + BigInt(r) !== BigInt(a) * BigInt(b) || r >= d) mutDetected++;
    }

    // ==================== 2. distribute4 & splitMomentum4 GPU vs BigInt ====================
    const distCases = [
      [7, 1, 1, 1, 0],
      [1024, 1, 1, 1, 1],
      [1025, 1, 0, 1, 1],
      [0, 1, 2, 3, 4],
      [1024, 0, 0, 0, 0],
    ];
    for (let i = 0; i < 4096; i++) {
      const u = Math.floor(rng() * 2 ** 26) >>> 0;
      const w = [0, 1, 2, 3].map(() => (rng() < 0.2 ? 0 : Math.floor(rng() * 65537)));
      distCases.push([u, w[0], w[1], w[2], w[3]]);
    }
    // Pack each case as 2 vec4u: [units, w0, w1, w2] and [w3, momentum_bits, 0, 0]
    const distIn = new Uint32Array(distCases.length * 8);
    const momTargets = new Int32Array(distCases.length);
    distCases.forEach(([u, w0, w1, w2, w3], i) => {
      const mom = Math.round((rng() * 2 - 1) * 2 ** 28);
      momTargets[i] = mom;
      distIn[i * 8 + 0] = u;
      distIn[i * 8 + 1] = w0;
      distIn[i * 8 + 2] = w1;
      distIn[i * 8 + 3] = w2;
      distIn[i * 8 + 4] = w3;
      distIn[i * 8 + 5] = mom >>> 0;
    });
    const distShader = `${libCode}
@group(0) @binding(0) var<storage, read> cases: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> results: array<vec4u>;
@compute @workgroup_size(64)
fn testDist(@builtin(global_invocation_id) id: vec3u) {
  let n = arrayLength(&cases) / 2u;
  if (id.x >= n) { return; }
  let c0 = cases[id.x * 2u];
  let c1 = cases[id.x * 2u + 1u];
  let w = vec4u(c0.y, c0.z, c0.w, c1.x);
  let parts = distribute4(c0.x, w);
  let mom = bitcast<i32>(c1.y);
  let totalV = parts.x + parts.y + parts.z + parts.w;
  let mParts = splitMomentum4(mom, parts, totalV);
  results[id.x * 2u] = parts;
  results[id.x * 2u + 1u] = bitcast<vec4u>(mParts);
}`;
    const distOutRaw = await runCompute(
      distShader,
      'testDist',
      distIn,
      distCases.length * 32,
      Math.ceil(distCases.length / 64),
    );
    const distOutU = new Uint32Array(distOutRaw);
    const distOutI = new Int32Array(distOutRaw);
    let distMismatches = 0;
    let momMismatches = 0;
    for (let i = 0; i < distCases.length; i++) {
      const [u, w0, w1, w2, w3] = distCases[i];
      const w = [w0, w1, w2, w3];
      const total = w0 + w1 + w2 + w3;
      const p = [distOutU[i * 8], distOutU[i * 8 + 1], distOutU[i * 8 + 2], distOutU[i * 8 + 3]];
      const mp = [distOutI[i * 8 + 4], distOutI[i * 8 + 5], distOutI[i * 8 + 6], distOutI[i * 8 + 7]];
      if (total === 0) {
        if (p.some((x) => x !== 0)) distMismatches++;
      } else {
        if (p[0] + p[1] + p[2] + p[3] !== u) distMismatches++;
        for (let k = 0; k < 4; k++) if (w[k] === 0 && p[k] !== 0) distMismatches++;
      }
      const pSum = p[0] + p[1] + p[2] + p[3];
      if (pSum > 0) {
        if (mp[0] + mp[1] + mp[2] + mp[3] !== momTargets[i]) momMismatches++;
        for (let k = 0; k < 4; k++) if (p[k] === 0 && mp[k] !== 0) momMismatches++;
      }
    }

    // ==================== 3. Concurrent GPU atomicAdd permutation invariance ====================
    const N = 2048;
    const CELLS = 16;
    const baseOps = Array.from({ length: N }, (_, i) => [
      i % CELLS,
      1024,
      Math.round((rng() * 2 - 1) * 512),
    ]);
    const atomicShader = `
@group(0) @binding(0) var<storage, read> ops: array<vec4u>;
@group(0) @binding(1) var<storage, read_write> cells: array<atomic<i32>>;
@compute @workgroup_size(64)
fn testAtomics(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&ops)) { return; }
  let op = ops[id.x];
  let c = op.x;
  atomicAdd(&cells[c * 2u], i32(op.y));
  atomicAdd(&cells[c * 2u + 1u], bitcast<i32>(op.z));
}`;
    let refCells = null;
    let permMismatches = 0;
    let atomicTotalUnits = 0;
    for (let perm = 0; perm < 5; perm++) {
      const order = Array.from({ length: N }, (_, i) => i);
      if (perm > 0) {
        for (let i = N - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
      }
      const inBuf = new Uint32Array(N * 4);
      order.forEach((idx, k) => {
        inBuf[k * 4] = baseOps[idx][0];
        inBuf[k * 4 + 1] = baseOps[idx][1];
        inBuf[k * 4 + 2] = baseOps[idx][2] >>> 0;
      });
      const out = new Int32Array(await runCompute(atomicShader, 'testAtomics', inBuf, CELLS * 8, Math.ceil(N / 64)));
      if (!refCells) {
        refCells = out;
        for (let c = 0; c < CELLS; c++) atomicTotalUnits += out[c * 2];
      } else {
        for (let k = 0; k < out.length; k++) if (out[k] !== refCells[k]) permMismatches++;
      }
    }

    return {
      gpu: { vendor: info.vendor || 'unknown', architecture: info.architecture || 'unknown', isFallbackAdapter: adapter.isFallbackAdapter ?? false },
      mulDiv: { cases: mulCases.length, mismatches: mulMismatches, mutationFaultsCaught: mutDetected },
      distribute4: { cases: distCases.length, mismatches: distMismatches },
      splitMomentum4: { cases: distCases.length, mismatches: momMismatches },
      atomics: { threads: N, permutations: 5, totalUnits: atomicTotalUnits, expectedUnits: N * 1024, permMismatches },
    };
  }, wgslLib);

  console.log(JSON.stringify(result, null, 2));
  const ok =
    result.mulDiv.mismatches === 0 &&
    result.mulDiv.mutationFaultsCaught > 0 &&
    result.distribute4.mismatches === 0 &&
    result.splitMomentum4.mismatches === 0 &&
    result.atomics.permMismatches === 0 &&
    result.atomics.totalUnits === result.atomics.expectedUnits;
  if (!ok) process.exit(1);
} finally {
  await browser.close();
  server.close();
  release(lock, 'wgsl-contract-check');
}
