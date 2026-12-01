#!/usr/bin/env node
// Fixed simulated time, render seed and captureImage (no TAA). Run via Portly, under the shared GPU lock.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const base = option('--base', 'http://127.0.0.1:4198'),
  sourceRoot = option('--source-root', '');
const out = option('--out', 'output/liquid-images'),
  reference = option('--reference', null);
// Paired sprite comparison: same renderer and GPU state; replay its previous nonindexed draw command as reference.
const pairCurrent = args.includes('--pair-current');
const sameDrawControl = args.includes('--same-draw-control');
const tiers = option('--tiers', 'default,high').split(',');
const routes = option(
  '--routes',
  'calme,vagues,canard,fontaine-colladon,fontaines-croisees,resonance-bac',
).split(',');
const ticks = Number(option('--ticks', '240'));
// Renderer switches for comparisons and development views, e.g. --renderer screenJets=false,jetDebug=1 (values in JSON).
const rendererSettings = Object.fromEntries(
  option('--renderer', '')
    .split(',')
    .filter(Boolean)
    .map((pair) => {
      const [key, value] = pair.split('=');
      return [key, JSON.parse(value)];
    }),
);
if (!Number.isSafeInteger(ticks) || ticks <= 0 || ticks % 4 !== 0)
  throw new Error('--ticks must be a positive multiple of four');
const mission = `liquid-image-check:${process.pid}`,
  lockPath = defaultLockPath();
