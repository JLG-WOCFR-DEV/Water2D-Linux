import { refusal, success, type Result } from '../../contracts/common';
import { validateGravityFields } from '../../scene-v2/codec';
import type { SceneDoc4 } from '../../scene-v2/types';
import { toCells, type ApicLayout } from './layout';

export const MAX_GRAVITY_FIELDS = 4;
/** vec4u header, four vec4f bounds, then four records of two vec4f (WGSL GravityFields). */
export const GRAVITY_FIELDS_BYTES = 5 * 16 + MAX_GRAVITY_FIELDS * 32;

/** SI → grid units; active records keep authored order. Failed admission never changes a GPU buffer. */
export function encodeGravityFields(fields: unknown, scene: SceneDoc4, layout: ApicLayout): Result<ArrayBuffer> {
  const checked = validateGravityFields(fields, scene);
  if (!checked.ok) return checked;
  if (checked.value.length > MAX_GRAVITY_FIELDS) return refusal('budget', `APIC supports at most ${MAX_GRAVITY_FIELDS} gravity fields (including disabled fields)`);
  const data = new ArrayBuffer(GRAVITY_FIELDS_BYTES), u = new Uint32Array(data), f = new Float32Array(data);
  const active = checked.value.filter(field => field.enabled && field.maxAccelerationMPerSecond2 > 0);
  u[0] = active.length;
  f.set(toCells(layout, scene.world.bounds.min), 4);
  f.set(toCells(layout, scene.world.bounds.max), 8);
  f.set(toCells(layout, scene.tank.bounds.min), 12);
  f.set(toCells(layout, scene.tank.bounds.max), 16);
  active.forEach((field, index) => {
    const offset = 20 + index * 8, dx = layout.dxMetres;
    f.set([...toCells(layout, field.centerMetres), field.rangeMetres / dx], offset);
    const flags = (field.affectFluid ? 1 : 0) | (field.affectBodies ? 2 : 0) | (field.affectOutsideTank ? 4 : 0);
    f.set([(field.kind === 'attractor' ? -1 : 1) * field.maxAccelerationMPerSecond2 / dx, field.softeningMetres / dx, flags, 0], offset + 4);
  });
  if (!f.subarray(4).every(Number.isFinite)) return refusal('unsupported', 'Gravity field coordinates exceed the finite f32 grid range');
  return success(data);
}
