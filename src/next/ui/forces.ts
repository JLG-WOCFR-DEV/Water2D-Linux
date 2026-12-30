import type { Aabb, Vec3 } from '../contracts/common';
import {
  LIQUID_LIMITS,
  type FieldSpec,
  type JetDescriptor,
  type PourRequest,
  type ShakeSpec,
  type WaveMakerPulseSpec,
  type WaveMakerSpec,
  type WaveMakerStatus,
} from '../liquid/api';
import { pistonHeightToStroke, waveNumber } from '../liquid/apic/waveMaker';
import { NOZZLE_BORE, NOZZLE_GEOMETRY } from '../render/core/tap/Nozzle';
import type { SceneDoc4 } from '../scene-v2/types';
import { BLOWHOLE_ID } from '../content/scenes/blowholeScene';
import { FLUME_ID, FLUME_PULSES } from '../content/scenes/flumeScene';
import { COVE_ID, COVE_SPACED_WAVES } from '../content/scenes/coveScene';
import { PLAGE_PULSES } from '../content/scenes/plageScene';

/**
 * P10 « Forces » menu of the free workshop: pure models from the controls (dial, steps, nozzle) to the runtime's
 * existing commands (setGravity, setFields, moveField, setShake, setWaveMaker, pour, stopPour). Nothing here steps the simulation or reads a clock.
 */

/** Linear water waves, f = sqrt(g k tanh(k h)) / 2π (MIT OCW, Hydrodynamics, 2005; moved here from LiquidWorkshop, P4). */
export function waveFrequencyHz(wavelengthMetres: number, depthMetres: number, gravity = 9.81): number {
  const k = (2 * Math.PI) / wavelengthMetres;
  return Math.sqrt(gravity * k * Math.tanh(k * depthMetres)) / (2 * Math.PI);
}
/** First sloshing mode of a tank of this length: half a wavelength across it. */
export const sloshFrequencyHz = (lengthMetres: number, depthMetres: number, gravity = 9.81) =>
  waveFrequencyHz(2 * lengthMetres, depthMetres, gravity);

// ---------- gravity ----------

/**
 * Strengths of the dial. Earth: the 9.81 m/s² the product already uses (standard gravity 9.80665 m/s², BIPM, SI Brochure,
 * 9th edition, 2019, https://www.bipm.org/en/publications/si-brochure, consulted 2026-10-19). Moon: 1.62 m/s² (NASA
 * NSSDCA, Moon Fact Sheet, https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html, consulted 2026-10-19).
 * « Au centre »: no uniform gravity, an attractor at the tank centre instead.
 */
export const GRAVITY_STRENGTHS = [
  { id: 'earth', magnitude: 9.81 },
  { id: 'moon', magnitude: 1.62 },
  { id: 'zero', magnitude: 0 },
  { id: 'centre', magnitude: 0 },
] as const;
export type GravityStrength = (typeof GRAVITY_STRENGTHS)[number]['id'];
/** Free gravity: a strength and a dial angle, degrees, 0 = down on screen, 90 = towards the screen's right, 180 = up. */
export interface GravityForce {
  readonly strength: GravityStrength;
  readonly angleDeg: number;
}
export const DIAL_STEP_DEG = 15;
const DIAL_SNAP_DEG = 5;
const EARTH_DOWN: Vec3 = [0, -9.81, 0];

const normalise = (v: readonly number[]): Vec3 => {
  const l = Math.hypot(...v);
  return (l > 0 ? v.map((x) => x / l) : [0, 0, 0]) as unknown as Vec3;
};
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wrapDeg = (deg: number) => {
  const a = ((((deg + 180) % 360) + 360) % 360) - 180;
  return a === -180 ? 180 : a;
};

/** Dial angle of a knob offset from the dial centre, in CSS pixels (y down); null at the very centre. */
export function dialAngle(dx: number, dy: number): number | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1) return null;
  return wrapDeg((Math.atan2(dx, dy) * 180) / Math.PI);
}
/** Whole degrees, pulled onto the 15° marks when within 5° of one: the usual directions are easy to hit. */
export function snapAngle(deg: number): number {
  const mark = Math.round(deg / DIAL_STEP_DEG) * DIAL_STEP_DEG;
  return wrapDeg(Math.abs(deg - mark) <= DIAL_SNAP_DEG ? mark : Math.round(deg));
}
/** The screen's right as a horizontal unit vector of the tank frame; a vertical view falls back to +x. */
function horizontalRight(screenRight: Vec3): Vec3 {
  const flat = [screenRight[0], 0, screenRight[2]];
  return Math.hypot(...flat) > 1e-6 ? normalise(flat) : [1, 0, 0];
}
/** Gravity of the dial: magnitude towards the angle, in the vertical plane that faces the viewer. */
export function gravityFromDial(angleDeg: number, magnitude: number, screenRight: Vec3): Vec3 {
  const a = (angleDeg * Math.PI) / 180,
    right = horizontalRight(screenRight),
    s = Math.sin(a),
    c = Math.cos(a);
  return [magnitude * s * right[0], -magnitude * c, magnitude * s * right[2]].map((v) =>
    Math.abs(v) < 1e-12 ? 0 : v,
  ) as unknown as Vec3;
}
/** Dial angle showing a gravity vector from the current viewpoint (its part along the line of sight is not shown). */
export function dialAngleOf(gravity: Vec3, screenRight: Vec3): number {
  const right = horizontalRight(screenRight),
    across = dot(gravity, right),
    down = -gravity[1];
  return Math.hypot(across, down) < 1e-9 ? 0 : wrapDeg((Math.atan2(across, down) * 180) / Math.PI);
}
/** Child-readable direction word of a dial angle (eight sectors). */
export type DialDirection =
  | 'down'
  | 'downRight'
  | 'right'
  | 'upRight'
  | 'up'
  | 'upLeft'
  | 'left'
  | 'downLeft';
