#!/usr/bin/env node
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function lockRecord(mission, ttlMinutes = 45, now = new Date(), pid = process.pid, host = hostname()) {
  const acquiredAt = new Date(now);
  return {
    mission,
    pid,
    host,
    acquiredAt: acquiredAt.toISOString(),
    expiresAt: new Date(acquiredAt.getTime() + ttlMinutes * 60_000).toISOString(),
  };
}

export function isExpired(record, now = new Date()) {
  return new Date(record.expiresAt).getTime() <= new Date(now).getTime();
}

export function readLock(lockPath) {
  if (!existsSync(lockPath)) return null;
  return JSON.parse(readFileSync(lockPath, 'utf8'));
}

export function defaultLockPath() {
  if (process.env.WATER2D_GPU_LOCK) return process.env.WATER2D_GPU_LOCK;
  const commonDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  return path.join(path.dirname(commonDir), 'output', '.gpu-lock.json');
}

function writeAtomic(lockPath, record) {
  const temporary = `${lockPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(record)}\n`, { flag: 'wx' });
  renameSync(temporary, lockPath);
}

export function acquire(lockPath, mission, { ttlMinutes = 45, stealExpired = false, now = new Date() } = {}) {
  const record = lockRecord(mission, ttlMinutes, now);
  try {
    const descriptor = openSync(lockPath, 'wx');
    try {
      writeFileSync(descriptor, `${JSON.stringify(record)}\n`);
    } finally {
      closeSync(descriptor);
    }
    return { ok: true, action: 'acquired', record };
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const existing = readLock(lockPath);
  if (existing?.mission === mission) {
    writeAtomic(lockPath, record);
    return { ok: true, action: 'renewed', record };
  }
  if (existing && isExpired(existing, now) && stealExpired) {
    writeAtomic(lockPath, record);
    return { ok: true, action: 'stolen', record, previous: existing };
  }
  return { ok: false, record: existing };
}

export function release(lockPath, mission) {
  const existing = readLock(lockPath);
  if (!existing) return { ok: true, action: 'absent' };
  if (existing.mission !== mission) return { ok: false, record: existing };
  unlinkSync(lockPath);
  return { ok: true, action: 'released' };
}

function usage(message) {
  if (message) console.error(message);
  console.error(
    'Usage: node scripts/gpu-lock.mjs acquire <mission> [--ttl-minutes 45] [--steal-expired] | release <mission> | status [--json]',
  );
  return 2;
}

export function main(args = process.argv.slice(2)) {
  try {
    const [command, mission] = args;
    const lockPath = defaultLockPath();
    if (command === 'status') {
      if (args.some((arg) => !['status', '--json'].includes(arg)))
        return usage('Option invalide pour status.');
      const record = readLock(lockPath);
      const result = { free: !record, record, expired: record ? isExpired(record) : false };
      if (args.includes('--json')) console.log(JSON.stringify(result));
      else console.log(record ? `détenteur ${record.mission}${result.expired ? ' (expiré)' : ''}` : 'libre');
      return 0;
    }
    if (!['acquire', 'release'].includes(command) || !mission || mission.startsWith('--'))
      return usage('Commande ou mission invalide.');
    if (command === 'release') {
      if (args.length !== 2) return usage('release ne prend pas d’option.');
      const result = release(lockPath, mission);
      console.log(
        result.ok
          ? result.action === 'absent'
            ? 'libre'
            : `verrou libéré ${mission}`
          : `REFUSÉ détenteur ${result.record.mission}`,
      );
      return result.ok ? 0 : 1;
    }
    const ttlIndex = args.indexOf('--ttl-minutes');
    const ttl = ttlIndex === -1 ? 45 : Number(args[ttlIndex + 1]);
    if (!Number.isFinite(ttl) || ttl <= 0 || (ttlIndex !== -1 && !args[ttlIndex + 1]))
      return usage('TTL invalide.');
    if (
      args.some(
        (arg, index) =>
          index > 1 && arg !== '--steal-expired' && arg !== '--ttl-minutes' && index !== ttlIndex + 1,
      )
    )
      return usage('Option invalide pour acquire.');
    const result = acquire(lockPath, mission, {
      ttlMinutes: ttl,
      stealExpired: args.includes('--steal-expired'),
    });
    console.log(
      result.ok
        ? `verrou ${result.action} ${mission}`
        : `REFUSÉ détenteur ${result.record?.mission ?? 'invalide'}`,
    );
    return result.ok ? 0 : 1;
  } catch (error) {
    console.error(`Erreur : ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
