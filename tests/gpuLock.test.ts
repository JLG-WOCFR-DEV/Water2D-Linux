import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error Node CLI modules intentionally have no TypeScript declarations.
import { acquire, isExpired, lockRecord, readLock, release } from '../scripts/gpu-lock.mjs';

const directories: string[] = [];
const lockPath = () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'water2d-gpu-lock-'));
  directories.push(directory);
  return path.join(directory, '.gpu-lock.json');
};

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('gpu-lock', () => {
  it('refuse un second détenteur et une libération étrangère', () => {
    const file = lockPath();
    expect(acquire(file, 'V2-02').ok).toBe(true);
    expect(acquire(file, 'V2-03').ok).toBe(false);
    expect(release(file, 'V2-03').ok).toBe(false);
    expect(release(file, 'V2-02')).toMatchObject({ ok: true, action: 'released' });
    expect(release(file, 'V2-02')).toMatchObject({ ok: true, action: 'absent' });
  });

  it('prolonge sa propre mission et permet le vol seulement après expiration', () => {
    const file = lockPath();
    const start = new Date('2026-10-13T08:00:00.000Z');
    expect(acquire(file, 'V2-02', { ttlMinutes: 1, now: start }).action).toBe('acquired');
    expect(acquire(file, 'V2-02', { ttlMinutes: 3, now: new Date('2026-10-13T08:00:30.000Z') }).action).toBe(
      'renewed',
    );
    expect(acquire(file, 'V2-03', { stealExpired: true, now: new Date('2026-10-13T08:02:00.000Z') }).ok).toBe(
      false,
    );
    const stolen = acquire(file, 'V2-03', { stealExpired: true, now: new Date('2026-10-13T08:04:00.000Z') });
    expect(stolen).toMatchObject({ ok: true, action: 'stolen' });
    expect(readLock(file)?.mission).toBe('V2-03');
  });

  it('expose une horloge injectable pour les limites d’expiration', () => {
    const record = lockRecord('V2-02', 1, new Date('2026-10-13T08:00:00.000Z'));
    expect(isExpired(record, new Date('2026-10-13T08:00:59.999Z'))).toBe(false);
    expect(isExpired(record, new Date('2026-10-13T08:01:00.000Z'))).toBe(true);
  });
});
