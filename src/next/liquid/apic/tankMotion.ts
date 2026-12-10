import { checkShake, LIQUID_LIMITS, SIM_QUANTUM_SECONDS, type ShakeSpec, type TankMotion } from '../api';
import { refusal, success, type Result, type Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** P4 references (consulted 2026-10-18): Price, A Coriolis Tutorial, WHOI, 2003,
 * https://ocw.mit.edu/courses/12-800-fluid-dynamics-of-the-atmosphere-and-ocean-fall-2004/df1b6591f0a93bba0c56ba7735efb057_price_coriolis.pdf
 * Benjamin & Ursell, The stability of the plane free surface of a liquid in vertical periodic motion,
 * Proc. Royal Society A, 1954, https://doi.org/10.1098/rspa.1954.0218
 * See journal/P4.md for the numerical wall-layer closure and its limitations. */
export const SHAKE_RAMP_SECONDS = 0.25;
export const TANK_MOTION_BYTES = 64;
export const MAX_ROTATION_RAD_PER_SECOND = LIQUID_LIMITS.rotation.radiansPerSecond.max;
/** Subgrid effective momentum diffusivity, NOT the molecular viscosity of water. */
export const WALL_MOMENTUM_DIFFUSIVITY = 2e-4;

export function checkRotation(omega: number): Result<number> {
  return Number.isFinite(omega) && Math.abs(omega) <= MAX_ROTATION_RAD_PER_SECOND
    ? success(omega)
    : refusal('invalid-input', 'Rotation must be within ±2π rad/s');
}
export const tickSeconds = (ticks: number, substep = 0, substeps = 1, quantumSeconds = SIM_QUANTUM_SECONDS) =>
  (ticks + substep / substeps) * quantumSeconds;
interface Kinematics {
  position: number;
  velocity: number;
  acceleration: number;
}
interface Segment {
  epoch: number;
  duration: number;
  base: number;
  amplitude: number;
  frequency: number;
  correction: number[];
}
export interface TankMotionState {
  segments: Segment[];
  omega: number;
  angle: number;
  rotationEpoch: number;
}

function wave(amplitude: number, frequency: number, seconds: number): Kinematics {
  const w = 2 * Math.PI * frequency,
    sine = Math.sin(w * seconds);
  return {
    position: amplitude * sine,
    velocity: amplitude * w * Math.cos(w * seconds),
    acceleration: -amplitude * w * w * sine,
  };
}
function evaluate(segment: Segment, time: number): Kinematics {
  const elapsed = Math.max(0, time - segment.epoch),
    value = wave(segment.amplitude, segment.frequency, elapsed);
  value.position += segment.base;
  if (elapsed < segment.duration * (1 - 1e-12)) {
    const t = elapsed / segment.duration,
      c = segment.correction;
    value.position += c.reduce((sum, a, i) => sum + a * t ** i, 0);
    value.velocity += c.slice(1).reduce((sum, a, i) => sum + (i + 1) * a * t ** i, 0) / segment.duration;
    value.acceleration +=
      c.slice(2).reduce((sum, a, i) => sum + (i + 2) * (i + 1) * a * t ** i, 0) / segment.duration ** 2;
  }
  return value;
}
/** Quintic correction vanishes with its first two derivatives at t=1. */
function correction(position: number, velocity: number, acceleration: number, duration: number): number[] {
  const a = position,
    b = velocity * duration,
    c = (acceleration * duration * duration) / 2;
  return [a, b, c, -10 * a - 6 * b - 3 * c, 15 * a + 8 * b + 3 * c, -6 * a - 3 * b - c];
}
const stationary = (): Segment => ({
  epoch: 0,
  duration: 0,
  base: 0,
  amplitude: 0,
  frequency: 0,
  correction: [],
});

/** All epochs are simulated ticks. Pause, display cadence and wall clocks cannot advance the tank. */
export class TankMotionClock {
  constructor(readonly quantumSeconds = SIM_QUANTUM_SECONDS) {}
  private state: TankMotionState = {
    segments: [stationary(), stationary(), stationary()],
    omega: 0,
    angle: 0,
    rotationEpoch: 0,
  };
  get omega(): number {
    return this.state.omega;
  }
  save(): TankMotionState {
    return structuredClone(this.state);
  }
  restore(state: TankMotionState): void {
    this.state = structuredClone(state);
  }
  setShake(shake: ShakeSpec | null, ticks: number): Result<void> {
    const checked = checkShake(shake);
    if (!checked.ok) return checked;
    const time = tickSeconds(ticks, 0, 1, this.quantumSeconds),
      activeAxis = shake?.axis === 'x' ? 0 : shake?.axis === 'y' ? 1 : -1;
    this.state.segments = this.state.segments.map((segment, axis) => {
      const old = evaluate(segment, time),
        amplitude = axis === activeAxis ? shake!.amplitudeMetres : 0;
      const frequency = amplitude ? shake!.frequencyHz : 0,
        duration = amplitude ? SHAKE_RAMP_SECONDS : this.quantumSeconds;
      // Stop at the next quantum, with continuous position/velocity/acceleration. Freeze at the braking endpoint.
      const base = amplitude ? old.position : old.position + (old.velocity * duration) / 2;
      const start = wave(amplitude, frequency, 0);
      return {
        epoch: time,
        duration,
        base,
        amplitude,
        frequency,
        correction: correction(
          old.position - base - start.position,
          old.velocity - start.velocity,
          old.acceleration - start.acceleration,
          duration,
        ),
      };
    });
    return success(undefined);
  }
  setRotation(omega: number, ticks: number): Result<void> {
    const checked = checkRotation(omega);
    if (!checked.ok) return checked;
    this.state.angle = this.at(ticks).angleRadians;
    this.state.rotationEpoch = tickSeconds(ticks, 0, 1, this.quantumSeconds);
    this.state.omega = omega;
    return success(undefined);
  }
  kinematics(ticks: number, substep = 0, substeps = 1): { offset: Vec3; velocity: Vec3; acceleration: Vec3 } {
    const values = this.state.segments.map((segment) =>
      evaluate(segment, tickSeconds(ticks, substep, substeps, this.quantumSeconds)),
    );
    return {
      offset: values.map((v) => v.position) as unknown as Vec3,
      velocity: values.map((v) => v.velocity) as unknown as Vec3,
      acceleration: values.map((v) => v.acceleration) as unknown as Vec3,
    };
  }
  active(ticks: number): boolean {
    const t = tickSeconds(ticks, 0, 1, this.quantumSeconds);
    return (
      this.omega !== 0 ||
      this.state.segments.some(
        (s) => s.amplitude !== 0 || (t + 1e-12 < s.epoch + s.duration && s.correction.some((v) => v !== 0)),
      )
    );
  }
  at(ticks: number): TankMotion {
    return {
      offsetMetres: this.kinematics(ticks).offset,
      angleRadians:
        this.state.angle +
        this.omega * (tickSeconds(ticks, 0, 1, this.quantumSeconds) - this.state.rotationEpoch),
    };
  }
}

/** SI rotating-frame acceleration reference, also valid for bodies; tankAcceleration is expressed in tank axes. */
export function referenceTankAcceleration(
  point: Vec3,
  center: Vec3,
  velocity: Vec3,
  omega: number,
  tankAcceleration: Vec3,
): Vec3 {
  return [
    omega ** 2 * (point[0] - center[0]) - 2 * omega * velocity[2] - tankAcceleration[0],
    -tankAcceleration[1],
    omega ** 2 * (point[2] - center[2]) + 2 * omega * velocity[0] - tankAcceleration[2],
  ];
}
export function rotateCoriolis(velocity: Vec3, omega: number, dt: number): Vec3 {
  const c = Math.cos(2 * omega * dt),
    s = Math.sin(2 * omega * dt);
  return [c * velocity[0] - s * velocity[2], velocity[1], s * velocity[0] + c * velocity[2]];
}
export function encodeTankMotion(
  clock: TankMotionClock,
  layout: ApicLayout,
  ticks: number,
  substep: number,
  substeps: number,
  deltaOmega = 0,
): Float32Array {
  const dt = clock.quantumSeconds / substeps,
    dx = layout.dxMetres;
  // Exact integral of -x'' over the substep, including the one-quantum stop. No force sampling alias at 20 Hz.
  const v0 = clock.kinematics(ticks, substep, substeps).velocity,
    v1 = clock.kinematics(ticks, substep + 1, substeps).velocity;
  const worldAcceleration = v0.map((v, i) => (v - v1[i]) / (dt * dx));
  // Shake axes are fixed presentation/world axes. Express their acceleration in the rotating tank frame.
  const angle = clock.at(ticks + (substep + 0.5) / substeps).angleRadians,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const acceleration = [
    c * worldAcceleration[0] - s * worldAcceleration[2],
    worldAcceleration[1],
    s * worldAcceleration[0] + c * worldAcceleration[2],
  ];
  const center = layout.lo.map((lo, a) => (lo + layout.hi[a]) / 2),
    omega = clock.omega;
  const width = 2; // two grid cells; a resolved surrogate of the much thinner viscous boundary layer
  return new Float32Array([
    ...acceleration,
    omega ** 2,
    ...center,
    deltaOmega,
    Math.cos(2 * omega * dt),
    Math.sin(2 * omega * dt),
    omega ? WALL_MOMENTUM_DIFFUSIVITY / (width * dx) ** 2 : 0,
    width,
    omega,
    0,
    0,
    0,
  ]);
}
