import { FLOATING_BODY_TEXTURE_SIZE, loadFloatingBodyAsset } from './floatingBodyAssets3d';
import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';
import { ResourceScope } from './resourceScope';
import { PbrTextures3D, PBR_TEXTURES_WGSL } from './pbrTextures3d';
import { cacheCompleted, loadAsset, sceneAsset } from './assetLoading';
import { buildMeshBvh, intersectMesh, meshBvhTrianglePositions, packMeshBvhs, parseGlb, type MeshBvh } from './glbMesh';

import { TAP_MODEL_SCALE, tapModelOrigin } from './tapPlacement3d';
export { TAP_MODEL_SCALE, TAP_OUTLET_LOCAL, tapModelOrigin } from './tapPlacement3d';
let mesh: MeshBvh | undefined;
const loadMesh = (id: string, signal?: AbortSignal) => loadAsset(sceneAsset(id), bytes => buildMeshBvh(parseGlb(bytes)), signal);
const cachedTap = cacheCompleted(signal => loadMesh('tap', signal));
export async function loadTapMesh(signal?: AbortSignal): Promise<MeshBvh> {
  mesh = await cachedTap(signal);
  return mesh;
}
export function pickTapMesh(eye: number[], rd: number[], anchor: ArrayLike<number>): number {
  if (!mesh) return -1;
  const origin = tapModelOrigin(anchor),
    d = eye.map((v, k) => (v - origin[k]) / TAP_MODEL_SCALE);
  const t = intersectMesh(mesh, [-d[2], d[1], d[0]], [-rd[2], rd[1], rd[0]]);
  return t < 0 ? -1 : t * TAP_MODEL_SCALE;
}
let duckMesh: MeshBvh | undefined;
let duckUnitTriangleCache: number[][][] | undefined;
let surfboardMesh: MeshBvh | undefined;
let surfboardTriangleCache: number[][][] | undefined;
export function pickDuckMesh(localEye: number[], localRay: number[], radius: number): number {
  return pickScaledMesh(duckMesh, localEye, localRay, radius);
}
export function pickSurfboardMesh(localEye: number[], localRay: number[], scale: number): number {
  return pickScaledMesh(surfboardMesh, localEye, localRay, scale);
}
function pickScaledMesh(model: MeshBvh | undefined, localEye: number[], localRay: number[], radius: number): number {
  if (!model || radius <= 0) return -1;
  const t = intersectMesh(
    model,
    localEye.map((v) => v / radius),
    localRay,
  );
  return t < 0 ? -1 : t * radius;
}
const loadSceneMeshes = cacheCompleted(async signal => {
  const [tap, tank, duck, ball, surfboard] = await Promise.all([
    loadTapMesh(signal), loadMesh('tank', signal), loadMesh('duck', signal),
    loadFloatingBodyAsset('beach-ball', 0, signal), loadFloatingBodyAsset('surfboard', 1, signal),
  ]);
  signal?.throwIfAborted();
  duckMesh = duck;
  duckUnitTriangleCache = meshBvhTrianglePositions(duck);
  surfboardMesh = surfboard.mesh;
  surfboardTriangleCache = meshBvhTrianglePositions(surfboard.mesh);
  return { meshes: [tap, tank, duck, ball.mesh, surfboard.mesh], layers: [ball.mips, surfboard.mips] };
});
export function duckUnitTriangles(): number[][][] | null {
  return duckUnitTriangleCache ?? null;
}
export function surfboardUnitTriangles(): number[][][] | null {
  return surfboardTriangleCache ?? null;
}

const gpuSceneByDevice = new WeakMap<GPUDevice, SceneAsset3D>();

