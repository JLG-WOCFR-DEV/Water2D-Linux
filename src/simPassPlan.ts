export interface Sim2DPassPlanInput {
  optimizeInactivePasses: boolean;
  vorticity: number;
  cohesion: number;
  whitewaterScale: number;
  whitewaterCount: number;
  viewMode: number;
  bodyCount: number;
}

export interface Sim2DPassPlan {
  curl: boolean;
  velocityModifier: 'vcc' | 'xsph';
  whitewaterEmit: boolean;
  whitewaterStep: boolean;
  bodyCoupling: boolean;
}

export type JacobiPositionBuffer = 'primary' | 'alternate';

export interface JacobiProjectionStep {
  index: number;
  source: JacobiPositionBuffer;
  target: JacobiPositionBuffer;
  apply: boolean;
}

export interface JacobiProjectionPlan {
  iterations: number;
  steps: JacobiProjectionStep[];
  finalBuffer: JacobiPositionBuffer;
  deltaApplyPasses: number;
}

/**
 * Planifie les corrections Jacobi sans dépendre des objets WebGPU.
 *
 * Le chemin legacy calcule toujours primary → alternate puis recopie vers
 * primary. Le ping-pong échange directement source et cible à chaque
 * correction et supprime donc un dispatch par itération.
 */
export function planJacobiProjection(iterations: number, pingPong: boolean): JacobiProjectionPlan {
  const count = Number.isFinite(iterations) ? Math.max(0, Math.trunc(iterations)) : 0;
  const steps: JacobiProjectionStep[] = [];
  let source: JacobiPositionBuffer = 'primary';
  for (let index = 0; index < count; index++) {
    const target: JacobiPositionBuffer = source === 'primary' ? 'alternate' : 'primary';
    steps.push({ index, source, target, apply: !pingPong });
    source = pingPong ? target : 'primary';
  }
  return {
    iterations: count,
    steps,
    finalBuffer: source,
    deltaApplyPasses: pingPong ? 0 : count,
  };
}

/**
 * Construit le graphe compute 2D sans deviner l'état des buffers GPU.
 * Le mode legacy conserve exactement le scheduling historique pour l'A/B.
 */
export function planSim2DPasses(input: Sim2DPassPlanInput): Sim2DPassPlan {
  if (!input.optimizeInactivePasses) {
    return {
      curl: true,
      velocityModifier: 'vcc',
      whitewaterEmit: true,
      whitewaterStep: true,
      bodyCoupling: true,
    };
  }
  const vorticityActive = Number.isFinite(input.vorticity) && input.vorticity > 0;
  const cohesionActive = Number.isFinite(input.cohesion) && input.cohesion > 0;
  const whitewaterEmit = Number.isFinite(input.whitewaterScale) && input.whitewaterScale >= 0.01;
  const whitewaterAlive = Number.isFinite(input.whitewaterCount) && input.whitewaterCount > 0;
  return {
    curl: vorticityActive || whitewaterEmit || input.viewMode === 3,
    velocityModifier: vorticityActive || cohesionActive ? 'vcc' : 'xsph',
    whitewaterEmit,
    whitewaterStep: whitewaterEmit || whitewaterAlive,
    bodyCoupling: Number.isSafeInteger(input.bodyCount) && input.bodyCount > 0,
  };
}
