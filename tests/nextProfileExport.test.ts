import { expect, it } from 'vitest';
import { exportPassProfile } from '../scripts/next-profile-export-core.mjs';

const frame = (second: number) => ({
  profile: {
    status: 'measured',
    timings: [
      { name: 'p2g', ms: second },
      { name: 'g2p', ms: second / 2 },
    ],
  },
});
const base = () => ({
  passed: true,
  device: { vendor: 'apple', architecture: 'metal-3', fallback: false },
  rounds: [frame(2), frame(3)],
  pageErrors: [],
  consoleErrors: [],
  gpuErrors: [],
});

it('exports complete, ordered real-pass packets without summing overlapping intervals', () => {
  const profile = exportPassProfile(base(), ['p2g', 'g2p']);
  expect(profile).toMatchObject({
    schemaVersion: 1,
    deviceKey: 'apple/metal-3',
    complete: true,
    requestedFrames: 2,
    acceptedFrames: 2,
    rejectedFrames: [],
    passes: [
      { name: 'p2g', samplesMs: [2, 3] },
      { name: 'g2p', samplesMs: [1, 1.5] },
    ],
  });
});

it('keeps a missing or renamed timing explicitly incomplete without padding a zero sample', () => {
  const missing = base();
  missing.rounds[1].profile.timings.pop();
  const profile = exportPassProfile(missing, ['p2g', 'g2p']);
  expect(profile).toMatchObject({
    complete: false,
    acceptedFrames: 1,
    rejectedFrames: [1],
    passes: [{ samplesMs: [2] }, { samplesMs: [1] }],
  });
  const renamed = base();
  renamed.rounds[0].profile.timings[0].name = 'other';
  expect(exportPassProfile(renamed, ['p2g', 'g2p']).complete).toBe(false);
  expect(() => exportPassProfile(base(), ['p2g', 'p2g'])).toThrow();
});

it('refuses qualification when the producing capture reported page errors or failure', () => {
  expect(exportPassProfile({ ...base(), pageErrors: ['GPU lost'] }, ['p2g', 'g2p']).complete).toBe(false);
  expect(exportPassProfile({ ...base(), passed: false }, ['p2g', 'g2p']).complete).toBe(false);
  expect(exportPassProfile({ ...base(), gpuErrors: ['validation'] }, ['p2g', 'g2p']).complete).toBe(false);
  expect(
    exportPassProfile({ ...base(), device: { ...base().device, fallback: true } }, ['p2g', 'g2p']).complete,
  ).toBe(false);
});
