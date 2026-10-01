import { SCENE_TILE_MAP_WORLD_3D } from './sceneVisible3d';
import { buildRgba8MipChain } from './tileTex';
import { cacheCompleted, loadAsset, sceneAsset } from './assetLoading';
import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';

/** Linear albedo+roughness and tangent-space normal+AO, two reusable materials. */
type Maps = { color: Uint8Array<ArrayBuffer>; normal: Uint8Array<ArrayBuffer>; size: number };
const ids = ['tiles036', 'terrazzo_tiles'];
export function srgbToLinearByte(value: number): number {
  const s = value / 255;
  return Math.round(255 * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
}
async function readMap(id: string, role: string, signal?: AbortSignal): Promise<ImageData> {
  return loadAsset(sceneAsset(`${id}-${role}`), async bytes => {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
    try {
      signal?.throwIfAborted();
      if (bitmap.width !== 1024 || bitmap.height !== 1024) throw new Error(`PBR ${id}: expected 1K square map`);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }, signal);
}
const loadMaps = cacheCompleted<Maps[]>(async signal =>
    Promise.all(
      ids.map(async (id) => {
        const [albedo, normal, arm] = await Promise.all(
          ['albedo', 'normal', id === 'tiles036' ? 'roughness' : 'arm'].map((role) => readMap(id, role, signal)),
        );
        const color = new Uint8Array(albedo.data.length),
          n = new Uint8Array(normal.data);
        for (let i = 0; i < color.length; i += 4) {
          for (let k = 0; k < 3; k++) color[i + k] = srgbToLinearByte(albedo.data[i + k]);
          color[i + 3] = arm.data[i + 1];
          n[i + 3] = id === 'tiles036' ? 255 : arm.data[i];
        }
        return { color, normal: n, size: albedo.width };
      }),
    ),
);
export class PbrTextures3D {
  color!: GPUTexture;
  normal!: GPUTexture;
  sampler!: GPUSampler;
  static async create(device: GPUDevice, signal?: AbortSignal): Promise<PbrTextures3D> {
    const maps = await loadMaps(signal);
    signal?.throwIfAborted();
    const textures = new PbrTextures3D(device);
    try {
      await textures.allocate(maps, signal);
      return textures;
    } catch (error) {
      textures.destroy();
      throw error;
    }
  }
  private constructor(private readonly device: GPUDevice) {}

  /**
   * Couleur et normales, une couche par matériau. Publiées après les scopes,
   * hors plafond 384/768. L'échantillonneur n'est créé qu'ensuite.
   * Une carte de 1024 garde 11 niveaux.
   */
  async allocate(maps: readonly Maps[], signal?: AbortSignal): Promise<void> {
    if (this.color && this.normal) return;
    signal?.throwIfAborted();
    const prepared = maps.map(map => ({
      color: buildRgba8MipChain(map.color, map.size, false),
      normal: buildRgba8MipChain(map.normal, map.size, true),
    }));
    const created: GPUTexture[] = [];
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    const size = maps[0].size;
    const owned = await checkedRenderTargetAllocation3D(this.device, () => {
      const upload = (channel: 'color' | 'normal') => {
        const texture = this.device.createTexture({
          label: `scene.pbr.${channel}`,
          size: [size, size, maps.length],
          format: 'rgba8unorm',
          mipLevelCount: prepared[0][channel].length,
          usage,
        });
        created.push(texture);
        prepared.forEach((map, layer) => {
          map[channel].forEach((mip, level) => {
            this.device.queue.writeTexture(
              { texture, mipLevel: level, origin: [0, 0, layer] },
              mip.data,
              { bytesPerRow: mip.size * 4 },
              [mip.size, mip.size],
            );
          });
        });
        return texture;
      };
      return { color: upload('color'), normal: upload('normal') };
    }, () => { for (const texture of created) texture.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      for (const texture of created) texture.destroy();
      throw error;
    }
    this.color = owned.color;
    this.normal = owned.normal;
    this.sampler = this.device.createSampler({
      addressModeU: 'repeat',
      addressModeV: 'repeat',
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      maxAnisotropy: 4,
    });
  }
  destroy(): void {
    this.color?.destroy();
    this.normal?.destroy();
  }
}
export const PBR_TEXTURES_WGSL = /* wgsl */ `
@group(1) @binding(3) var scenePbrSampler: sampler;
@group(1) @binding(4) var scenePbrColor: texture_2d_array<f32>;
@group(1) @binding(5) var scenePbrNormal: texture_2d_array<f32>;
struct ScenePbr { color: vec3f, normal: vec3f, roughness: f32, ao: f32 }
fn sceneTileMaps(p: vec3f, eye: vec3f, material: i32) -> ScenePbr {
  // Tiles036 : 10×10 dalles sur SCENE_TILE_MAP_WORLD_3D, identique SSFR/heightfield.
  let uv = p.xz / ${SCENE_TILE_MAP_WORLD_3D.toFixed(1)};
  let lod = clamp(log2(max(length(p-eye) * 0.006, 1.0)), 0.0, 10.0);
  let c = textureSampleLevel(scenePbrColor, scenePbrSampler, uv, material, lod);
  let n = textureSampleLevel(scenePbrNormal, scenePbrSampler, uv, material, lod);
  let localN = n.xyz * 2.0 - 1.0;
  // Images have top-left origin; OpenGL's tangent +V is opposite world +Z.
  return ScenePbr(c.rgb, normalize(vec3f(localN.x * 0.65, max(localN.z, 0.2), -localN.y * 0.65)), clamp(c.a, 0.1, 0.95), n.a);
}
fn sceneTileLight(p: vec3f, eye: vec3f, L: vec3f, key: f32, fill: f32, material: i32) -> vec3f {
  let m = sceneTileMaps(p, eye, material); let V = normalize(eye-p); let N = m.normal;
  let NoV = max(dot(N,V), 0.001); let NoL = max(dot(N,L), 0.0); let H = normalize(V+L);
  let F = vec3f(0.04) + vec3f(0.96)*pow(1.0-NoV, 5.0);
  let a = m.roughness*m.roughness; let a2=a*a; let nh=max(dot(N,H),0.0);
  let den=nh*nh*(a2-1.0)+1.0; let D=a2/max(3.14159265*den*den,0.0001);
  let k=(m.roughness+1.0)*(m.roughness+1.0)*0.125;
  let G=(NoV/(NoV*(1.0-k)+k))*(NoL/(NoL*(1.0-k)+k));
  return m.color*(envIrr(N)*(0.36+fill*0.2)+vec3f(NoL*key*0.65))*mix(0.6,1.0,m.ao)
    + envSkyRough(reflect(-V,N),m.roughness)*F*0.42 + vec3f(0.04)*D*G/max(4.0*NoV,0.01)*key;
}
`;
