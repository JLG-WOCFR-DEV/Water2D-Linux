import { unpackAsset } from './packing';

/**
 * A4: the production build ships the binary assets (panorama, baked shapes, tap) gzip-compressed under their own
 * names (vite.config.ts, `packBinaryAssets`), since static hosts compress text but rarely `application/octet-stream`;
 * the panorama and the shapes are re-arranged first (packing.ts). The development server serves them raw; the gzip
 * magic number and the 'W2PK' container tell them apart, so the parsers always read the source format. None of the
 * raw formats starts with 1f 8b ('#?' RGBE, 'SDF2', 'glTF').
 */
export const GZIP_MAGIC = [0x1f, 0x8b] as const;

export function isGzip(buffer: ArrayBuffer): boolean {
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  return head.length === 2 && head[0] === GZIP_MAGIC[0] && head[1] === GZIP_MAGIC[1];
}

/** The bytes themselves, or their gzip inflation by the browser's own DecompressionStream. */
export async function inflateIfGzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  if (!isGzip(buffer)) return buffer;
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function fetchBinary(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = unpackAsset(new Uint8Array(await inflateIfGzip(await response.arrayBuffer())));
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? (bytes.buffer as ArrayBuffer)
    : bytes.slice().buffer;
}
