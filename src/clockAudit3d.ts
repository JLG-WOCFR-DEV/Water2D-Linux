import { FixedStepClock, PHYSICS_TICK_SECONDS } from './fixedStepClock';
import { HeightfieldSurface3D } from './heightfieldSurface3d';
import type { Sim3D } from './sim3d';

function probes(values: Float32Array, n: number) {
  return Array.from({ length: 32 * 32 }, (_, i) => {
    const x = Math.round(i % 32 / 31 * (n - 1)), y = Math.round(Math.floor(i / 32) / 31 * (n - 1));
    return values[(y * n + x) * 2];
  });
}
function energy(values: Float32Array, n: number) {
  const c2 = (42 / (440 / (n - 1))) ** 2;
  let sum = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 2, h = values[i];
    sum += values[i + 1] ** 2;
    if (x + 1 < n) sum += c2 * (values[i + 2] - h) ** 2;
    if (y + 1 < n) sum += c2 * (values[i + n * 2] - h) ** 2;
  }
  return sum / (n * n);
}

/** Controlled production-bundle diagnostics, exposed only after self-test. */
export function createClockAudit3D(host: {
  sim: Sim3D; surface: () => HeightfieldSurface3D | null;
  assertIdle(): void; frame(ticks: number): Promise<void>;
}) {
  const clock = new FixedStepClock(); clock.take(0, true, true);
  let busy = false;
  const exclusive = async <T>(run: () => Promise<T>) => {
    host.assertIdle();
    if (busy) throw new Error('audit horloge déjà actif');
    busy = true;
    try { return await run(); } finally { busy = false; }
  };
  return {
    prepare(kind: 'rest' | 'impact' | 'duck') { return exclusive(async () => {
      if (!['rest', 'impact', 'duck'].includes(kind) || clock.snapshot().scheduledSeconds !== 0) throw new Error('préparation audit invalide');
      if (kind === 'impact') host.surface()?.disturbWorld({ x: -80, z: -35, radius: 26, strength: 28, source: 'scripted' });
      if (kind === 'duck') {
        host.sim.dropBody(1);
        host.sim._writeBodies();
        const encoder = host.sim.device.createCommandEncoder();
        encoder.copyBufferToBuffer(host.sim.bStateBuf, 0, host.sim.bOutBuf, 0, host.sim.bodies.length * 64);
        host.sim.device.queue.submit([encoder.finish()]);
        await host.sim.device.queue.onSubmittedWorkDone();
      }
    }); },
    advance(times: number[]) { return exclusive(async () => {
      if (!Array.isArray(times) || times.length > 1200) throw new Error('cadence audit invalide');
      for (const time of times) {
        const ticks = clock.take(time, true, true);
        if (ticks) await host.frame(ticks);
      }
      return clock.snapshot();
    }); },
    snapshot() { return exclusive(async () => {
      const physical = await host.sim.getPhysicalDiagnostics();
      const surface = host.surface();
      const guide = surface ? await surface.getDiagnostics() : null;
      const wave = surface ? probes(await surface.readState(), surface.resolution) : [];
      const bodyCount = host.sim.bodies.length, bodyPack: number[][] = [];
      if (bodyCount) {
        const buffer = host.sim.device.createBuffer({ size: bodyCount * 64, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        try {
          const encoder = host.sim.device.createCommandEncoder();
          encoder.copyBufferToBuffer(host.sim.bOutBuf, 0, buffer, 0, bodyCount * 64);
          host.sim.device.queue.submit([encoder.finish()]);
          await buffer.mapAsync(GPUMapMode.READ);
          const data = new Float32Array(buffer.getMappedRange());
          for (let i = 0; i < bodyCount; i++) bodyPack.push(Array.from(data.slice(i * 16, (i + 1) * 16)));
          buffer.unmap();
        } finally { buffer.destroy(); }
      }
      return { physical, guide, wave, bodyPack, clock: clock.snapshot(), health: window.__gpuHealth?.() };
    }); },
    guideReference() { return exclusive(async () => {
      const results = [];
      for (const kind of ['mode', 'impact']) {
        const coarse = await HeightfieldSurface3D.create(host.sim.device);
        let fine: HeightfieldSurface3D | undefined;
        try {
          fine = await HeightfieldSurface3D.create(host.sim.device);
          host.assertIdle();
          const n = coarse.resolution, state = new Float32Array(n * n * 2);
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            const i = (y * n + x) * 2, u = x / (n - 1), v = y / (n - 1);
            if (kind === 'mode') state[i] = Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
            else state[i + 1] = -12 * Math.exp(-((u - 0.5) ** 2 + (v - 0.5) ** 2) / 0.04 ** 2);
          }
          host.sim.device.queue.writeBuffer(coarse.stateBuffer, 0, state);
          host.sim.device.queue.writeBuffer(fine.stateBuffer, 0, state);
          const initialEnergy = energy(state, n), checkpoints = [];
          for (let step = 1; step <= 1200; step++) {
            host.assertIdle();
            fine.step(1 / 120);
            if (step % 2 === 0) coarse.step(PHYSICS_TICK_SECONDS);
            if (step % 8 === 0) await host.sim.device.queue.onSubmittedWorkDone();
            if (step % 120 === 0) {
              const a = await coarse.readState(), b = await fine.readState();
              checkpoints.push({ time: step / 120, coarse: probes(a, n), fine: probes(b, n),
                coarseEnergy: energy(a, n), fineEnergy: energy(b, n), finite: [...a, ...b].every(Number.isFinite) });
            }
          }
          results.push({ kind, initialEnergy, coarseSeconds: coarse.elapsedSeconds, fineSeconds: fine.elapsedSeconds, checkpoints });
        } finally { coarse.destroy(); fine?.destroy(); }
      }
      return results;
    }); },
  };
}
