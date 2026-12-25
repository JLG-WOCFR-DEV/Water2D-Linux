/**
 * Lot 6: how many pressure iterations serve, and what one costs once the solve has converged.
 *
 * `pressureIterations`: the CG state after every solve of a scene, read back in batches; the calculation is the product's.
 * `idleIterationCost`: the same scene with a tolerance every solve meets at its start, so that all its iterations do
 * nothing, encoded once to `most` times. The states are identical; the slope is the cost of an iteration that does
 * nothing, the most that stopping earlier could save.
 */
import { sceneById } from '../content/scenes';
import type { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import type { SceneDoc4 } from '../scene-v2/types';

export type MakeSim = (scene: SceneDoc4, tier: ApicTier) => Promise<ApicSim3d>;
const BATCH = 60;

export async function pressureIterations(
  device: GPUDevice,
  make: MakeSim,
  sceneId: string,
  tier: ApicTier,
  seconds: number,
) {
  const scene = sceneById(sceneId);
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const sim = await make(scene, tier),
    size = 32 * BATCH * (tier.substepsPerQuantum + 1),
    usage = GPUBufferUsage;
  const log = device.createBuffer({ size, usage: usage.COPY_DST | usage.COPY_SRC }),
    staging = device.createBuffer({ size, usage: usage.COPY_DST | usage.MAP_READ });
  const rows: { kind: 'pressure' | 'density'; seconds: number; iterations: number; residual: number }[] = [];
  try {
    sim.impulse([0.1, 0.1, 0], 0.1, [0.8, 0.5, 0]);
    const quanta = Math.round(seconds / sim.quantumSeconds);
    for (let done = 0; done < quanta; done += BATCH) {
      const kinds: ('pressure' | 'density')[] = [];
      sim.solveLog = { buffer: log, kinds };
      const encoder = device.createCommandEncoder();
      sim.encodeQuanta(encoder, BATCH);
      encoder.copyBufferToBuffer(log, 0, staging, 0, size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const values = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      kinds.forEach((kind, i) => {
        const s = values.subarray(8 * i, 8 * i + 8);
        rows.push({
          kind,
          seconds: (done + (i * BATCH) / kinds.length) * sim.quantumSeconds,
          iterations: s[6],
          residual: s[4] > 0 ? s[5] / s[4] : 0,
        });
      });
    }
    const summary = (kind: 'pressure' | 'density') => {
      const own = rows.filter((row) => row.kind === kind),
        most = kind === 'density' ? 2 : (tier.multigridCycles ?? 2),
        used = Array.from({ length: most + 1 }, (_, n) => own.filter((row) => row.iterations === n).length);
      const residuals = own.map((row) => row.residual).sort((a, b) => a - b);
      return {
        solves: own.length,
        most,
        /** Share of the solves that stopped after 0, 1, 2… iterations. */
        shares: used.map((count) => count / Math.max(1, own.length)),
        idlePerSolve: most - own.reduce((sum, row) => sum + row.iterations, 0) / Math.max(1, own.length),
        medianResidual: residuals[residuals.length >> 1] ?? null,
        worstResidual: residuals.at(-1) ?? null,
      };
    };
    return {
      scene: sceneId,
      particles: sim.count,
      dims: sim.layout.dims,
      substeps: tier.substepsPerQuantum,
      pressure: summary('pressure'),
      density: summary('density'),
    };
  } finally {
    sim.solveLog = null;
    sim.dispose();
    log.destroy();
    staging.destroy();
  }
}

export async function idleIterationCost(
  device: GPUDevice,
  make: MakeSim,
  sceneId: string,
  tier: ApicTier,
  rounds: number,
) {
  const scene = sceneById(sceneId);
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const most = tier.multigridCycles ?? 2,
    variants = [1, 2, most].map((cycles) => ({ cycles, ms: [] as number[] }));
  const sims: ApicSim3d[] = [];
  try {
    for (const { cycles } of variants)
      sims.push(await make(scene, { ...tier, multigridCycles: cycles, pcgTolerance: 1e9 }));
    for (let round = -1; round < rounds; round++)
      for (let k = 0; k < variants.length; k++) {
        const at = (k + Math.max(0, round)) % variants.length,
          sim = sims[at],
          start = performance.now();
        for (let q = 0; q < BATCH; q++) {
          const encoder = device.createCommandEncoder();
          sim.encodeQuanta(encoder, 1);
          device.queue.submit([encoder.finish()]);
        }
        await device.queue.onSubmittedWorkDone();
        if (round >= 0) variants[at].ms.push((performance.now() - start) / BATCH);
      }
    const median = (values: readonly number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
    const of = (cycles: number) => variants.find((row) => row.cycles === cycles)!.ms;
    // Round by round: another program on the card weighs on neighbours alike. The density solve stops at two.
    const solves = tier.substepsPerQuantum;
    const beyondTwo = of(most).map((ms, i) => (ms - of(2)[i]) / ((most - 2) * solves)),
      second = of(2).map((ms, i) => (ms - of(1)[i]) / (solves + (tier.densityCorrection ? 1 : 0)));
    return {
      scene: sceneId,
      msPerQuantum: variants.map(({ cycles, ms }) => ({
        cycles,
        median: median(ms),
        least: Math.min(...ms),
      })),
      idleIterationMs: { beyondTwo: median(beyondTwo), second: median(second) },
    };
  } finally {
    for (const sim of sims) sim.dispose();
  }
}