export function dialDirection(angleDeg: number): DialDirection {
  const order: DialDirection[] = [
    'down',
    'downRight',
    'right',
    'upRight',
    'up',
    'upLeft',
    'left',
    'downLeft',
  ];
  return order[((Math.round(wrapDeg(angleDeg) / 45) % 8) + 8) % 8];
}
/** « Au centre »: an attractor at the tank centre reaching half the tank, 9.81 m/s² at most; the runtime softens it
 * over min(3 cm, range) (`setFields`). */
export const CENTRE_FIELD_ID = 'centre';
export function centreField(tank: Aabb, authored: FieldSpec | null = null): FieldSpec {
  if (authored) return { ...authored, centerMetres: [...authored.centerMetres] as unknown as Vec3 }; // P11: the scene's own attractor (Satellite)
  const extent = Math.max(...[0, 1, 2].map((a) => tank.max[a] - tank.min[a])),
    limits = LIQUID_LIMITS.fields.rangeMetres;
  return {
    id: CENTRE_FIELD_ID,
    kind: 'attractor',
    centerMetres: [0, 1, 2].map((a) => (tank.min[a] + tank.max[a]) / 2) as unknown as Vec3,
    rangeMetres: Math.min(limits.max, Math.max(limits.min, extent / 2)),
    strengthMPerSecond2: 9.81,
  };
}
/** Commands of a gravity setting; null is the default, Earth's gravity straight down and no field. */
export function gravityCommands(
  force: GravityForce | null,
  tank: Aabb,
  screenRight: Vec3,
  authored: FieldSpec | null = null,
): { gravity: Vec3; fields: FieldSpec[] } {
  if (!force) return { gravity: [...EARTH_DOWN] as unknown as Vec3, fields: [] };
  if (force.strength === 'centre') return { gravity: [0, 0, 0], fields: [centreField(tank, authored)] };
  const magnitude = GRAVITY_STRENGTHS.find((item) => item.id === force.strength)!.magnitude;
  return {
    gravity: magnitude ? gravityFromDial(force.angleDeg, magnitude, screenRight) : [0, 0, 0],
    fields: [],
  };
}
/** Lifting an object back to the surface only means something under a downward uniform gravity. */
export const liftMakesSense = (force: GravityForce | null) =>
  !force || ((force.strength === 'earth' || force.strength === 'moon') && force.angleDeg === 0);

// ---------- wave machine ----------

/**
 * Three rhythms on the tank's own sloshing modes. Side-to-side shaking only excites the antisymmetric modes, n = 1, 3, 5
 * (half-wavelengths across the tank); the even modes stay still (R. A. Ibrahim, Liquid Sloshing Dynamics, Cambridge
 * University Press, 2005, chap. 1, https://doi.org/10.1017/CBO9780511536656, consulted 2026-10-19).
 */
export const WAVE_RHYTHMS = [
  { id: 'slow', mode: 1 },
  { id: 'medium', mode: 3 },
  { id: 'fast', mode: 5 },
] as const;
/**
 * P11 « Résonance »: a scene that authors its piston offers its own rhythm (the tank's first mode, computed by the
 * scene) and, for comparison, the same stroke at 0.2 Hz, far below it (the lower limit of the piston).
 */
export const SCENE_RHYTHMS = ['resonance', 'offbeat'] as const;
export const OFFBEAT_HZ = 0.2;
/** La crique: the waves it opens with, or higher ones that leave the sea the time to run off the rock. */
export const COVE_RHYTHMS = ['regular', 'spaced'] as const;
export type WaveRhythm =
  | (typeof WAVE_RHYTHMS)[number]['id']
  | (typeof SCENE_RHYTHMS)[number]
  | (typeof COVE_RHYTHMS)[number];
/** What a scene that authors its piston offers; the first is the one it opens with. */
export const sceneRhythms = (sceneId: string): readonly WaveRhythm[] =>
  sceneId === COVE_ID ? COVE_RHYTHMS : SCENE_RHYTHMS;
const rhythmMode = (rhythm: WaveRhythm) => WAVE_RHYTHMS.find((item) => item.id === rhythm)?.mode ?? 1;
/**
 * Shaking amplitudes, metres (choices, within the 2 cm of the shake): each step doubles the one before, from 4 mm, the
 * P4 side-to-side preset. « Tempête » is the most the machine gives: the shake's limit, and the piston's whole stroke.
 * The steps were twice as small: at the medium and fast rhythms the strongest one raised the 18 cm of the free workshop
 * by 3 to 6 cm in 10 s (scripts/wave-bench.mjs).
 */
