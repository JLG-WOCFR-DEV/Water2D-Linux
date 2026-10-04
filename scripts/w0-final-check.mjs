#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeGateReport } from './gate-template.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const original = JSON.parse(readFileSync('output/refonte-w0/protected-files.json', 'utf8'));
const changed = Object.entries(original.sha256).filter(([file, expected]) => hash(readFileSync(file)) !== expected).map(([file]) => file);
if (changed.length) throw new Error(`Protected historical files changed: ${changed.join(', ')}`);
const moves = JSON.parse(readFileSync('docs/refonte-2026-10/document-moves.json', 'utf8'));
if (hash(readFileSync('docs/archive/agents-current-execution-2026-10-03.md')) !== moves.agentsSectionSha256) throw new Error('Archive is not byte exact');
const rootMarkdown = readdirSync('.').filter(file => file.endsWith('.md'));
if (rootMarkdown.length > 8) throw new Error('Too many root Markdown files');
const report = JSON.parse(readFileSync('docs/refonte-2026-10/baseline/baseline.json', 'utf8'));
for (const [image, expected] of Object.entries(report.images)) {
  if (hash(readFileSync(`docs/refonte-2026-10/baseline/${image}`)) !== expected) throw new Error(`Reference image changed: ${image}`);
}
const preview = JSON.parse(readFileSync('docs/refonte-2026-10/preview/captures.json', 'utf8'));
if (preview.results.length !== 6 || preview.results.some(scene => scene.errors.length)) throw new Error('Preview incomplete');
const ignored = execFileSync('git', ['check-ignore', 'output/refonte-w0/baseline/run-1/run.json'], { encoding: 'utf8' }).trim();
if (!ignored) throw new Error('New raw output is not ignored');
const integrity = { protectedFiles: original.files, changed, rootMarkdown, archiveExact: true,
  selectedBaselineImages: Object.keys(report.images).length, previewImages: preview.results.length,
  baselineInputs: report.inputs, currentHarnessSha256: hash(readFileSync('scripts/baseline-capture.mjs')),
  referenceSourceCommit: moves.sourceCommit, rawIgnored: true };
writeFileSync('docs/refonte-2026-10/integrity.json', JSON.stringify(integrity, null, 2) + '\n');
const gate = await writeGateReport(JSON.parse(readFileSync('docs/refonte-2026-10/g0-config.json', 'utf8')), 'docs/refonte-2026-10');
if (gate.status !== 'fail') throw new Error('G0 must retain the actual unmet acceptance criteria');
console.log(JSON.stringify({ protectedFiles: original.files, changed: changed.length, rootMarkdown: rootMarkdown.length,
  images: integrity.selectedBaselineImages + integrity.previewImages, g0: gate.status, humanAccepted: false }));
