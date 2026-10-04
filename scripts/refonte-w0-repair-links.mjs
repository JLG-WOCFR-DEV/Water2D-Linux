import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { checkDocumentLinks, relocateLinks } from './docLinksCore.mjs';

const manifest = JSON.parse(readFileSync('docs/refonte-2026-10/document-moves.json', 'utf8'));
const initial = JSON.parse(readFileSync('docs/refonte-2026-10/link-migration.json', 'utf8'));
const files = new Map(Object.entries(manifest.moves).map(([from, to]) => [to, from]));
for (const item of [...initial.changedLinks, ...initial.unavailableHistoricalReports]) if (!files.has(item.file)) files.set(item.file, item.file);
for (const [file, original] of files) {
  const source = execFileSync('git', ['show', `pre-refonte-2026-10-04:${original}`], { encoding: 'utf8' });
  writeFileSync(file, relocateLinks(source, original, file, manifest.moves));
}
const originalAgents = execFileSync('git', ['show', 'pre-refonte-2026-10-04:AGENTS.md'], { encoding: 'utf8' });
const section = originalAgents.slice(originalAgents.indexOf('## Current execution'));
writeFileSync('docs/archive/agents-current-execution-2026-10-03.md', section);
const archiveSha = createHash('sha256').update(readFileSync('docs/archive/agents-current-execution-2026-10-03.md')).digest('hex');
if (archiveSha !== manifest.agentsSectionSha256) throw new Error('AGENTS archive must be exact.');
// Eight pre-existing dead links outside immutable snapshots are labelled honestly.
let unavailable = 0;
for (const file of ['README.md', 'docs/research/APIC.md']) {
  const source = readFileSync(file, 'utf8');
  const dead = checkDocumentLinks(process.cwd(), [file]).broken;
  let next = source;
  for (const link of dead) {
    const escaped = link.destination.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    next = next.replace(new RegExp(`\\[([^\\]]+)\\]\\(${escaped}\\)`, 'g'), (_match, label) => `${label} (archive locale absente : \`${link.destination}\`)`);
    unavailable++;
  }
  writeFileSync(file, next);
}
const report = checkDocumentLinks(process.cwd());
const snapshots = report.broken.filter(link => link.file.startsWith('output/') || link.file === 'docs/archive/agents-current-execution-2026-10-03.md');
const active = report.broken.filter(link => !snapshots.includes(link));
writeFileSync('docs/refonte-2026-10/legacy-doc-link-debt.json', JSON.stringify({ explanation: 'Immutable historical input copies and the exact AGENTS section retain their original relative URLs. They are provenance snapshots, not live navigation. No active-document error is allowlisted.', broken: snapshots }, null, 2) + '\n');
writeFileSync('docs/refonte-2026-10/link-migration.json', JSON.stringify({ changedLinks: initial.changedLinks, unavailableHistoricalReports: unavailable, repairedParser: 'Destination span uses regexp capture indices when label equals target.', activeBroken: active, agentsArchiveExact: true }, null, 2) + '\n');
const protectedFiles = JSON.parse(readFileSync('output/refonte-w0/protected-files.json', 'utf8'));
for (const [file, expected] of Object.entries(protectedFiles.sha256)) {
  if (!existsSync(file) || createHash('sha256').update(readFileSync(file)).digest('hex') !== expected) throw new Error(`Protected file changed: ${file}`);
}
console.log(JSON.stringify({ activeBroken: active.length, immutableSnapshotLinks: snapshots.length, agentsArchiveExact: true, protectedFilesUnchanged: protectedFiles.files }));
if (active.length) process.exitCode = 1;