export const WAVE_HEIGHTS = [
  { id: 'gentle', amplitudeMetres: 0.004 },
  { id: 'medium', amplitudeMetres: 0.008 },
  { id: 'strong', amplitudeMetres: 0.016 },
  { id: 'storm', amplitudeMetres: 0.02 },
] as const;
export type WaveHeight = (typeof WAVE_HEIGHTS)[number]['id'];
export interface WaveMachine {
  readonly rhythm: WaveRhythm;
  readonly height: WaveHeight;
}
export function waveMachineShake(machine: WaveMachine, lengthMetres: number, depthMetres: number): ShakeSpec {
  const limits = LIQUID_LIMITS.shake.frequencyHz;
  const natural =
    machine.rhythm === 'offbeat'
      ? OFFBEAT_HZ
      : waveFrequencyHz((2 * lengthMetres) / rhythmMode(machine.rhythm), depthMetres);
  const frequencyHz = Math.min(limits.max, Math.max(limits.min, natural));
  return {
    axis: 'x',
    amplitudeMetres: WAVE_HEIGHTS.find((item) => item.id === machine.height)!.amplitudeMetres,
    frequencyHz,
  };
}
/**
 * The same steps on the P10 piston (`wave-maker`): the height step is read as the wave height to produce (twice the
 * shaking amplitude: 4 / 8 / 16 mm crest to trough) and the stroke follows the linear piston theory,
 * H / S = 2 (cosh 2kh − 1) / (sinh 2kh + 2kh) (Dean & Dalrymple 1991, ch. 6); amplitude = half the stroke, within the limits.
 */
export function waveMachinePiston(
  machine: WaveMachine,
  lengthMetres: number,
  depthMetres: number,
  authored: WaveMakerSpec | null = null,
): WaveMakerSpec {
  const limits = LIQUID_LIMITS.waveMaker;
  if (machine.rhythm === 'spaced') return { ...COVE_SPACED_WAVES };
  if (machine.rhythm === 'regular' && authored) return { ...authored };
  // The scene's comparison keeps its stroke: its own rhythm, or the same stroke far off resonance.
  if (machine.rhythm === 'resonance' || machine.rhythm === 'offbeat') {
    const amplitudeMetres = authored?.amplitudeMetres ?? 0.002;
    return {
      amplitudeMetres,
      frequencyHz:
        machine.rhythm === 'offbeat'
          ? OFFBEAT_HZ
          : (authored?.frequencyHz ??
            Math.min(limits.frequencyHz.max, waveFrequencyHz(2 * lengthMetres, depthMetres))),
    };
  }
  const frequencyHz = Math.min(
    limits.frequencyHz.max,
    Math.max(
      limits.frequencyHz.min,
      waveFrequencyHz((2 * lengthMetres) / rhythmMode(machine.rhythm), depthMetres),
    ),
  );
  if (machine.height === 'storm') return { amplitudeMetres: limits.amplitudeMetres.max, frequencyHz };
  const height = 2 * WAVE_HEIGHTS.find((item) => item.id === machine.height)!.amplitudeMetres;
  const ratio = pistonHeightToStroke(waveNumber(frequencyHz, depthMetres) * depthMetres);
  return {
    amplitudeMetres: Math.min(
      limits.amplitudeMetres.max,
      Math.max(limits.amplitudeMetres.min, height / ratio / 2),
    ),
    frequencyHz,
  };
}

/**
 * P11c « Un coup »: one stroke of the piston, then it holds (`pulseWaveMaker`). The two strokes are the ones the
 * solitary-wave bench qualified, both in 0.5 s (journal P11, Codex — coup unique: crest speed within 15 % of
 * √(g (h + H))).
 */
