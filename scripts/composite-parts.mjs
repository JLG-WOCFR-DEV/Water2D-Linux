#!/usr/bin/env node
// What the final picture (`compositeFs`) spends its time on, and what an optimised version of it gains at equal picture
// (roadmap of 27 December, lot 4). One frozen instant per scene; the page then swaps the pass's program on the spot, so
// every variant draws the same water from the same camera. Development server only, headless, under the GPU lock.
//   node scripts/composite-parts.mjs --base=http://127.0.0.1:4188 --cases=grand-splash@2,crique@3 \
//     [--set=parts|<file.mjs>] [--only=<words of names>] [--rounds=4] [--frames=12] [--viewport=1280x800] [--query=tier=high] [--wait=20] [--out=<json>] [--shots=<folder>]
// `parts` cuts one part of the picture at a time: what the pass loses is what the part costs. The part stays in the
// program, behind a test that never holds, so that its bindings and its registers are still there.
// A set from a file exports `variants`: { name: (source) => source }, the source being the one the page compiled.
// Per variant: median milliseconds of the pass over the rounds (interleaved), and against the current program the mean gap
// of the picture, the share of pixels apart by more than 1/100, and the largest gap (linear light, clipped to 1).
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { all, cut, swap } from "./shader-edits.mjs";
import { acquire, defaultLockPath, release } from "./gpu-lock.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    return [key, rest.join("=")];
  }),
);
const base = args.base ?? "http://127.0.0.1:4188";
const rounds = Number(args.rounds ?? 4),
  frames = Number(args.frames ?? 12);
const [width, height] = (args.viewport ?? "1280x800").split("x").map(Number);

const PARTS = {
  "rien (passe vide)": cut("compositeColour", "vec4f(0.1)"),
  "vitre avant seule": swap(
    "if (entry.traced) { inside =",
    "if (entry.traced && F.viewport.x < 0.0) { inside =",
  ),
  "table et pièce": cut("outside", "vec3f(0.1)"),
  "table seule": cut("tableColour", "vec3f(0.1)"),
  "ombre du bac sur la table": cut("boxPlaneOcclusion", "0.0"),
  "surface de l’eau (marche)": cut("marchSurface", "-1.0"),
  "marche au pas double": swap(
    "let stepMetres = 0.5 * F.volumeMin.w;\n  var previous",
    "let stepMetres = F.volumeMin.w;\n  var previous",
  ),
  "rayon miroir": swap(
    "if (inWater && branch == 0u && all(",
    "if (F.viewport.x < 0.0 && inWater && branch == 0u && all(",
  ),
  "reflets sur l’eau": cut(
    "surfaceReflection",
    "environmentRadiance(reflect(direction, facing))",
  ),
  "normale de l’eau": cut("waterNormal", "vec3f(0.0, 1.0, 0.0)"),
  "ondelettes et ménisque": all(
    cut("rippledNormal", "outward"),
    cut("meniscusNormal", "outward"),
  ),
  "objets (rencontre)": cut("bodyHit", "vec2f(1e9, -1.0)"),
  "objets (couleur)": cut("shadeBody", "vec3f(0.1)"),
  "objets (ombre)": cut("bodyShadowWithin", "1.0"),
  "boîtes et roche (rencontre)": cut("solidHit", "1e9"),
  "boîtes et roche (couleur)": cut("shadeSolid", "vec3f(0.1)"),
  "boîtes contre la vitre": cut("wetAtGlass", "wet(p)"),
  "roche (ombre)": cut("rockShadow", "1.0"),
  "roche (ciel ouvert)": cut("rockOpenness", "1.0"),
  "fond (couleur et lumière)": cut("floorLight", "vec3f(0.5)"),
  caustiques: cut("causticTap", "1.0"),
  "eau sur les vitres": cut("wetGlassEntry", "entry"),
  "pièce (panorama)": cut("environmentRadiance", "vec3f(0.3)"),
  "profondeur des solides": cut("opaqueDepth", "1e6"),
};
const everything =
  !args.set || args.set === "parts"
    ? PARTS
    : (await import(pathToFileURL(path.resolve(args.set)).href)).variants;
