import { describe, it, expect } from 'vitest';
import { Sim, TUNE, CAP, MAX_BODIES, MAX_OBSTACLES } from '../src/sim';
import { TUNE as GPU_TUNE } from '../src/simGpu';
import { spawnLayout3, submergedFrac3, TUNE3 } from '../src/sim3d';

const W = 1280, H = 800;

function makeSim(){
  const s = new Sim(W, H);
  s.spawn(1);
  return s;
}

describe('Sim CPU (PBF)', () => {
  it('partage les réglages physiques avec le solveur GPU', () => {
    expect(GPU_TUNE).toBe(TUNE);
  });

  it('expose un budget CPU fixe de trois itérations par défaut', () => {
    const s = new Sim(W, H);
    expect(s.iters).toBe(3);
    s.iters = 2;
    expect(s.iters).toBe(2);
  });

  it('clampe une correction qui saute entièrement la bande de paroi', () => {
    const s = makeSim();
    s.qx[0] = s.tank.L - 100;
    s.qy[0] = s.tank.floor + 20;
    s.project(0);
    expect(s.qx[0]).toBeCloseTo(s.tank.L + 4, 4);
    expect(s.qy[0]).toBeCloseTo(s.tank.floor - 4, 4);
  });

  it('spawn remplit le bac sans dépasser CAP', () => {
    const s = makeSim();
    expect(s.N).toBeGreaterThan(0);
    expect(s.N).toBeLessThanOrEqual(CAP);
  });

  it('le niveau d\'eau réduit le nombre de particules', () => {
    const full = makeSim();
    const half = new Sim(W, H);
    half.spawn(0.5);
    expect(half.N).toBeLessThan(full.N);
    expect(half.N).toBeGreaterThan(full.N * 0.2);
  });

  it('conservation de masse : aucune particule ne fuit ni ne disparaît au repos', () => {
    const s = makeSim();
    const n0 = s.N;
    const dt = 1 / 120;
    for (let f = 0; f < 240; f++) s.step(dt);
    expect(s.N).toBe(n0);
  });

  it('toutes les particules restent dans le bac (pas de fuite murale)', () => {
    const s = makeSim();
    const dt = 1 / 120;
    for (let f = 0; f < 300; f++) s.step(dt);
    const t = s.tank;
    for (let i = 0; i < s.N; i++){
      expect(s.px[i]).toBeGreaterThan(t.L - 200);
      expect(s.px[i]).toBeLessThan(t.R + 200);
      expect(s.py[i]).toBeGreaterThan(-10);
      expect(s.py[i]).toBeLessThan(H + 140);
    }
  });

  it('l eau se stabilise : vitesse moyenne bornée après sédimentation', () => {
    const s = makeSim();
    const dt = 1 / 60;
    let avg = 0;
    for (let f = 0; f < 180; f++){
      s.step(dt);
      if (f === 30) avg = meanSpeed(s);
    }
    const late = meanSpeed(s);
    // l'agitation initiale doit retomber (sédimentation) et rester bornée
    expect(late).toBeLessThan(avg * 3 + 50);
    expect(late).toBeLessThan(TUNE.grav); // pas d'explosion numérique
  });

  it('aucun NaN dans les grandeurs simulées', () => {
    const s = makeSim();
    for (let f = 0; f < 60; f++) s.step(1 / 60);
    for (let i = 0; i < s.N; i++){
      expect(Number.isFinite(s.px[i])).toBe(true);
      expect(Number.isFinite(s.py[i])).toBe(true);
      expect(Number.isFinite(s.vx[i])).toBe(true);
      expect(Number.isFinite(s.vy[i])).toBe(true);
    }
  });

  it('la densité converge vers rho0 : lambda reste borné', () => {
    const s = makeSim();
    for (let f = 0; f < 120; f++) s.step(1 / 60);
    for (let i = 0; i < s.N; i++){
      expect(Math.abs(s.lam[i])).toBeLessThan(1e6);
    }
  });

  it('cull retire les particules hors du monde', () => {
    const s = makeSim();
    const n0 = s.N;
    s.px[0] = -5000;
    s.cull();
    expect(s.N).toBe(n0 - 1);
  });

  it('dropBody limite le nombre de corps flottants', () => {
    const s = makeSim();
    for (let k = 0; k < MAX_BODIES + 2; k++) s.dropBody(k % 2);
    expect(s.bodies.length).toBe(MAX_BODIES);
  });

  it('le buffer de rochers tient MAX_OBSTACLES (24)', () => {
    const s = makeSim();
    expect(s.obst.length).toBe(MAX_OBSTACLES * 4);
    expect(s.obst.byteLength).toBe(MAX_OBSTACLES * 16);
    expect(MAX_OBSTACLES).toBe(24);
    for (let i = 0; i < MAX_OBSTACLES; i++){
      s.obst[i * 4] = i;
      s.obst[i * 4 + 1] = 10;
      s.obst[i * 4 + 2] = 20;
      s.obstN++;
    }
    expect(s.obstN).toBe(24);
    expect(s.obst[23 * 4]).toBe(23);
  });

  it('removeBody et removeRock retirent le bon index', () => {
    const s = makeSim();
    s.dropBody(0, 100, 100);
    s.dropBody(1, 200, 200);
    s.removeBody(0);
    expect(s.bodies.length).toBe(1);
    expect(s.bodies[0].type).toBe(1);
    s.obstN = 2;
    s.obst.set([10, 20, 30, 0, 40, 50, 60, 0]);
    s.removeRock(0);
    expect(s.obstN).toBe(1);
    expect(s.obst[0]).toBe(40);
    expect(s.obst[1]).toBe(50);
  });

  it('canard et balle flottent réellement à la gravité minimale', () => {
    const previousGravity = TUNE.grav;
    const previousRandom = Math.random;
    Math.random = () => 0.5;
    try {
      TUNE.grav = 300;
      const s = makeSim();
      const duck = s.dropBody(1, W * 0.42, s.tank.top + 40);
      const ball = s.dropBody(0, W * 0.62, s.tank.top + 40);
      const duckLate: number[] = [], ballLate: number[] = [];
      for (let f = 0; f < 900; f++) {
        s.step(1 / 120);
        if (f >= 720) { duckLate.push(duck.y); ballLate.push(ball.y); }
      }
      for (const [body, samples] of [[duck, duckLate], [ball, ballLate]] as const) {
        const floorContactY = s.tank.floor - 2 - body.r;
        expect(floorContactY - body.y).toBeGreaterThan(80);
        expect(Math.abs(body.vy)).toBeLessThan(45);
        expect(Math.max(...samples) - Math.min(...samples)).toBeLessThan(70);
      }
    } finally {
      TUNE.grav = previousGravity;
      Math.random = previousRandom;
    }
  }, 30_000);

  it('applique exactement la même gravité au fluide, au canard et à la balle', () => {
    const previousGravity = TUNE.grav;
    try {
      TUNE.grav = 300;
      const s = makeSim();
      s.N = 0;
      const duck = s.dropBody(1, W * 0.4, 100);
      const ball = s.dropBody(0, W * 0.6, 100);
      const dt = 1 / 120, steps = 60;
      for (let i = 0; i < steps; i++) s.step(dt);
      const expectedVy = TUNE.grav * steps * dt;
      expect(duck.vy).toBeCloseTo(expectedVy, 4);
      expect(ball.vy).toBeCloseTo(expectedVy, 4);
      expect(duck.y).toBeCloseTo(ball.y, 5);
      expect(TUNE.bodyGravMul).toBe(1);
      for (const [index, body] of s.bodies.entries()) {
        let cx = 0, cy = 0;
        for (let k = 0; k < 8; k++) {
          cx += s.s2x[index * 8 + k];
          cy += s.s2y[index * 8 + k];
        }
        expect(cx / 8).toBeCloseTo(body.x, 4);
        expect(cy / 8).toBeCloseTo(body.y, 4);
      }
    } finally {
      TUNE.grav = previousGravity;
    }
  });

  it('un canard lâché en l’air tombe vite, il ne plane pas', () => {
    const s = makeSim();
    s.dropBody(1, W * 0.5, 48);
    const y0 = s.bodies[0].y;
    for (let f = 0; f < 24; f++) s.step(1 / 60);
    expect(s.bodies[0].y).toBeGreaterThan(y0 + 80);
  });

  it('le cluster 2D reste fini après un pas', () => {
    const s = makeSim();
    s.dropBody(1, W * 0.5, 80);
    s.step(1 / 60);
    expect(s.s2x.length).toBeGreaterThan(0);
    expect(Number.isFinite(s.bodies[0].ang)).toBe(true);
    expect(Number.isFinite(s.s2x[0])).toBe(true);
    expect(Number.isFinite(s.s2y[0])).toBe(true);
    const pack = s.solidPack();
    expect(pack[3]).toBe(1);
    expect(Number.isFinite(pack[0])).toBe(true);
  });

  it('snapshot benchmark : compte, volume, densité et énergie sont finis', () => {
    const s = makeSim();
    for (let f = 0; f < 3; f++) s.step(1 / 120);
    const state = s.getPhysicalState();
    expect(state.particleCount).toBe(s.N);
    expect(state.totalVolume).toBe(s.N * 11 * 11);
    expect(state.meanDensity).toBeGreaterThan(0);
    expect(Number.isFinite(state.kineticEnergy)).toBe(true);
  });

  it('packInto produit des valeurs finies pour chaque vue debug', () => {
    const s = makeSim();
    for (let f = 0; f < 20; f++) s.step(1 / 60);
    const buf = new Float32Array(CAP * 4);
    for (let mode = 0; mode <= 4; mode++){
      buf.fill(NaN);
      s.packInto(buf, mode);
      for (let i = 0; i < s.N * 4; i++) expect(Number.isFinite(buf[i])).toBe(true);
    }
  });

  it('geoPack expose le bac et le trou de façon cohérente', () => {
    const s = makeSim();
    s.hole = { w: 80, x: 0.5 };
    const g = s.geoPack();
    expect(g[0]).toBe(1);
    expect(g[1]).toBeLessThan(g[2]);          // L < R
    expect(g[3]).toBeLessThan(g[4]);          // top < floor
    expect(g[7]).toBe(1);
    expect(Math.abs(g[5] - s.holeCenter())).toBeLessThan(1e-3);
  });
});

