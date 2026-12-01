import { loadAsset, sceneAsset } from './assetLoading';
import { parseTexturedGlb } from './glbTextured';
import type { MeshBvh } from './glbMesh';
import { buildRgba8MipChain } from './tileTex';
import { srgbToLinearByte } from './pbrTextures3d';

export const FLOATING_BODY_TEXTURE_SIZE = 256;

export async function loadFloatingBodyAsset(id: string, layer: number, signal?: AbortSignal) {
  return loadAsset(sceneAsset(id), async bytes => {
    const asset = parseTexturedGlb(bytes);
    const material = asset.materials[0];
    const image = asset.images[material.baseColorTextureImage ?? -1];
    if (asset.materials.length !== 1 || material.alphaMode !== 'OPAQUE' || !image
      || material.normalTextureImage !== undefined || material.metallicRoughnessTextureImage !== undefined) {
      throw new Error(`GLB ${id} : matériau opaque avec texture de couleur attendu`);
    }
    const size = FLOATING_BODY_TEXTURE_SIZE;
    const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.mimeType }), { colorSpaceConversion: 'none' });
    let pixels: Uint8Array<ArrayBuffer>;
    try {
      signal?.throwIfAborted();
      if (bitmap.width !== size || bitmap.height !== size) throw new Error(`GLB ${id} : texture ${size}² attendue`);
      const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error(`GLB ${id} : décodeur de texture indisponible`);
      context.drawImage(bitmap, 0, 0);
      pixels = new Uint8Array(context.getImageData(0, 0, size, size).data);
      for (let i = 0; i < pixels.length; i += 4) {
        for (let c = 0; c < 3; c++) pixels[i + c] = srgbToLinearByte(pixels[i + c]);
      }
    } finally { bitmap.close(); }

    // Six unused vec4 lanes in the shared scene BVH carry the exact leaf UVs.
    const mesh: MeshBvh = asset.bvh;
    const uvLanes = [3, 7, 11, 15, 19, 23];
    for (let i = 0; i < mesh.triangleCount; i++) {
      for (let uv = 0; uv < uvLanes.length; uv++) {
        mesh.triangles[i * 32 + uvLanes[uv]] = asset.uvBuffer[i * 6 + uv];
      }
      mesh.triangles[i * 32 + 29] = layer + 1;
    }
    return { mesh, mips: buildRgba8MipChain(pixels, size, false) };
  }, signal);
}
