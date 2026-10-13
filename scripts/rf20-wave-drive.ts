import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { runRf20WaveDriveDiagnostic } from '../src/next/water/rf20WaveDriveDiagnostic';

const args = process.argv.slice(2);
if (args.length > 2 || (args.length === 2 && args[0] !== '--output') || (args.length === 1 && args[0] !== '--help')) {
  throw Error('Usage: vite-node scripts/rf20-wave-drive.ts [--output path]');
}
if (args[0] === '--help') process.stdout.write('Usage: vite-node scripts/rf20-wave-drive.ts [--output path]\n');
else {
  const result = runRf20WaveDriveDiagnostic();
  const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
  const output = { ...result, provenance: {
    runtime: { node: process.version, platform: process.platform, architecture: process.arch },
    fixtureManifestSha256: sha256(JSON.stringify(result.manifest)),
    sources: ['src/next/water/WavePiston.ts', 'src/next/water/waveDrive.ts', 'src/next/water/interaction.ts',
      'src/heightfieldSurface3d.ts', 'src/next/water/rf20WaveDriveDiagnostic.ts', 'scripts/rf20-wave-drive.ts'].map(path => ({
      path, sha256: sha256(readFileSync(new URL(`../${path}`, import.meta.url))),
    })),
  } };
  const json = `${JSON.stringify(output, null, 2)}\n`;
  if (args[0] === '--output') writeFileSync(args[1], json, { flag: 'wx' });
  else process.stdout.write(json);
}
