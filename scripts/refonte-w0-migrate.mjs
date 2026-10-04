#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkDocumentLinks, markdownLinks, relocateLinks, repositoryFiles } from './docLinksCore.mjs';

const destination = 'docs/refonte-2026-10/document-moves.json';
if (existsSync(destination)) throw new Error('RF-00 migration already recorded; inspect rather than rerun.');
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const protectedFiles = tracked.filter(file => /^(src|tests|output)\//.test(file));
const preserved = Object.fromEntries(protectedFiles.map(file => [file, sha(file)]));
const before = checkDocumentLinks(process.cwd());
const keep = new Set(['AGENTS.md', 'AI-WORKFLOW.md', 'README.md', 'ROADMAP.md']);
const moves = Object.fromEntries(tracked.filter(file => !file.includes('/') && file.endsWith('.md') && !keep.has(file)).map(file => [file, `docs/${['APIC.md', 'IPBF.md'].includes(file) ? 'research' : 'archive'}/${file}`]));
moves['ROADMAP.md'] = 'docs/archive/ROADMAP-2026-10-03.md';
const originals = {};
for (const [from, to] of Object.entries(moves)) {
  if (existsSync(to)) throw new Error(`Destination exists: ${to}`);
  originals[from] = { destination: to, sha256: sha(from), gitSource: `pre-refonte-2026-10-04:${from}` };
}
const agents = readFileSync('AGENTS.md', 'utf8');
const section = agents.slice(agents.indexOf('## Current execution'));
mkdirSync('docs/archive', { recursive: true });
mkdirSync('docs/research', { recursive: true });
mkdirSync('output/refonte-w0/root-originals', { recursive: true });
writeFileSync('docs/archive/agents-current-execution-2026-10-03.md', section);
for (const [from, to] of Object.entries(moves)) {
  copyFileSync(from, `output/refonte-w0/root-originals/${from}.source`);
  execFileSync('git', ['mv', from, to]);
}
writeFileSync(destination, JSON.stringify({ sourceCommit: execFileSync('git', ['rev-parse', 'pre-refonte-2026-10-04'], { encoding: 'utf8' }).trim(), moves, originals, agentsSectionSha256: createHash('sha256').update(section).digest('hex') }, null, 2) + '\n');
const reverse = new Map(Object.entries(moves).map(([from, to]) => [to, from]));
const changedLinks = [];
for (const file of repositoryFiles().filter(file => file.endsWith('.md') && !/^(output|benchmarks|\.impeccable)\//.test(file) && file !== 'docs/archive/agents-current-execution-2026-10-03.md')) {
  const source = readFileSync(file, 'utf8');
  const next = relocateLinks(source, reverse.get(file) ?? file, file, moves);
  if (next !== source) {
    const originalPath = `output/refonte-w0/links-originals/${file}.source`;
    mkdirSync(path.dirname(originalPath), { recursive: true });
    writeFileSync(originalPath, source);
    changedLinks.push({ file, sourceSha256: createHash('sha256').update(source).digest('hex'), gitSource: `pre-refonte-2026-10-04:${reverse.get(file) ?? file}` });
    writeFileSync(file, next);
  }
}
// Missing historical reports are labelled as unavailable, never recreated.
const activeBroken = checkDocumentLinks(process.cwd()).broken.filter(link => !link.file.startsWith('output/'));
for (const file of new Set(activeBroken.map(link => link.file))) {
  const source = readFileSync(file, 'utf8');
  const missing = new Set(activeBroken.filter(link => link.file === file).map(link => link.destination));
  let next = source;
  for (const link of markdownLinks(source).reverse()) if (missing.has(link.destination)) {
    const patternStart = source.lastIndexOf('[', link.offset);
    const patternEnd = source.indexOf(')', link.offset + link.length);
    if (patternStart >= 0 && patternEnd >= 0) {
      const label = source.slice(patternStart + 1, source.indexOf(']', patternStart));
      next = next.slice(0, patternStart) + `${label} (archive locale absente : \`${link.destination}\`)` + next.slice(patternEnd + 1);
    }
  }
  writeFileSync(file, next);
}
const frozenBroken = checkDocumentLinks(process.cwd()).broken.filter(link => link.file.startsWith('output/'));
writeFileSync('docs/refonte-2026-10/legacy-doc-link-debt.json', JSON.stringify({ explanation: 'Exact historical input copies retain their original relative destinations. These are provenance snapshots, not navigable documentation. No live-document failure is allowlisted.', sourceAudit: { checked: before.checked, broken: before.broken.length }, broken: frozenBroken }, null, 2) + '\n');
writeFileSync('docs/refonte-2026-10/link-migration.json', JSON.stringify({ changedLinks, unavailableHistoricalReports: activeBroken }, null, 2) + '\n');
const mutations = protectedFiles.filter(file => sha(file) !== preserved[file]);
if (mutations.length) throw new Error(`Protected files changed: ${mutations.join(', ')}`);
writeFileSync('output/refonte-w0/protected-files.json', JSON.stringify({ files: protectedFiles.length, unchanged: true, sha256: preserved }, null, 2) + '\n');
console.log(JSON.stringify({ moved: Object.keys(moves).length, linkedDocumentsUpdated: changedLinks.length, unavailableHistoricalReports: activeBroken.length, frozenInputLinks: frozenBroken.length, protectedFilesUnchanged: protectedFiles.length }));
