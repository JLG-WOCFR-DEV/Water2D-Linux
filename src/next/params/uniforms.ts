import type { UniformParamDef } from './uniformLayout';
import type { ParamDef } from './types';

const declarations = [
  { id: 'scan.count', uniform: { struct: 'GridScanParams', field: 'count', type: 'u32' } },
  { id: 'probe.scalar', uniform: { struct: 'LayoutProbe', field: 'scalar', type: 'f32' } },
  { id: 'probe.pair', uniform: { struct: 'LayoutProbe', field: 'pair', type: 'vec2f' } },
  { id: 'probe.triple', uniform: { struct: 'LayoutProbe', field: 'triple', type: 'vec3f' } },
  { id: 'probe.integer', uniform: { struct: 'LayoutProbe', field: 'integer', type: 'i32' } },
  { id: 'probe.color', uniform: { struct: 'LayoutProbe', field: 'color', type: 'vec4f' } },
  { id: 'probe.matrix', uniform: { struct: 'LayoutProbe', field: 'matrix', type: 'mat4x4f' } },
  { id: 'probe.count', uniform: { struct: 'LayoutProbe', field: 'count', type: 'u32' } },
] as const satisfies readonly UniformParamDef[];

/** Internal probes and runtime counters stay out of URL/persistence; same RF-10 field order. */
export const uniformParamDefs: readonly ParamDef[] = declarations.map(({ id, uniform }) => {
  const dimensions = { f32: 1, i32: 1, u32: 1, vec2f: 2, vec3f: 3, vec4f: 4, mat4x4f: 16 }[uniform.type];
  const min = uniform.type === 'u32' ? 0 : uniform.type === 'i32' ? -2147483648 : -1e6;
  const max = uniform.type === 'u32' ? 4294967295 : uniform.type === 'i32' ? 2147483647 : 1e6;
  const base = {
    id,
    uniform,
    label: { fr: id, en: id },
    help: { fr: 'Valeur interne du pipeline.', en: 'Internal pipeline value.' },
    unit: '',
    group: 'pipeline',
    owner: 'gpu',
    tier: 'debug' as const,
    min,
    max,
    step: 1,
  };
  return dimensions === 1
    ? { ...base, kind: 'number', default: 0 }
    : { ...base, kind: 'vec', components: dimensions, default: Array(dimensions).fill(0) };
});
