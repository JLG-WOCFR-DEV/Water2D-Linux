/**
 * Deterministic simulated-time tracker for one-shot fluid doses (« Verser X mL »).
 *
 * Replaces wall-clock `setTimeout`:
 * - blocks double-clicks synchronously (one active dose at a time),
 * - pauses cleanly when simulation time is paused,
 * - pours the exact requested volume under slow-motion or high speed.
 */
export interface ActiveDose {
  readonly emitterId: string;
  readonly startSimSeconds: number;
  readonly targetDurationSeconds: number;
  readonly seenActive: boolean;
}

export function createActiveDose(
  emitterId: string,
  startSimSeconds: number,
  doseMl: number,
  rateLitresPerSecond: number,
): ActiveDose {
  const safeRate = Math.max(0.005, rateLitresPerSecond);
  const targetDurationSeconds = Math.max(0.16, doseMl / 1000 / safeRate);
  return {
    emitterId,
    startSimSeconds: Number.isFinite(startSimSeconds) ? startSimSeconds : 0,
    targetDurationSeconds,
    seenActive: false,
  };
}

/** The rest of a dose under a new emitter: the tap was moved, or its flow or its liquid changed, while it poured. */
export function resumeDose(
  dose: ActiveDose,
  emitterId: string,
  simSeconds: number,
  oldRate: number,
  newRate: number,
): ActiveDose {
  const left = Math.max(0, dose.startSimSeconds + dose.targetDurationSeconds - simSeconds);
  return {
    emitterId,
    startSimSeconds: simSeconds,
    targetDurationSeconds: (left * oldRate) / Math.max(0.005, newRate),
    seenActive: false,
  };
}

export interface DoseStepResult {
  readonly next: ActiveDose | null;
  readonly stopEmitterId: string | null;
}

/** Evaluates whether an active dose should continue, stop, or be cleared. */
export function stepActiveDose(
  dose: ActiveDose | null,
  simSeconds: number,
  activeEmitterId: string | null,
  remainingParticles: number | null,
): DoseStepResult {
  if (!dose) return { next: null, stopEmitterId: null };
  // Reservoir ran dry.
  if (remainingParticles !== null && remainingParticles <= 0) {
    return { next: null, stopEmitterId: dose.emitterId };
  }
  const isEmitterActive = activeEmitterId === dose.emitterId;
  // Once we saw the emitter active, if it disappeared externally (e.g. manual stop), clear tracking.
  if (dose.seenActive && !isEmitterActive) {
    return { next: null, stopEmitterId: null };
  }
  // If another emitter replaced ours, clear tracking without touching the new one.
  if (activeEmitterId !== null && !isEmitterActive) {
    return { next: null, stopEmitterId: null };
  }
  const elapsedSim = simSeconds - dose.startSimSeconds;
  // Rewind moved time before start: clear cleanly.
  if (elapsedSim < -0.05) {
    return { next: null, stopEmitterId: dose.emitterId };
  }
  if (elapsedSim >= dose.targetDurationSeconds) {
    return { next: null, stopEmitterId: dose.emitterId };
  }
  const next = isEmitterActive && !dose.seenActive ? { ...dose, seenActive: true } : dose;
  return { next, stopEmitterId: null };
}
