import type { LiquidStatus } from '../liquid/api';

/** How often the workshop shows a status where only time has passed (the clock, the reserve's gauge). */
export const STATUS_INTERVAL_MS = 100;

/** Everything a status says beyond the passing of time; the rest changes on every frame of a running simulation. */
function eventsOf(status: LiquidStatus): unknown[] {
  return [
    status.phase,
    status.errorCode,
    status.bodies,
    status.particles,
    status.overflowedLitres,
    status.probe,
    status.pace?.tier,
    status.pace?.suggestedTier, // the ratio beside it moves on every frame
    status.capabilities,
    status.overflowOpen,
    status.pour?.activeEmitterId,
    status.pour?.tapEmitterId,
    (status.pour?.remainingParticles ?? 1) <= 0,
    status.waveMaker?.mode,
    status.repeat?.available,
    status.repeat?.on,
    status.preparing,
    status.valves?.map((valve) => valve.target).join(),
    // Rebuilt by every publication: compared by content. A nozzle being dragged keeps following the finger.
    JSON.stringify([status.jet, status.jets, status.gestures]),
  ];
}

export interface StatusGate {
  push(status: LiquidStatus): void;
  dispose(): void;
}

/**
 * The runtime publishes on every frame; rendering the whole workshop each time cost it a good part of the frame's
 * JavaScript. Whatever happens (an object, a tap, a fault, an undo) passes at once, the passing of time ten times a
 * second. The last status always arrives, so that a pause never shows an earlier one.
 */
export function createStatusGate(
  show: (status: LiquidStatus) => void,
  now: () => number = () => performance.now(),
): StatusGate {
  let events: unknown[] | null = null,
    shownAt = -Infinity,
    waiting: LiquidStatus | null = null,
    timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (status: LiquidStatus) => {
    if (timer !== null) clearTimeout(timer);
    timer = waiting = null;
    shownAt = now();
    show(status);
  };
  return {
    push(status) {
      const next = eventsOf(status),
        happened = !events || next.some((value, i) => value !== events![i]);
      events = next;
      const left = STATUS_INTERVAL_MS - (now() - shownAt);
      if (happened || left <= 0) return flush(status);
      waiting = status;
      timer ??= setTimeout(() => {
        timer = null;
        if (waiting) flush(waiting);
      }, left);
    },
    dispose() {
      if (timer !== null) clearTimeout(timer);
      timer = waiting = null;
    },
  };
}
