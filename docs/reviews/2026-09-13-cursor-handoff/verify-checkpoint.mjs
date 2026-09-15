import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const manifest = JSON.parse(readFileSync(resolve(here, 'checkpoint-manifest.json'), 'utf8'));
const errors = [];
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
if (head !== manifest.baseHead) errors.push(`HEAD: expected ${manifest.baseHead}, got ${head}`);
for (const file of [...manifest.files, ...manifest.distFiles, ...manifest.archives, ...manifest.supportFiles]) {
  if (file.path.startsWith('/') || file.path.split('/').includes('..')) throw new Error('Invalid manifest path');
  const path = resolve(root, file.path);
  if (!existsSync(path)) { errors.push(`Missing: ${file.path}`); continue; }
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (digest !== file.sha256) errors.push(`Changed: ${file.path}`);
}
if (errors.length) {
  console.error(errors.join('\n'));
  console.error('Do not reset changes to satisfy this historical checkpoint. Inspect differences.');
  process.exitCode = 1;
} else {
  console.log(`Checkpoint verified: ${manifest.files.length} workspace files, ${manifest.distFiles.length} build files, ${manifest.archives.length} archives.`);
  console.log('Handoff at L3. L4 has not been implemented. Human UX, other GPUs and historical C8 gates remain open.');
}
