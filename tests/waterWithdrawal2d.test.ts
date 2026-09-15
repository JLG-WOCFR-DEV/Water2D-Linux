import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Sim } from '../src/sim';

describe('surface libre 2D après retrait d’un objet', () => {
  it('laisse retomber le nuage porté au-dessus du bac', () => {
    const fixture = JSON.parse(readFileSync(new URL('../docs/reviews/2026-09-13-w0/lift-state.json', import.meta.url), 'utf8'));
    const initial: number[] = fixture.baseline;
    const sim = new Sim(640, 420);
    sim.N = initial.length / 4;
    sim.tap.on = false;
    sim.hole.w = 0;
    for (let i = 0; i < sim.N; i++) {
      sim.px[i] = initial[i * 4]; sim.py[i] = initial[i * 4 + 1];
      sim.vx[i] = initial[i * 4 + 2]; sim.vy[i] = initial[i * 4 + 3];
    }
    const top = Math.min(...Array.from({ length: sim.N }, (_, i) => sim.py[i]).filter((_, i) => sim.px[i] > 200 && sim.px[i] < 500));
    const ball = sim.dropBody(0, 350, top + 60, 30);
    ball.tx = 350; ball.ty = top + 60;
    const step = (n: number) => { for (let i = 0; i < n; i++) sim.step(1 / 120); };
    step(240);
    for (let i = 0; i < 120; i++) { ball.ty = top + 60 - 125 * (i + 1) / 120; step(1); }
    step(240);
    const retained = Array.from({ length: sim.N }, (_, i) => i).filter(i =>
      Math.abs(sim.px[i] - ball.x) < ball.r + 11 && sim.py[i] < ball.y);
    expect(sim.N, 'aucune particule supprimée pour corriger le contact').toBe(initial.length / 4);
    expect(retained.length, 'un nuage persistant ne doit pas rester porté par une balle sortie de l’eau').toBeLessThanOrEqual(2);
    expect(sim.getPhysicalState().finitePositions).toBe(true);
    expect(sim.getPhysicalState().finiteVelocities).toBe(true);
  });
});
