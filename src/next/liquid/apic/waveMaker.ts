import { checkWaveMaker, SIM_QUANTUM_SECONDS, type WaveMakerSpec, type WaveMakerStatus } from '../api';
import type { Result } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** Chosen mechanical thickness for presentation; the solver represents the solid behind the wet face. */
export const WAVE_MAKER_THICKNESS_METRES = 0.004;
export const WAVE_MAKER_BYTES = 16;
export interface WaveMakerState { readonly spec: WaveMakerSpec; readonly epochTick: number }

/** Prescribed motion in tank coordinates, evaluated from simulated ticks alone. */
export class WaveMakerClock {
  private state: WaveMakerState | null = null;
  get active(): boolean { return this.state !== null; }
  set(spec: WaveMakerSpec | null, tick: number): Result<WaveMakerSpec | null> {
    const checked = checkWaveMaker(spec);
    if (checked.ok) this.state = spec === null ? null : { spec: structuredClone(spec), epochTick: tick };
    return checked;
  }
  save(): WaveMakerState | null { return structuredClone(this.state); }
  restore(state: WaveMakerState | null): void { this.state = structuredClone(state); }
  at(tick: number): WaveMakerStatus | null {
    if (!this.state) return null;
    const { spec, epochTick } = this.state, omega = 2 * Math.PI * spec.frequencyHz;
    const phase = omega * (tick - epochTick) * SIM_QUANTUM_SECONDS;
    return { ...spec, positionMetres: spec.amplitudeMetres * (1 - Math.cos(phase)),
      velocityMPerSecond: spec.amplitudeMetres * omega * Math.sin(phase), phaseRadians: ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI),
      thicknessMetres: WAVE_MAKER_THICKNESS_METRES };
  }
}

/** Midpoint geometry, exact swept distance / dt for the imposed wall flux, endpoint for particle contact. */
export function encodeWaveMaker(clock: WaveMakerClock, layout: ApicLayout, tick: number, substep: number, substeps: number): Float32Array {
  const start = tick + substep / substeps, end = tick + (substep + 1) / substeps, dx = layout.dxMetres;
  const p0 = clock.at(start)!.positionMetres, p1 = clock.at(end)!.positionMetres;
  return new Float32Array([layout.lo[0] + (p0 + p1) / (2 * dx), (p1 - p0) / (SIM_QUANTUM_SECONDS / substeps * dx), layout.lo[0] + p1 / dx, layout.lo[0] + p0 / dx]);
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
  return 2 * (Math.cosh(2 * kh) - 1) / (Math.sinh(2 * kh) + 2 * kh);
}
/** Unique positive root of omega²=g k tanh(kh), in SI units. */
export function waveNumber(frequencyHz: number, depthMetres: number, gravity = 9.81): number {
  if (![frequencyHz, depthMetres, gravity].every(v => Number.isFinite(v) && v > 0)) throw new Error('Positive finite frequency, depth and gravity required');
  const omega2 = (2 * Math.PI * frequencyHz) ** 2;
  let lo = 0, hi = Math.max(omega2 / gravity, Math.sqrt(omega2 / (gravity * depthMetres))) * 2;
  while (gravity * hi * Math.tanh(hi * depthMetres) < omega2) hi *= 2;
  for (let i = 0; i < 64; i++) { const mid = (lo + hi) / 2; if (gravity * mid * Math.tanh(mid * depthMetres) < omega2) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
