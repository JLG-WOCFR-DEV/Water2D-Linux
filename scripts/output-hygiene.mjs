#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { markdownLinks, relativeDestination, repositoryFiles } from './docLinksCore.mjs';

const files = repositoryFiles();
const tracked = execFileSync('git', ['ls-files', '-z', 'output/'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const raw = tracked.filter(file => /\.(png|jpe?g|webp|u32|f32|bin|log|ppm|exr|mp4)$/i.test(file) && !file.startsWith('output/goldens/'));
const references = new Set();
const names = new Set();
const directories = new Set();
const searchable = files.filter(file => /\.(md|json|[cm]?js|ts|html|source|toml)$/i.test(file) && !file.startsWith('.impeccable/'));
for (const file of searchable) {
  if (statSync(file).size > 8 * 1024 * 1024) continue;
  const source = readFileSync(file, 'utf8').replaceAll('\\/', '/');
  for (const match of source.matchAll(/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:png|jpe?g|webp|u32|f32|bin|log|ppm|exr|mp4)\b/gi)) {
    const target = match[0];
    references.add(target);
    references.add(path.posix.normalize(path.posix.join(path.posix.dirname(file), target)));
    names.add(path.posix.basename(target));
  }
  if (file.endsWith('.md')) for (const link of markdownLinks(source)) {
    const relative = relativeDestination(link.destination);
    if (!relative) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
    try { if (statSync(target).isDirectory()) directories.add(target + '/'); } catch { /* missing link is checked separately */ }
  }
}
const referenced = raw.filter(file => references.has(file) || names.has(path.posix.basename(file)) || [...directories].some(directory => file.startsWith(directory)));
const retained = new Set(referenced);
const candidates = raw.filter(file => !retained.has(file)).map(file => ({ file, bytes: statSync(file).size }));
const report = { policy: 'Raw files only; references from Markdown, JSON, manifests, source, scripts and exact archived inputs; basename collisions retained conservatively. Metadata remains tracked. No disk deletion.', trackedOutput: tracked.length, searchedFiles: searchable.length, protectedRaw: referenced.length, candidates, candidateBytes: candidates.reduce((sum, file) => sum + file.bytes, 0) };
mkdirSync('output/refonte-w0', { recursive: true });
writeFileSync('output/refonte-w0/output-hygiene.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, candidates: candidates.length }));
if (process.argv.includes('--apply')) {
  if (!process.argv.includes('--reviewed')) throw new Error('Review output/refonte-w0/output-hygiene.json before passing --apply --reviewed');
  execFileSync('git', ['rm', '--cached', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: candidates.map(item => item.file).join('\0') + (candidates.length ? '\0' : ''), stdio: ['pipe', 'ignore', 'inherit'] });
  for (const item of candidates) statSync(item.file);
  console.log(`Untracked ${candidates.length} files; all remain on disk.`);
}