const only = args.only?.split(",");
const variants = Object.fromEntries(
  Object.entries(everything).filter(
    ([name]) => !only || only.some((word) => name.includes(word)),
  ),
);
const began = Date.now(),
  say = (text) =>
    console.error(`[${((Date.now() - began) / 1000).toFixed(0)} s] ${text}`);

const mission = `composite-parts:${process.pid}`,
  lock = defaultLockPath();
const until = Date.now() + Number(args.wait ?? 20) * 60_000;
while (!acquire(lock, mission, { ttlMinutes: 30, stealExpired: true }).ok) {
  if (Date.now() > until) throw new Error("GPU lock held");
  await new Promise((resolve) => setTimeout(resolve, 3000));
}
say("GPU lock taken");
const free = () => release(lock, mission);
process.on("exit", free);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => process.exit(1));

const browser = await chromium.launch({
  headless: true,
  args: [
    "--enable-unsafe-webgpu",
    "--ignore-gpu-blocklist",
    "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan",
    "--use-angle=vulkan",
  ],
});
const report = [];
try {
  for (const one of (args.cases ?? "grand-splash@2").split(",")) {
    const [route, at] = one.split("@");
    const page = await browser.newPage({ viewport: { width, height } });
    page.on(
      "console",
      (message) =>
        message.text().startsWith("bench:") && say(message.text().slice(7)),
    );
    page.on("pageerror", (error) => console.error("page:", error.message));
    await page.addInitScript(() => {
      const kept = (globalThis.__composite = { code: null });
      const module = GPUDevice.prototype.createShaderModule;
      GPUDevice.prototype.createShaderModule = function (descriptor) {
        if (descriptor.label === "water") kept.code = descriptor.code;
        return module.call(this, descriptor);
      };
      const texture = GPUDevice.prototype.createTexture;
      GPUDevice.prototype.createTexture = function (descriptor) {
        const read =
          descriptor.format === "rgba16float" ? GPUTextureUsage.COPY_SRC : 0;
        return texture.call(this, {
          ...descriptor,
          usage: descriptor.usage | read,
        });
      };
    });
    await page.goto(
      `${base}/?gpuProfile=1&calm=0&paused=1&dynamicScale=0${args.query ? `&${args.query}` : ""}#/play/${route}`,
    );
    await page.waitForFunction(
      () => {
        const dev = globalThis.__water2dDev;
        return (
          dev?.renderer &&
          dev.runtime?.sim &&
          dev.runtime.current?.phase === "ready"
        );
      },
      null,
      { timeout: 120_000 },
    );
    say(`${route} open`);
    const code = await page.evaluate(() => globalThis.__composite.code);
    const sources = {};
    for (const [name, change] of Object.entries(variants)) {
      try {
        sources[name] = change(code);
      } catch (error) {
        console.error(`${route}: ${name}: ${error.message}`);
      }
    }
    const rows = await page.evaluate(
      async ({ sources, seconds, rounds, frames }) => {
        const { renderer, runtime } = globalThis.__water2dDev,
          device = renderer.device;
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const deadline = performance.now() + 90_000;
        while (
          runtime.sim.completedTicks * runtime.sim.quantumSeconds <
          seconds
        ) {
          if (performance.now() > deadline)
            throw new Error("the water does not advance");
          if (!runtime.benchFrame(1)) await wait(20);
          else await device.queue.onSubmittedWorkDone();
        }
        console.log(`bench: water at ${seconds} s`);
        renderer.taa = false; // the display size, no jitter: every frame is the same picture
        // The variants are cut from the whole program: the one they are compared with is the whole one too.
        const own = renderer.finalPicture.program(127, false);
        const target = renderer.finalPicture;
        const programs = { actuel: own };
        const failed = {};
        await Promise.all(
          Object.entries(sources).map(async ([name, text]) => {
            device.pushErrorScope("validation");
            const module = device.createShaderModule({
              label: `variant ${name}`,
              code: text,
            });
            const pending = device.popErrorScope();
            const messages = (
              await module.getCompilationInfo()
            ).messages.filter((m) => m.type === "error");
            await pending;
            if (messages.length) {
              failed[name] = messages
                .map((m) => `${m.lineNum}: ${m.message}`)
                .join(" | ");
              return;
            }
            const start = performance.now();
            programs[name] = await device
              .createRenderPipelineAsync({
                label: name,
                layout: "auto",
                vertex: { module, entryPoint: "fullscreenVs" },
                fragment: {
                  module,
                  entryPoint: "compositeFs",
                  targets: [{ format: "rgba16float" }, { format: "rg32float" }],
                },
                primitive: { topology: "triangle-list" },
              })
              .catch((error) => {
                failed[name] = String(error.message);
              });
            if (!programs[name]) delete programs[name];
            else programs[name].seconds = (performance.now() - start) / 1000;
          }),
        );
        console.log(
          `bench: ${Object.keys(programs).length - 1} programs ready`,
        );
        // The solver's profiler reads its timings with the next quantum; the water stands still here, so the renderer gets
        // a query set of its own.
        const capacity = 128,
          querySet = device.createQuerySet({
            type: "timestamp",
            count: capacity,
          }),
          resolve = device.createBuffer({
            size: capacity * 8,
            usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
          }),
          staging = device.createBuffer({
            size: capacity * 8,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
        let labels = [];
        renderer.timings = (label) => {
          if (labels.length * 2 + 2 > capacity) return undefined;
          labels.push(label);
          return {
            querySet,
            beginningOfPassWriteIndex: labels.length * 2 - 2,
            endOfPassWriteIndex: labels.length * 2 - 1,
          };
        };
        /** Draws one frame and returns its passes' milliseconds, summed by label. */
        const draw = async () => {
          labels = [];
          if (!runtime.benchFrame(0)) throw new Error("the frame was refused");
          const encoder = device.createCommandEncoder();
          encoder.resolveQuerySet(querySet, 0, labels.length * 2, resolve, 0);
          encoder.copyBufferToBuffer(
            resolve,
            0,
            staging,
            0,
            labels.length * 16,
          );
          device.queue.submit([encoder.finish()]);
          await staging.mapAsync(GPUMapMode.READ, 0, labels.length * 16);
          const ticks = new BigInt64Array(
            staging.getMappedRange(0, labels.length * 16).slice(0),
          );
          staging.unmap();
          const sums = {};
          labels.forEach((label, i) => {
            sums[label] =
              (sums[label] ?? 0) +
              Number(ticks[2 * i + 1] - ticks[2 * i]) / 1e6;
          });
          return sums;
        };
        const median = (list) =>
          [...list].sort((a, b) => a - b)[list.length >> 1];
        const read = async () => {
          const texture = renderer.targets.hdr,
            row = Math.ceil((texture.width * 8) / 256) * 256;
          const buffer = device.createBuffer({
            size: row * texture.height,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          });
          const encoder = device.createCommandEncoder();
          encoder.copyTextureToBuffer(
            { texture },
            { buffer, bytesPerRow: row },
            [texture.width, texture.height],
          );
          device.queue.submit([encoder.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const half = new Uint16Array(buffer.getMappedRange()),
            out = new Float32Array(texture.width * texture.height * 3);
          const table = (read.table ??= Float32Array.from(
            { length: 65536 },
            (_, h) => {
              const e = (h >> 10) & 31,
                m = h & 1023,
                v =
                  e === 0
                    ? m * 2 ** -24
                    : e === 31
                      ? 1e9
                      : (1 + m / 1024) * 2 ** (e - 15);
              return h & 0x8000 ? -v : v;
            },
          ));
          for (let y = 0, o = 0; y < texture.height; y++)
            for (let x = 0; x < texture.width; x++)
              for (let c = 0; c < 3; c++)
                out[o++] = Math.min(1, table[half[(y * row) / 2 + x * 4 + c]]);
          buffer.destroy();
          return out;
        };
        const times = Object.fromEntries(
            Object.keys(programs).map((name) => [name, []]),
          ),
          whole = {},
          gaps = {};
        let reference = null;
        for (let round = 0; round < rounds; round++) {
          for (const [name, program] of Object.entries(programs)) {
            target.forced = program;
            await draw();
            const drawn = [];
            for (let i = 0; i < frames; i++) drawn.push(await draw());
            times[name].push(
              median(drawn.map((sums) => sums["render.water composite"])),
            );
            if (name === "actuel")
              for (const label of Object.keys(drawn[0]))
                (whole[label] ??= []).push(
                  median(drawn.map((sums) => sums[label] ?? 0)),
                );
            if (round > 0 && gaps[name]) continue;
            const picture = await read();
            if (!reference) reference = picture;
            let sum = 0,
              apart = 0,
              level = 0,
              box = [1e9, 1e9, 0, 0],
              most = 0;
            for (let i = 0; i < picture.length; i += 3) {
              const d = Math.max(
                Math.abs(picture[i] - reference[i]),
                Math.abs(picture[i + 1] - reference[i + 1]),
                Math.abs(picture[i + 2] - reference[i + 2]),
              );
              sum += d;
              level += (picture[i] + picture[i + 1] + picture[i + 2]) / 3;
              if (d > 0.01) {
                const x = (i / 3) % renderer.targets.hdr.width,
                  y = Math.floor(i / 3 / renderer.targets.hdr.width);
                apart++;
                box = [
                  Math.min(box[0], x),
                  Math.min(box[1], y),
                  Math.max(box[2], x),
                  Math.max(box[3], y),
                ];
              }
              most = Math.max(most, d);
            }
            const pixels = picture.length / 3;
            gaps[name] = {
              box: apart ? box : null,
              level: level / pixels,
              mean: sum / pixels,
              apart: apart / pixels,
              most,
            };
          }
        }
        // One picture of each program for the eye, taken by the bench from the canvas.
        globalThis.__composite.show = async (name) => {
          target.forced = programs[name];
          for (let i = 0; i < 2; i++) runtime.benchFrame(0);
          await device.queue.onSubmittedWorkDone();
        };
        target.forced = null;
        return {
          rows: Object.keys(programs).map((name) => ({
            name,
            ms: median(times[name]),
            spread: Math.max(...times[name]) - Math.min(...times[name]),
            compile: programs[name].seconds ?? null,
            ...gaps[name],
          })),
          whole: Object.fromEntries(
            Object.entries(whole).map(([label, list]) => [label, median(list)]),
          ),
          failed,
          size: [renderer.targets.hdr.width, renderer.targets.hdr.height],
        };
      },
      { sources, seconds: Number(at ?? 2), rounds, frames },
    );
    if (args.shots) {
      mkdirSync(path.resolve(args.shots), { recursive: true });
      for (const { name } of rows.rows) {
        await page.evaluate((one) => globalThis.__composite.show(one), name);
        const file = `${route}--${name.replace(/[^\p{L}\p{N}]+/gu, "-")}.png`;
        await page
          .locator("canvas.liquid-workshop-canvas")
          .screenshot({ path: path.resolve(args.shots, file) });
      }
    }
    await page.close();
    const now = rows.rows.find((row) => row.name === "actuel").ms;
    console.log(
      `\n${route}@${at} ${rows.size.join("×")}  image ${now.toFixed(2)} ms`,
    );
    const passes = Object.entries(rows.whole).sort((a, b) => b[1] - a[1]);
    console.log(
      `  passes: ${passes
        .slice(0, 9)
        .map(([label, ms]) => `${label.slice(7)} ${ms.toFixed(2)}`)
        .join(
          ", ",
        )}; total ${passes.reduce((s, [, ms]) => s + ms, 0).toFixed(2)}`,
    );
    for (const row of rows.rows.sort((a, b) => a.ms - b.ms))
      console.log(
        `  ${row.ms.toFixed(2).padStart(6)} ms ${(((row.ms - now) / now) * 100).toFixed(0).padStart(4)} %  ±${row.spread.toFixed(2)}  écart ${(row.mean * 100).toFixed(3)} % / ${(row.apart * 100).toFixed(2)} % px / ${row.most.toFixed(3)}  moyenne ${row.level.toFixed(4)}  ${row.name}${row.box ? ` [${row.box}]` : ""}`,
      );
    for (const [name, message] of Object.entries(rows.failed))
      console.log(`  échec ${name}: ${message.slice(0, 300)}`);
    report.push({ route, at, ...rows });
  }
} finally {
  await browser.close();
  free();
}
if (args.out)
  writeFileSync(path.resolve(args.out), JSON.stringify(report, null, 1));
