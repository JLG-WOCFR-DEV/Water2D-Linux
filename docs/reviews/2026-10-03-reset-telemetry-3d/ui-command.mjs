import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2);
const label = args.shift();
if (!/^[a-z0-9-]+$/.test(label ?? '') || !args.length) throw Error('Explicit UI command label/arguments required');
if (args[0] === 'run-file') {
  const name = args[1];
  if (!/^ui-[a-z0-9-]+\.mjs$/.test(name ?? '') || args.length !== 2) throw Error('Explicit RT3 UI source required');
  // CLI wraps the callback as an expression; its final statement semicolon is outside that expression.
  args.splice(0, 2, 'run-code', (await readFile(new URL(name, import.meta.url), 'utf8')).trim().replace(/;$/, ''));
}
const directory = root + 'output/playwright/reset-telemetry-3d/ui/';
await mkdir(directory, { recursive: true });
const result = spawnSync('bash', ['/Users/legoussejerome/.codex/skills/playwright/scripts/playwright_cli.sh',
  '--session', 'water2d-rt3', ...args], { cwd: '/private/tmp', encoding: 'utf8' });
const record = { label, args, generatedAt: new Date().toISOString(), exitCode: result.status,
  stdout: result.stdout, stderr: result.stderr, error: result.error && String(result.error) };
await writeFile(directory + label + '.json', JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');
process.exitCode = result.status ?? 1;
