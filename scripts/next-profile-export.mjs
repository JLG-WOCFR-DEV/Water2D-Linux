#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { exportPassProfile } from './next-profile-export-core.mjs';

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
};
const input = option('--input'),
  output = option('--output'),
  names = option('--passes');
if (
  !input ||
  !output ||
  !names ||
  args.some((arg) => arg.startsWith('--') && !['--input', '--output', '--passes'].includes(arg))
) {
  throw Error(
    'Usage: next-profile-export.mjs --input FRAMEGRAPH_JSON --passes name1,name2 --output PROFILE_JSON',
  );
}
const bytes = await readFile(input);
const report = JSON.parse(bytes.toString('utf8'));
const profile = {
  ...exportPassProfile(report, names.split(',')),
  sourceReportSha256: createHash('sha256').update(bytes).digest('hex'),
};
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(profile, null, 2) + '\n');
console.log(
  JSON.stringify({
    output,
    complete: profile.complete,
    deviceKey: profile.deviceKey,
    acceptedFrames: profile.acceptedFrames,
    rejectedFrames: profile.rejectedFrames,
  }),
);
