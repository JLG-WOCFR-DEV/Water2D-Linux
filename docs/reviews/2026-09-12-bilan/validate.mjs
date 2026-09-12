import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const directory = 'docs/reviews/2026-09-12-bilan';
const checks = [
  ['lint', 'npm', ['run', 'lint']],
  ['build', 'npm', ['run', 'build']],
  ['tests', 'npm', ['test', '--', '--maxWorkers=1', '--reporter=dot']],
  ['storage-reproductions', 'npx', ['--no-install', 'vite-node', `${directory}/reproduce-storage.ts`]],
  ['physics-cli', 'npm', ['run', 'bench:physics', '--', '--steps', '10', '--particles', '32', '--output', `${directory}/physics-cli.json`]],
  ['npm-audit', 'npm', ['audit', '--json']],
  ['npm-tree', 'npm', ['ls', '--depth=0']],
];
const results = [];
for (const [name, command, args] of checks) {
  const startedAt = new Date().toISOString();
  console.log(`START ${name}`);
  const result = spawnSync(command, args, {
    encoding: 'utf8', env: { ...process.env, CI: 'true', NO_COLOR: '1', npm_config_progress: 'false' },
    timeout: 20 * 60 * 1000, maxBuffer: 30 * 1024 * 1024,
  });
  writeFileSync(`${directory}/${name}.log`, result.stdout + result.stderr);
  const check = { name, command: [command, ...args], startedAt, finishedAt: new Date().toISOString(),
    status: result.status, signal: result.signal, error: result.error?.message ?? null };
  results.push(check);
  writeFileSync(`${directory}/validation.json`, JSON.stringify({ node: process.version, results }, null, 2) + '\n');
  console.log(`END ${name}: ${result.status ?? result.signal}`);
}
if (results.some(r => r.status !== 0)) process.exitCode = 1;
