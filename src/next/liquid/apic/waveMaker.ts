import {
  checkWaveMaker,
  checkWaveMakerPulse,
  LIQUID_LIMITS,
  SIM_QUANTUM_SECONDS,
  type WaveMakerSpec,
  type WaveMakerPulseSpec,
  type WaveMakerStatus,
} from '../api';
import { refusal, success, type Result } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** Chosen mechanical thickness for presentation; the solver represents the solid behind the wet face. */
export const WAVE_MAKER_THICKNESS_METRES = 0.004;
export const WAVE_MAKER_BYTES = 16;
// Keep the legacy state shape byte-for-byte when no pulse is played (rewind controls hashes).
export type WaveMakerState =
  | { readonly spec: WaveMakerSpec; readonly epochTick: number; readonly kind?: never }
  | {
      readonly kind: 'pulse';
      readonly spec: WaveMakerPulseSpec;
      readonly epochTick: number;
      readonly returnTick?: number;
    };

/** Prescribed motion in tank coordinates, evaluated from simulated ticks alone. */
export class WaveMakerClock {
  private state: WaveMakerState | null = null;
  constructor(readonly quantumSeconds = SIM_QUANTUM_SECONDS) {}
  get active(): boolean {
    return this.state !== null;
  }
  checkSet(spec: WaveMakerSpec | null, tick: number): Result<WaveMakerSpec | null> {
    const checked = checkWaveMaker(spec);
    if (!checked.ok) return checked;
    if (spec && this.state?.kind === 'pulse' && this.at(tick)?.phase !== 'parked')
      return refusal('busy', 'Return the pulse piston before changing motion');
    return checked;
  }
  set(spec: WaveMakerSpec | null, tick: number): Result<WaveMakerSpec | null> {
    const checked = this.checkSet(spec, tick);
    if (!checked.ok) return checked;
    if (spec === null && this.state?.kind === 'pulse') {
      // A request during advance waits for its zero-speed endpoint. Repeated stops never restart the ramp.
      this.state = {
        ...this.state,
        returnTick:
          Math.min(
            this.state.returnTick ?? Infinity, // `holdSeconds` may have set it already, later
            Math.max(tick, this.state.epochTick + this.state.spec.durationSeconds / this.quantumSeconds),
          ),
      };
    } else this.state = spec === null ? null : { spec: structuredClone(spec), epochTick: tick };
    return checked;
  }
  checkPulse(spec: WaveMakerPulseSpec, tick: number): Result<WaveMakerPulseSpec> {
    const checked = checkWaveMakerPulse(spec);
    if (!checked.ok) return checked;
    return this.state && this.at(tick)?.phase !== 'parked'
      ? refusal('busy', 'Piston must be parked at the wall before a pulse')
      : checked;
  }
  /** x=S(1-cos(pi*t/T))/2, then hold. Reverse half-cosine for the return.
   * Harmonic law: OpenStax / Rice University, University Physics Vol.1, 2016, §15.1, eq.15.2,
   * https://openstax.org/books/university-physics-volume-1/pages/15-1-simple-harmonic-motion (consulted 2026-10-20).
   * Scaling, truncation and hold are engineering choices, not Goring's exact solitary-wave law.
   * Position and velocity are continuous; acceleration need not be continuous at the joins.
   */
  pulse(spec: WaveMakerPulseSpec, tick: number): Result<void> {
    const checked = this.checkPulse(spec, tick);
    if (!checked.ok) return checked;
    this.state = {
      kind: 'pulse',
      spec: structuredClone(spec),
      epochTick: tick,
      ...(spec.holdSeconds === undefined
        ? {}
        : { returnTick: tick + (spec.durationSeconds + spec.holdSeconds) / this.quantumSeconds }),
    };
    return success(undefined);
  }
  save(): WaveMakerState | null {
    return structuredClone(this.state);
  }
  restore(state: WaveMakerState | null): void {
    this.state = structuredClone(state);
  }
  at(tick: number): WaveMakerStatus | null {
    if (!this.state) return null;
    if (this.state.kind === 'pulse') {
      const { spec, epochTick, returnTick } = this.state;
      const returning = returnTick !== undefined && tick >= returnTick;
      const duration = returning
        ? (spec.returnSeconds ?? LIQUID_LIMITS.waveMaker.returnSeconds)
        : spec.durationSeconds;
      const u = Math.max(
        0,
        Math.min(1, ((tick - (returning ? returnTick : epochTick)) * this.quantumSeconds) / duration),
      );
      const phase = returning ? (u === 1 ? 'parked' : 'returning') : u === 1 ? 'held' : 'advancing';
      const distance = (spec.strokeMetres * (1 - Math.cos(Math.PI * u))) / 2;
      return {
        ...spec,
        mode: 'pulse',
        phase,
        positionMetres: returning ? spec.strokeMetres - distance : distance,
        velocityMPerSecond:
          u === 0 || u === 1
            ? 0
            : (((returning ? -1 : 1) * spec.strokeMetres * Math.PI) / (2 * duration)) * Math.sin(Math.PI * u),
        phaseRadians: Math.PI * (returning ? 1 + u : u),
        thicknessMetres: WAVE_MAKER_THICKNESS_METRES,
      };
    }
    const { spec, epochTick } = this.state,
      omega = 2 * Math.PI * spec.frequencyHz;
    const phase = omega * (tick - epochTick) * this.quantumSeconds;
    if (spec.pushSeconds !== undefined) {
      // Two half-cosines of unlike length, at rest where they meet: a brief push sends one wave, and the slow way back
      // hardly pulls at the water, which has the time to run off the shore before the next.
      const period = 1 / spec.frequencyHz,
        seconds = ((((tick - epochTick) * this.quantumSeconds) % period) + period) % period,
        pushing = seconds < spec.pushSeconds,
        duration = pushing ? spec.pushSeconds : period - spec.pushSeconds,
        u = (pushing ? seconds : seconds - spec.pushSeconds) / duration,
        reach = spec.amplitudeMetres * (1 - Math.cos(Math.PI * u));
      return {
        ...spec,
        positionMetres: pushing ? reach : 2 * spec.amplitudeMetres - reach,
        velocityMPerSecond:
          (((pushing ? 1 : -1) * spec.amplitudeMetres * Math.PI) / duration) * Math.sin(Math.PI * u),
        phaseRadians: Math.PI * (pushing ? u : 1 + u),
        thicknessMetres: WAVE_MAKER_THICKNESS_METRES,
      };
    }
    return {
      ...spec,
      positionMetres: spec.amplitudeMetres * (1 - Math.cos(phase)),
      velocityMPerSecond: spec.amplitudeMetres * omega * Math.sin(phase),
      phaseRadians: ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
      thicknessMetres: WAVE_MAKER_THICKNESS_METRES,
    };
  }
}

