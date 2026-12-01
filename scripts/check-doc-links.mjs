#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { checkDocumentLinks, relocateLinks, repositoryFiles } from './docLinksCore.mjs';

const root = process.cwd();
const options = process.argv.slice(2);
const value = (name) => (options.includes(name) ? options[options.indexOf(name) + 1] : null);
const files = repositoryFiles(root);
if (options.includes('--fix-moves')) {
  const manifest = JSON.parse(readFileSync('docs/refonte-2026-10/document-moves.json', 'utf8'));
  const moves = manifest.moves;
  const originals = new Map(Object.entries(moves).map(([from, to]) => [to, from]));
  for (const file of files.filter(
    (file) => file.endsWith('.md') && !/^(output|benchmarks|\.impeccable)\//.test(file),
  )) {
    const source = readFileSync(file, 'utf8');
    const original = originals.get(file);
    const pristine =
      original && createHash('sha256').update(source).digest('hex') === manifest.originals[original].sha256;
    const next = relocateLinks(source, pristine ? original : file, file, moves);
    if (next !== source) writeFileSync(file, next);
  }
}
const result = checkDocumentLinks(root);
const baselinePath = 'docs/refonte-2026-10/legacy-doc-link-debt.json';
const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : { broken: [] };
const key = (link) => JSON.stringify([link.file, link.destination]);
const known = new Set(baseline.broken.map(key));
const introduced = result.broken.filter((link) => !known.has(key(link)));
const report = { ...result, introduced, legacyDebt: result.broken.length - introduced.length };
if (value('--report')) {
  mkdirSync(path.dirname(value('--report')), { recursive: true });
  writeFileSync(value('--report'), JSON.stringify(report, null, 2) + '\n');
}
console.log(
  JSON.stringify({ checked: result.checked, introduced: introduced.length, legacyDebt: report.legacyDebt }),
);
for (const link of introduced.slice(0, 30)) console.error(`${link.file}: ${link.destination}`);
if (!options.includes('--audit') && introduced.length) process.exitCode = 1;
