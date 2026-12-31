import { parseGlb, type MeshTriangle } from '../assets/glb';
import { fetchBinary } from '../assets/fetchBinary';
import type { Aabb } from '../../../contracts/common';
import type { V3 } from '../math';

/**
 * Chrome tap modelled in Blender (artifacts/robinet/robinet_chrome.blend), metres, Y up, spout along +x from the foot.
 * Its mixer body and its aerator are drawn as they are; its swan neck is swept again for each tap, so that the mouth is
 * exactly where the solver lets the water out. Drawn from the model alone, the mouth stood 12 cm above the water.
 */
const TAP_URL = new URL('../assets/robinet_chrome.glb', import.meta.url).href;
/** The model's own measures (metres): axis of the outlet, underside of the aerator, neck radius, bore, top of the body. */
const MODEL = {
  outletX: 0.21,
  outletY: 0.2069,
  aeratorTop: 0.2154,
  neckRadius: 0.014,
  boreRadius: 0.0116,
  bodyTop: 0.1285,
  footRadius: 0.027,
} as const;
/** Taken out of the body's plain cylinder, under its lever: a lower tap, which leaves the view to the water. */
const BODY_CUT = 0.05,
  BODY_CUT_AT = 0.06;
/** The mouth hides the first millimetres of the stream. */
const MOUTH_HIDES = 0.003;
/** The visitor's tap: 0.08 L/s falling one centimetre inside it (`jetDescriptor`), a stream of 7.6 mm of radius. */
export const TAP_STREAM_RADIUS_METRES = 0.0076;
const TAP_FALL_SPEED = Math.sqrt(2 * 9.81 * 0.01);
/** Vertex: position, normal, colour, metallic, roughness. */
export const TAP_VERTEX_FLOATS = 11;

/** What the tap stands on: the glass's inside (its floor and its rim) and the thickness of its walls. */
export interface TapStand {
  readonly bounds: Aabb;
  readonly glassMetres: number;
  /** Top of the space water may be let out in, when it is not the rim (the desk aquarium has air above it). */
  readonly ceilingMetres: number;
  /** A round vessel has no straight rim: its taps stand on the table behind it, at this height. */
  readonly tableMetres?: number;
}
export interface TapShape {
  /** Where the water leaves, tank frame. */
  readonly mouthMetres: V3;
  /** Middle of the back rim behind the mouth. */
  readonly footMetres: V3;
  /** The stream it is made for: the model's size follows it. */
  readonly streamRadiusMetres: number;
  /** A plain tube, where two mixers would not stand side by side. */
  readonly plain: boolean;
}

/**
 * Speed of the visitor's stream at this flow: as wide as the bore at most, a stronger flow leaves faster, not wider.
 * undefined: the default fall of a centimetre is enough.
 */
