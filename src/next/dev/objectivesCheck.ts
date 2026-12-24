import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { productBaseScene } from '../liquid/productTank';
import { densityTowerScene, eurekaScene } from '../content/scenes/matterScenes';
import { measureObjectiveFixture, type ObjectiveSpec } from '../liquid/objectives/model';
import { measureObjectiveParticles } from '../liquid/objectives/reduction';
import type { SceneDoc4 } from '../scene-v2/types';
import type { Aabb } from '../contracts/common';
import { advance, fingerprints, take, ticksFor } from './timeCheck';

async function compare(sim: ApicSim3d, objective: ObjectiveSpec, open = false) {
  const state = await sim.snapshot(),
    bodies = (await sim.readBodies()).map((b) => ({ id: `body-${b.slot}`, positionMetres: b.centerMetres }));
  const gpu = take(await sim.readObjective(objective));
  const cpu = measureObjectiveParticles(
    objective,
    new Float32Array(state.particles),
    new Uint32Array(state.materials.codes),
    sim.layout.originMetres,
    sim.layout.dxMetres,
    new Uint32Array(state.materials.overflow),
    open,
    bodies,
    { tick: state.ticks, simSeconds: state.ticks * sim.quantumSeconds },
  );
  const error =
    gpu.value === null || cpu.value === null
      ? Number(gpu.value !== cpu.value)
      : Math.abs(gpu.value - cpu.value);
  const tolerance = gpu.kind === 'max-height' ? 1e-6 : 1e-12;
  return { objective, gpu, cpu, absoluteError: error, passed: error <= tolerance && gpu.tick === cpu.tick };
}
export async function objectivesCheck(device: GPUDevice, tier: ApicTier) {
  const rest = [];
  const uniform = ['eau-salee', 'miel', 'huile-tournesol'].map((materialId) => {
    const base = densityTowerScene;
    return {
      ...base,
      id: `uniform-${materialId}`,
      initialFluidRegions: [
        {
          ...base.initialFluidRegions![0],
          fluidMaterialId: materialId,
          bounds: { min: [-0.3, 0, -0.2] as const, max: [0.3, 0.18, 0.2] as const },
        },
      ],
    };
  });
  for (const scene of [productBaseScene(), ...uniform, densityTowerScene]) {
    const sim = take(await ApicSim3d.create(device, scene, tier));
    try {
      const tank = scene.tank.bounds;
      const fixture = {
        fluidRegions: scene.initialFluidRegions!.map((r) => ({
          materialId: r.fluidMaterialId === 'water' ? 'eau' : r.fluidMaterialId,
          boundsMetres: r.bounds,
        })),
      };
      const regions: Aabb[] = [
        tank,
        { min: tank.min, max: [(tank.min[0] + tank.max[0]) / 2, tank.max[1], tank.max[2]] },
      ];
      for (const tick of [0, ticksFor(sim, 2)]) {
        if (tick) await advance(device, sim, tick);
        for (const regionMetres of regions)
          for (const materialId of [null, ...new Set(fixture.fluidRegions.map((r) => r.materialId))]) {
            for (const kind of ['volume-in-region', 'max-height'] as const) {
              const objective = { kind, parameters: { materialId, regionMetres } },
                sample = await compare(sim, objective);
              const authored = measureObjectiveFixture(objective, fixture, [], {
                tick,
                simSeconds: tick * sim.quantumSeconds,
              });
              const authoredError =
                sample.gpu.value === null || authored.value === null
                  ? Number(sample.gpu.value !== authored.value)
                  : Math.abs(sample.gpu.value - authored.value);
              const limit =
                kind === 'max-height' ? sim.layout.dxMetres : Math.abs(authored.value ?? 0) * 0.01;
              // Mixed thin layers inherit seed rounding; the actual mass is the particle oracle's mass.
              // Keep that independent geometry discrepancy visible instead of renormalising the liquid.
              const authoredWithinTolerance = authoredError <= limit;
              rest.push({
                scene: scene.id,
                tick,
                ...sample,
                authored,
                authoredError,
                authoredWithinTolerance,
                dxMetres: sim.layout.dxMetres,
              });
            }
          }
      }
    } finally {
      sim.dispose();
    }
  }
  const scene: SceneDoc4 = productBaseScene(),
    sim = take(await ApicSim3d.create(device, scene, tier));
  let replay;
  try {
    take(sim.enableRewind());
    await advance(device, sim, ticksFor(sim, 2));
    const q: ObjectiveSpec = {
      kind: 'volume-in-region',
      parameters: { materialId: null, regionMetres: sim.layout.tank },
    };
    const initial = take(await sim.readObjective(q));
    take(sim.impulse([0, 0.15, 0], 0.1, [0.5, 0.1, 0]));
    const slot = take(
      sim.addBody({
        centerMetres: [0, 0.25, 0],
        radiusMetres: 0.03,
        densityKgPerM3: 600,
        colourLinear: [0.4, 0.3, 0.2],
      }),
    );
    await advance(device, sim, ticksFor(sim, 2));
    const body: ObjectiveSpec = {
      kind: 'body-in-region',
      parameters: { bodyId: `body-${slot}`, regionMetres: sim.layout.tank },
    };
    const before = await fingerprints(await sim.snapshot()),
      readings = [];
    for (const objective of [
      q,
      body,
      { ...body, parameters: { ...body.parameters, bodyId: 'missing' } },
      {
        kind: 'max-height',
        parameters: { materialId: null, regionMetres: { min: [1, 1, 1], max: [2, 2, 2] } },
      },
      {
        kind: 'max-spill',
        parameters: { materialId: null, tankBoundsMetres: { min: [0, 0, 0], max: [1, 1, 1] } },
      },
    ] as ObjectiveSpec[])
      readings.push(await compare(sim, objective));
    const noPhysicsWrites =
      JSON.stringify(before) === JSON.stringify(await fingerprints(await sim.snapshot()));
    take(await sim.updateBody(slot, { remove: true }));
    const removed = await compare(sim, body);
    // Rewind command replays the removal at the head; no read can retain a future clock.
    const flight = sim.readObjective(q);
    take(sim.rewind(2));
    const invalidated = await flight;
    const restored = take(await sim.readObjective(q));
    await advance(device, sim, ticksFor(sim, 2), 7);
    const after = await fingerprints(await sim.snapshot());
    replay = {
      initial,
      restored,
      invalidated,
      readings,
      removed,
      before,
      after,
      noPhysicsWrites,
      passed:
        noPhysicsWrites &&
        restored.tick === initial.tick &&
        restored.value === initial.value &&
        !invalidated.ok &&
        invalidated.code === 'busy' &&
        readings.every((r) => r.passed) &&
        removed.passed &&
        removed.gpu.value === 0,
    };
  } finally {
    sim.dispose();
  }
  const eureka = take(await ApicSim3d.create(device, eurekaScene, tier)),
    spill = [];
  try {
    await advance(device, eureka, ticksFor(eureka, 5));
    const q: ObjectiveSpec = {
      kind: 'max-spill',
      parameters: { materialId: null, tankBoundsMetres: eureka.layout.tank },
    };
    const y = eureka.layout.tank.max[1] + 0.035,
      slot = take(
        eureka.addBody({
          centerMetres: [0, y, 0],
          radiusMetres: 0.03,
          densityKgPerM3: 2700,
          colourLinear: [0.4, 0.4, 0.4],
        }),
      );
    take(await eureka.updateBody(slot, { grabMetres: [0, y, 0] }));
    const plungeTicks = ticksFor(eureka, 10);
    for (let tick = 1; tick <= plungeTicks; tick++) {
      take(eureka.moveGrab(slot, [0, y + ((eureka.layout.tank.max[1] / 2 - y) * tick) / plungeTicks, 0]));
      await advance(device, eureka, 1);
    }
    for (let second = 0; second <= 20; second += 5) {
      if (second) await advance(device, eureka, ticksFor(eureka, 5));
      const sample = await compare(eureka, q, true),
        overflow = Object.values(await eureka.readOverflow()).reduce((a, b) => a + b, 0);
      spill.push({
        second,
        ...sample,
        overflowedLitres: overflow,
        differenceLitres: (sample.gpu.value ?? 0) - overflow,
        passed:
          sample.passed && Math.abs((sample.gpu.value ?? 0) - overflow) <= 0.01 * Math.max(overflow, 1e-6),
      });
    }
    const wrongBounds = eureka.checkObjective({
      ...q,
      parameters: { ...q.parameters, tankBoundsMetres: { min: [0, 0, 0], max: [1, 1, 1] } },
    });
    const analyticUniformReferencesPassed = rest
      .filter((r) => r.scene !== densityTowerScene.id)
      .every((r) => r.authoredWithinTolerance);
    const heightReferencesPassed = rest
      .filter((r) => r.objective.kind === 'max-height')
      .every((r) => r.authoredWithinTolerance);
    return {
      passed:
        rest.every((r) => r.passed) &&
        analyticUniformReferencesPassed &&
        heightReferencesPassed &&
        replay.passed &&
        spill.every((r) => r.passed) &&
        !wrongBounds.ok,
      rest,
      analyticUniformReferencesPassed,
      heightReferencesPassed,
      replay,
      spill,
      wrongBounds,
      protocol:
        'GPU/snapshot CPU oracle; uniform analytic boxes ±1% L / ±dx m; mixed-layer geometry rounding reported separately; no cost claim',
    };
  } finally {
    eureka.dispose();
  }
}