export const PULSE_STROKES = [
  { id: 'small', strokeMetres: 0.036 },
  { id: 'large', strokeMetres: 0.06 },
] as const;
export type PulseStroke = (typeof PULSE_STROKES)[number]['id'];
export const PULSE_DURATION_SECONDS = 0.5;
export const pulseSpec = (stroke: PulseStroke): WaveMakerPulseSpec => ({
  strokeMetres: PULSE_STROKES.find((item) => item.id === stroke)!.strokeMetres,
  durationSeconds: PULSE_DURATION_SECONDS,
});
/** A stroke the menu offers: its id and what the piston does. */
export interface PulseOption {
  readonly id: string;
  readonly spec: WaveMakerPulseSpec;
}
const DEFAULT_PULSES: readonly PulseOption[] = PULSE_STROKES.map((item) => ({
  id: item.id,
  spec: pulseSpec(item.id),
}));
/** P18 Plage: the four strokes of Codex's measured course (journal P18), each with its own duration; elsewhere the P11c two. */
export function pulseOptionsFor(sceneId: string): readonly PulseOption[] {
  const own = sceneId === 'plage' ? PLAGE_PULSES : sceneId === FLUME_ID ? FLUME_PULSES : null;
  return own ? Object.entries(own).map(([id, spec]) => ({ id, spec: { ...spec } })) : DEFAULT_PULSES;
}
const strokeNumbers = { fr: 'fr-FR', en: 'en-GB' } as const;
const strokeFormats = new Map<string, Intl.NumberFormat>();
/** A stroke as read in the menu: millimetres, and its duration when the strokes do not all last the same. */
export function pulseLabel(
  option: PulseOption,
  options: readonly PulseOption[],
  locale: 'fr' | 'en',
): string {
  let format = strokeFormats.get(locale); // building one costs far more than using it
  if (!format)
    strokeFormats.set(
      locale,
      (format = new Intl.NumberFormat(strokeNumbers[locale], { maximumFractionDigits: 1 })),
    );
  const number = format.format.bind(format);
  const mm = `${number(option.spec.strokeMetres * 1000)} mm`;
  return options.every((item) => item.spec.durationSeconds === option.spec.durationSeconds)
    ? mm
    : `${mm} · ${number(option.spec.durationSeconds)} s`;
}
/** Experiences driven by the piston alone: no free gravity and no nozzle (a jet would pour onto the beach, or into the rock). */
const PISTON_ONLY_SCENES: ReadonlySet<string> = new Set(['plage', COVE_ID, BLOWHOLE_ID, FLUME_ID]);
export const pistonOnly = (sceneId: string) => PISTON_ONLY_SCENES.has(sceneId);
/** Nozzles sit on flat walls and pour into the tank: none on the beach, none on the round vessel (K4). */
export const takesNozzles = (scene: SceneDoc4) =>
  !pistonOnly(scene.id) && scene.world.tankShape !== 'cylinder';
/** A stroke can start when no piston moves: none at all, or a stroke's piston back at the wall. */
export const pulseCanStart = (piston: WaveMakerStatus | null | undefined) =>
  !piston || (piston.mode === 'pulse' && piston.phase === 'parked');
/** The piston can be brought back while a stroke advances (it waits for the stroke's end) or holds. */
export const pulseCanReturn = (piston: WaveMakerStatus | null | undefined) =>
  piston?.mode === 'pulse' && (piston.phase === 'advancing' || piston.phase === 'held');

// ---------- jet ----------

/** Flow steps of the nozzle, L/s (brief of phase 10), within LIQUID_LIMITS.pour. */
export const JET_RATES = [
  { id: 'trickle', litresPerSecond: 0.02 },
  { id: 'medium', litresPerSecond: 0.05 },
  { id: 'strong', litresPerSecond: 0.1 },
] as const;
export type JetRate = (typeof JET_RATES)[number]['id'];
/** Exit speed, m/s: a scene choice (the Fontaine's 0.64 m/s carries 8 cm; here the jet crosses a good part of the tank). */
export const JET_SPEED_M_PER_S = 1.5;
/** Drawn nozzle: a chrome tube on a flange; it leaves the wall at least this steeply (cosine to the wall normal). */
export const NOZZLE = { ...NOZZLE_GEOMETRY, marginMetres: 0.045, minInward: 0.3 } as const;
export interface Nozzle {
  readonly baseMetres: Vec3;
  readonly wallNormal: Vec3;
  readonly direction: Vec3;
  /** Tube length to the tip, where the jet leaves; NOZZLE.lengthMetres when omitted (a scene's jet may sit nearer the wall). */
  readonly lengthMetres?: number;
  /** Wider than the usual tube for a scene's wide jet (`nozzleOfJet`). */
  readonly radiusMetres?: number;
  readonly flange?: number;
}

