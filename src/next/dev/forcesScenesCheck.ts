import { resonanceScene, crossedFountainsScene, satelliteScene } from '../content/scenes/forcesScenes';
import { ApicSim3d } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { emittedParticles, particleLitres } from '../liquid/apic/materials';
import { referenceGravityFieldAcceleration } from '../scene-v2/gravity';
import type { SceneDoc4 } from '../scene-v2/types';
import type { Vec3 } from '../contracts/common';
import { advance, take } from './timeCheck';
import { harmonicHeight, midFlumeHeight } from './forcesCheck';
import { accumulatedRevolutions } from './forceSceneMetrics';
import { planetSurface } from './planetMetrics';

function nonFinite(state: Awaited<ReturnType<ApicSim3d['snapshot']>>) {
  let count = 0;
  for (const buffer of [state.particles, state.bodies, state.pressure])
    for (const v of new Float32Array(buffer)) if (!Number.isFinite(v)) count++;
  return count;
}

/** Last two simulated seconds, same right-wall probe and half range for both frequencies. No fitted resonance. */
export async function resonanceCheck(device: GPUDevice, tier: ApicTier) {
  const params = new URLSearchParams(location.search),
    frequency = resonanceScene.waveMaker!.frequencyHz;
  const offFrequency = Number(params.get('offFrequency') ?? 0.2),
    results = [];
  for (const frequencyHz of [frequency, offFrequency]) {
    const scene: SceneDoc4 = { ...resonanceScene, waveMaker: { ...resonanceScene.waveMaker!, frequencyHz } };
    const sim = take(await ApicSim3d.create(device, scene, tier)),
      samples = [];
    try {
      const initialCount = sim.count;
      for (let frame = 1; frame <= 600; frame++) {
        const tick = Math.round(frame / 60 / sim.quantumSeconds);
        await advance(device, sim, tick - sim.completedTicks);
        const phi = await sim.readCellPhi(),
          x = scene.tank.bounds.max[0] - 2 * sim.layout.dxMetres;
        samples.push({ seconds: tick * sim.quantumSeconds, heightMetres: midFlumeHeight(phi, sim, x) });
      }
      const window = samples.filter((p) => p.seconds >= 8),
        heights = window.map((p) => p.heightMetres);
      results.push({
        frequencyHz,
        amplitudeMetres: (Math.max(...heights) - Math.min(...heights)) / 2,
        fundamental: harmonicHeight(window, frequencyHz),
        windowSeconds: [8, 10],
        samples,
        dxMetres: sim.layout.dxMetres,
        massConserved: initialCount === sim.count,
        nonFinite: nonFinite(await sim.snapshot()),
      });
    } finally {
      sim.dispose();
    }
  }
  const ratio = results[0].amplitudeMetres / results[1].amplitudeMetres;
  return {
    passed: ratio > 3 && results.every((r) => r.massConserved && !r.nonFinite),
    ratio,
    referenceMinimumRatio: 3,
    referenceFrequencyHz: frequency,
    protocol:
      'First slosh mode, identical 2 mm half-stroke, right wall at 2 dx; half crest-to-trough in [8,10] s',
    results,
  };
}