export function tapVelocity(rateLitresPerSecond: number): V3 | undefined {
  const speed = rateLitresPerSecond / (1000 * Math.PI * TAP_STREAM_RADIUS_METRES ** 2);
  return speed > TAP_FALL_SPEED * 1.01 ? [0, -speed, 0] : undefined;
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/**
 * Where the visitor's tap lets its water out, `fraction` along the width: 2 cm under the rim, or above the water when
 * the glass is nearly full and there is air above its rim. A narrow tank gets a shorter reach.
 */
export function tapMouth(stand: TapStand, fraction: number, levelMetres: number): V3 {
  const { min, max } = stand.bounds,
    width = max[0] - min[0],
    padX = Math.min(0.025, width * 0.15),
    padZ = Math.min(0.025, (max[2] - min[2]) * 0.15),
    reach = MODEL.outletX * 0.5 * clamp(width / 0.44, 0.35, 1);
  return [
    clamp(min[0] + width * clamp(fraction, 0.1, 0.9), min[0] + padX, max[0] - padX),
    Math.max(
      min[1] + 0.03,
      Math.min(stand.ceilingMetres - 0.02, Math.max(max[1] - 0.02, levelMetres + 0.03)),
    ),
    clamp(min[2] - stand.glassMetres / 2 + reach, min[2] + padZ, max[2] - padZ),
  ];
}
/** The taps to draw for these mouths, each on the back rim; plain tubes when their mixers would touch. */
export function tapShapes(
  stand: TapStand,
  mouths: readonly { readonly positionMetres: V3; readonly streamRadiusMetres: number }[],
): TapShape[] {
  const scale = (radius: number) => radius / MODEL.boreRadius;
  const crowded = mouths.some((a, i) =>
    mouths.some(
      (b, j) =>
        j > i &&
        Math.abs(a.positionMetres[0] - b.positionMetres[0]) <
          MODEL.footRadius * (scale(a.streamRadiusMetres) + scale(b.streamRadiusMetres)),
    ),
  );
  const { bounds, glassMetres, tableMetres } = stand;
  return mouths.map(({ positionMetres, streamRadiusMetres }) => ({
    mouthMetres: positionMetres,
    footMetres:
      tableMetres === undefined
        ? [positionMetres[0], bounds.max[1], bounds.min[2] - glassMetres / 2]
        : [
            positionMetres[0],
            tableMetres,
            bounds.min[2] - glassMetres - 1.6 * MODEL.footRadius * scale(streamRadiusMetres),
          ],
    streamRadiusMetres,
    plain: crowded,
  }));
}

/** Highest point of a drawn tap (metres), for the framing. */
export const tapTop = (shape: TapShape): number =>
  Math.max(...neckPath(shape).map((p) => p[1])) + neckRadius(shape);
/** The drawn tap's size against the model's. */
export const tapScale = (shape: TapShape) => shape.streamRadiusMetres / MODEL.boreRadius;
const neckRadius = (shape: TapShape) => tapScale(shape) * MODEL.neckRadius;
const PLAIN_FLANGE_METRES = 0.004;
const BEND_STEPS = 14;
/** The neck's axis from the top of the body to the aerator: [reach from the foot, height], in metres. */
export function neckPath(shape: TapShape): [number, number][] {
  const s = tapScale(shape),
    radius = neckRadius(shape),
    reach = shape.mouthMetres[2] - shape.footMetres[2],
    start = shape.footMetres[1] + (shape.plain ? 0 : (MODEL.bodyTop - BODY_CUT) * s),
    end = shape.mouthMetres[1] - MOUTH_HIDES * s + (MODEL.aeratorTop - MODEL.outletY) * s,
    bend = Math.min(reach / 2, 3.5 * radius),
    spring = Math.max(start, end) + 0.004;
  const path: [number, number][] = [[0, start]];
  for (let i = 0; i <= BEND_STEPS; i++) {
    const a = (Math.PI / 2) * (i / BEND_STEPS);
    path.push([bend * (1 - Math.cos(a)), spring + bend * Math.sin(a)]);
  }
  // A half circle when the two bends meet: their common point is written once.
  for (let i = reach - 2 * bend > 1e-6 ? 0 : 1; i <= BEND_STEPS; i++) {
    const a = (Math.PI / 2) * (i / BEND_STEPS);
    path.push([reach - bend * (1 - Math.sin(a)), spring + bend * Math.cos(a)]);
  }
  path.push([reach, end]);
  return path;
}

export function meshBounds(triangles: readonly MeshTriangle[]): { min: V3; max: V3 } {
  const min: number[] = [Infinity, Infinity, Infinity],
    max: number[] = [-Infinity, -Infinity, -Infinity];
  for (const t of triangles)
    for (const p of t.positions)
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], p[a]);
        max[a] = Math.max(max[a], p[a]);
      }
  return { min: min as unknown as V3, max: max as unknown as V3 };
}

/** The model's body (from the foot) and its aerator (from the mouth), in the model's metres, and the neck's chrome. */
export interface TapParts {
  readonly body: readonly MeshTriangle[];
  readonly aerator: readonly MeshTriangle[];
  readonly chrome: Pick<MeshTriangle, 'color' | 'metallic' | 'roughness'>;
}
export function tapParts(triangles: readonly MeshTriangle[]): TapParts {
  const every = (t: MeshTriangle, test: (p: readonly number[]) => boolean) => t.positions.every(test);
  const neck = triangles.find((t) => t.positions.some((p) => p[1] > 0.3));
  if (!neck) throw new Error('the tap model has no neck');
  return {
    body: triangles
      .filter((t) => every(t, (p) => Math.abs(p[0]) < 0.06 && p[1] < 0.18))
      .map((t) => ({
        ...t,
        positions: t.positions.map(([x, y, z]) => [x, y > BODY_CUT_AT ? y - BODY_CUT : y, z]),
      })),
    aerator: triangles
      .filter((t) => every(t, (p) => p[0] > 0.19 && p[1] < MODEL.aeratorTop))
      .map((t) => ({
        ...t,
        positions: t.positions.map(([x, y, z]) => [x - MODEL.outletX, y - MODEL.outletY, z]),
      })),
    chrome: { color: neck.color, metallic: neck.metallic, roughness: neck.roughness },
  };
}

