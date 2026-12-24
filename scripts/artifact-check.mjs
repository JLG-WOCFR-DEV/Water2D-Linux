#!/usr/bin/env node
// Plan of 12 December, sheet 9: check the artifact package before (and after) publishing it. Serves output/artifact/
// under a path prefix, with no rewrite and the media types the artifact serves, then walks what a visitor does:
//   landing      every card leads to a known experience and its thumbnail decodes;
//   app          the workshop from its own index.html, then direct links (#/play/<id>), each reloaded once;
//   late parts   scenes that fetch the renamed binaries (.hdr, .sdf, .glb → .wasm) and the parts loaded on demand;
//   share        a link holding the boulder opened in a fresh tab, then reloaded.
// Every request that fails, every page error and every console error is reported with its route. The manifest
// (path, bytes, sha256) is written next to the report; --published <json> compares it with the version online (the
// `files` list of the Artifact tool's list_files).
//   node scripts/artifact-check.mjs [--dir output/artifact] [--prefix /artifact/a6d7/] [--routes calme,bois-pierre]
//     [--published published.json] [--out output/artifact-check] [--parallel 3]
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const dir = path.resolve(option('--dir', 'output/artifact')),
  prefix = option('--prefix', '/artifact/a6d7c79a/'),
  out = path.resolve(option('--out', 'output/artifact-check')),
  published = option('--published', null);
const experiences = JSON.parse(readFileSync('src/next/content/experiences.json', 'utf8'));
const experienceIds = new Set(
  (Array.isArray(experiences) ? experiences : experiences.experiences).map((e) => e.id),
);
// Every experience by default (about 20 s each): a scene can break alone, as the several-liquid ones did on 10 December.
const routes = option('--routes', 'all') === 'all' ? [...experienceIds] : option('--routes').split(',');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

const walk = (root, base = '') =>
  readdirSync(path.join(root, base), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(root, path.posix.join(base, entry.name)) : [path.posix.join(base, entry.name)],
  );
const manifest = walk(dir)
  .sort()
  .map((file) => {
    const bytes = readFileSync(path.join(dir, file));
    return { path: file, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });

const report = {
  dir,
  prefix,
  files: manifest.length,
  unknownTypes: [],
  comparison: null,
  steps: [],
  problems: [],
};
const problem = (where, what) => report.problems.push({ where, what });
for (const { path: file } of manifest)
  if (!MIME[path.extname(file)])
    (report.unknownTypes.push(file), problem('package', `no web type for ${file}`));

if (published) {
  const online = JSON.parse(readFileSync(published, 'utf8'));
  const list = Array.isArray(online) ? online : online.files;
  const remote = new Map(list.map((f) => [f.path, f.sha256])),
    local = new Map(manifest.map((f) => [f.path, f.sha256]));
  report.comparison = {
    changed: [...local]
      .filter(([p, h]) => remote.has(p) && remote.get(p) && remote.get(p) !== h)
      .map(([p]) => p),
    onlyLocal: [...local.keys()].filter((p) => !remote.has(p)),
    onlyOnline: [...remote.keys()].filter((p) => !local.has(p)),
  };
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const port = await freePort();
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://local');
  if (!url.pathname.startsWith(prefix)) return void response.writeHead(404).end();
  let file = path.resolve(dir, `.${path.posix.sep}${decodeURIComponent(url.pathname.slice(prefix.length))}`);
  if (file !== dir && !file.startsWith(dir + path.sep)) return void response.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!existsSync(file)) return void response.writeHead(404).end();
  response.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'Content-Length': statSync(file).size,
    'Cache-Control': 'no-cache',
  });
  createReadStream(file).pipe(response);
});
await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${port}${prefix}`;

const lockPath = defaultLockPath(),
  mission = `artifact-check:${process.pid}`;
const lock = acquire(lockPath, mission, { ttlMinutes: 30 });
if (!lock.ok) {
  console.error('GPU lock held');
  process.exit(3);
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

/** A page that records, under `where`, failed requests, HTTP errors, page errors and console errors. */
async function watchedPage(context, where) {
  const page = await context.newPage(),
    seen = { requests: [] };
  page.on('pageerror', (e) => problem(where(), `page error: ${e.message}`));
  // HTTP errors are reported below with their address; the console's copy names none.
  page.on(
    'console',
    (m) =>
      m.type() === 'error' &&
      !/^Failed to load resource: the server responded with a status of/.test(m.text()) &&
      problem(where(), `console: ${m.text().slice(0, 300)}`),
  );
  // WebGPU validation errors arrive as warnings: a frame that cannot be encoded.
  page.on(
    'console',
    (m) =>
      m.type() === 'warning' &&
      /Invalid|binding index|validation/i.test(m.text()) &&
      problem(where(), `GPU: ${m.text().slice(0, 300)}`),
  );
  page.on('requestfailed', (r) => problem(where(), `failed: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => {
    const url = r.url();
    if (url.startsWith(base)) seen.requests.push(url.slice(base.length));
    // The landing's hero image is kept from the published version (scripts/build-artifact.mjs), absent locally.
    if (r.status() >= 400 && !url.endsWith('/hero.jpg')) problem(where(), `HTTP ${r.status()}: ${url}`);
  });
  return { page, seen };
}
const ready = (page, timeout = 120_000) =>
  page.waitForFunction(
    () =>
      !!document.querySelector('canvas.liquid-workshop-canvas') &&
      !document.querySelector('.loading-view') &&
      !!document.querySelector('.liquid-workshop .time-bar-rate:not(:disabled)'),
    null,
    { timeout },
  );