/** Far inner wall a ray sees through the tank (tank frame); a floor hit moves to the nearest side wall, the open top misses. */
export function wallHit(tank: Aabb, origin: Vec3, direction: Vec3): { point: Vec3; normal: Vec3 } | null {
  let near = -Infinity,
    far = Infinity,
    farAxis = -1,
    farSign = 0;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(direction[a]) < 1e-12) {
      if (origin[a] < tank.min[a] || origin[a] > tank.max[a]) return null;
      continue;
    }
    const t0 = (tank.min[a] - origin[a]) / direction[a],
      t1 = (tank.max[a] - origin[a]) / direction[a];
    near = Math.max(near, Math.min(t0, t1));
    if (Math.max(t0, t1) < far) {
      far = Math.max(t0, t1);
      farAxis = a;
      farSign = direction[a] > 0 ? 1 : -1;
    }
  }
  if (farAxis < 0 || far < Math.max(near, 0)) return null;
  const point = origin.map((o, a) => o + direction[a] * far) as unknown as Vec3;
  if (farAxis === 1 && farSign > 0) return null;
  if (farAxis !== 1) {
    const normal = [0, 0, 0];
    normal[farAxis] = -farSign;
    return { point, normal: normal as unknown as Vec3 };
  }
  // On the floor: the closest of the four side walls.
  const walls = [0, 2]
    .flatMap((a) => [
      { a, s: -1, d: point[a] - tank.min[a] },
      { a, s: 1, d: tank.max[a] - point[a] },
    ])
    .sort((l, r) => l.d - r.d);
  const wall = walls[0],
    moved = [...point];
  moved[wall.a] = wall.s < 0 ? tank.min[wall.a] : tank.max[wall.a];
  const normal = [0, 0, 0];
  normal[wall.a] = -wall.s;
  return { point: moved as unknown as Vec3, normal: normal as unknown as Vec3 };
}
/** The nozzle on the wall at the hit, kept away from edges, floor and rim, pointing straight into the tank. */
export function placeNozzle(tank: Aabb, hit: { point: Vec3; normal: Vec3 }): Nozzle {
  const m = NOZZLE.marginMetres,
    axis = hit.normal.findIndex((v) => v !== 0);
  const base = hit.point.map((p, a) =>
    a === axis
      ? hit.normal[a] > 0
        ? tank.min[a]
        : tank.max[a]
      : Math.min(tank.max[a] - m, Math.max(tank.min[a] + m, p)),
  ) as unknown as Vec3;
  return {
    baseMetres: base,
    wallNormal: [...hit.normal] as unknown as Vec3,
    direction: [...hit.normal] as unknown as Vec3,
  };
}
/** Default nozzle of the jet button: on the left wall, two thirds of the way up, aimed across the tank. */
export function defaultNozzle(tank: Aabb): Nozzle {
  return placeNozzle(tank, {
    point: [tank.min[0], tank.min[1] + 0.65 * (tank.max[1] - tank.min[1]), (tank.min[2] + tank.max[2]) / 2],
    normal: [1, 0, 0],
  });
}
/** Walls the click on « Buse » fills in turn: left, right, back, front (inward normals). */
const DEFAULT_WALLS: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
];
/** The jet button's nozzle when others are already placed: the first wall in DEFAULT_WALLS without a nozzle, two thirds of
 * the way up and in its middle, aimed across the tank and a little up. */
export function nextDefaultNozzle(tank: Aabb, placed: readonly Nozzle[]): Nozzle {
  const free =
    DEFAULT_WALLS.find((normal) => !placed.some((nozzle) => dot(nozzle.wallNormal, normal) > 0.99)) ??
    DEFAULT_WALLS[placed.length % DEFAULT_WALLS.length];
  const axis = free.findIndex((v) => v !== 0),
    point = [0, 1, 2].map((a) => (tank.min[a] + tank.max[a]) / 2);
  point[1] = tank.min[1] + 0.65 * (tank.max[1] - tank.min[1]);
  point[axis] = free[axis] > 0 ? tank.min[axis] : tank.max[axis];
  const nozzle = placeNozzle(tank, { point: point as unknown as Vec3, normal: free });
  return aimNozzle(
    nozzle,
    nozzle.baseMetres.map((b, a) => b + free[a] + (a === 1 ? 0.25 : 0)) as unknown as Vec3,
  );
}
/** Direction from the nozzle towards a target point, never into or along its own wall. */
export function aimNozzle(nozzle: Nozzle, target: Vec3): Nozzle {
  const n = nozzle.wallNormal,
    raw = normalise(target.map((t, a) => t - nozzle.baseMetres[a]));
  if (Math.hypot(...raw) === 0) return nozzle;
  const inward = dot(raw, n);
  if (inward >= NOZZLE.minInward) return { ...nozzle, direction: raw };
  const tangent = normalise(raw.map((v, a) => v - inward * n[a]));
  if (Math.hypot(...tangent) === 0) return { ...nozzle, direction: [...n] as unknown as Vec3 };
  const along = Math.sqrt(1 - NOZZLE.minInward ** 2);
  return { ...nozzle, direction: normalise(tangent.map((v, a) => v * along + NOZZLE.minInward * n[a])) };
}
/** Turns the nozzle by small angles (keyboard): yaw about the vertical, then pitch up or down; clamped as by aiming. */
export function turnNozzle(nozzle: Nozzle, yawDeg: number, pitchDeg: number): Nozzle {
  const d = nozzle.direction,
    yaw = (yawDeg * Math.PI) / 180,
    horizontal = Math.hypot(d[0], d[2]);
  const heading = Math.atan2(d[2], d[0]) + yaw,
    elevation = Math.max(-1.3, Math.min(1.3, Math.atan2(d[1], horizontal) + (pitchDeg * Math.PI) / 180));
  const turned: Vec3 = [
    Math.cos(heading) * Math.cos(elevation),
    Math.sin(elevation),
    Math.sin(heading) * Math.cos(elevation),
  ];
  return aimNozzle(nozzle, nozzle.baseMetres.map((b, a) => b + turned[a]) as unknown as Vec3);
}
export const nozzleTip = (nozzle: Nozzle): Vec3 =>
  nozzle.baseMetres.map(
    (b, a) => b + nozzle.direction[a] * (nozzle.lengthMetres ?? NOZZLE.lengthMetres),
  ) as unknown as Vec3;