export async function crossedFountainsCheck(device: GPUDevice, tier: ApicTier) {
  const scene = crossedFountainsScene,
    sim = take(await ApicSim3d.create(device, scene, tier));
  try {
    // B6: the scene recirculates (four floor drains feed the nozzles): no particle is new, so each jet is recognised in
    // flight, half-way along its parabola, and the mass by what the pump was asked for and moved.
    const initialCount = sim.count,
      descriptors = sim.jets(),
      samples = [],
      centre: Vec3 = [0, 0.08, 0],
      dx = sim.layout.dxMetres,
      o = sim.layout.originMetres;
    const fifth = sim.pour({
      materialId: 'eau',
      positionMetres: [0, 0.14, 0],
      velocityMPerSecond: [0, -1, 0],
      rateLitresPerSecond: 0.05,
    });
    const flight = 0.11 / 1.2,
      half = flight / 2,
      g = scene.gravityMPerSecond2;
    const midway = descriptors.map((jet) =>
      jet.positionMetres.map((v, a) => v + jet.velocityMPerSecond[a] * half + 0.5 * g[a] * half * half),
    );
    const reached = [false, false, false, false],
      counts = [0, 0, 0, 0];
    let peakNearCentre = 0;
    for (let frame = 1; frame <= 120; frame++) {
      const tick = Math.round(frame / 60 / sim.quantumSeconds);
      await advance(device, sim, tick - sim.completedTicks);
      const p = new Float32Array((await sim.snapshot()).particles);
      let near = 0;
      for (let i = 0; i < initialCount; i++) {
        const point = [0, 1, 2].map((a) => o[a] + p[i * 20 + a] * dx);
        if (Math.hypot(...point.map((v, a) => v - centre[a])) < 0.02) near++;
        midway.forEach((m, jet) => {
          if (Math.hypot(...point.map((v, a) => v - m[a])) < 0.012) {
            reached[jet] = true;
            counts[jet]++;
          }
        });
      }
      peakNearCentre = Math.max(peakNearCentre, near);
      if (frame % 15 === 0)
        samples.push({ seconds: tick * sim.quantumSeconds, nearCentre: near, population: sim.count });
    }
    const seconds = 2,
      pump = (await sim.readPump())!,
      volumeLitres = pump.pumped * particleLitres(dx);
    const expectedMassKg = scene.emitters.reduce((s, e) => s + e.massKgPerSecond, 0) * seconds;
    const massKg = (volumeLitres / 1000) * scene.fluidMaterials[0].densityKgPerM3,
      relativeError = massKg / expectedMassKg - 1,
      state = await sim.snapshot();
    const expectedParticles = 4 * emittedParticles(0.05, sim.completedTicks, dx, sim.quantumSeconds);
    return {
      passed:
        descriptors.length === 4 &&
        !fifth.ok &&
        Math.abs(relativeError) <= 0.01 &&
        pump.pumped === pump.asked &&
        pump.asked === expectedParticles &&
        sim.count === initialCount &&
        sim.recirculating &&
        reached.every(Boolean) &&
        peakNearCentre > 0 &&
        !nonFinite(state),
      seconds,
      massKg,
      expectedMassKg,
      relativeError,
      initialCount,
      populationConstant: sim.count === initialCount,
      pumpedParticles: pump.pumped,
      askedParticles: pump.asked,
      expectedParticles,
      peakNearCentre,
      centreMetres: centre,
      radiusMetres: 0.02,
      midwayMetres: midway,
      reachedMidwayByEmitter: reached,
      midwayObservationsByEmitter: counts,
      descriptors,
      fifthRefused: !fifth.ok,
      dxMetres: dx,
      nonFinite: nonFinite(state),
      samples,
    };
  } finally {
    sim.dispose();
  }
}

export async function satelliteCheck(device: GPUDevice, tier: ApicTier) {
  const scene = satelliteScene,
    sim = take(await ApicSim3d.create(device, scene, tier)),
    samples = [];
  try {
    const centre = scene.gravityFields[0].centerMetres,
      initialBody = (await sim.readBodies())[0];
    const radius = Math.hypot(...initialBody.centerMetres.map((v, a) => v - centre[a]));
    const acceleration = Math.hypot(
      ...referenceGravityFieldAcceleration(
        scene.gravityFields[0],
        scene,
        scene.bodies[0].transform.position,
        'body',
      ),
    );
    const expectedSpeed = Math.sqrt(acceleration * radius),
      expectedPeriod = (2 * Math.PI * radius) / expectedSpeed;
    const ticks = Math.ceil((1.25 * expectedPeriod) / sim.quantumSeconds / 6) * 6,
      angles = [0],
      initialCount = sim.count;
    for (let tick = 0; tick <= ticks; tick += 6) {
      if (tick) await advance(device, sim, 6);
      const body = (await sim.readBodies())[0],
        delta = body.centerMetres.map((v, a) => v - centre[a]);
      const angle = Math.atan2(delta[2], delta[0]);
      if (tick) angles.push(angle);
      samples.push({
        seconds: tick * sim.quantumSeconds,
        radiusMetres: Math.hypot(...delta),
        angleRadians: angle,
        positionMetres: body.centerMetres,
      });
    }
    const revolutions = accumulatedRevolutions(angles),
      radii = samples.map((p) => p.radiusMetres),
      minRadius = Math.min(...radii),
      maxRadius = Math.max(...radii);
    const state = await sim.snapshot(),
      surface = planetSurface(await sim.readCellPhi(), sim.layout, centre, await sim.readBodies());
    const launchVelocityError = Math.hypot(
      ...initialBody.velocityMPerSecond.map((v, a) => v - scene.bodies[0].velocityMPerSecond[a]),
    );
    return {
      passed:
        revolutions >= 1 &&
        minRadius >= 0.75 * radius &&
        maxRadius <= 1.25 * radius &&
        launchVelocityError < 1e-6 &&
        sim.count === initialCount &&
        !nonFinite(state),
      revolutions,
      initialRadiusMetres: radius,
      minRadiusMetres: minRadius,
      maxRadiusMetres: maxRadius,
      accelerationMPerSecond2: acceleration,
      expectedSpeedMPerSecond: expectedSpeed,
      expectedPeriodSeconds: expectedPeriod,
      initialVelocityMPerSecond: initialBody.velocityMPerSecond,
      launchVelocityError,
      dxMetres: sim.layout.dxMetres,
      waterSurface: surface,
      nonFinite: nonFinite(state),
      massConserved: sim.count === initialCount,
      samples,
    };
  } finally {
    sim.dispose();
  }
}
