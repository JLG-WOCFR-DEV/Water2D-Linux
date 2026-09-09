import { describe, expect, it } from 'vitest';
import { Sim, TUNE } from '../src/sim';
import { bodyHeightfieldImpulse3D } from '../src/heightfieldSurface3d';

const DT = 1 / 60;
const SETTLE = 50;
const RUN = 140;

function withSeed<T>(seed: number, run: () => T): T {
  const previous = Math.random;
  let state = seed >>> 0 || 1;
  Math.random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
  try { return run(); } finally { Math.random = previous; }
}

function closedSim(particles = 480, seed = 0xC50001) {
  return withSeed(seed, () => {
    const sim = new Sim(480, 320);
    sim.maxN = particles;
    sim.hole.w = 0;
    sim.tap.on = false;
    sim.spawn(1);
    return sim;
  });
}

function step(sim: Sim, frames: number, dt = DT) {
  for (let i = 0; i < frames; i++) sim.step(dt);
}

function meanSpeed(sim: Sim) {
  let s = 0;
  for (let i = 0; i < sim.N; i++) s += Math.hypot(sim.vx[i], sim.vy[i]);
  return s / Math.max(sim.N, 1);
}

describe('scènes de flottabilité C5 (CPU 2D)', () => {
  it('conserve le compte en domaine fermé avec un volume occupé distinct', () => {
    const sim = closedSim();
    const n0 = sim.N;
    step(sim, SETTLE);
    const state = sim.getPhysicalState();
    expect(state.particleCount).toBe(n0);
    expect(state.totalVolume).toBe(n0 * 11 * 11);
    expect(state.referenceVolume).toBe(state.totalVolume);
    expect(state.occupiedVolume).toBeGreaterThan(0);
    expect(state.occupiedVolume).not.toBe(state.totalVolume);
    expect(state.interiorParticleSamples).toBeGreaterThan(0);
    expect(state.finitePositions).toBe(true);
    expect(state.finiteVelocities).toBe(true);
    expect(state.saturatesNeighborCap).toBe(false);
  });

  it('au repos n’injecte pas d’énergie après sédimentation', () => {
    const sim = closedSim();
    step(sim, SETTLE);
    const mid = sim.getPhysicalState().kineticEnergy ?? 0;
    step(sim, RUN);
    const late = sim.getPhysicalState().kineticEnergy ?? 0;
    expect(late).toBeLessThan(mid * 1.35 + 2e6);
  });

  it('un flotteur émerge, un dense va au sol', () => {
    const light = closedSim(480, 0xC50010);
    step(light, SETTLE);
    light.dropBody(1, (light.tank.L + light.tank.R) * 0.5, light.tank.top - 10);
    light.bodies[0].ratio = 0.45;
    step(light, RUN);
    const dense = closedSim(480, 0xC50010);
    step(dense, SETTLE);
    dense.dropBody(0, (dense.tank.L + dense.tank.R) * 0.5, dense.tank.top - 10);
    dense.bodies[0].ratio = 2.8;
    step(dense, RUN);
    expect(light.bodies[0].y + light.bodies[0].r).toBeLessThan(light.tank.floor - 4);
    expect(dense.bodies[0].y).toBeGreaterThan(light.bodies[0].y + 18);
    expect(dense.bodies[0].y + dense.bodies[0].r).toBeGreaterThan(dense.tank.floor - dense.bodies[0].r - 24);
  });

  it('une chute depuis l’air puis une faible gravité restent finies', () => {
    const air = closedSim(480, 0xC50020);
    step(air, SETTLE);
    air.dropBody(1, (air.tank.L + air.tank.R) * 0.45, 36);
    const y0 = air.bodies[0].y;
    step(air, 24);
    expect(air.bodies[0].y).toBeGreaterThan(y0 + 40);
    step(air, RUN);
    expect(Number.isFinite(air.bodies[0].y)).toBe(true);
    expect(air.bodies[0].y + air.bodies[0].r).toBeLessThan(air.tank.floor + 1);

    const g0 = TUNE.grav;
    TUNE.grav = 280;
    try {
      const slow = closedSim(360, 0xC50021);
      step(slow, 20);
      slow.dropBody(1, (slow.tank.L + slow.tank.R) * 0.5, 40);
      const start = slow.bodies[0].y;
      step(slow, 18);
      expect(slow.bodies[0].y - start).toBeLessThan(140);
    } finally {
      TUNE.grav = g0;
    }
  });

  it('un roulis se dissipe et un rocher réagit au contact', () => {
    const sim = closedSim(400, 0xC50030);
    step(sim, 30);
    sim.dropBody(1, (sim.tank.L + sim.tank.R) * 0.5, sim.tank.top - 8);
    sim.bodies[0].angV = 14;
    step(sim, 90);
    expect(Math.abs(sim.bodies[0].angV)).toBeLessThan(8);

    const hit = closedSim(360, 0xC50031);
    const cx = (hit.tank.L + hit.tank.R) * 0.5;
    hit.obst[0] = cx; hit.obst[1] = hit.tank.floor - 40; hit.obst[2] = 28; hit.obstN = 1;
    hit.dropBody(0, cx, hit.tank.floor - 70);
    hit.bodies[0].ratio = 2.4;
    hit.bodies[0].vy = 400;
    const speed0 = meanSpeed(hit);
    step(hit, 40);
    expect(meanSpeed(hit) + Math.hypot(hit.obstVel[0], hit.obstVel[1]) + Math.hypot(hit.bodies[0].vx, hit.bodies[0].vy))
      .toBeGreaterThan(speed0 * 0.2);
  });

  it('aligne 30/60/120 Hz sur une même durée physique à tolérance gelée', () => {
    const duration = 1.2;
    const run = (hz: number) => withSeed(0xC50040, () => {
      const sim = new Sim(480, 320);
      sim.maxN = 360;
      sim.hole.w = 0;
      sim.tap.on = false;
      sim.spawn(1);
      const dt = 1 / hz;
      const settle = Math.round(0.4 * hz);
      for (let i = 0; i < settle; i++) sim.step(dt);
      sim.dropBody(1, (sim.tank.L + sim.tank.R) * 0.5, sim.tank.top - 12);
      sim.bodies[0].ratio = 0.5;
      const steps = Math.round(duration * hz);
      for (let i = 0; i < steps; i++) sim.step(dt);
      return { y: sim.bodies[0].y, n: sim.N, ke: sim.getPhysicalState().kineticEnergy ?? 0 };
    });
    const ref = run(60);
    const slow = run(30);
    const fast = run(120);
    expect(slow.n).toBe(ref.n);
    expect(fast.n).toBe(ref.n);
    const span = 80;
    expect(Math.abs(slow.y - ref.y)).toBeLessThanOrEqual(span);
    expect(Math.abs(fast.y - ref.y)).toBeLessThanOrEqual(span * 0.7);
    const keFloor = 2e6;
    expect(Math.abs(slow.ke - ref.ke)).toBeLessThanOrEqual(Math.max(keFloor, Math.abs(ref.ke) * 0.45));
    expect(Math.abs(fast.ke - ref.ke)).toBeLessThanOrEqual(Math.max(keFloor, Math.abs(ref.ke) * 0.45));
  });

  it('ne compte pas le sillage heightfield comme une seconde impulsion PBF', () => {
    expect(bodyHeightfieldImpulse3D(0)).toBe(0);
    expect(bodyHeightfieldImpulse3D(2)).toBe(0);
    expect(bodyHeightfieldImpulse3D(-40)).not.toBe(0);
  });
});