/** The pour of a nozzle: from its tip, along its direction, at the step's rate. */
export function jetPour(nozzle: Nozzle, rate: JetRate, materialId: string): PourRequest {
  return {
    materialId,
    positionMetres: nozzleTip(nozzle),
    rateLitresPerSecond: JET_RATES.find((item) => item.id === rate)!.litresPerSecond,
    velocityMPerSecond: nozzle.direction.map((v) => v * JET_SPEED_M_PER_S) as unknown as Vec3,
  };
}
/** Where a pointer ray meets the plane through `point` facing `normal`; null when parallel or behind. */
export function rayPlane(origin: Vec3, direction: Vec3, point: Vec3, normal: Vec3): Vec3 | null {
  const denominator = dot(direction, normal);
  if (Math.abs(denominator) < 1e-9) return null;
  const t =
    dot(
      point.map((p, a) => p - origin[a]),
      normal,
    ) / denominator;
  return t > 0 ? (origin.map((o, a) => o + direction[a] * t) as unknown as Vec3) : null;
}

// ---------- state, timeline, throttle ----------

/** Jets at once: the solver's emitter limit (API 9: four, one shared particle reservoir). */
export const MAX_NOZZLES = LIQUID_LIMITS.pour.maxEmitters;
/**
 * A nozzle on a wall and its rate. `key` names it in the interface for good (handles, list); `emitterId` is the solver's
 * emitter it runs (`pour` gives a new one at each restart), null when the solver refused it.
 */
export interface JetSetting {
  readonly key: number;
  /** The number shown on the nozzle (1 to MAX_NOZZLES): kept while the nozzle exists, the smallest free one for a new nozzle. */
  readonly label: number;
  readonly emitterId: string | null;
  readonly nozzle: Nozzle;
  readonly rate: JetRate;
}
/** The smallest nozzle number not shown on the wall yet. */
export const freeLabel = (jets: readonly { readonly label: number }[]) => {
  let n = 1;
  while (jets.some((jet) => jet.label === n)) n++;
  return n;
};
/** Adds a nozzle at the end of the list, under a key no other nozzle uses and the smallest free number; null when full. */
export function addJet(
  jets: readonly JetSetting[],
  jet: Omit<JetSetting, 'key' | 'label'>,
): JetSetting[] | null {
  if (jets.length >= MAX_NOZZLES) return null;
  return [
    ...jets,
    { ...jet, key: jets.reduce((max, item) => Math.max(max, item.key), 0) + 1, label: freeLabel(jets) },
  ];
}
/** Replaces the nozzle under `key` (moved, aimed, new rate or emitter), keeping its place and key. */
export function updateJet(
  jets: readonly JetSetting[],
  key: number,
  change: Partial<Omit<JetSetting, 'key'>>,
): JetSetting[] {
  return jets.map((item) => (item.key === key ? { ...item, ...change } : item));
}
export const removeJet = (jets: readonly JetSetting[], key: number): JetSetting[] =>
  jets.filter((item) => item.key !== key);
/** A nozzle flows while its emitter is in the solver's active list (`status().jets`): the shared reservoir may run dry. */
export const jetFlowing = (jet: JetSetting, active: readonly { readonly id: string }[] | undefined) =>
  jet.emitterId !== null && !!active?.some((item) => item.id === jet.emitterId);
/**
 * Whole percent of the shared reservoir left (`status().pour`). The solver's capacity also holds the scene's own water, so
 * the percentage is taken of `fullParticles`, the most the reservoir held for the nozzles (the solver never recycles: it
 * only shrinks, and a rewind gives back at most that); without it, of the capacity. Null before the solver reports it.
 */
export function reservePercent(
  pour:
    | { readonly remainingParticles: number; readonly capacity: number; readonly recirculating?: boolean }
    | null
    | undefined,
  fullParticles?: number,
): number | null {
  const full = fullParticles ?? pour?.capacity ?? 0;
  if (!pour || pour.recirculating || !(full > 0)) return null; // a recirculating scene has no reservoir to show
  return Math.max(0, Math.min(100, Math.floor((100 * pour.remainingParticles) / full)));
}
/** The fullest the shared reservoir has been for one runtime: it only shrinks as the tap or nozzles pour (B6). */
export const reserveFullest = (
  fullest: number,
  pour: { readonly remainingParticles: number } | null | undefined,
): number => Math.max(fullest, pour?.remainingParticles ?? 0);
/**
 * B6: a pour drained the reservoir. The solver never gives poured water back (no drain), so the jets stop for good
 * until « Recommencer »; a rewind refills it. `status().pour` is CPU command state: no GPU read is added. A scene with
 * no room left from the start (`fullest` 0) never ran dry: it has no reservoir to speak of.
 */
export const reserveRanDry = (
  pour: { readonly remainingParticles: number } | null | undefined,
  fullest: number,
): boolean => !!pour && fullest > 0 && pour.remainingParticles <= 0;

// ---------- attractor under the finger ----------

export const tankCentre = (tank: Aabb): Vec3 =>
  [0, 1, 2].map((a) => (tank.min[a] + tank.max[a]) / 2) as unknown as Vec3;
