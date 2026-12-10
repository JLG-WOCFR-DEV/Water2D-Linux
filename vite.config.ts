import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import { packRgbe, packSdf, unpackAsset } from './src/next/render/core/assets/packing.ts';
import { decodeRgbe } from './src/next/render/core/environment/hdr.ts';

/**
 * A4: binary assets ship gzip-compressed under their own names; static hosts compress text, rarely these. The panorama
 * and the baked shapes are first re-arranged without loss (render/core/assets/packing.ts), checked here by unpacking
 * them back: the build keeps plain gzip if the round trip differs. The app inflates them with the browser's
 * DecompressionStream (fetchBinary.ts), so its parsers read the source bytes. JPEG is already compressed, left alone.
 */
export const GZIP_ASSETS = /\.(hdr|sdf|glb)$/;
const sameBytes = (a: ArrayBufferView, b: ArrayBufferView) =>
  Buffer.compare(
    Buffer.from(a.buffer, a.byteOffset, a.byteLength),
    Buffer.from(b.buffer, b.byteOffset, b.byteLength),
  ) === 0;
export function packBinaryAsset(fileName: string, raw: Uint8Array): Uint8Array {
  let packed: Uint8Array | null = null;
  try {
    if (fileName.endsWith('.hdr')) {
      const candidate = packRgbe(raw);
      if (sameBytes(decodeRgbe(unpackAsset(candidate)).rgb, decodeRgbe(raw).rgb)) packed = candidate;
    } else if (fileName.endsWith('.sdf')) {
      const candidate = packSdf(raw);
      if (sameBytes(unpackAsset(candidate), raw)) packed = candidate;
    }
  } catch {
    packed = null;
  }
  return gzipSync(packed ?? raw, { level: 9 });
}
function packBinaryAssets(): Plugin {
  return {
    name: 'water2d:pack-binary-assets',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'asset' || !GZIP_ASSETS.test(output.fileName)) continue;
        const raw = typeof output.source === 'string' ? Buffer.from(output.source) : output.source;
        output.source = packBinaryAsset(output.fileName, raw);
      }
    },
  };
}

export default defineConfig({
  // A4: relative URLs, so that `dist/` opens from any folder of any host (checked by scripts/load-bench.mjs --prefix).
  base: './',
  server: { port: 8000 },
  plugins: [packBinaryAssets()],
  build: {
    target: 'es2022',
    copyPublicDir: false,
    rolldownOptions: {
      // A4: packBinaryAssets spends ~4 s on gzip level 9 of the 8 MB panorama, on purpose (level 7: 0.6 s but 61 kB
      // more for every visitor); the build-time diagnostic would report it on every build.
      checks: { pluginTimings: false },
      output: {
        // A4: the WGSL text of the solver and the renderer is its own chunk, fetched in parallel with the workshop code.
        // O3: the code shared by the page, the workshop, its engine (liquid/loadRuntime.ts) and its deferred parts is
        // one chunk, not a dozen of a few kilobytes each.
        codeSplitting: {
          groups: [
            { name: 'shaders', test: /\.wgsl(\?raw)?$/, priority: 1 },
            { name: 'common', minShareCount: 2 },
          ],
        },
      },
    },
  },
});