describe('Flex 3D (Macklin 2014)', () => {
  it('expose une tension de surface Akinci distincte de la cohésion PBF', () => {
    expect(TUNE3.tension).toBeGreaterThan(0);
    expect(TUNE3.cohK).toBeLessThan(TUNE.cohK);
    expect(TUNE3.bodyGravMul).toBe(1);
  });

  it('fraction immergée 3D : volume de sphère, pas une aire', () => {
    const r = 30, s = 16;
    const full = (4 / 3) * Math.PI * r * r * r / (s * s * s);
    expect(submergedFrac3(full, r, s)).toBeCloseTo(1, 2);
    expect(submergedFrac3(full * 0.5, r, s)).toBeCloseTo(0.5, 2);
    expect(submergedFrac3(0, r, s)).toBe(0);
  });

  it('spawn 3D : remplit la section du bac avant de monter le niveau', () => {
    const lay = spawnLayout3(5000, 440, 300, 440, 16, 10, 0.76);
    expect(lay.nx).toBe(26);
    expect(lay.nz).toBe(26);
    expect(lay.x0).toBe(2);
    expect(lay.z0).toBe(2);
    expect(lay.nx * lay.nz * lay.layers).toBeGreaterThanOrEqual(5000);
    expect(lay.layers).toBe(8);
    const low = spawnLayout3(2500, 440, 300, 440, 16, 10, 0.76);
    expect(low.nx).toBe(lay.nx);
    expect(low.nz).toBe(lay.nz);
    expect(low.layers).toBe(4);
  });
});

function meanSpeed(s: Sim): number {
  let acc = 0;
  for (let i = 0; i < s.N; i++) acc += Math.hypot(s.vx[i], s.vy[i]);
  return s.N > 0 ? acc / s.N : 0;
}
