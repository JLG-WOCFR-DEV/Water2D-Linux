#!/usr/bin/env node
// O3: the online version is a claude.ai artifact (user's decision, 10 December 2026). This builds what it publishes, in
// output/artifact/:
//   index.html     the landing page, scripts/artifact/landing.html with one card per experience of
//                  src/next/content/experiences.json and its thumbnail;
//   app/           the workshop, `vite build` with relative paths (vite.config.ts base './').
// The artifact only serves standard web media types: the baked environment (.hdr), the bodies (.sdf) and the tap
// (.glb) are renamed *.wasm, and the one script that names each is patched (the loaders read raw bytes, gzip
// included, whatever the type). The landing's hero.jpg stays as published in the artifact.
// Publishing is done with the artifact server's publish_files: index.html (a whole document, nothing is added around it)
// and app/**, the previous version's hashed app/assets that no longer exist listed in `remove`, hero.jpg left alone.
//   node scripts/build-artifact.mjs [--date "10 décembre 2026"]
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2),
  option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const out = path.resolve('output/artifact'),
  app = path.join(out, 'app'),
  assets = path.join(app, 'assets');
const date = option(
  '--date',
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()),
);

execFileSync('npx', ['vite', 'build', '--outDir', app, '--emptyOutDir'], { stdio: 'inherit' });

// Binary assets under a type the artifact accepts; every reference in the scripts follows.
const RENAMED = /\.(hdr|sdf|glb)$/;
const scripts = readdirSync(assets).filter((name) => name.endsWith('.js'));
for (const name of readdirSync(assets).filter((name) => RENAMED.test(name))) {
  renameSync(path.join(assets, name), path.join(assets, `${name}.wasm`));
  let patched = 0;
  for (const script of scripts) {
    const file = path.join(assets, script),
      text = readFileSync(file, 'utf8');
    const next = text.replace(
      new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\`'"])`, 'g'),
      () => {
        patched++;
        return `${name}.wasm`;
      },
    );
    if (next !== text) writeFileSync(file, next);
  }
  if (patched === 0) throw new Error(`No script names ${name}`);
  console.log(`${name} → ${name}.wasm (${patched} reference${patched > 1 ? 's' : ''})`);
}

// Landing cards: catalogue order, French text, the gesture filters drawn from each experience's tools.
const FILTERS = {
  gravity: ['gravity', 'spin'],
  pour: ['pour', 'matter', 'layers'],
  objects: ['grab', 'ball'],
  waves: ['stir', 'waves', 'forces', 'shake'],
  light: ['light', 'dive'],
};
const escape = (text) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' })[c],
  );
const files = readdirSync(assets);
const thumbnail = (id) => {
  // Vite appends `-` and an 8-character hash that may itself contain `-` (gravite-inversee-YZP-agMn.jpg).
  const found = files.find((name) => /^(.+)-[\w-]{8}\.jpg$/.exec(name)?.[1] === id);
  if (!found) throw new Error(`No thumbnail for ${id}`);
  return found;
};
const { experiences } = JSON.parse(readFileSync('src/next/content/experiences.json', 'utf8'));
const cards = experiences.map((e) => {
  const filters = Object.entries(FILTERS)
    .filter(([, tools]) => tools.some((tool) => e.tools.includes(tool)))
    .map(([key]) => key)
    .join(' ');
  const title = escape(e.title.fr),
    summary = escape(e.summary.fr);
  return (
    `<a class="card" href="app/index.html#/play/${e.id}" data-g="${e.tranche}" data-f="${filters}" ` +
    `data-t="${escape(`${e.title.fr} ${e.summary.fr}`.toLowerCase())}">` +
    `<img src="app/assets/${thumbnail(e.id)}" alt="" loading="lazy" width="320" height="200">` +
    `<span class="t">${title}</span><span class="s">${summary}</span></a>`
  );
});
const landing = readFileSync('scripts/artifact/landing.html', 'utf8')
  .replaceAll('{{COUNT}}', String(cards.length))
  .replace('{{CARDS}}', cards.join(''))
  .replace('{{DATE}}', escape(date));
writeFileSync(path.join(out, 'index.html'), landing);
const total = readdirSync(assets).length + 1;
console.log(`output/artifact: landing with ${cards.length} experiences, app with ${total} files (${date})`);
