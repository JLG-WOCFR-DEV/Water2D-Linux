import type { UniformParamDef } from './uniformLayout';

/** RF-10 declarations shared by WGSL and TS; RF-11 will add UI/persistence metadata. */
export const uniformParams = [
  { id: 'scan.count', uniform: { struct: 'GridScanParams', field: 'count', type: 'u32' } },
  { id: 'probe.scalar', uniform: { struct: 'LayoutProbe', field: 'scalar', type: 'f32' } },
  { id: 'probe.pair', uniform: { struct: 'LayoutProbe', field: 'pair', type: 'vec2f' } },
  { id: 'probe.triple', uniform: { struct: 'LayoutProbe', field: 'triple', type: 'vec3f' } },
  { id: 'probe.integer', uniform: { struct: 'LayoutProbe', field: 'integer', type: 'i32' } },
  { id: 'probe.color', uniform: { struct: 'LayoutProbe', field: 'color', type: 'vec4f' } },
  { id: 'probe.matrix', uniform: { struct: 'LayoutProbe', field: 'matrix', type: 'mat4x4f' } },
  { id: 'probe.count', uniform: { struct: 'LayoutProbe', field: 'count', type: 'u32' } },
] as const satisfies readonly UniformParamDef[];