/** The attractor's centre stays this far inside the walls, floor and rim (the field's 3 cm softening, choice). */
export const ATTRACTOR_MARGIN_METRES = 0.03;
/** A point kept inside the tank by the margin (the solver admits any centre in the world; off the tank it means nothing). */
export function insideTank(tank: Aabb, point: Vec3, margin = ATTRACTOR_MARGIN_METRES): Vec3 {
  return point.map((p, a) => {
    const lo = tank.min[a] + Math.min(margin, (tank.max[a] - tank.min[a]) / 2),
      hi = tank.max[a] - Math.min(margin, (tank.max[a] - tank.min[a]) / 2);
    return Math.min(hi, Math.max(lo, p));
  }) as unknown as Vec3;
}
/**
 * The attractor's centre under the finger: where the pointer ray meets the plane through the centre at the start of the
 * drag, facing the viewer, kept inside the tank. Null when the ray runs along that plane or away from it.
 */
export function attractorUnder(
  tank: Aabb,
  origin: Vec3,
  direction: Vec3,
  planePoint: Vec3,
  planeNormal: Vec3,
): Vec3 | null {
  const hit = rayPlane(origin, direction, planePoint, planeNormal);
  return hit ? insideTank(tank, hit) : null;
}
/** Whether the attractor sits at the tank's centre (within a millimetre): « Recentrer » then has nothing to do. */
export const attractorCentred = (tank: Aabb, centre: Vec3 | null, home: Vec3 = tankCentre(tank)) =>
  !centre || Math.hypot(...centre.map((c, a) => c - home[a])) < 1e-3;

// ---------- forces a scene sets itself (P11, T5) ----------

/** The attractor and the piston a scene authors; null when it has none (the free workshop). */
export interface SceneForces {
  readonly centre: FieldSpec | null;
  readonly waveMaker: WaveMakerSpec | null;
}
export function sceneForces(scene: SceneDoc4): SceneForces {
  const field = scene.gravityFields.find(
    (item) => item.enabled && item.kind === 'attractor' && item.affectFluid,
  );
  return {
    centre: field
      ? {
          id: field.id,
          kind: 'attractor',
          centerMetres: [...field.centerMetres] as unknown as Vec3,
          rangeMetres: field.rangeMetres,
          strengthMPerSecond2: field.maxAccelerationMPerSecond2,
        }
      : null,
    waveMaker: scene.waveMaker ?? null,
  };
}
/**
 * A solver jet as a nozzle on its nearest side wall (the scene places it a little inside the glass), its tube ending
 * where the jet leaves: drawn at full length, the water would come out from under the tube, behind its tip.
 */
export function nozzleOfJet(tank: Aabb, jet: JetDescriptor): Nozzle {
  const p = jet.positionMetres,
    walls: { axis: 0 | 2; side: 'min' | 'max'; distance: number }[] = [
      { axis: 0, side: 'min', distance: p[0] - tank.min[0] },
      { axis: 0, side: 'max', distance: tank.max[0] - p[0] },
      { axis: 2, side: 'min', distance: p[2] - tank.min[2] },
      { axis: 2, side: 'max', distance: tank.max[2] - p[2] },
    ];
  const wall = walls.reduce((best, item) => (item.distance < best.distance ? item : best));
  const base = [...p] as number[],
    normal = [0, 0, 0];
  base[wall.axis] = wall.side === 'min' ? tank.min[wall.axis] : tank.max[wall.axis];
  normal[wall.axis] = wall.side === 'min' ? 1 : -1;
  const direction = normalise(jet.direction),
    wide = jet.radiusMetres / (NOZZLE_BORE * NOZZLE.radiusMetres),
    reach =
      Math.abs(p[wall.axis] - base[wall.axis]) /
      Math.max(dot(direction, normal as unknown as Vec3), NOZZLE.minInward);
  return {
    baseMetres: base as unknown as Vec3,
    wallNormal: normal as unknown as Vec3,
    direction,
    lengthMetres: Math.min(NOZZLE.lengthMetres, Math.max(NOZZLE.flangeMetres + 0.004, reach)),
    ...(wide > 1 ? { radiusMetres: wide * NOZZLE.radiusMetres, flange: wide } : {}),
  };
}
/** The flow step nearest a solver jet's flow, Q = π r² |v|. */
export function rateOfJet(jet: JetDescriptor): JetRate {
  const litres = Math.PI * jet.radiusMetres ** 2 * Math.hypot(...jet.velocityMPerSecond) * 1000;
  return JET_RATES.reduce((best, item) =>
    Math.abs(item.litresPerSecond - litres) < Math.abs(best.litresPerSecond - litres) ? item : best,
  ).id;
}
/**
 * The menu's state at the start of a scene: what the scene already does (its attractor or zero gravity, its piston, its
 * directed nozzles, read from the solver so that they are not restarted). The free workshop starts on NO_FORCES.
 */
export function initialForces(scene: SceneDoc4, jets: readonly JetDescriptor[], tank: Aabb): ForcesState {
  const authored = sceneForces(scene),
    weightless = Math.hypot(...scene.gravityMPerSecond2) < 1e-9;
  const gravity: GravityForce | null = weightless
    ? { strength: authored.centre ? 'centre' : 'zero', angleDeg: 0 }
    : null;
  const directed = jets.filter((jet) => jet.active && jet.direction[1] > -0.99).slice(0, MAX_NOZZLES);
  return {
    gravity,
    waves: authored.waveMaker ? { rhythm: sceneRhythms(scene.id)[0], height: 'medium' } : null,
    jets: directed.map((jet, index) => ({
      key: index + 1,
      label: index + 1,
      emitterId: jet.id,
      nozzle: nozzleOfJet(tank, jet),
      rate: rateOfJet(jet),
    })),
    attractor: null,
  };
}

