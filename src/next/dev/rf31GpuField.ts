import { GpuPassProfiler } from '../../gpuProfiler';
import type { ParticleSnapshot } from './particleSnapshot';
import type { Rf31FieldGrid } from './rf31Fields';

export interface Rf31GpuFieldReadback {
  readonly format: 'r32float' | 'r16float';
  readonly values: Float32Array<ArrayBuffer>;
  readonly gpuPassMs: readonly number[] | null;
  readonly gpuConversionMs: readonly number[] | null;
  readonly logicalBytes: { readonly particles: number; readonly offsets: number;
    readonly indices: number; readonly texture: number; readonly intermediate: number;
    readonly packed: number; readonly readback: number };
}

const align256 = (bytes: number) => Math.ceil(bytes / 256) * 256;

function halfToFloat(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = bits >>> 10 & 31, fraction = bits & 1023;
  if (exponent === 0) return sign * 2 ** -14 * fraction / 1024;
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/** CSR bins are built once on the host; only the scalar field is generated on
 * GPU. This is a RF-31 spike over RF-30 snapshots, not a SurfaceField backend. */
export function buildRf31Csr(snapshot: ParticleSnapshot, grid: Rf31FieldGrid): {
  positions: Float32Array<ArrayBuffer>; offsets: Uint32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>; binDimensions: readonly [number, number, number];
} {
  const support = grid.supportRadius;
  const binDimensions = [0, 1, 2].map(axis => Math.ceil((snapshot.bounds.max[axis]
    - snapshot.bounds.min[axis] + 2 * support) / support) + 2) as [number, number, number];
  const binCount = binDimensions[0] * binDimensions[1] * binDimensions[2];
  if (!Number.isSafeInteger(binCount) || binCount > 1_000_000
    || snapshot.particleCount < 1 || snapshot.records.length !== snapshot.particleCount * 7) {
    throw Error('Invalid RF-31 CSR fixture');
  }
  const positions = new Float32Array(snapshot.particleCount * 4);
  const offsets = new Uint32Array(binCount + 1);
  const keys = new Uint32Array(snapshot.particleCount);
  const keyFor = (x: number, y: number, z: number) => (z * binDimensions[1] + y) * binDimensions[0] + x;
  for (let particle = 0; particle < snapshot.particleCount; particle++) {
    const base = particle * 7;
    const coords = [snapshot.records[base], snapshot.records[base + 1], snapshot.records[base + 2]];
    if (coords.some((value, axis) => !Number.isFinite(value)
      || value < snapshot.bounds.min[axis] || value > snapshot.bounds.max[axis])) {
      throw Error(`Invalid RF-31 CSR particle ${particle}`);
    }
    positions.set(coords, particle * 4);
    const bin = coords.map((value, axis) => Math.floor((value - grid.min[axis]) / support));
    if (bin.some((value, axis) => value < 0 || value >= binDimensions[axis])) throw Error('RF-31 CSR bin outside grid');
    const key = keyFor(bin[0], bin[1], bin[2]);
    keys[particle] = key;
    offsets[key + 1]++;
  }
  for (let bin = 0; bin < binCount; bin++) offsets[bin + 1] += offsets[bin];
  const cursor = offsets.slice(0, binCount);
  const indices = new Uint32Array(snapshot.particleCount);
  for (let particle = 0; particle < snapshot.particleCount; particle++) indices[cursor[keys[particle]]++] = particle;
  if (offsets[binCount] !== snapshot.particleCount) throw Error('RF-31 CSR count mismatch');
  return { positions, offsets, indices, binDimensions };
}

const zhuShader = /* wgsl */`
struct Config { grid: vec4u, bins: vec4u, originVoxel: vec4f, radii: vec4f }
@group(0) @binding(0) var<storage, read> particles: array<vec4f>;
@group(0) @binding(1) var<storage, read> offsets: array<u32>;
@group(0) @binding(2) var<storage, read> indices: array<u32>;
@group(0) @binding(3) var field: texture_storage_3d<r32float, write>;
@group(0) @binding(4) var<uniform> config: Config;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (any(gid >= config.grid.xyz)) { return; }
  let point = config.originVoxel.xyz + (vec3f(gid) + vec3f(0.5)) * config.originVoxel.w;
  let bin = vec3i(floor((point - config.originVoxel.xyz) / config.radii.x));
  var sum = 0.0;
  var centered = vec3f(0.0);
  for (var dz = -1; dz <= 1; dz++) {
    let z = bin.z + dz;
    if (z < 0 || z >= i32(config.bins.z)) { continue; }
    for (var dy = -1; dy <= 1; dy++) {
      let y = bin.y + dy;
      if (y < 0 || y >= i32(config.bins.y)) { continue; }
      for (var dx = -1; dx <= 1; dx++) {
        let x = bin.x + dx;
        if (x < 0 || x >= i32(config.bins.x)) { continue; }
        let key = (u32(z) * config.bins.y + u32(y)) * config.bins.x + u32(x);
        for (var slot = offsets[key]; slot < offsets[key + 1u]; slot++) {
          let relative = point - particles[indices[slot]].xyz;
          let squared = dot(relative, relative);
          if (squared >= config.radii.y) { continue; }
          let weight = pow(1.0 - squared / config.radii.y, 3.0);
          sum += weight;
          centered += weight * relative;
        }
      }
    }
  }
  var value = config.radii.x - config.radii.z;
  if (sum > 0.0) { value = length(centered / sum) - config.radii.z; }
  textureStore(field, vec3i(gid), vec4f(value, 0.0, 0.0, 0.0));
}`;

/** WebGPU on Metal cannot write r16float storage textures. Pack each adjacent
 * pair into a padded buffer, then copy it into a sampled r16float texture. */
const packShader = /* wgsl */`
struct Config { grid: vec4u, bins: vec4u, originVoxel: vec4f, radii: vec4f }
@group(0) @binding(0) var source: texture_3d<f32>;
@group(0) @binding(1) var<storage, read_write> packed: array<u32>;
@group(0) @binding(2) var<uniform> config: Config;

@compute @workgroup_size(8, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let x = gid.x * 2u;
  if (x >= config.grid.x || gid.y >= config.grid.y || gid.z >= config.grid.z) { return; }
  let first = textureLoad(source, vec3i(i32(x), i32(gid.y), i32(gid.z)), 0).x;
  var second = first;
  if (x + 1u < config.grid.x) {
    second = textureLoad(source, vec3i(i32(x + 1u), i32(gid.y), i32(gid.z)), 0).x;
  }
  let slot = (gid.z * config.grid.y + gid.y) * config.grid.w + gid.x;
  packed[slot] = pack2x16float(vec2f(first, second));
}`;

export async function buildRf31GpuZhuField(device: GPUDevice, snapshot: ParticleSnapshot,
  grid: Rf31FieldGrid, format: 'r32float' | 'r16float', repetitions = 5): Promise<Rf31GpuFieldReadback> {
  if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 10) throw Error('Invalid RF-31 repetitions');
  const csr = buildRf31Csr(snapshot, grid), [nx, ny, nz] = grid.dimensions;
  const texelBytes = format === 'r16float' ? 2 : 4, bytesPerRow = align256(nx * texelBytes);
  const readbackBytes = bytesPerRow * ny * nz, textureBytes = nx * ny * nz * texelBytes;
  const uniform = new ArrayBuffer(64), uints = new Uint32Array(uniform), floats = new Float32Array(uniform);
  uints.set([nx, ny, nz, bytesPerRow / 4, ...csr.binDimensions, 0], 0);
  floats.set([...grid.min, grid.voxelSize, grid.supportRadius, grid.supportRadius ** 2,
    grid.particleRadius, grid.densityIso], 8);
  const buffers: GPUBuffer[] = [];
  const textures: GPUTexture[] = [];
  const profiler = new GpuPassProfiler(device, repetitions * (format === 'r16float' ? 2 : 1));
  try {
    const upload = (data: Float32Array | Uint32Array, usage: GPUBufferUsageFlags) => {
      const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
      buffers.push(buffer);
      device.queue.writeBuffer(buffer, 0, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      return buffer;
    };
    const particles = upload(csr.positions, GPUBufferUsage.STORAGE);
    const offsets = upload(csr.offsets, GPUBufferUsage.STORAGE);
    const indices = upload(csr.indices, GPUBufferUsage.STORAGE);
    const config = upload(new Uint32Array(uniform), GPUBufferUsage.UNIFORM);
    const field = device.createTexture({ size: [nx, ny, nz], dimension: '3d', format: 'r32float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING });
    textures.push(field);
    const texture = format === 'r16float'
      ? device.createTexture({ size: [nx, ny, nz], dimension: '3d', format: 'r16float',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC | GPUTextureUsage.TEXTURE_BINDING })
      : field;
    if (texture !== field) textures.push(texture);
    const readback = device.createBuffer({ size: readbackBytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    buffers.push(readback);
    const shader = device.createShaderModule({ code: zhuShader });
    const compilation = await shader.getCompilationInfo();
    if (compilation.messages.some(message => message.type === 'error')) {
      throw Error(`RF-31 WGSL: ${compilation.messages.map(message => message.message).join('; ')}`);
    }
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto',
      compute: { module: shader, entryPoint: 'main' } });
    const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: particles } }, { binding: 1, resource: { buffer: offsets } },
      { binding: 2, resource: { buffer: indices } }, { binding: 3, resource: field.createView() },
      { binding: 4, resource: { buffer: config } },
    ] });
    let packed: GPUBuffer | undefined, packPipeline: GPUComputePipeline | undefined;
    let packGroup: GPUBindGroup | undefined;
    if (format === 'r16float') {
      packed = device.createBuffer({ size: readbackBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      buffers.push(packed);
      const packModule = device.createShaderModule({ code: packShader });
      const packCompilation = await packModule.getCompilationInfo();
      if (packCompilation.messages.some(message => message.type === 'error')) {
        throw Error(`RF-31 pack WGSL: ${packCompilation.messages.map(message => message.message).join('; ')}`);
      }
      packPipeline = await device.createComputePipelineAsync({ layout: 'auto',
        compute: { module: packModule, entryPoint: 'main' } });
      packGroup = device.createBindGroup({ layout: packPipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: field.createView() }, { binding: 1, resource: { buffer: packed } },
        { binding: 2, resource: { buffer: config } },
      ] });
    }
    await profiler.allocate();
    profiler.beginFrame();
    const encoder = device.createCommandEncoder();
    for (let repeat = 0; repeat < repetitions; repeat++) {
      const pass = encoder.beginComputePass(profiler.computePassDescriptor('rf31-zhu-field'));
      pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(nx / 4), Math.ceil(ny / 4), Math.ceil(nz / 4));
      pass.end();
      if (packed && packPipeline && packGroup) {
        const conversion = encoder.beginComputePass(profiler.computePassDescriptor('rf31-pack-half'));
        conversion.setPipeline(packPipeline); conversion.setBindGroup(0, packGroup);
        conversion.dispatchWorkgroups(Math.ceil(nx / 16), Math.ceil(ny / 4), Math.ceil(nz / 4));
        conversion.end();
      }
    }
    if (packed) encoder.copyBufferToTexture({ buffer: packed, bytesPerRow, rowsPerImage: ny },
      { texture }, { width: nx, height: ny, depthOrArrayLayers: nz });
    profiler.resolve(encoder);
    encoder.copyTextureToBuffer({ texture }, { buffer: readback, bytesPerRow, rowsPerImage: ny },
      { width: nx, height: ny, depthOrArrayLayers: nz });
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const raw = new DataView(readback.getMappedRange());
    const values = new Float32Array(nx * ny * nz);
    let index = 0;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, index++) {
      const offset = (z * ny + y) * bytesPerRow + x * texelBytes;
      values[index] = format === 'r16float' ? halfToFloat(raw.getUint16(offset, true)) : raw.getFloat32(offset, true);
    }
    readback.unmap();
    const timings = await profiler.read();
    return { format, values,
      gpuPassMs: timings?.filter(item => item.name.startsWith('rf31-zhu-field')).map(item => item.ms) ?? null,
      gpuConversionMs: format === 'r16float'
        ? timings?.filter(item => item.name.startsWith('rf31-pack-half')).map(item => item.ms) ?? null
        : null,
      logicalBytes: { particles: csr.positions.byteLength, offsets: csr.offsets.byteLength,
        indices: csr.indices.byteLength, texture: textureBytes,
        intermediate: format === 'r16float' ? nx * ny * nz * 4 : 0,
        packed: format === 'r16float' ? readbackBytes : 0, readback: readbackBytes } };
  } finally {
    await device.queue.onSubmittedWorkDone();
    profiler.destroy();
    for (const texture of textures) texture.destroy();
    for (const buffer of buffers) buffer.destroy();
  }
}
