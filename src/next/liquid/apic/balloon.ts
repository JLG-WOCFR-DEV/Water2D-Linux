import { SIM_QUANTUM_SECONDS } from '../api';
import type { Vec3 } from '../../contracts/common';
import type { BalloonSpec } from '../../scene-v2/types';
import { toCells, type ApicLayout } from './layout';

/** Water balloon burst by an arrow (scene.balloon). Everything here is a function of simulated time alone.
 *
 * The membrane is a thin solid shell around the water, cut into the pressure faces like the fixed obstacles. The arrow
 * tears it where it enters and where it leaves; from each hole the rubber retracts across the water at a constant arc
 * speed, so the membrane still standing is the sphere minus two growing caps, gone once the caps meet.
 *
 * Physical scale. A latex crack runs at up to about 570 m/s: Moulinet & Adda-Bedia, Popping balloons: a case study of
 * dynamical fragmentation, Phys. Rev. Lett. 115, 184301, APS, 2015, https://doi.org/10.1103/PhysRevLett.115.184301
 * (consulted 2026-10-25). The torn edge then retracts over the water and sheds a spray behind it: Lund & Dalziel,
 * Bursting water balloons, J. Fluid Mech. 756, pp.771–815, Cambridge UP, 2014, https://doi.org/10.1017/jfm.2014.453
 * (consulted 2026-10-25, abstract; the retraction speed is not quoted there). The retraction speed of the scene is
 * therefore an engineering choice of the order of the elastic edge speed sqrt(stress / density) of latex under
 * 0.5–1.8 MPa, i.e. tens of m/s. Arrow speed: 45.1 ± 7.0 m/s measured for Hadza bows, Pontzer et al., Mechanics of
 * archery among Hadza hunter-gatherers, J. Archaeol. Sci. Rep. 16, pp.57–64, Elsevier, 2017,
 * https://doi.org/10.1016/j.jasrep.2017.09.025 (consulted 2026-10-25).
 *
 * The shaft (8 mm) is thinner than the grid and crosses a 13 cm balloon in about 3 ms, under one quantum: it is not a
 * coupled solid. Its effect is a kick along the chord, applied once to the particles of its wake (`arrowKick` in
 * balloon.wgsl); the entrained speed is an engineering choice bounded by the solver's speed cap.
 */

/** Four vec4f, WGSL `Membrane` (balloon.wgsl). */
export const MEMBRANE_BYTES = 64;
/** Shell thickness in cells: thick enough that a substep's motion cannot step across it. */
export const MEMBRANE_SHELL_CELLS = 2;
/** Opening angle of an intact membrane: strictly negative, so that even the hole's own axis stays closed. */
export const MEMBRANE_CLOSED = -1;
/** Radius of the water the shaft sets moving: an 8 mm shaft and its boundary layer, an engineering choice. */
export const ARROW_WAKE_METRES = 0.012;
/** Drawn bolt (water.wgsl BOLT_LENGTH): a crossbow bolt, short enough to fit the tank. Presentation only. */
export const BOLT_LENGTH_METRES = 0.35;

export interface BalloonPose {
  /** Arrow tip (m); the shaft trails behind it along the flight. */
  readonly arrowTipMetres: Vec3;
  /** Opening half-angles (rad) of the entry and exit holes; MEMBRANE_CLOSED before each tear. */
  readonly entryRadians: number;
  readonly exitRadians: number;
  /** True once the two caps meet: no membrane is left. */
  readonly burst: boolean;
}

export const arrowExitSeconds = (spec: BalloonSpec) => spec.impactSeconds + 2 * spec.radiusMetres / spec.arrowSpeedMPerSecond;

function opening(spec: BalloonSpec, since: number, seconds: number): number {
  return seconds < since ? MEMBRANE_CLOSED : Math.min(Math.PI, spec.retractionSpeedMPerSecond * (seconds - since) / spec.radiusMetres);
}

export function balloonPose(spec: BalloonSpec, seconds: number): BalloonPose {
  const entryRadians = opening(spec, spec.impactSeconds, seconds), exitRadians = opening(spec, arrowExitSeconds(spec), seconds);
  const travelled = spec.arrowSpeedMPerSecond * (seconds - spec.impactSeconds) - spec.radiusMetres;
  return { arrowTipMetres: spec.centerMetres.map((c, a) => c + spec.arrowDirection[a] * travelled) as unknown as Vec3,
    entryRadians, exitRadians, burst: entryRadians + exitRadians >= Math.PI };
}

/** Membrane uniform of one substep, at its midpoint (as the piston's geometry): centre and radius (cells); unit flight,
 * entry opening; exit opening, shell thickness (cells), 1 while rubber remains; arrow kick speed and wake radius (cells). */
export function encodeMembrane(spec: BalloonSpec, layout: ApicLayout, tick: number, substep: number, substeps: number): Float32Array {
  const pose = balloonPose(spec, (tick + (substep + 0.5) / substeps) * SIM_QUANTUM_SECONDS), wake = arrowWakeMetres(layout);
  return new Float32Array([...toCells(layout, spec.centerMetres), spec.radiusMetres / layout.dxMetres,
    ...spec.arrowDirection, pose.entryRadians, pose.exitRadians, MEMBRANE_SHELL_CELLS, pose.burst ? 0 : 1, 0,
    spec.entrainmentMPerSecond / layout.dxMetres, wake / layout.dxMetres, 0, 0]);
}

/** Every record from tick 0 until the membrane is gone; the last one (burst) stands for all later ticks. */
export function membraneTable(spec: BalloonSpec, layout: ApicLayout, substeps: number): Float32Array {
  let ticks = arrowKickTick(spec) + 1;
  while (!balloonPose(spec, ticks * SIM_QUANTUM_SECONDS).burst) ticks++;
  ticks++;
  const table = new Float32Array(ticks * substeps * MEMBRANE_BYTES / 4);
  for (let t = 0; t < ticks; t++) for (let s = 0; s < substeps; s++) table.set(encodeMembrane(spec, layout, t, s, substeps), (t * substeps + s) * MEMBRANE_BYTES / 4);
  return table;
}

/** The shaft's wake: at least two cells, so that the kick reaches grid-resolved water. */
export const arrowWakeMetres = (layout: ApicLayout) => Math.max(ARROW_WAKE_METRES, 2 * layout.dxMetres);
/** First quantum starting at or after the impact; the kick is applied once, before its first transfer. */
export const arrowKickTick = (spec: BalloonSpec) => Math.ceil(spec.impactSeconds / SIM_QUANTUM_SECONDS - 1e-9);
