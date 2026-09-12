import { readFileSync, lstatSync, readlinkSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function fingerprint(path) {
  const stat = lstatSync(path);
  const kind = stat.isSymbolicLink() ? 'symlink' : 'file';
  const data = kind === 'symlink' ? Buffer.from(readlinkSync(path)) : readFileSync(path);
  return { kind, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
}

export function verifyFiles(root, files) {
  const errors = [];
  for (const expected of files) {
    const path = resolve(root, expected.path);
    if (!existsSync(path)) { errors.push({ path: expected.path, reason: 'missing' }); continue; }
    const actual = fingerprint(path);
    if (actual.sha256 !== expected.sha256 || actual.kind !== expected.kind) {
      errors.push({ path: expected.path, reason: 'changed', expected: expected.sha256, actual: actual.sha256 });
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(process.argv[2] || '.');
  const manifest = JSON.parse(readFileSync(resolve(root, 'docs/reviews/2026-09-12-handoff/checkpoint-manifest.json'), 'utf8'));
  const errors = verifyFiles(root, [...manifest.sourceFiles, ...manifest.buildFiles, ...manifest.artifacts]);
  console.log(JSON.stringify({ ok: errors.length === 0, sourceFiles: manifest.sourceFiles.length,
    buildFiles: manifest.buildFiles.length, artifacts: manifest.artifacts.length, errors }, null, 2));
  if (errors.length) process.exitCode = 1;
}