/** The taps' vertices in the tank frame: the model's x (its reach) → +z, its y → y, its z → −x. */
export function tapVertices(parts: TapParts, shapes: readonly TapShape[]): Float32Array {
  const out: number[] = [];
  const { color, metallic, roughness } = parts.chrome;
  for (const shape of shapes) {
    const s = tapScale(shape),
      [x0, y0, z0] = shape.footMetres,
      reach = shape.mouthMetres[2] - z0;
    const put = (triangles: readonly MeshTriangle[], along: number, height: number) => {
      for (const t of triangles)
        for (let v = 0; v < 3; v++) {
          const [px, py, pz] = t.positions[v],
            [nx, ny, nz] = t.normals[v];
          out.push(x0 - s * pz, height + s * py, z0 + along + s * px, -nz, ny, nx);
          out.push(...t.color, t.metallic, t.roughness);
        }
    };
    /** A ring point: `angle` round the axis at (along, height), the axis' normal in the bend's plane being (na, nh). */
    type Ring = { along: number; height: number; na: number; nh: number; radius: number };
    const vertex = (ring: Ring, angle: number, normal?: V3) => {
      const c = Math.cos(angle),
        n = [Math.sin(angle), c * ring.nh, c * ring.na];
      out.push(
        x0 + ring.radius * n[0],
        ring.height + ring.radius * n[1],
        z0 + ring.along + ring.radius * n[2],
        ...(normal ?? n),
        ...color,
        metallic,
        roughness,
      );
    };
    const SIDES = 36;
    const band = (a: Ring, b: Ring, normal?: V3) => {
      for (let k = 0; k < SIDES; k++) {
        const p = (2 * Math.PI * k) / SIDES,
          q = (2 * Math.PI * (k + 1)) / SIDES;
        for (const [ring, angle] of [
          [a, p],
          [b, p],
          [b, q],
          [a, p],
          [b, q],
          [a, q],
        ] as const)
          vertex(ring, angle, normal);
      }
    };
    if (shape.plain) {
      // A disc under the tube, kept off its neighbour's.
      const near = Math.min(
        Infinity,
        ...shapes.filter((other) => other !== shape).map((o) => Math.abs(o.footMetres[0] - x0)),
      );
      const radius = Math.max(
        neckRadius(shape) * 1.05,
        Math.min(neckRadius(shape) * 1.35, near / 2 - 0.0005),
      );
      const foot: Ring = { along: 0, height: y0, na: 1, nh: 0, radius },
        top = { ...foot, height: y0 + PLAIN_FLANGE_METRES };
      band(foot, top);
      band(top, { ...top, radius: 0 }, [0, 1, 0]);
    } else put(parts.body, 0, y0);
    const path = neckPath(shape),
      rings = path.map(([along, height], i): Ring => {
        const before = path[Math.max(0, i - 1)],
          after = path[Math.min(path.length - 1, i + 1)],
          length = Math.hypot(after[0] - before[0], after[1] - before[1]);
        // The bends start and end along the straight parts: a normal taken there from both neighbours would tilt.
        const da = i === 1 || i === path.length - 2 ? 0 : (after[0] - before[0]) / length,
          dh = i === 1 ? 1 : i === path.length - 2 ? -1 : (after[1] - before[1]) / length;
        return { along, height, na: -dh, nh: da, radius: neckRadius(shape) };
      });
    for (let i = 1; i < rings.length; i++) band(rings[i - 1], rings[i]);
    put(parts.aerator, reach, shape.mouthMetres[1] - MOUTH_HIDES * s);
  }
  return new Float32Array(out);
}

/**
 * A4: the model, fetched once per page and only by scenes that place a tap; null when the fetch or the parse fails.
 */
let pendingParts: Promise<TapParts | null> | null = null;
export function fetchTapParts(): Promise<TapParts | null> {
  pendingParts ??= fetchBinary(TAP_URL)
    .then((buffer) => tapParts(parseGlb(buffer)))
    .catch(() => null);
  return pendingParts;
}
