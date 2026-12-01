import { refusal, success, type Result } from './common';
import type { TimePlan } from './simulation';

const packedStep = new DataView(new ArrayBuffer(4));
function floorPositiveF32(value: number): number {
  const rounded = Math.fround(value);
  if (!Number.isFinite(rounded) || rounded <= 0) return 0;
  if (rounded <= value) return rounded;
  packedStep.setFloat32(0, rounded, true);
  packedStep.setUint32(0, packedStep.getUint32(0, true) - 1, true);
  return packedStep.getFloat32(0, true);
}

/** Reference admission rule; stabilityDt comes from physics, never frame rate. */
export function planTime(
  requestedSeconds: number,
  stabilityDtSeconds: number,
  maxSubsteps: number,
): Result<TimePlan> {
  if (
    !Number.isFinite(requestedSeconds) ||
    requestedSeconds < 0 ||
    !Number.isFinite(stabilityDtSeconds) ||
    stabilityDtSeconds <= 0 ||
    !Number.isSafeInteger(maxSubsteps) ||
    maxSubsteps < 1
  )
    return refusal('invalid-input', 'Invalid requested time, stability step or substep budget');
  if (requestedSeconds === 0)
    return success(
      Object.freeze({
        requestedSeconds: 0,
        encodedSeconds: 0,
        returnedSeconds: 0,
        substepSeconds: 0,
        substeps: 0,
      }),
    );
  const quantum = floorPositiveF32(stabilityDtSeconds);
  if (quantum <= 0) return refusal('invalid-input', 'Unrepresentable physics timestep');
  let substeps = Math.min(Math.floor(requestedSeconds / quantum), maxSubsteps);
  if (substeps * quantum > requestedSeconds) substeps--; // correct quotient rounding without shortening a physics step
  const substepSeconds = substeps === 0 ? 0 : quantum;
  const encodedSeconds = substepSeconds * substeps;
  if (!Number.isFinite(encodedSeconds) || encodedSeconds > requestedSeconds || substeps < 0)
    return refusal('invalid-input', 'Unrepresentable time plan');
  return success(
    Object.freeze({
      requestedSeconds,
      encodedSeconds,
      returnedSeconds: requestedSeconds - encodedSeconds,
      substepSeconds,
      substeps,
    }),
  );
}
/** Consumer check for backend plans; allows only rounding error, not silently dropped time. */
export function validateTimePlan(plan: TimePlan): Result<void> {
  const fields = [plan.requestedSeconds, plan.encodedSeconds, plan.returnedSeconds, plan.substepSeconds];
  if (
    !fields.every((value) => Number.isFinite(value) && value >= 0) ||
    !Number.isSafeInteger(plan.substeps) ||
    plan.substeps < 0
  )
    return refusal('invalid-input', 'Invalid time report');
  const tolerance =
    Number.EPSILON * Math.max(plan.requestedSeconds, plan.encodedSeconds, Number.MIN_VALUE) * 8;
  if (
    plan.encodedSeconds > plan.requestedSeconds ||
    Math.abs(plan.requestedSeconds - plan.encodedSeconds - plan.returnedSeconds) > tolerance ||
    Math.abs(plan.encodedSeconds - plan.substepSeconds * plan.substeps) > tolerance ||
    Math.fround(plan.substepSeconds) !== plan.substepSeconds ||
    (plan.substeps === 0 ? plan.encodedSeconds !== 0 || plan.substepSeconds !== 0 : plan.substepSeconds <= 0)
  )
    return refusal('invalid-input', 'Time balance mismatch');
  return success(undefined);
}
