import type { ParamDef, ParamValues } from './types';
import { normalizeValue, valuesEqual } from './validation';

const safeId = /^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/;
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};
export function createParamRegistry(source: readonly ParamDef[]) {
  const defs = deepFreeze(structuredClone(source));
  const byId = new Map<string, ParamDef>(),
    flags = new Set<string>(),
    uniforms = new Set<string>();
  const defaults: Record<string, ReturnType<typeof normalizeValue>> = {};
  const adjustedDefaults: {
    id: string;
    requested: ParamDef['default'];
    applied: ReturnType<typeof normalizeValue>;
  }[] = [];
  for (const def of defs) {
    if (!safeId.test(def.id) || byId.has(def.id))
      throw new Error(`Invalid or duplicate parameter id: ${def.id}`);
    if (
      !def.group ||
      !def.owner ||
      !['simple', 'lab', 'debug'].includes(def.tier) ||
      !def.label.fr ||
      !def.label.en ||
      !def.help.fr ||
      !def.help.en
    )
      throw new Error(`Missing metadata: ${def.id}`);
    if (def.urlFlag && (!/^p\.[\w.]+$/.test(def.urlFlag) || flags.has(def.urlFlag)))
      throw new Error(`Invalid or duplicate URL flag: ${def.id}`);
    if (def.urlFlag) flags.add(def.urlFlag);
    if (def.kind === 'number' || def.kind === 'vec') {
      if (
        ![def.min, def.max, def.step].every(Number.isFinite) ||
        def.min > def.max ||
        def.step <= 0 ||
        (def.max - def.min) / def.step > Number.MAX_SAFE_INTEGER ||
        def.min + def.step === def.min
      )
        throw new Error(`Invalid numeric bounds: ${def.id}`);
      if (
        def.kind === 'vec' &&
        (!Number.isInteger(def.components) || def.components < 2 || def.components > 16)
      )
        throw new Error(`Invalid vector size: ${def.id}`);
    }
    if (
      def.kind === 'enum' &&
      (!def.options.length ||
        new Set(def.options.map((option) => option.value)).size !== def.options.length ||
        def.options.some((option) => !option.label.fr || !option.label.en))
    )
      throw new Error(`Invalid enum options: ${def.id}`);
    if (def.uniform) {
      const key = `${def.uniform.struct}.${def.uniform.field}`;
      const dimensions = { f32: 1, i32: 1, u32: 1, vec2f: 2, vec3f: 3, vec4f: 4, mat4x4f: 16 }[
        def.uniform.type
      ];
      if (
        uniforms.has(key) ||
        !dimensions ||
        (dimensions === 1 ? def.kind !== 'number' : def.kind !== 'vec' || def.components !== dimensions)
      )
        throw new Error(`Invalid or duplicate uniform: ${def.id}`);
      if (
        (def.uniform.type === 'u32' || def.uniform.type === 'i32') &&
        (def.kind !== 'number' ||
          !Number.isInteger(def.min) ||
          !Number.isInteger(def.max) ||
          !Number.isInteger(def.step) ||
          def.min < (def.uniform.type === 'u32' ? 0 : -2147483648) ||
          def.max > (def.uniform.type === 'u32' ? 4294967295 : 2147483647))
      )
        throw new Error(`Invalid integer uniform bounds: ${def.id}`);
      uniforms.add(key);
    }
    const applied = normalizeValue(def, def.default);
    defaults[def.id] = applied;
    if (!valuesEqual(applied, def.default))
      adjustedDefaults.push({ id: def.id, requested: def.default, applied });
    byId.set(def.id, def);
  }
  return Object.freeze({
    defs,
    defaults: deepFreeze(defaults) as ParamValues,
    adjustedDefaults: deepFreeze(adjustedDefaults),
    get(id: string): ParamDef {
      const def = byId.get(id);
      if (!def) throw new Error(`Unknown parameter: ${id}`);
      return def;
    },
  });
}
export type ParamRegistry = ReturnType<typeof createParamRegistry>;