/** Ready, then the simulated clock moves: the water runs, not only the interface. */
async function running(page) {
  const started = Date.now();
  await ready(page);
  const readyMs = Date.now() - started;
  const time = () => page.evaluate(() => document.querySelector('.time-bar-clock')?.textContent ?? null);
  const before = await time();
  await page.waitForTimeout(2500);
  const after = await time();
  const state = await page.evaluate(() => ({
    toast: document.querySelector('.ui-toast')?.textContent ?? null,
    error: document.querySelector('.ui-error, .loading-error')?.textContent ?? null,
    summary: document.getElementById('liquid-summary')?.textContent ?? null,
  }));
  return { readyMs, clock: [before, after], ...state };
}

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  let where = 'landing';
  // Landing
  const landing = await watchedPage(context, () => where);
  await landing.page.goto(base);
  const cards = await landing.page.evaluate(async () => {
    const list = [...document.querySelectorAll('a.card')].map((a) => ({
      href: a.getAttribute('href'),
      img: a.querySelector('img')?.src ?? null,
    }));
    const decoded = await Promise.all(
      list.map(async ({ img }) => {
        if (!img) return false;
        try {
          const blob = await (await fetch(img)).blob();
          const bitmap = await createImageBitmap(blob);
          return bitmap.width > 0;
        } catch {
          return false;
        }
      }),
    );
    return {
      list: list.map((c, i) => ({ ...c, decoded: decoded[i] })),
      count: document.body.textContent.match(/(\d+)\s+expériences/)?.[1] ?? null,
      description: document.querySelector('meta[name="description"]')?.content ?? null,
    };
  });
  const ids = cards.list.map((c) => c.href?.match(/#\/play\/([^?]+)$/)?.[1] ?? null);
  for (const [i, id] of ids.entries()) {
    if (!id || !experienceIds.has(id)) problem('landing', `card ${cards.list[i].href} names no experience`);
    if (!cards.list[i].decoded) problem('landing', `thumbnail of ${id} does not decode`);
  }
  const missing = [...experienceIds].filter((id) => !ids.includes(id));
  if (missing.length) problem('landing', `experiences without a card: ${missing.join(', ')}`);
  report.steps.push({
    step: 'landing',
    cards: cards.list.length,
    experiences: experienceIds.size,
    countShown: cards.count,
    decoded: cards.list.filter((c) => c.decoded).length,
  });
  const appDescription = await (await fetch(`${base}app/index.html`)).text();
  const stated = appDescription.match(/(\d+) expériences/)?.[1];
  if (stated && Number(stated) !== experienceIds.size)
    problem(
      'app/index.html',
      `description says ${stated} experiences, the catalogue has ${experienceIds.size}`,
    );
  await landing.page.close();

  // App from its own page, then each direct link, each reloaded once.
  const app = await watchedPage(context, () => where);
  where = 'app';
  await app.page.goto(`${base}app/index.html`);
  report.steps.push({
    step: 'app',
    ...(await running(app.page)),
    adapter: await app.page.evaluate(async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      return adapter
        ? { fallback: adapter.info?.isFallbackAdapter ?? null, vendor: adapter.info?.vendor }
        : null;
    }),
  });
  // Several tabs at once (--parallel, 3): the same loads and checks as one by one, each tab naming its own route.
  const queue = [...routes],
    done = new Map();
  const walk = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      let at = `#/play/${id}`;
      try {
        const fresh = await watchedPage(context, () => at);
        await fresh.page.goto(`${base}app/index.html#/play/${id}`);
        const first = await running(fresh.page);
        at = `#/play/${id} (reload)`;
        await fresh.page.reload();
        const reloaded = await running(fresh.page);
        done.set(id, {
          step: 'route',
          id,
          first,
          reloaded,
          binaries: [...new Set(fresh.seen.requests.filter((r) => r.endsWith('.wasm')))].map((r) =>
            r.split('/').pop(),
          ),
          parts: [...new Set(fresh.seen.requests.filter((r) => r.endsWith('.js')))].length,
        });
        await fresh.page.close();
      } catch (error) {
        problem(at, String(error?.stack ?? error));
      }
      console.error(`${done.size}/${routes.length} ${id}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(option('--parallel', '3'))) }, walk));
  for (const id of routes) if (done.has(id)) report.steps.push(done.get(id));

  // Share: the link of a tank holding the boulder (built by scripts/artifact/share-code.ts: the product has no share
  // button since 63b61da4, it still reads `?r=`), opened in a fresh tab, then reloaded.
  where = 'share link';
  const code = execFileSync('npx', ['vite-node', 'scripts/artifact/share-code.ts'], {
    encoding: 'utf8',
  }).trim();
  const link = `${base}app/index.html?r=${code}#/atelier`;
  const opened = await watchedPage(context, () => where);
  await opened.page.goto(link);
  const reopened = await running(opened.page);
  await opened.page.waitForTimeout(2000);
  const tank = () =>
    opened.page.evaluate(() => ({
      objects: [...document.querySelectorAll('.liquid-objects .liquid-object')].map((b) =>
        b.getAttribute('aria-label'),
      ),
      toast: document.querySelector('.ui-toast')?.textContent ?? null,
      url: location.href,
    }));
  const afterOpen = await tank();
  where = 'share link (reload)';
  await opened.page.reload();
  const reloadedLink = await running(opened.page);
  await opened.page.waitForTimeout(2000);
  const afterReload = await tank();
  const hasBoulder = (objects) => objects.some((label) => /rocher|granit/i.test(label ?? ''));
  if (!hasBoulder(afterOpen.objects)) problem('share link', 'the boulder is not in the reopened tank');
  report.steps.push({
    step: 'share',
    link: link.slice(base.length),
    reopened: { ...reopened, ...afterOpen },
    // The workshop drops `?r=` once read: a reload reopens the experience as authored, without the shared objects.
    reloaded: { ...reloadedLink, ...afterReload, boulder: hasBoulder(afterReload.objects) },
  });
  await opened.page.close();
} catch (error) {
  problem('script', String(error?.stack ?? error));
} finally {
  await browser.close();
  release(lockPath, mission);
  server.close();
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.problems.length ? 1 : 0;
}
