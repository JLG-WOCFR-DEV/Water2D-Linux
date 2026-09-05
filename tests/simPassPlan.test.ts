import { describe, expect, it } from 'vitest';
import { planJacobiProjection, planSim2DPasses } from '../src/simPassPlan';

const inactive = {
  optimizeInactivePasses: true,
  vorticity: 0,
  cohesion: 0,
  whitewaterScale: 0,
  whitewaterCount: 0,
  viewMode: 0,
  bodyCount: 0,
};

describe('graphe de passes compute 2D', () => {
  it('supprime les consommateurs réellement inactifs et conserve XSPH', () => {
    expect(planSim2DPasses(inactive)).toEqual({
      curl: false,
      velocityModifier: 'xsph',
      whitewaterEmit: false,
      whitewaterStep: false,
      bodyCoupling: false,
    });
  });

  it('conserve curl pour chacun de ses consommateurs', () => {
    expect(planSim2DPasses({ ...inactive, vorticity: 1 }).curl).toBe(true);
    expect(planSim2DPasses({ ...inactive, whitewaterScale: 0.01 }).curl).toBe(true);
    expect(planSim2DPasses({ ...inactive, viewMode: 3 }).curl).toBe(true);
  });

  it('continue à advecter la whitewater existante quand son émission est coupée', () => {
    expect(planSim2DPasses({ ...inactive, whitewaterCount: 12 })).toMatchObject({
      whitewaterEmit: false,
      whitewaterStep: true,
    });
  });

  it('bascule sur VCC pour la cohésion et garde un mode legacy complet', () => {
    expect(planSim2DPasses({ ...inactive, cohesion: 1 }).velocityModifier).toBe('vcc');
    expect(planSim2DPasses({ ...inactive, optimizeInactivePasses: false })).toEqual({
      curl: true,
      velocityModifier: 'vcc',
      whitewaterEmit: true,
      whitewaterStep: true,
      bodyCoupling: true,
    });
  });
});

describe('projection Jacobi ping-pong', () => {
  it('alterne les buffers et retire toutes les passes deltaApply', () => {
    expect(planJacobiProjection(3, true)).toEqual({
      iterations: 3,
      steps: [
        { index: 0, source: 'primary', target: 'alternate', apply: false },
        { index: 1, source: 'alternate', target: 'primary', apply: false },
        { index: 2, source: 'primary', target: 'alternate', apply: false },
      ],
      finalBuffer: 'alternate',
      deltaApplyPasses: 0,
    });
    expect(planJacobiProjection(2, true).finalBuffer).toBe('primary');
    expect(planJacobiProjection(1, true).finalBuffer).toBe('alternate');
  });

  it('reproduit le graphe legacy avec une application par correction', () => {
    expect(planJacobiProjection(3, false)).toEqual({
      iterations: 3,
      steps: [
        { index: 0, source: 'primary', target: 'alternate', apply: true },
        { index: 1, source: 'primary', target: 'alternate', apply: true },
        { index: 2, source: 'primary', target: 'alternate', apply: true },
      ],
      finalBuffer: 'primary',
      deltaApplyPasses: 3,
    });
  });
});
