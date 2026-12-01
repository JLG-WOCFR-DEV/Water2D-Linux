#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { compareRgbaImages } from './next-image-compare-core.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
};
const manifestPath = option('--manifest');
const candidateDir = option('--candidates');
const outputPath = option('--output');
const deviceKey = option('--device');
if (
  !manifestPath ||
  !candidateDir ||
  !outputPath ||
  !deviceKey ||
  args.some(
    (arg) =>
      arg.startsWith('--') && !['--manifest', '--candidates', '--output', '--device', '--gate'].includes(arg),
  )
) {
  throw new Error(
    'Usage: next-image-compare.mjs --manifest FILE --candidates DIR --device KEY --output FILE [--gate]',
  );
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
if (
  manifest.schema !== 1 ||
  typeof manifest.deviceKey !== 'string' ||
  !manifest.deviceKey ||
  (manifest.chromium !== undefined && (typeof manifest.chromium !== 'string' || !manifest.chromium)) ||
  !Array.isArray(manifest.scenes) ||
  !manifest.scenes.length ||
  new Set(manifest.scenes.map((scene) => scene.id)).size !== manifest.scenes.length ||
  manifest.scenes.some(
    (scene) =>
      !/^[a-z0-9][a-z0-9-]*$/.test(scene.id) ||
      typeof scene.reference !== 'string' ||
      !scene.reference ||
      !/^[a-f0-9]{64}$/.test(scene.sha256) ||
      (scene.mask !== undefined &&
        (typeof scene.mask !== 'string' || !scene.mask || !/^[a-f0-9]{64}$/.test(scene.maskSha256))),
  )
) {
  throw new Error('Invalid device golden manifest');
}
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const browser = await chromium.launch({ headless: true, args: ['--disable-gpu'] });
const page = await browser.newPage();
async function decode(png) {
  const rgba = await page.evaluate(
    async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw Error('Canvas 2D unavailable');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let binary = '';
      for (let offset = 0; offset < pixels.length; offset += 0x8000) {
        binary += String.fromCharCode(...pixels.subarray(offset, offset + 0x8000));
      }
      return { width: canvas.width, height: canvas.height, rgbaBase64: btoa(binary) };
    },
    'data:image/png;base64,' + png.toString('base64'),
  );
  return { width: rgba.width, height: rgba.height, pixels: Buffer.from(rgba.rgbaBase64, 'base64') };
}
const report = {
  schema: 1,
  deviceKey,
  goldenDeviceKey: manifest.deviceKey,
  decoderChromium: browser.version(),
  goldenChromium: manifest.chromium ?? null,
  manifestSha256: digest(await readFile(manifestPath)),
  scenes: [],
};
try {
  for (const scene of manifest.scenes) {
    const observation = { id: scene.id, status: 'unassessed' };
    report.scenes.push(observation);
    if (
      manifest.deviceKey !== deviceKey ||
      (manifest.chromium && manifest.chromium !== report.decoderChromium)
    ) {
      observation.reason =
        manifest.deviceKey !== deviceKey
          ? 'Device key differs from golden'
          : 'Chromium decoder version differs from golden';
      continue;
    }
    try {
      const reference = await readFile(path.resolve(path.dirname(manifestPath), scene.reference));
      const candidate = await readFile(path.resolve(candidateDir, scene.id + '.png'));
      observation.referenceSha256 = digest(reference);
      observation.candidateSha256 = digest(candidate);
      if (observation.referenceSha256 !== scene.sha256) {
        observation.reason = 'Golden hash differs from manifest';
        continue;
      }
      const [left, right] = await Promise.all([decode(reference), decode(candidate)]);
      if (left.width !== right.width || left.height !== right.height) {
        observation.reason = 'Image dimensions differ';
        continue;
      }
      let mask;
      if (scene.mask) {
        const maskBytes = await readFile(path.resolve(path.dirname(manifestPath), scene.mask));
        if (digest(maskBytes) !== scene.maskSha256) {
          observation.reason = 'Mask hash differs from manifest';
          continue;
        }
        const maskImage = await decode(maskBytes);
        if (maskImage.width !== left.width || maskImage.height !== left.height) {
          observation.reason = 'Mask dimensions differ';
          continue;
        }
        mask = Uint8Array.from({ length: left.width * left.height }, (_, index) => {
          const offset = index * 4;
          return maskImage.pixels[offset + 3] >= 128 &&
            maskImage.pixels[offset] + maskImage.pixels[offset + 1] + maskImage.pixels[offset + 2] >= 384
            ? 1
            : 0;
        });
      }
      Object.assign(
        observation,
        compareRgbaImages({
          width: left.width,
          height: left.height,
          reference: left.pixels,
          candidate: right.pixels,
          mask,
          background: scene.background,
          tolerance: scene.tolerance,
        }),
      );
    } catch (error) {
      observation.reason = error instanceof Error ? error.message : String(error);
    }
  }
} finally {
  await browser.close();
}
report.status = report.scenes.every((scene) => scene.status === 'pass')
  ? 'pass'
  : report.scenes.some((scene) => scene.status === 'fail')
    ? 'fail'
    : 'unassessed';
await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, scenes: report.scenes.length, output: outputPath }));
if (args.includes('--gate') && report.status !== 'pass') process.exitCode = 1;
