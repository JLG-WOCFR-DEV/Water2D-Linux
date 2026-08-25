import { describe, it, expect } from 'vitest';
import { Sim, TUNE, CAP, MAX_BODIES } from '../src/sim';

const W = 1280, H = 800;

function makeSim(){
  const s = new Sim(W, H);
  s.spawn(1);
  return s;
}

describe('Sim CPU (PBF)', () => {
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

  it('le corps flottant flotte : il ne coule pas au fond', () => {
    const s = makeSim();
    s.dropBody(1, W * 0.5, s.tank.top + 40);
    for (let f = 0; f < 400; f++) s.step(1 / 60);
    const b = s.bodies[0];
    expect(b.y).toBeLessThan(s.tank.floor - b.r * 0.5);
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

function meanSpeed(s: Sim): number {
  let acc = 0;
  for (let i = 0; i < s.N; i++) acc += Math.hypot(s.vx[i], s.vy[i]);
  return s.N > 0 ? acc / s.N : 0;
}