if (!acquire(lockPath, mission, { ttlMinutes: 30 }).ok) process.exit(3);
mkdirSync(out, { recursive: true });
let browser;
const report = {
  base,
  sourceRoot,
  reference,
  pairCurrent,
  sameDrawControl,
  ticks,
  taa: false,
  rendererSettings,
  visualSeed: 'frameIndex pinned to fixed four-quantum batches; capture dither phase pinned',
  captureDitherPhase: (ticks / 4 + 1) % 64,
  authoredInputs: {
    vagues: { makeWave: 0.8 },
    'resonance-bac': { amplitudeMetres: 0.002, frequencyHz: 1.74 },
  },
  runs: [],
};
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  report.browserVersion = browser.version();
  for (const tier of tiers)
    for (const route of routes) {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
      });
      await context.addInitScript(
        ({ pairCurrent }) => {
          window.__imageGpuErrors = [];
          const original = GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice = async function (...args) {
            const device = await original.apply(this, args);
            device.addEventListener('uncapturederror', (e) => window.__imageGpuErrors.push(e.error.message));
            return device;
          };
          if (pairCurrent) {
            const spritePasses = new WeakSet(),
              begin = GPUCommandEncoder.prototype.beginRenderPass;
            GPUCommandEncoder.prototype.beginRenderPass = function (desc) {
              const pass = begin.call(this, desc);
              if (desc.label === 'water splashes') spritePasses.add(pass);
              return pass;
            };
            const indexed = GPURenderPassEncoder.prototype.drawIndexed,
              draw = GPURenderPassEncoder.prototype.draw;
            GPURenderPassEncoder.prototype.drawIndexed = function (
              count,
              instances = 1,
              first = 0,
              base = 0,
              instance = 0,
            ) {
              if (window.__imageLegacySprites && spritePasses.has(this)) {
                if (count !== 6 || first !== 0 || base !== 0 || instance !== 0)
                  throw new Error('Unexpected sprite draw arguments');
                return draw.call(this, 6, instances);
              }
              return indexed.call(this, count, instances, first, base, instance);
            };
          }
        },
        { pairCurrent },
      );
      const page = await context.newPage(),
        errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.route('**/liquid-image-check?*', (r) =>
        r.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas></canvas>' }),
      );
      await page.goto(`${base}/liquid-image-check?tier=${tier}&taa=0`);
      const filename = `${route}-${tier}-tick${ticks}.png`;
      try {
        const result = await page.evaluate(
          async ({
            sourceRoot,
            route,
            ticks,
            referenceUrl,
            pairCurrent,
            sameDrawControl,
            rendererSettings,
          }) => {
            const { LiquidRuntime } = await import(`${sourceRoot}/src/next/liquid/runtime.ts`);
            const { sceneById } = await import(`${sourceRoot}/src/next/content/scenes/index.ts`);
            const scene = sceneById(route);
            if (!scene) throw new Error(`Unknown scene ${route}`);
            const runtime = new LiquidRuntime({ canvas: document.querySelector('canvas'), scene });
            const take = (r) => {
              if (!r.ok) throw new Error(r.detail);
              return r.value;
            };
            try {
              runtime.resize(1280, 800, 1);
              await runtime.start();
              take(runtime.setTime({ paused: true }));
              Object.assign(runtime.renderer, rendererSettings);
              if (runtime.status().tick !== 0) throw new Error('Initial tick must be zero');
              if (route === 'vagues') take(runtime.makeWave(0.8));
              if (route === 'resonance-bac')
                take(runtime.setWaveMaker({ amplitudeMetres: 0.002, frequencyHz: 1.74 }));
              for (let tick = 4; tick <= ticks; tick += 4) {
                // Paused display frames may occur between steps. Pin the presentation-only emission seed, too.
                runtime.renderer.frameIndex = (tick - 4) / 4;
                const done = new Promise((resolve) => {
                  const off = runtime.subscribe((s) => {
                    if (s.tick === tick) {
                      off();
                      resolve();
                    }
                  });
                });
                for (let q = 0; q < 4; q++) take(runtime.step());
                await done;
              }
              let pairedReference = null,
                physics = null,
                before = null;
              if (pairCurrent) {
                const { fingerprints } = await import(`${sourceRoot}/src/next/dev/timeCheck.ts`);
                if (!runtime.renderer.spriteIndices)
                  throw new Error('Paired comparison requires the indexed sprite renderer');
                before = await fingerprints(await runtime.sim.snapshot());
                window.__imageLegacySprites = !sameDrawControl;
              }
              let blob;
              const captureFrameIndex = ticks / 4;
              runtime.renderer.frameIndex = captureFrameIndex;
              try {
                blob = take(await runtime.captureImage());
              } finally {
                window.__imageLegacySprites = false;
              }
              if (pairCurrent) {
                const { fingerprints } = await import(`${sourceRoot}/src/next/dev/timeCheck.ts`);
                pairedReference = blob;
                runtime.renderer.frameIndex = captureFrameIndex;
                blob = take(await runtime.captureImage());
                const after = await fingerprints(await runtime.sim.snapshot());
                physics = { before, after, identical: JSON.stringify(before) === JSON.stringify(after) };
              }
              const encode = async (image) => {
                const bytes = new Uint8Array(await image.arrayBuffer());
                let binary = '';
                for (let i = 0; i < bytes.length; i += 32768)
                  binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
                return btoa(binary);
              };
              const png = await encode(blob);
              let comparison = null;
              if (referenceUrl || pairedReference) {
                let referenceBlob = pairedReference;
                if (!referenceBlob) {
                  const response = await fetch(referenceUrl, { cache: 'no-store' });
                  if (!response.ok) throw new Error(`Reference PNG: HTTP ${response.status}`);
                  referenceBlob = await response.blob();
                }
                const rgba = async (image) => {
                  const bitmap = await createImageBitmap(image),
                    canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
                    ctx = canvas.getContext('2d');
                  ctx.drawImage(bitmap, 0, 0);
                  bitmap.close();
                  return ctx.getImageData(0, 0, canvas.width, canvas.height);
                };
                const a = await rgba(referenceBlob),
                  b = await rgba(blob);
                if (a.width !== b.width || a.height !== b.height) throw new Error('PNG dimensions differ');
                let maxChannelDifference = 0,
                  differingChannels = 0;
                for (let i = 0; i < a.data.length; i++) {
                  const delta = Math.abs(a.data[i] - b.data[i]);
                  maxChannelDifference = Math.max(maxChannelDifference, delta);
                  if (delta) differingChannels++;
                }
                comparison = { maxChannelDifference, differingChannels, channels: a.data.length };
              }
              return {
                png,
                referencePng: pairedReference ? await encode(pairedReference) : null,
                tick: runtime.status().tick,
                simSeconds: runtime.status().simSeconds,
                physics,
                particles: runtime.status().particles,
                gpuErrors: window.__imageGpuErrors,
                comparison,
              };
            } finally {
              runtime.dispose();
            }
          },
          {
            sourceRoot,
            route,
            ticks,
            pairCurrent,
            sameDrawControl,
            rendererSettings,
            referenceUrl: reference ? new URL(`${reference}/${filename}`, base).href : null,
          },
        );
        const png = Buffer.from(result.png, 'base64');
        delete result.png;
        if (result.referencePng) {
          const before = Buffer.from(result.referencePng, 'base64');
          writeFileSync(path.join(out, filename.replace('.png', '-before.png')), before);
          result.referenceSha256 = createHash('sha256').update(before).digest('hex');
        }
        delete result.referencePng;
        writeFileSync(path.join(out, filename), png);
        report.runs.push({
          tier,
          route,
          ...result,
          errors,
          file: path.join(out, filename),
          sha256: createHash('sha256').update(png).digest('hex'),
        });
        console.log(
          `${tier} ${route}: tick ${result.tick}, max difference ${result.comparison?.maxChannelDifference ?? 'reference'}`,
        );
      } catch (error) {
        report.runs.push({ tier, route, error: String(error), errors });
      } finally {
        await context.close();
      }
      writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
    }
} finally {
  await browser?.close();
  release(lockPath, mission);
}
report.valid =
  report.runs.length === routes.length * tiers.length &&
  report.runs.every(
    (r) =>
      !r.error &&
      !r.errors.length &&
      !r.gpuErrors.length &&
      (!r.physics || r.physics.identical) &&
      (!r.comparison || r.comparison.maxChannelDifference <= 1),
  );
writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
process.exitCode = report.valid ? 0 : 1;
