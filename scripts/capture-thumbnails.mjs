#!/usr/bin/env node
// U3: experience thumbnails from real captures of the simulation. Runs scripts/liquid-smoke.mjs once per experience (it
// takes the GPU lock itself) at a moment that shows the experience, then shrinks each PNG to a 320×200 JPEG with macOS
// `sips` into src/next/content/thumbnails/. Usage: node scripts/capture-thumbnails.mjs [--base http://127.0.0.1:4186] [--only vagues,canard]
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const base = option('--base', 'http://127.0.0.1:4186'), only = option('--only', null)?.split(',');
// Seconds after loading: splashes are caught in flight, calm scenes once settled.
const SHOTS = [
  ['calme', 6], ['lacher-balle', 1.6], ['bois-pierre', 6], ['vagues', 4], ['grand-splash', 2.2], ['canard', 6],
  ['gravite-lunaire', 3], ['gravite-inversee', 3], ['planete-eau', 6], ['seau-newton', 6], ['ondes-faraday', 14],
  ['soleil-caustiques', 6], ['fenetre-snell', 6], ['encre', 8], ['doigts-rayleigh', 6], ['ecume-bulles', 4], ['miel', 10], ['vinaigrette', 5], ['tour-densite', 6], ['eureka', 6],
  ['goutte-apesanteur', 3], ['fontaine-colladon', 4],
  ['atelier-boule', 6], ['atelier-vagues', 8], ['atelier-jet', 4], // P10 workshop vignettes (#/atelier/…)
  ['resonance-bac', 10], ['fontaines-croisees', 3], ['satellite', 6], ['vague-solitaire', 2], // P11 T5 « Forces »
  ['rupture-barrage', 0.7], ['courant-densite', 5], ['feuilles-the', 3], ['marees', 4], // P17 T6 « Écoulements »
  ['plage', 2, 'whole'], // P18: the 1.6 m channel fills the width, the whole frame (already 16:10) is kept
  ['ile', 6],
  ['piscine', 3], // R3
];
const out = path.resolve('src/next/content/thumbnails'), work = path.resolve('output/thumbnails');
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });
for (const [route, seconds, frame] of SHOTS) {
  if (only && !only.includes(route)) continue;
  let captured = false;
  for (let attempt = 0; attempt < 120 && !captured; attempt++) {
    try {
      execFileSync('node', ['scripts/liquid-smoke.mjs', '--base', base, '--routes', route, '--seconds', String(seconds), '--out', path.join(work, route)], { stdio: 'inherit' });
      captured = true;
    } catch (error) {
      if (error.status !== 3) break; // 3: the GPU lock is held by another campaign; wait for it
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
    }
  }
  if (!captured) { console.error(`${route}: smoke failed or not playable, skipped`); continue; }
  const png = path.join(work, route, `${route}.png`), crop = path.join(work, route, 'crop.png'), jpg = path.join(out, `${route}.jpg`);
  // Centred crop on the tank, then the resize: two calls, sips does not apply them in the order given.
  if (frame === 'whole') copyFileSync(png, crop); else execFileSync('sips', ['-c', '625', '1000', png, '--out', crop], { stdio: 'ignore' });
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '72', '-z', '200', '320', crop, '--out', jpg], { stdio: 'ignore' });
  console.log(`${route}: ${jpg} (${statSync(jpg).size} B)`);
  if (route === 'calme') copyFileSync(jpg, path.join(out, 'atelier.jpg')); // the free workshop opens on the calm tank
}