/** Atlas GPU de scène : robinet, cadre et canard, partagé par renderer. */
export class SceneAsset3D {
  readonly layout: GPUBindGroupLayout;
  readonly bindGroup: GPUBindGroup;
  private readonly nodes: GPUBuffer;
  private readonly triangles: GPUBuffer;
  private readonly params: GPUBuffer;
  private readonly bodyAlbedo: GPUTexture;
  private readonly data = new Float32Array(28);
  readonly triangleCount: number;
  /** Triangle [first, count] of the tap, tank, duck, ball and surfboard meshes. */
  readonly triangleRanges: [number, number][];
  /** Triangles readable from a vertex shader, for the primary-hit raster pass. */
  readonly rasterLayout: GPUBindGroupLayout;
  readonly rasterBindGroup: GPUBindGroup;
  private readonly ranges: [number, number][];
  private refs = 0;
  private alive = true;

  static async acquire(device: GPUDevice, signal?: AbortSignal): Promise<SceneAsset3D> {
    const existing = gpuSceneByDevice.get(device);
    if (existing?.alive) {
      existing.retain();
      return existing;
    }
    const asset = await SceneAsset3D.create(device, signal);
    gpuSceneByDevice.set(device, asset);
    asset.retain();
    return asset;
  }

  static async create(device: GPUDevice, signal?: AbortSignal): Promise<SceneAsset3D> {
    const { meshes, layers } = await loadSceneMeshes(signal);
    const pbr = await PbrTextures3D.create(device, signal);
    let candidate: SceneAsset3D | undefined;
    try {
      return await checkedRenderTargetAllocation3D(device, () => {
        candidate = new SceneAsset3D(device, meshes, layers, pbr);
        return candidate;
      }, () => candidate?.release(), signal);
    } catch (e) {
      if (!candidate) pbr.destroy();
      throw e;
    }
  }

  private constructor(
    private readonly device: GPUDevice,
    meshes: MeshBvh[],
    layers: Awaited<ReturnType<typeof loadFloatingBodyAsset>>['mips'][],
    private readonly pbr: PbrTextures3D,
  ) {
    const resources = new ResourceScope();
    try {
      const mesh = packMeshBvhs(meshes);
      this.ranges = mesh.ranges;
      this.triangleCount = meshes.reduce((n, m) => n + m.triangleCount, 0);
      let firstTriangle = 0;
      this.triangleRanges = meshes.map(m => {
        const range: [number, number] = [firstTriangle, m.triangleCount];
        firstTriangle += m.triangleCount;
        return range;
      });
      const buffer = (label: string, data: ArrayBuffer) => {
        const b = resources.own(device.createBuffer({
          label,
          size: data.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        }));
        device.queue.writeBuffer(b, 0, data);
        return b;
      };
      this.nodes = buffer('tap.bvh', mesh.nodes);
      this.triangles = buffer('tap.triangles', mesh.triangles.buffer);
      this.params = resources.own(device.createBuffer({
        label: 'tap.transform',
        size: this.data.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }));
      this.bodyAlbedo = resources.own(device.createTexture({
        label: 'scene.bodyAlbedo',
        size: [FLOATING_BODY_TEXTURE_SIZE, FLOATING_BODY_TEXTURE_SIZE, layers.length],
        format: 'rgba8unorm',
        mipLevelCount: layers[0].length,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      }));
      layers.forEach((mips, layer) => mips.forEach(({ size, data }, level) => {
        device.queue.writeTexture(
          { texture: this.bodyAlbedo, mipLevel: level, origin: [0, 0, layer] },
          data, { bytesPerRow: size * 4 }, [size, size],
        );
      }));
      this.layout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          {
            binding: 2,
            visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
            buffer: { type: 'uniform' },
          },
          { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
          { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        ],
      });
      this.bindGroup = device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.nodes } },
          { binding: 1, resource: { buffer: this.triangles } },
          { binding: 2, resource: { buffer: this.params } },
          { binding: 3, resource: this.pbr.sampler },
          { binding: 4, resource: this.pbr.color.createView({ dimension: '2d-array' }) },
          { binding: 5, resource: this.pbr.normal.createView({ dimension: '2d-array' }) },
          { binding: 6, resource: this.bodyAlbedo.createView({ dimension: '2d-array' }) },
        ],
      });
      this.rasterLayout = device.createBindGroupLayout({
        label: 'scene.raster',
        entries: [
          { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
          { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
          { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        ],
      });
      this.rasterBindGroup = device.createBindGroup({
        layout: this.rasterLayout,
        entries: [
          { binding: 1, resource: { buffer: this.triangles } },
          { binding: 2, resource: { buffer: this.params } },
          { binding: 3, resource: this.pbr.sampler },
          { binding: 6, resource: this.bodyAlbedo.createView({ dimension: '2d-array' }) },
        ],
      });
    } catch (error) { resources.dispose(); throw error; }
  }
  update(env: ArrayLike<number> | null): void {
    this.data.fill(0);
    this.data.set(this.ranges.flat(), 16);
    if (env) {
      this.data.set(tapModelOrigin(env));
      this.data[3] = TAP_MODEL_SCALE;
      this.data[4] = env[3] > 0.5 ? 1 : 0;
      this.data.set([(env[4] + env[8]) / 2, env[5], (env[6] + env[10]) / 2, 1], 8);
      this.data.set([(env[8] - env[4]) / 440, (env[9] - env[5]) / 300, (env[10] - env[6]) / 440, 0], 12);
      this.data[5] = Math.abs(env[15] - 50) < 0.45 ? 1 : 0;
    }
    this.device.queue.writeBuffer(this.params, 0, this.data);
  }

  retain(): void {
    if (!this.alive) throw new Error('SceneAsset3D: retain after dispose');
    this.refs += 1;
  }

  release(): void {
    if (!this.alive) return;
    this.refs -= 1;
    if (this.refs > 0) return;
    this.alive = false;
    if (gpuSceneByDevice.get(this.device) === this) gpuSceneByDevice.delete(this.device);
    this.nodes.destroy();
    this.triangles.destroy();
    this.params.destroy();
    this.bodyAlbedo.destroy();
    this.pbr.destroy();
  }

  destroy(): void {
    this.release();
  }
}

