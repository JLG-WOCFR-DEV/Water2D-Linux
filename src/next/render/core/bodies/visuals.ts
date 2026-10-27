/**
 * Visual shapes drawn for the solver's sphere proxies (phase 2). Each baked shape has the volume of its sphere, so the
 * waterline seen on screen matches the simulated buoyancy; the coupling itself stays a sphere without rotation.
 * Ids match `props.w` of the solver's Body record and the shape order of `bodies.sdf`, plus one.
 */
export const BODY_VISUAL = { sphere: 0, duck: 1, cube: 2, pebble: 3 } as const;
export type BodyVisual = typeof BODY_VISUAL[keyof typeof BODY_VISUAL];

// Only materials that name a product object: the oak cube and the granite pebble of the tray, the duck. Pine, balsa,
// cork and ice are the materials of balls (every scene ball is pine), so they stay spheres (phase 5).
const BY_MATERIAL: Readonly<Record<string, BodyVisual>> = {
  canard: BODY_VISUAL.duck, caoutchouc: BODY_VISUAL.duck,
  chene: BODY_VISUAL.cube,
  granite: BODY_VISUAL.pebble,
};

/**
 * Pattern painted on an object of a catalogue material (water.wgsl shapeSurface): woods by their grain, cork by its
 * cells, granite by its three minerals; anything else, and no material, is plain.
 */
export const BODY_PATTERN = { plain: 0, pine: 1, oak: 2, balsa: 3, cork: 4, granite: 5 } as const;
const PATTERN_BY_MATERIAL: Readonly<Record<string, number>> = {
  pin: BODY_PATTERN.pine, chene: BODY_PATTERN.oak, balsa: BODY_PATTERN.balsa, liege: BODY_PATTERN.cork, granite: BODY_PATTERN.granite,
};
export function patternForMaterial(materialId: string | null | undefined): number {
  return materialId && Object.hasOwn(PATTERN_BY_MATERIAL, materialId) ? PATTERN_BY_MATERIAL[materialId] : BODY_PATTERN.plain;
}

/** Shape for a scene or catalogue material id; anything else, and no material, stays a sphere. */
export function visualForMaterial(materialId: string | null | undefined): BodyVisual {
  return materialId && Object.hasOwn(BY_MATERIAL, materialId) ? BY_MATERIAL[materialId] : BODY_VISUAL.sphere;
}

export interface BakedBodies {
  readonly n: number; readonly count: number; readonly extent: number; readonly samplesPerShape: number;
  readonly distances: Uint16Array; readonly materials: Uint8Array;
  /** count x samples x (position xyz, area, normal xyz, 0), unit radius, product axes. */
  readonly samples: Float32Array;
  /** count x 9, inertia per unit mass about the centroid, unit radius, row major. */
  readonly inertia: Float32Array;
}

/** Parses `bodies.sdf` (SDF2) written by artifacts/blender/bodies_sdf.py. */
export function parseBakedBodies(buffer: ArrayBuffer): BakedBodies {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== 'SDF2') throw new Error('Not a baked body file');
  const n = view.getUint32(4, true), count = view.getUint32(8, true), extent = view.getFloat32(12, true), samplesPerShape = view.getUint32(16, true);
  const cells = n ** 3 * count, fieldEnd = 20 + cells * 3, samplesStart = Math.ceil(fieldEnd / 4) * 4;
  const inertiaStart = samplesStart + count * samplesPerShape * 32, end = inertiaStart + count * 36;
  if (!(n >= 4 && n <= 256 && count >= 1 && count <= 16 && extent > 0 && samplesPerShape >= 16 && samplesPerShape <= 1024) || buffer.byteLength !== end) {
    throw new Error('Invalid baked body file');
  }
  return { n, count, extent, samplesPerShape, distances: new Uint16Array(buffer.slice(20, 20 + cells * 2)), materials: new Uint8Array(buffer.slice(20 + cells * 2, fieldEnd)),
    samples: new Float32Array(buffer.slice(samplesStart, inertiaStart)), inertia: new Float32Array(buffer.slice(inertiaStart, end)) };
}

/** Shared by the renderer and the solver: one fetch per page. */
const BODIES_URL = new URL('./assets/bodies.sdf', import.meta.url).href;
let pending: Promise<BakedBodies | null> | null = null;
export function loadBakedBodies(): Promise<BakedBodies | null> {
  pending ??= fetch(BODIES_URL).then(response => response.ok ? response.arrayBuffer() : Promise.reject(new Error(`HTTP ${response.status}`)))
    .then(parseBakedBodies).catch(() => null);
  return pending;
}

/** Inverse of a symmetric positive definite 3 x 3 matrix, row major. */
export function invert3(m: ArrayLike<number>): number[] {
  const [a, b, c, d, e, f, g, h, i] = Array.from(m);
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  if (!(Math.abs(det) > 1e-12)) throw new Error('Singular inertia');
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