// ---------- state, timeline, throttle ----------

export interface ForcesState {
  /** null: the default Earth gravity straight down. */
  readonly gravity: GravityForce | null;
  readonly waves: WaveMachine | null;
  /** Nozzles on the walls, at most MAX_NOZZLES, in the order they were placed; whether each flows is the solver's. */
  readonly jets: readonly JetSetting[];
  /** Where the « Au centre » attractor was left by a drag (tank frame); null at the tank's centre. */
  readonly attractor: Vec3 | null;
}
export const NO_FORCES: ForcesState = Object.freeze({
  gravity: null,
  waves: null,
  jets: Object.freeze([]) as readonly JetSetting[],
  attractor: null,
});

/**
 * The interface's force settings by simulated tick, so that a rewind and the replay of the journal that follows show
 * the settings the simulation really has. A new setting at tick t drops every later one, as the solver's journal does.
 */
export interface TimelineEntry<T> {
  readonly tick: number;
  readonly value: T;
}
export function timelineSet<T>(
  entries: readonly TimelineEntry<T>[],
  tick: number,
  value: T,
  keepTicks = 1500,
): TimelineEntry<T>[] {
  const kept = entries.filter((entry) => entry.tick < tick);
  kept.push({ tick, value });
  // Older than the rewind window: only the last such entry still matters.
  const old = kept.filter((entry) => entry.tick <= tick - keepTicks);
  return old.length > 1 ? kept.slice(old.length - 1) : kept;
}
export function timelineAt<T>(entries: readonly TimelineEntry<T>[], tick: number, fallback: T): T {
  let value = fallback;
  for (const entry of entries) {
    if (entry.tick <= tick) value = entry.value;
    else break;
  }
  return value;
}

/** At most one application per display frame, the latest value winning (dial drags send a command per frame at most). */
export function latestPerFrame<T>(
  apply: (value: T) => void,
  request: (callback: () => void) => number,
  cancel: (handle: number) => void,
) {
  let pending: { value: T } | null = null,
    handle: number | null = null;
  const run = () => {
    handle = null;
    const next = pending;
    pending = null;
    if (next) apply(next.value);
  };
  return {
    push(value: T) {
      pending = { value };
      if (handle === null) handle = request(run);
    },
    flush() {
      if (handle !== null) {
        cancel(handle);
        handle = null;
      }
      run();
    },
    cancel() {
      if (handle !== null) cancel(handle);
      handle = null;
      pending = null;
    },
  };
}

// ---------- tilting the round bowl ----------
// A sphere looks the same however it is turned: leaning the bowl by an angle is leaning gravity by that angle in the
// bowl's frame (the dial's angle, towards the screen's right). The drag sets the angle; released, it decays to upright.
// These three numbers are the feel of the gesture, not physics.
export const TILT_MAX_DEG = 45,
  TILT_DEG_PER_PIXEL = 0.25,
  TILT_RETURN_MS = 350;
export const tiltFromDrag = (dxPixels: number): number =>
  Math.max(-TILT_MAX_DEG, Math.min(TILT_MAX_DEG, dxPixels * TILT_DEG_PER_PIXEL));
export const tiltRelaxed = (angleDeg: number, elapsedMs: number): number =>
  angleDeg * Math.exp(-Math.max(0, elapsedMs) / TILT_RETURN_MS);

// ---------- workshop presets (P10 vignettes) ----------

export const WORKSHOP_PRESETS = ['boule', 'vagues', 'jet'] as const;
export type WorkshopPreset = (typeof WORKSHOP_PRESETS)[number];
/** Water depth of the « Boule d'eau » preset: 8 cm of the tank make a ball of 17 cm radius around the centre, which the
 * 18 cm of the free workshop (22 cm, more than the half height) would not. */
export const BALL_PRESET_DEPTH_METRES = 0.08;
export function presetForces(preset: WorkshopPreset, tank: Aabb): ForcesState {
  if (preset === 'boule') return { ...NO_FORCES, gravity: { strength: 'centre', angleDeg: 0 } };
  if (preset === 'vagues') return { ...NO_FORCES, waves: { rhythm: 'slow', height: 'medium' } };
  return {
    ...NO_FORCES,
    jets: [{ key: 1, label: 1, emitterId: null, nozzle: nextDefaultNozzle(tank, []), rate: 'medium' }],
  };
}
/** The free workshop's scene with another water depth (the same tank and water, less of it). */
export function withWaterDepth(scene: SceneDoc4, depthMetres: number): SceneDoc4 {
  return {
    ...scene,
    initialFluidRegions: (scene.initialFluidRegions ?? []).map((region) => ({
      ...region,
      bounds: {
        min: region.bounds.min,
        max: [region.bounds.max[0], region.bounds.min[1] + depthMetres, region.bounds.max[2]] as const,
      },
    })),
  };
}