/** @deprecated Nom historique ; utiliser SceneAsset3D. */
export const TapAsset3D = SceneAsset3D;

export const TAP_ASSET_WGSL = /* wgsl */ `
struct TapNode { lo: vec3f, first: u32, hi: vec3f, count: u32 }
struct TapTriangle { a: vec4f, b: vec4f, c: vec4f, na: vec4f, nb: vec4f, nc: vec4f, colorRough: vec4f, metal: vec4f }
struct TapParams { originScale: vec4f, flags: vec4f, tankOrigin: vec4f, tankScale: vec4f, ranges: vec4f, duckRange: vec4f, surfboardRange: vec4f }
@group(1) @binding(0) var<storage, read> tapNodes: array<TapNode>;
@group(1) @binding(1) var<storage, read> tapTriangles: array<TapTriangle>;
@group(1) @binding(2) var<uniform> tapParams: TapParams;
@group(1) @binding(6) var sceneBodyAlbedo: texture_2d_array<f32>;
struct TapHit { distance: f32, normal: vec3f, color: vec3f, roughness: f32, metallic: f32, selected: f32 }
fn tapBoxHit(ro: vec3f, rd: vec3f, parallel: vec3<bool>, lo: vec3f, hi: vec3f, limit: f32) -> bool {
  if (any(select(vec3<bool>(false), ro < lo, parallel)) || any(select(vec3<bool>(false), ro > hi, parallel))) { return false; }
  let a = (lo - ro) / rd;
  let b = (hi - ro) / rd;
  let near = select(min(a, b), vec3f(0.0), parallel);
  let far = select(max(a, b), vec3f(limit), parallel);
  return min(limit, min(far.x, min(far.y, far.z))) >= max(0.0, max(near.x, max(near.y, near.z)));
}
fn sceneMeshSurface(ro: vec3f, rd: vec3f, maxDistance: f32, first: u32, end: u32, lod: f32) -> TapHit {
  var result = TapHit(-1.0,vec3f(0.0,1.0,0.0),vec3f(0.0),0.2,1.0,0.0);
  // Classify parallel slabs once per ray and never divide by zero.
  let parallel = abs(rd) < vec3f(1e-9);
  let slabDirection = select(rd, vec3f(1.0), parallel);
  var nearest=maxDistance; var at=first;
  var triangle = 0u; var barycentric = vec2f(0.0);
  while (at<end) {
    let node=tapNodes[at];
    if (!tapBoxHit(ro,slabDirection,parallel,node.lo,node.hi,nearest)) {
      if (node.first==0xffffffffu) { at=node.count; } else { at++; }
      continue;
    }
    if (node.first==0xffffffffu) { at++; continue; }
    for (var i=node.first; i<node.first+node.count; i++) {
      let tri=tapTriangles[i]; let e1=tri.b.xyz-tri.a.xyz; let e2=tri.c.xyz-tri.a.xyz;
      let p=cross(rd,e2); let det=dot(e1,p);
      if (abs(det)<1e-15) { continue; }
      let d=ro-tri.a.xyz; let u=dot(d,p)/det; let q=cross(d,e1); let v=dot(rd,q)/det; let t=dot(e2,q)/det;
      if (u<0.0 || v<0.0 || u+v>1.0 || t<=0.00001 || t>=nearest) { continue; }
      nearest=t; triangle=i; barycentric=vec2f(u,v);
    }
    at++;
  }
  if (nearest < maxDistance) {
    let tri = tapTriangles[triangle];
    // Shade only the winning triangle. The traversal needs distance and barycentrics.
    let u = barycentric.x;
    let v = barycentric.y;
    let normal = normalize(tri.na.xyz * (1.0-u-v) + tri.nb.xyz * u + tri.nc.xyz * v);
    result = TapHit(nearest, normal, tri.colorRough.xyz, clamp(tri.colorRough.w, 0.06, 1.0), tri.metal.x, 0.0);
    if (tri.metal.y >= 1.0 && lod >= 0.0) {
      let uv = vec2f(tri.a.w, tri.b.w) * (1.0 - barycentric.x - barycentric.y)
        + vec2f(tri.c.w, tri.na.w) * barycentric.x + vec2f(tri.nb.w, tri.nc.w) * barycentric.y;
      result.color *= textureSampleLevel(sceneBodyAlbedo, scenePbrSampler, uv, i32(tri.metal.y) - 1, lod).rgb;
    }
  }
  return result;
}
fn tapSurface(worldRo: vec3f, worldRd: vec3f, maxDistance: f32) -> TapHit {
  var miss=TapHit(-1.0,vec3f(0.0,1.0,0.0),vec3f(0.0),0.2,1.0,0.0);
  if (tapParams.flags.x < 0.5) { return miss; }
  let scale=tapParams.originScale.w;
  let delta=(worldRo-tapParams.originScale.xyz)/scale;
  let ro=vec3f(-delta.z,delta.y,delta.x);
  let rd=vec3f(-worldRd.z,worldRd.y,worldRd.x)/scale;
  var hit=sceneMeshSurface(ro,rd,maxDistance,u32(tapParams.ranges.x),u32(tapParams.ranges.y),0.0);
  hit.normal=vec3f(hit.normal.z,hit.normal.y,-hit.normal.x);
  hit.selected=tapParams.flags.y;
  if (dot(hit.normal,worldRd)>0.0) { hit.normal=-hit.normal; }
  return hit;
}
fn tankAssetSurface(ro: vec3f, rd: vec3f, maxDistance: f32) -> TapHit {
  var miss=TapHit(-1.0,vec3f(0.0,1.0,0.0),vec3f(0.0),0.3,0.0,0.0);
  if (tapParams.tankOrigin.w < 0.5) { return miss; }
  let scale=max(tapParams.tankScale.xyz,vec3f(0.001));
  var hit=sceneMeshSurface((ro-tapParams.tankOrigin.xyz)/scale,rd/scale,maxDistance,u32(tapParams.ranges.z),u32(tapParams.ranges.w),0.0);
  hit.normal=normalize(hit.normal/scale);
  if (dot(hit.normal,rd)>0.0) { hit.normal=-hit.normal; }
  if (hit.distance > 0.0) {
    // Match the primary raster pass: brushed anodized titanium gallery frame.
    hit.color = vec3f(0.068, 0.078, 0.095);
    hit.roughness = 0.24;
    hit.metallic = 0.82;
  }
  return hit;
}
fn duckAssetSurface(ro: vec3f, rd: vec3f, radius: f32) -> TapHit {
  return sceneMeshSurface(ro/radius,rd/radius,1e6,u32(tapParams.duckRange.x),u32(tapParams.duckRange.y),0.0);
}
fn floatingBodyAssetSurface(ro: vec3f, rd: vec3f, scale: f32, board: bool, textured: bool) -> TapHit {
  let range = select(tapParams.duckRange.zw, tapParams.surfboardRange.xy, board);
  let lod = clamp(log2(max(length(ro) * 0.12 / scale, 1.0)), 0.0, 8.0);
  return sceneMeshSurface(ro/scale,rd/scale,1e6,u32(range.x),u32(range.y),select(-1.0, lod, textured));
}
fn sceneAssetSurface(ro: vec3f, rd: vec3f, maxDistance: f32) -> TapHit {
  var hit=tapSurface(ro,rd,maxDistance);
  let tank=tankAssetSurface(ro,rd,select(maxDistance,hit.distance,hit.distance>0.0));
  if (tank.distance>0.0) { hit=tank; }
  return hit;
}
fn sceneAssetMaterial(hit: TapHit, rd: vec3f, lightDirection: vec3f, key: f32, fill: f32) -> vec3f {
  let N=hit.normal; let V=-rd; let L=lightDirection; let H=normalize(V+L);
  let NoV=max(dot(N,V),0.001); let NoL=max(dot(N,L),0.0); let NoH=max(dot(N,H),0.0);
  let F0=mix(vec3f(0.04),hit.color,hit.metallic);
  let F=F0+(vec3f(1.0)-F0)*pow(1.0-NoV,5.0);
  let a=hit.roughness*hit.roughness; let a2=a*a;
  let denom=NoH*NoH*(a2-1.0)+1.0;
  let D=a2/max(3.14159265*denom*denom,0.00001);
  let k=(hit.roughness+1.0)*(hit.roughness+1.0)/8.0;
  let G=(NoV/(NoV*(1.0-k)+k))*(NoL/(NoL*(1.0-k)+k));
  let directF=F0+(vec3f(1.0)-F0)*pow(1.0-max(dot(V,H),0.0),5.0);
  let spec=directF*D*G/max(4.0*NoV*NoL,0.001);
  let diffuse=hit.color*(1.0-hit.metallic)*(envIrr(N)*(0.45+fill*0.35)+vec3f(NoL*key*0.6));
  var color=diffuse+envSkyRough(reflect(rd,N),hit.roughness)*F+spec*NoL*key*0.65;
  if (hit.selected>0.5) { color+=vec3f(0.22,0.82,1.0)*(0.18+0.82*pow(1.0-NoV,2.4)); }
  return color;
}
fn tapMaterial(hit: TapHit, rd: vec3f, lightDirection: vec3f, key: f32, fill: f32) -> vec3f {
  var color=sceneAssetMaterial(hit,rd,lightDirection,key,fill);
  return color;
}
${PBR_TEXTURES_WGSL}
`;
