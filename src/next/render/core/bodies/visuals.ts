/**
 * Visual shapes drawn for the solver's sphere proxies (phase 2). Each baked shape has the volume of its sphere, so the
 * waterline seen on screen matches the simulated buoyancy; the coupling itself stays a sphere without rotation.
 * Ids match `props.w` of the solver's Body record and the shape order of `bodies.sdf`, plus one.
 */
export const BODY_VISUAL = { sphere: 0, duck: 1, cube: 2, pebble: 3 } as const;
export type BodyVisual = typeof BODY_VISUAL[keyof typeof BODY_VISUAL];

const BY_MATERIAL: Readonly<Record<string, BodyVisual>> = {
  canard: BODY_VISUAL.duck, caoutchouc: BODY_VISUAL.duck,
  balsa: BODY_VISUAL.cube, liege: BODY_VISUAL.cube, pin: BODY_VISUAL.cube, chene: BODY_VISUAL.cube, glace: BODY_VISUAL.cube,
  granite: BODY_VISUAL.pebble,
};

/** Shape for a scene or catalogue material id; anything else, and no material, stays a sphere. */
export function visualForMaterial(materialId: string | null | undefined): BodyVisual {
  return materialId && Object.hasOwn(BY_MATERIAL, materialId) ? BY_MATERIAL[materialId] : BODY_VISUAL.sphere;
}

export interface BakedBodies { readonly n: number; readonly count: number; readonly extent: number; readonly distances: Uint16Array; readonly materials: Uint8Array }

/** Parses `bodies.sdf` written by artifacts/blender/bodies_sdf.py (half-float distances, then material ids). */
export function parseBakedBodies(buffer: ArrayBuffer): BakedBodies {
  const view = new DataView(buffer);
  if (buffer.byteLength < 16 || String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== 'SDF1') throw new Error('Not a baked body file');
  const n = view.getUint32(4, true), count = view.getUint32(8, true), extent = view.getFloat32(12, true), cells = n ** 3 * count;
  if (!(n >= 4 && n <= 256 && count >= 1 && count <= 16 && extent > 0) || buffer.byteLength !== 16 + cells * 3) throw new Error('Invalid baked body file');
  return { n, count, extent, distances: new Uint16Array(buffer.slice(16, 16 + cells * 2)), materials: new Uint8Array(buffer, 16 + cells * 2, cells) };
}
