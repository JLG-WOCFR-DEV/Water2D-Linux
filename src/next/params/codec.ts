import type { ParamDef, ParamValues } from './types';
import type { ParamRegistry } from './registry';
import { normalizeValue } from './validation';
import { legacyMigration } from './migrations/legacy-controls';
import { decodeLegacyFlag, legacyFlagAliases } from './migrations/legacy-flags';

export const PARAM_STORAGE_KEY = 'water2d.next.params';
const MAX_PACKET_BYTES = 64 * 1024;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const checkSize = (text: string) => {
  if (new TextEncoder().encode(text).byteLength > MAX_PACKET_BYTES)
    throw new Error('Parameter packet exceeds 64 KiB');
};
export function decodeValue(def: ParamDef, raw: string): unknown {
  switch (def.kind) {
    case 'number':
      if (!raw.trim() || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw.trim()))
        throw new Error(`Invalid URL number: ${def.id}`);
      return Number(raw);
    case 'vec':
      return JSON.parse(raw);
    case 'bool':
      if (raw !== '0' && raw !== '1') throw new Error(`Invalid URL boolean: ${def.id}`);
      return raw === '1';
    default:
      return raw;
  }
}
const encodeValue = (value: ParamValues[string]) =>
  typeof value === 'boolean'
    ? value
      ? '1'
      : '0'
    : typeof value === 'string'
      ? value
      : JSON.stringify(value);

/** Owned flags fail closed; unrelated scene/engine/debug flags survive serialization. */
export function readParamUrl(
  registry: ParamRegistry,
  search: string | URLSearchParams,
): Readonly<Record<string, unknown>> {
  const qs = new URLSearchParams(search),
    patch: Record<string, unknown> = {},
    seen = new Set<string>();
  const byFlag = new Map(registry.defs.filter((def) => def.urlFlag).map((def) => [def.urlFlag!, def]));
  checkSize(qs.toString());
  for (const [flag, raw] of qs) {
    const canonical = byFlag.get(flag);
    const oldId = Object.hasOwn(legacyFlagAliases, flag)
      ? legacyFlagAliases[flag as keyof typeof legacyFlagAliases]
      : undefined;
    if (!canonical && !oldId) {
      if (flag.startsWith('p.')) throw new Error(`Unknown parameter flag: ${flag}`);
      continue;
    }
    const def = canonical ?? registry.get(oldId!);
    if (seen.has(def.id)) throw new Error(`Duplicate parameter flag: ${def.id}`);
    seen.add(def.id);
    const value = canonical
      ? decodeValue(def, raw)
      : decodeLegacyFlag(flag as keyof typeof legacyFlagAliases, raw, decodeValue, def);
    // Validate before exposing a patch; store normalization keeps requested/applied feedback intact.
    normalizeValue(def, value);
    patch[def.id] = value;
  }
  return Object.freeze(patch);
}
export function writeParamUrl(
  registry: ParamRegistry,
  values: ParamValues,
  search: string | URLSearchParams = '',
): URLSearchParams {
  const qs = new URLSearchParams(search);
  // Remove migrated aliases to avoid contradictory values on the next read.
  for (const flag of Object.keys(legacyFlagAliases)) qs.delete(flag);
  for (const def of registry.defs)
    if (def.urlFlag) qs.set(def.urlFlag, encodeValue(normalizeValue(def, values[def.id])));
  readParamUrl(registry, qs);
  checkSize(qs.toString());
  return qs;
}

export function serializeParams(registry: ParamRegistry, values: ParamValues): string {
  const persisted = Object.fromEntries(
    registry.defs.filter((def) => def.urlFlag).map((def) => [def.id, normalizeValue(def, values[def.id])]),
  );
  const text = JSON.stringify({ version: 1, values: persisted });
  checkSize(text);
  return text;
}
/** v0 = {version:0, values:{o_*:...}}, v1 = canonical IDs. Never reads/writes old scene storage. */
export function deserializeParams(registry: ParamRegistry, text: string): Readonly<Record<string, unknown>> {
  checkSize(text);
  const packet: unknown = JSON.parse(text);
  if (!isRecord(packet) || !isRecord(packet.values) || (packet.version !== 0 && packet.version !== 1))
    throw new Error('Unsupported parameter packet version');
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(packet.values)) {
    const migration: (typeof legacyMigration)[number] | undefined =
      packet.version === 0 ? legacyMigration.find((entry) => entry.legacyId === key) : undefined;
    const id: string | undefined =
      packet.version === 0 ? (migration?.decision === 'parameter' ? migration.paramId : undefined) : key;
    if (!id) throw new Error(`Unmapped legacy parameter: ${key}`);
    const def = registry.get(id);
    if (!def.urlFlag) throw new Error(`Nonpersistent parameter: ${id}`);
    normalizeValue(def, value);
    patch[id] = value;
  }
  return Object.freeze(patch);
}
export function saveParams(
  registry: ParamRegistry,
  values: ParamValues,
  storage: Pick<Storage, 'setItem'>,
): { ok: true } | { ok: false; error: string } {
  try {
    storage.setItem(PARAM_STORAGE_KEY, serializeParams(registry, values));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
export function loadParams(
  registry: ParamRegistry,
  storage: Pick<Storage, 'getItem'>,
): { ok: true; patch: Readonly<Record<string, unknown>> } | { ok: false; error: string } {
  try {
    const text = storage.getItem(PARAM_STORAGE_KEY);
    return { ok: true, patch: text === null ? {} : deserializeParams(registry, text) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
