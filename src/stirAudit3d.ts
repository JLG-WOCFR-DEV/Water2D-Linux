import { FixedStepClock } from './fixedStepClock';
import type { Sim3D } from './sim3d';
import {
  StirCommand3D, linearStirEvents3D, type TimedStirEvent3D,
} from './stirCommand3d';

export function createStirAudit3D(host: {
  sim: Sim3D;
  stir: StirCommand3D;
  assertIdle(): void;
  frame(ticks: number): Promise<void>;
}) {
  const clock = new FixedStepClock();
  clock.take(0, true, true);
  let busy = false;
  const exclusive = async <T>(run: () => Promise<T>) => {
    host.assertIdle();
    if (busy) throw new Error('audit agitation déjà actif');
    busy = true;
    try { return await run(); } finally { busy = false; }
  };
  return {
    play(events: TimedStirEvent3D[], right: readonly number[], up: readonly number[]) {
      return exclusive(async () => {
        if (!Array.isArray(events) || events.length > 4000) throw new Error('geste audit invalide');
        host.stir.abort();
        host.stir.resetIntegrals();
        host.stir.setPose({ ro: [0, 240, 380], rd: [0, -0.35, -1], force: 0 });
        const ordered = [...events].sort((a, b) => a.timeMs - b.timeMs);
        const until = (ordered[ordered.length - 1]?.timeMs ?? 0) + 1000 / 30;
        let index = 0;
        for (let timeMs = 1000 / 60; timeMs <= until + 1e-6; timeMs += 1000 / 60) {
          while (index < ordered.length && ordered[index].timeMs <= timeMs + 1e-6) {
            const event = ordered[index++];
            if (event.type === 'begin') host.stir.begin();
            else if (event.type === 'abort') host.stir.abort();
            else if (event.type === 'release') host.stir.release();
            else host.stir.addPixelDelta(event.dx, event.dy, right, up);
          }
          const ticks = clock.take(timeMs, true, true);
          if (ticks) await host.frame(ticks);
        }
        return {
          impulse: host.stir.integratedImpulse.slice() as [number, number, number],
          pixels: host.stir.integratedPixels,
          clock: clock.snapshot(),
        };
      });
    },
    snapshot() {
      return exclusive(async () => {
        const physical = await host.sim.getPhysicalDiagnostics();
        return { physical, impulse: host.stir.integratedImpulse.slice(), pixels: host.stir.integratedPixels, health: window.__gpuHealth?.() };
      });
    },
    linear(durationS: number, pixels: number, eventHz: number) {
      return linearStirEvents3D(durationS, pixels, eventHz);
    },
  };
}
