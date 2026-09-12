import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, lstatSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { fingerprint, verifyFiles } from './verify-checkpoint.mjs';

const root = process.cwd();
const folder = 'docs/reviews/2026-09-12-handoff';
const artifacts = ['checkpoint.patch.gz', 'checkpoint-new-files.tar.gz', 'checkpoint-dist.tar.gz'].map(name => `${folder}/${name}`);
const manifestPath = `${folder}/checkpoint-manifest.json`;
const omitted = new Set([...artifacts, manifestPath, `${folder}/checkpoint.log`]);
const run = (command, args, cwd = root) => execFileSync(command, args, { cwd, maxBuffer: 64 * 1024 * 1024 });
const gitFiles = args => run('git', args).toString().split('\0').filter(Boolean);
const tracked = gitFiles(['ls-files', '-z']);
const untracked = gitFiles(['ls-files', '--others', '--exclude-standard', '-z']).filter(path => !omitted.has(path));
const logs = readdirSync(folder).filter(name => name.endsWith('.log') && name !== 'checkpoint.log').map(name => `${folder}/${name}`);
const added = [...new Set([...untracked, ...logs])].sort();
const sourcePaths = [...new Set([...tracked, ...added])].filter(path => !omitted.has(path)).sort();
const record = path => ({ path, ...fingerprint(resolve(root, path)) });
const walk = folder => readdirSync(folder).flatMap(name => {
  const path = `${folder}/${name}`;
  return lstatSync(path).isDirectory() ? walk(path) : [path];
});
const manifest = {
  createdAt: new Date().toISOString(),
  baseCommit: run('git', ['rev-parse', 'HEAD']).toString().trim(),
  branch: run('git', ['branch', '--show-current']).toString().trim(),
  state: 'HEAD plus tracked patch and untracked source/evidence archive; not committed',
  sourceFiles: sourcePaths.map(record),
  buildFiles: walk('dist').sort().map(record),
  artifacts: [],
  validation: {
    node: process.version, lint: 'passed', build: 'passed',
    regressionsBefore: { failed: 10, passed: 4, portlyJob: 'tmp_a4cef372' },
    focused: { passed: 46, files: 7, portlyJob: 'tmp_6fae4644' },
    full: { passed: 779, failed: 0, files: 106, durationSeconds: 35.50, portlyJob: 'tmp_b73347ae' },
    browser: JSON.parse(readFileSync(`${folder}/browser-smoke.json`, 'utf8')),
    scope: 'Software suite and short Apple/Chromium startup, library and capture checks; not C8 or cross-GPU qualification',
  },
  reconstruction: null,
};
const temp = mkdtempSync(join(tmpdir(), 'water2d-handoff-checkpoint-'));
try {
  const patch = run('git', ['diff', '--binary', 'HEAD']);
  writeFileSync(artifacts[0], gzipSync(patch));
  const list = join(temp, 'new-files.list');
  writeFileSync(list, added.join('\0') + '\0');
  run('tar', ['-czf', resolve(artifacts[1]), '--null', '-T', list]);
  run('tar', ['-czf', resolve(artifacts[2]), 'dist']);
  manifest.artifacts = artifacts.map(record);

  const baseline = join(temp, 'base.tar');
  const restored = join(temp, 'restored');
  mkdirSync(restored);
  run('git', ['archive', '--format=tar', '-o', baseline, 'HEAD']);
  run('tar', ['-xf', baseline, '-C', restored]);
  const patchFile = join(temp, 'checkpoint.patch');
  writeFileSync(patchFile, patch);
  run('git', ['apply', '--check', patchFile], restored);
  run('git', ['apply', patchFile], restored);
  run('tar', ['-xzf', resolve(artifacts[1]), '-C', restored]);
  run('tar', ['-xzf', resolve(artifacts[2]), '-C', restored]);
  const errors = verifyFiles(restored, [...manifest.sourceFiles, ...manifest.buildFiles]);
  manifest.reconstruction = { ok: errors.length === 0, errors, sourceFiles: manifest.sourceFiles.length,
    buildFiles: manifest.buildFiles.length, method: 'git archive HEAD + git apply + extract new files/dist + SHA-256 comparison',
    freshNpmCi: false };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify({ manifest: manifestPath, ...manifest.reconstruction, artifacts: manifest.artifacts }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
