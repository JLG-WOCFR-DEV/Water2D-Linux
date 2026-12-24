import { ApicSim3d, SHAPE_MASS_OFFSET } from '../liquid/apic/ApicSim3d';
import { ticksFor } from './timeCheck';
import type { ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import { loadBakedBodies } from '../render/core/bodies/visuals';
import { shapeOracle, type ShapePose } from './shapeMetrics';

/** Fixed-time GPU regression: dense baked-SDF readback, with a second complete replay for determinism. */
export async function shapeStack(device: GPUDevice, tier: ApicTier) {
  const baked = await loadBakedBodies();
  if (!baked) throw new Error('Baked shapes unavailable');
  const oracle = shapeOracle(baked);
  const advance = async (sim: ApicSim3d, ticks: number) => {
    for (let q = 0; q < ticks; q += 10) {
      const encoder = device.createCommandEncoder();
      sim.encodeQuanta(encoder, Math.min(10, ticks - q));
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone();
    }
  };
  const run = async (ball: boolean) => {
    const created = await ApicSim3d.create(device, productBaseScene(), tier, baked);
    if (!created.ok) throw new Error(created.detail);
    const sim = created.value,
      samples = [];
    try {
      const lower = sim.addBody({
        centerMetres: [0, 0.06, 0],
        radiusMetres: 0.03,
        densityKgPerM3: 2700,
        colourLinear: [0.4, 0.3, 0.2],
        visual: 2,
      });
      if (!lower.ok) throw new Error(lower.detail);
      await advance(sim, ticksFor(sim, 2));
      const [base] = await sim.readBodies(),
        [basePose] = await sim.readPoses();
      const baseTop = Math.max(
        ...oracle
          .surface({ ...base, ...basePose, massOffset: SHAPE_MASS_OFFSET[basePose.shape] })
          .map((p) => p[1]),
      );
      const upper = sim.addBody({
        centerMetres: ball
          ? [base.centerMetres[0] + 0.014, baseTop + 0.0152, base.centerMetres[2]]
          : [0.001, 0.14, 0],
        radiusMetres: ball ? 0.015 : 0.03,
        densityKgPerM3: 2700,
        colourLinear: [0.7, 0.4, 0.2],
        visual: ball ? 0 : 2,
        velocityMPerSecond: ball ? [0.04, 0, 0] : [0, 0, 0],
      });
      if (!upper.ok) throw new Error(upper.detail);
      for (let sample = 1; sample <= 80; sample++) {
        await advance(sim, ticksFor(sim, 0.1));
        const bodies = await sim.readBodies(),
          poses = await sim.readPoses();
        const shapePoses: ShapePose[] = bodies.map((b, i) => ({
          ...b,
          ...poses[i],
          massOffset: SHAPE_MASS_OFFSET[poses[i].shape],
        }));
        samples.push({
          seconds: sample / 10,
          ...oracle.pair(shapePoses[0], shapePoses[1]),
          centersMetres: bodies.map((b) => b.centerMetres),
          speedsMPerSecond: bodies.map((b) => Math.hypot(...b.velocityMPerSecond)),
          angularRadPerSecond: poses.map((p) => Math.hypot(...p.angularRadPerSecond)),
          floorPenetrationMetres: Math.max(
            0,
            ...shapePoses.flatMap((p) => oracle.surface(p).map((x) => -x[1])),
          ),
        });
      }
      const state = await sim.snapshot(),
        buffers = [state.particles, state.pressure, state.bodies];
      const bytes = new Uint8Array(buffers.reduce((sum, b) => sum + b.byteLength, 0));
      let offset = 0,
        nonFiniteValues = 0;
      for (const buffer of buffers) {
        bytes.set(new Uint8Array(buffer), offset);
        offset += buffer.byteLength;
        for (const value of new Float32Array(buffer)) if (!Number.isFinite(value)) nonFiniteValues++;
      }
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('');
      const final = samples.at(-1)!,
        late = samples.filter((s) => s.seconds >= 7);
      const maxPenetrationMetres = Math.max(...samples.map((s) => s.penetrationMetres));
      const supported = late.every(
        (s) =>
          s.signedGapMetres <= 0.002 &&
          s.centersMetres[1][1] > s.centersMetres[0][1] + 0.025 &&
          Math.hypot(
            s.centersMetres[1][0] - s.centersMetres[0][0],
            s.centersMetres[1][2] - s.centersMetres[0][2],
          ) < 0.02,
      );
      const rolledOff =
        samples.some(
          (s) =>
            s.signedGapMetres < 0.002 &&
            s.centersMetres[1][1] > s.centersMetres[0][1] + 0.02 &&
            s.angularRadPerSecond[1] > 0.1,
        ) &&
        final.centersMetres[1][1] < 0.025 &&
        Math.hypot(
          final.centersMetres[1][0] - final.centersMetres[0][0],
          final.centersMetres[1][2] - final.centersMetres[0][2],
        ) > 0.045;
      return {
        kind: ball ? 'ball-on-cube' : 'two-cubes',
        final,
        maxPenetrationMetres,
        supported,
        rolledOff,
        nonFiniteValues,
        digest,
        samples,
        passed: maxPenetrationMetres <= 0.002 && nonFiniteValues === 0 && (ball ? rolledOff : supported),
      };
    } finally {
      sim.dispose();
    }
  };
  const results = [];
  for (const ball of [false, true]) {
    const first = await run(ball),
      replay = await run(ball),
      deterministic = first.digest === replay.digest;
    results.push({
      ...first,
      replayDigest: replay.digest,
      deterministic,
      passed: first.passed && replay.passed && deterministic,
    });
  }
  return {
    protocol: {
      seconds: 8,
      settleLowerSeconds: 2,
      densityKgPerM3: 2700,
      maxPenetrationMetres: 0.002,
      geometry:
        'dense baked-SDF edge zeros, independent of the 256 solver samples; sphere sampled on 2048 directions',
      ballStart: '14 mm off-centre, 0.2 mm above the support, initial horizontal velocity 0.04 m/s',
    },
    results,
    passed: results.every((r) => r.passed),
  };
}