/** Midpoint geometry, exact swept distance / dt for the imposed wall flux, endpoint for particle contact. */
export function encodeWaveMaker(
  clock: WaveMakerClock,
  layout: ApicLayout,
  tick: number,
  substep: number,
  substeps: number,
): Float32Array {
  const start = tick + substep / substeps,
    end = tick + (substep + 1) / substeps,
    dx = layout.dxMetres;
  const p0 = clock.at(start)!.positionMetres,
    p1 = clock.at(end)!.positionMetres;
  return new Float32Array([
    layout.lo[0] + (p0 + p1) / (2 * dx),
    (p1 - p0) / ((clock.quantumSeconds / substeps) * dx),
    layout.lo[0] + p1 / dx,
    layout.lo[0] + p0 / dx,
  ]);
}

/** Dean & Dalrymple, Water Wave Mechanics for Engineers and Scientists, World Scientific, 1991, ch.6.
 * https://books.google.com/books?id=1SM8DQAAQBAJ (consulted 2026-10-20).
 * Also reproduced in Gomes et al., Computational Modeling of a Regular Wave Tank,
 * Engenharia Termica / UFPR, 2009, eq.(15):
 * https://revistas.ufpr.br/reterm/article/download/61881/36268 (consulted 2026-10-20).
 * S is the full piston stroke, H the crest-to-trough height of the progressive linear wave.
 */
export function pistonHeightToStroke(kh: number): number {
  if (!Number.isFinite(kh) || kh < 0) throw new Error('kh must be finite and non-negative');
  if (kh < 1e-4) return kh; // shallow-water limit; avoids cancellation of cosh(2kh)-1
  if (kh > 20) return 2; // deep-water limit, avoids hyperbolic overflow
  return (2 * (Math.cosh(2 * kh) - 1)) / (Math.sinh(2 * kh) + 2 * kh);
}
/** Unique positive root of omega²=g k tanh(kh), in SI units. */
export function waveNumber(frequencyHz: number, depthMetres: number, gravity = 9.81): number {
  if (![frequencyHz, depthMetres, gravity].every((v) => Number.isFinite(v) && v > 0))
    throw new Error('Positive finite frequency, depth and gravity required');
  const omega2 = (2 * Math.PI * frequencyHz) ** 2;
  let lo = 0,
    hi = Math.max(omega2 / gravity, Math.sqrt(omega2 / (gravity * depthMetres))) * 2;
  while (gravity * hi * Math.tanh(hi * depthMetres) < omega2) hi *= 2;
  for (let i = 0; i < 64; i++) {
    const mid = (lo + hi) / 2;
    if (gravity * mid * Math.tanh(mid * depthMetres) < omega2) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
