import { summarizeNumbers } from './benchmarkCore.mjs';

export const CROSS_PROJECT_SCHEMA_VERSION = 5;
export const CROSS_PROJECT_PARTICLE_COUNT = 2860;
export const CROSS_PROJECT_VIEWPORT = Object.freeze({ width: 1280, height: 720, deviceScaleFactor: 1 });
export const CROSS_PROJECT_WARMUP_FRAMES = 120;
export const CROSS_PROJECT_SAMPLE_FRAMES = 300;

/**
 * Scène physique commune au PBF 2D de Water2D et au SPH 2D de Jean Timex.
 *
 * Les coordonnées sont exprimées dans les unités monde de Jean. Water2D les
 * convertit avec `waterUnitsPerWorldUnit`; ce facteur aligne exactement son
 * espacement de repos S=11 et son rayon de voisinage HRAD=26 sur la scène.
 * Le plafond est ouvert dans le contrat car Water2D n'en possède pas en 2D.
 */
export const CROSS_PROJECT_COMMON_SCENE = Object.freeze({
  id: 'dam-break-open-top-v1',
  seed: 42,
  particleCount: CROSS_PROJECT_PARTICLE_COUNT,
  grid: Object.freeze({ columns: 65, rows: 44 }),
  centre: Object.freeze({ x: -3, y: -0.4 }),
  bounds: Object.freeze({ width: 17.1, height: 9, openTop: true }),
  boundaryTolerance: 1 / 70,
  waterOrigin: Object.freeze({ x: 640, y: 360 }),
  waterUnitsPerWorldUnit: 70,
  spacing: 11 / 70,
  jitter: 1.4 / 70,
  smoothingRadius: 26 / 70,
  gravity: 12,
  collision: 'parois latérales jusqu’à l’ouverture + fond inélastique; plafond ouvert',
  timestep: 1 / 120,
  devicePrimeSteps: 120,
  warmupSteps: 60,
  measuredSteps: 240,
  totalSteps: 300,
  densityKernel: 'Jean Timex spikyPow2 2D: 6/(pi*h^4) * (h-r)^2',
  targetDensity: 42.88499333480333,
  coreNeighborThreshold: 20,
});

const round = value => Number.isFinite(value) ? +value.toFixed(6) : null;

export function summarizePresentationFrames(samples) {
  return summarizeNumbers(samples);
}

/** Résume un pas GPU échantillonné à la fin de chaque fenêtre solveur. */
export function summarizeGpuPassSamples(windows) {
  const sampled = Array.from(windows || []).filter(window => window?.gpuTimestampSupported === true);
  const passSamples = new Map();
  const totals = [];
  for (const window of sampled) {
    let total = 0;
    for (const timing of window.gpuPassTimings || []) {
      if (typeof timing?.name !== 'string' || !Number.isFinite(timing.ms) || timing.ms < 0) continue;
      const values = passSamples.get(timing.name) || [];
      values.push(timing.ms);
      passSamples.set(timing.name, values);
      total += timing.ms;
    }
    if ((window.gpuPassTimings || []).length > 0) totals.push(total);
  }
  const passes = Object.fromEntries(
    [...passSamples.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, values]) => [name, summarizeNumbers(values)]),
  );
  return {
    supported: sampled.length > 0,
    sampledWindows: sampled.length,
    totalGpuMs: summarizeNumbers(totals),
    passes,
  };
}

/** Agrège les états finaux relus après chaque fenêtre, hors chronométrage solveur. */
export function summarizeCommonSceneWindowQuality(qualities) {
  const samples = Array.from(qualities || []).filter(quality => quality && typeof quality === 'object');
  const metric = selector => summarizeNumbers(samples.map(selector).filter(Number.isFinite));
  return {
    windowCount: samples.length,
    finiteAll: samples.length > 0 && samples.every(quality => quality.finite === true),
    outsideDomain: metric(quality => quality.outsideDomain),
    escapedOpenTop: metric(quality => quality.escapedOpenTop),
    coreAbsoluteRelativeErrorP95: metric(
      quality => quality.coreAbsoluteRelativeErrorP95
        ?? quality.densityRelativeError?.core?.absoluteRelativeError?.p95,
    ),
    surfaceAbsoluteRelativeErrorP95: metric(
      quality => quality.surfaceAbsoluteRelativeErrorP95
        ?? quality.densityRelativeError?.surface?.absoluteRelativeError?.p95,
    ),
  };
}

function commonSceneRng(seed) {
  let state = Number(seed) >>> 0;
  return () => {
    // Expression volontairement identique à createRng() chez Jean Timex.
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

/** Reproduit le générateur LCG de Jean, sur une grille commune 65 x 44. */
export function createCommonSceneState(scene = CROSS_PROJECT_COMMON_SCENE) {
  const count = scene.grid.columns * scene.grid.rows;
  if (count !== scene.particleCount) throw new Error(`grille commune ${count} != ${scene.particleCount}`);
  const positions = new Float32Array(count * 2);
  const velocities = new Float32Array(count * 2);
  const random = commonSceneRng(scene.seed);
  let i = 0;
  for (let row = 0; row < scene.grid.rows; row++) {
    for (let column = 0; column < scene.grid.columns; column++, i++) {
      const angle = random() * Math.PI * 2;
      const magnitude = (random() - 0.5) * scene.jitter;
      positions[i * 2] = scene.centre.x
        + (column - (scene.grid.columns - 1) * 0.5) * scene.spacing
        + Math.cos(angle) * magnitude;
      positions[i * 2 + 1] = scene.centre.y
        + (row - (scene.grid.rows - 1) * 0.5) * scene.spacing
        + Math.sin(angle) * magnitude;
    }
  }
  return { positions, velocities, particleCount: count };
}

const quantile = (values, q) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (sorted.length - 1) * q;
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
};

const signedSummary = values => ({
  count: values.length,
  min: round(values.length ? Math.min(...values) : 0),
  p50: round(quantile(values, 0.5)),
  p95: round(quantile(values, 0.95)),
  max: round(values.length ? Math.max(...values) : 0),
  mean: round(values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0),
});

/**
 * Mesure les deux solveurs avec une définition de densité strictement commune.
 * Les densités natives restent disponibles séparément dans le rapport Jean.
 */
export function summarizeCommonSceneState(state, scene = CROSS_PROJECT_COMMON_SCENE) {
  const positions = Array.from(state?.positions || []);
  const velocities = Array.from(state?.velocities || []);
  const count = Math.min(Math.floor(positions.length / 2), Math.floor(velocities.length / 2));
  const h = scene.smoothingRadius;
  const h2 = h * h;
  const densityScale = 6 / (Math.PI * h ** 4);
  const cells = new Map();
  const cellKey = (x, y) => `${Math.floor(x / h)},${Math.floor(y / h)}`;
  for (let i = 0; i < count; i++) {
    const key = cellKey(positions[i * 2], positions[i * 2 + 1]);
    const bucket = cells.get(key);
    if (bucket) bucket.push(i);
    else cells.set(key, [i]);
  }
  const speeds = [];
  const densities = [];
  const neighborCounts = [];
  const signedErrors = [];
  const absoluteErrors = [];
  const coreSignedErrors = [];
  const coreAbsoluteErrors = [];
  const surfaceSignedErrors = [];
  const surfaceAbsoluteErrors = [];
  let finite = true;
  let outsideDomain = 0;
  let escapedOpenTop = 0;
  let maximumBoundaryOvershoot = 0;
  let kineticEnergy = 0;
  let centreX = 0, centreY = 0;
  const halfWidth = scene.bounds.width * 0.5;
  const halfHeight = scene.bounds.height * 0.5;
  const boundaryTolerance = scene.boundaryTolerance ?? 1e-4;
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (let i = 0; i < count; i++) {
    const x = positions[i * 2], y = positions[i * 2 + 1];
    const vx = velocities[i * 2], vy = velocities[i * 2 + 1];
    if (![x, y, vx, vy].every(Number.isFinite)) finite = false;
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    if (y > halfHeight + boundaryTolerance && scene.bounds.openTop) escapedOpenTop += 1;
    const sideOvershoot = !scene.bounds.openTop || y <= halfHeight + boundaryTolerance
      ? Math.max(0, Math.abs(x) - halfWidth)
      : 0;
    const bottomOvershoot = Math.max(0, -halfHeight - y);
    const topOvershoot = scene.bounds.openTop ? 0 : Math.max(0, y - halfHeight);
    const boundaryOvershoot = Math.max(sideOvershoot, bottomOvershoot, topOvershoot);
    maximumBoundaryOvershoot = Math.max(maximumBoundaryOvershoot, boundaryOvershoot);
    if (boundaryOvershoot > boundaryTolerance) outsideDomain += 1;
    centreX += x; centreY += y;
    const speed = Math.hypot(vx, vy);
    speeds.push(speed);
    kineticEnergy += 0.5 * speed * speed;
    const cx = Math.floor(x / h), cy = Math.floor(y / h);
    let density = 0, neighbors = 0;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (const j of cells.get(`${cx + ox},${cy + oy}`) || []) {
          const dx = positions[j * 2] - x, dy = positions[j * 2 + 1] - y;
          const distance2 = dx * dx + dy * dy;
          if (distance2 > h2) continue;
          const distance = Math.sqrt(distance2);
          density += (h - distance) ** 2 * densityScale;
          neighbors += 1;
        }
      }
    }
    densities.push(density);
    neighborCounts.push(neighbors);
    const signed = (density - scene.targetDensity) / scene.targetDensity;
    signedErrors.push(signed); absoluteErrors.push(Math.abs(signed));
    if (neighbors >= scene.coreNeighborThreshold) {
      coreSignedErrors.push(signed); coreAbsoluteErrors.push(Math.abs(signed));
    } else {
      surfaceSignedErrors.push(signed); surfaceAbsoluteErrors.push(Math.abs(signed));
    }
  }
  const densityRegion = (signed, absolute) => ({
    particleCount: signed.length,
    signedRelativeError: signedSummary(signed),
    absoluteRelativeError: summarizeNumbers(absolute),
  });
  const safeBounds = Object.fromEntries(Object.entries(bounds).map(([key, value]) => [key, round(value)]));
  return {
    particleCount: count,
    finite,
    outsideDomain,
    escapedOpenTop,
    maximumBoundaryOvershoot: round(maximumBoundaryOvershoot),
    bounds: safeBounds,
    centreOfMass: { x: round(centreX / Math.max(count, 1)), y: round(centreY / Math.max(count, 1)) },
    kineticEnergy: round(kineticEnergy),
    speed: summarizeNumbers(speeds),
    neighborCount: summarizeNumbers(neighborCounts),
    density: summarizeNumbers(densities),
    densityRelativeError: {
      all: densityRegion(signedErrors, absoluteErrors),
      core: densityRegion(coreSignedErrors, coreAbsoluteErrors),
      surface: densityRegion(surfaceSignedErrors, surfaceAbsoluteErrors),
    },
    densityDefinition: scene.densityKernel,
    coreDefinition: `nombre de voisins (soi inclus) >= ${scene.coreNeighborThreshold}`,
  };
}

/** Vérifie l'identité de l'état injecté après les conversions Float32. */
export function compareCommonSceneStates(reference, candidate, tolerance = 1e-5) {
  const refPositions = Array.from(reference?.positions || []);
  const refVelocities = Array.from(reference?.velocities || []);
  const positions = Array.from(candidate?.positions || []);
  const velocities = Array.from(candidate?.velocities || []);
  const sameShape = refPositions.length === positions.length && refVelocities.length === velocities.length;
  let maxPositionDelta = sameShape ? 0 : Number.POSITIVE_INFINITY;
  let maxVelocityDelta = sameShape ? 0 : Number.POSITIVE_INFINITY;
  if (sameShape) {
    for (let i = 0; i < positions.length; i++) maxPositionDelta = Math.max(maxPositionDelta, Math.abs(positions[i] - refPositions[i]));
    for (let i = 0; i < velocities.length; i++) maxVelocityDelta = Math.max(maxVelocityDelta, Math.abs(velocities[i] - refVelocities[i]));
  }
  return {
    sameShape,
    tolerance,
    maxPositionDelta: round(maxPositionDelta),
    maxVelocityDelta: round(maxVelocityDelta),
    passed: sameShape && maxPositionDelta <= tolerance && maxVelocityDelta <= tolerance,
  };
}

export function instrumentJeanTimexModule(url, source) {
  const path = String(url || '').split('?')[0];
  let body = String(source ?? '');
  if (path.endsWith('/src/sph/2d/webgpu/main.ts')) {
    const constructor = 'simulation = new FluidSimulation(device, context, canvas, config, format);';
    if (!body.includes(constructor)) throw new Error('point d’instrumentation Jean main.ts introuvable');
    body = body
      .replace('paused: false,', 'paused: true,')
      .replace(constructor, `${constructor}\n  window.__jeanSimulation = simulation;\n  window.__jeanConfig = config;\n  window.__jeanSetPaused = value => { guiState.paused = Boolean(value); };\n  window.__jeanBenchmarkActive = false;`)
      .replace('simulation!.render();', 'if (!window.__jeanBenchmarkActive) simulation!.render();');
    return { body, instrumented: true, kind: 'main' };
  }
  if (path.endsWith('/src/sph/2d/webgpu/simulation_buffers.ts')) {
    const positionsUsage = `spawn.positions,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    );`;
    if (!body.includes(positionsUsage)) {
      throw new Error('point d’instrumentation Jean simulation_buffers.ts introuvable');
    }
    body = body.replace(
      positionsUsage,
      `spawn.positions,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
    );`,
    );
    return { body, instrumented: true, kind: 'positions-copy-src' };
  }
  if (path.endsWith('/src/sph/2d/webgpu/webgpu_utils.ts')) {
    const request = 'const device = await adapter.requestDevice();';
    if (!body.includes(request)) throw new Error('point d’instrumentation Jean webgpu_utils.ts introuvable');
    body = body.replace(request, `const benchmarkFeatures = adapter.features.has('timestamp-query')
    ? ['timestamp-query']
    : [];
  const device = await adapter.requestDevice({ requiredFeatures: benchmarkFeatures });`);
    return { body, instrumented: true, kind: 'timestamp-query' };
  }
  if (path.endsWith('/src/sph/2d/webgpu/shaders/integrate.wgsl')) {
    const viteRawPrefix = 'export default ';
    let shader = body;
    let viteRawModule = false;
    if (body.trimStart().startsWith(viteRawPrefix)) {
      const match = body.trimStart().match(/^export default ("(?:\\.|[^"\\])*")/s);
      if (!match) throw new Error('module Vite ?raw Jean illisible');
      shader = JSON.parse(match[1]);
      viteRawModule = true;
    }
    const verticalCollision = `if (edgeDstY <= 0.0) {
    pos.y = halfBounds.y * sign(pos.y);
    vel.y = -vel.y * params.collisionDamping;
  }`;
    const horizontalCollision = 'if (edgeDstX <= 0.0) {';
    if (!shader.includes(verticalCollision) || !shader.includes(horizontalCollision)) {
      throw new Error('point d’instrumentation Jean integrate.wgsl introuvable');
    }
    shader = shader.replace(horizontalCollision, 'if (edgeDstX <= 0.0 && pos.y <= halfBounds.y) {');
    shader = shader.replace(verticalCollision, `if (pos.y <= -halfBounds.y) {
    pos.y = -halfBounds.y;
    vel.y = abs(vel.y) * params.collisionDamping;
  }`);
    if (viteRawModule) {
      const match = body.trimStart().match(/^export default ("(?:\\.|[^"\\])*")/s);
      body = body.replace(match[1], JSON.stringify(shader));
    } else body = shader;
    return { body, instrumented: true, kind: 'open-top-boundary' };
  }
  return { body, instrumented: false, kind: null };
}

export function validateCrossProjectRun(run) {
  const reasons = [];
  if (!run || typeof run !== 'object') return { ok: false, reasons: ['résultat absent'] };
  if (run.error) reasons.push(`échec: ${run.error}`);
  if (Number.isInteger(run.failed) && run.failed > 0) reasons.push(`${run.failed} run(s) en échec`);
  if (run.pageErrors?.length) reasons.push(`erreurs page: ${run.pageErrors.join(' | ')}`);
  if (run.gpuErrors?.length) reasons.push(`erreurs GPU: ${run.gpuErrors.join(' | ')}`);
  if (run.deviceLost) reasons.push(`device perdu: ${run.deviceLost.message || run.deviceLost.reason || 'inconnu'}`);
  if (!run.canvas || run.canvas.width < 1 || run.canvas.height < 1) reasons.push('canvas absent ou vide');
  if (!run.visual || run.visual.nonBlackPct <= 0 || run.visual.lumaStddev <= 0.5) {
    reasons.push('capture noire ou uniforme');
  }
  if (run.presentationFrameTiming?.count < 1) reasons.push('aucune frame de présentation mesurée');
  if (!Number.isSafeInteger(run.runtime?.particleCount) || run.runtime.particleCount < 1) {
    reasons.push('compte de particules runtime invalide');
  }
  const physicalFinal = run.runtime?.physical?.final;
  if (physicalFinal) {
    if (physicalFinal.finite === false) reasons.push('état physique non fini');
    if (physicalFinal.particleCount !== run.runtime.particleCount) reasons.push('compte physique incohérent');
    if (Number.isFinite(physicalFinal.outsideDomain) && physicalFinal.outsideDomain > 0) {
      reasons.push(`${physicalFinal.outsideDomain} particule(s) hors domaine`);
    }
  }
  const common = run.runtime?.commonScene;
  if (common) {
    if (common.passSchedulingParity && common.passSchedulingParity.passed !== true) {
      reasons.push('parité scheduling Water2D legacy/optimisé non respectée');
    }
    if (common.jacobiPingPongParity && common.jacobiPingPongParity.passed !== true) {
      reasons.push('parité Jacobi deltaApply/ping-pong non respectée');
    }
    if (common.initialInjection?.passed !== true) reasons.push('état initial commun non reproduit');
    if (common.final?.finite === false) reasons.push('état commun final non fini');
    if (Number.isFinite(common.final?.outsideDomain) && common.final.outsideDomain > 0) {
      reasons.push(`${common.final.outsideDomain} particule(s) hors scène commune`);
    }
    if (common.timing?.steps !== CROSS_PROJECT_COMMON_SCENE.measuredSteps) {
      reasons.push('nombre de pas mesurés de la scène commune incorrect');
    }
    if (!Number.isFinite(common.timing?.solverWallMs) || common.timing.solverWallMs <= 0) {
      reasons.push('temps solveur de la scène commune absent');
    }
    const steadyQuality = common.timing?.steadyState?.quality;
    if (steadyQuality) {
      if (steadyQuality.windowCount !== common.timing?.steadyState?.windowCount) {
        reasons.push('readbacks qualité incomplets sur les fenêtres établies');
      }
      if (steadyQuality.finiteAll !== true) reasons.push('qualité établie non finie');
      if ((steadyQuality.outsideDomain?.max ?? 0) > 0) {
        reasons.push('sortie de domaine dans une fenêtre établie');
      }
    }
  }
  return { ok: reasons.length === 0, reasons };
}

export function createCrossProjectReport({
  environment,
  revisions,
  water2d,
  jeanTimex,
  warmupFrames = CROSS_PROJECT_WARMUP_FRAMES,
  sampleFrames = CROSS_PROJECT_SAMPLE_FRAMES,
}) {
  const waterValidation = validateCrossProjectRun(water2d);
  const jeanValidation = validateCrossProjectRun(jeanTimex);
  const sameParticleCount = water2d?.runtime?.particleCount === jeanTimex?.runtime?.particleCount;
  const sameAdapter = Boolean(
    water2d?.adapter?.vendor &&
    water2d.adapter.vendor === jeanTimex?.adapter?.vendor &&
    water2d.adapter.architecture === jeanTimex?.adapter?.architecture,
  );
  const commonScene = Boolean(water2d?.runtime?.commonScene && jeanTimex?.runtime?.commonScene);
  const jeanPhysicsReadback = Boolean(jeanTimex?.runtime?.physical?.final || commonScene);
  const sameInitialState = commonScene
    && water2d.runtime.commonScene.initialInjection?.passed === true
    && jeanTimex.runtime.commonScene.initialInjection?.passed === true;
  const sameFixedStep = commonScene
    && water2d.runtime.commonScene.timing?.dt === jeanTimex.runtime.commonScene.timing?.dt
    && water2d.runtime.commonScene.timing?.steps === jeanTimex.runtime.commonScene.timing?.steps;
  const waterSteadyWindowCount = water2d?.runtime?.commonScene?.timing?.steadyState?.windowCount ?? null;
  const jeanSteadyWindowCount = jeanTimex?.runtime?.commonScene?.timing?.steadyState?.windowCount ?? null;
  const sameSteadyWindowCount = !commonScene
    || (waterSteadyWindowCount === null && jeanSteadyWindowCount === null)
    || (waterSteadyWindowCount === jeanSteadyWindowCount && waterSteadyWindowCount > 0);
  return {
    schemaVersion: CROSS_PROJECT_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    protocol: {
      label: commonScene
        ? 'Water2D ↔ Jean Timex — scène dam-break 2D homologuée, PBF contre SPH'
        : 'Water2D ↔ Jean Timex — enveloppe navigateur SPH/PBF 2D',
      viewport: `${CROSS_PROJECT_VIEWPORT.width}x${CROSS_PROJECT_VIEWPORT.height}@${CROSS_PROJECT_VIEWPORT.deviceScaleFactor}`,
      targetParticleCount: CROSS_PROJECT_PARTICLE_COUNT,
      warmupPresentationFrames: warmupFrames,
      measuredPresentationFrames: sampleFrames,
      directlyComparable: [
        'même exécutable et même contexte Chromium système',
        'même machine, adaptateur, viewport et deviceScaleFactor',
        'même nombre réel de particules au runtime',
        'démarrage, cadence requestAnimationFrame, canvas, erreurs et perte de device',
        ...(commonScene ? [
          'état initial Float32, domaine, gravité, rayon de noyau, dt et nombre de pas',
          'densité recalculée avec le même noyau spikyPow2 et la même séparation cœur/surface',
          'temps solveur isolé du rendu et débit particule-pas publié par implémentation',
          'fenêtres de régime établi réinitialisées sur le même état et timestamps GPU par passe quand supportés',
        ] : []),
      ],
      deliberatelyNotCompared: [
        'temps solveur et débit particule-pas : SPH explicite et PBF ne font pas le même travail',
        commonScene
          ? 'qualité intrinsèque PBF contre SPH : scène et métriques homologues, mais équations et budgets itératifs différents'
          : jeanPhysicsReadback
          ? 'densité et énergie entre solveurs : readbacks disponibles mais unités, noyaux et équations différents'
          : 'densité, énergie et dérive : Jean Timex ne les expose pas sans instrumentation éphémère',
        'qualité visuelle : renderers, shaders, éclairage et cadrages différents',
        'rapport de vitesse : aucune extrapolation à partir de la cadence de présentation',
      ],
    },
    environment,
    revisions,
    contract: {
      sameParticleCount,
      sameAdapter,
      jeanPhysicsReadback,
      commonScene,
      sameInitialState,
      sameFixedStep,
      sameSteadyWindowCount,
      water2dPassed: waterValidation.ok,
      jeanTimexPassed: jeanValidation.ok,
      passed: waterValidation.ok && jeanValidation.ok && sameParticleCount && sameAdapter
        && (!commonScene || (sameInitialState && sameFixedStep && sameSteadyWindowCount)),
      reasons: {
        water2d: waterValidation.reasons,
        jeanTimex: jeanValidation.reasons,
      },
    },
    implementations: {
      water2d: {
        ...water2d,
        ok: waterValidation.ok,
        presentationFrameTiming: water2d?.presentationFrameTiming ?? summarizePresentationFrames([]),
      },
      jeanTimex: {
        ...jeanTimex,
        ok: jeanValidation.ok,
        presentationFrameTiming: jeanTimex?.presentationFrameTiming ?? summarizePresentationFrames([]),
      },
    },
    comparison: {
      particleCount: sameParticleCount ? water2d.runtime.particleCount : null,
      water2dPresentationP50Ms: round(water2d?.presentationFrameTiming?.p50),
      water2dPresentationP95Ms: round(water2d?.presentationFrameTiming?.p95),
      jeanTimexPresentationP50Ms: round(jeanTimex?.presentationFrameTiming?.p50),
      jeanTimexPresentationP95Ms: round(jeanTimex?.presentationFrameTiming?.p95),
      speedRatio: null,
      speedRatioReason: 'Cadence produit seulement : solveur, intégration et renderer non équivalents.',
      physicsRatio: null,
      physicsRatioReason: commonScene
        ? 'Débits et métriques physiques publiés séparément : PBF et SPH gardent des équations et budgets différents.'
        : jeanPhysicsReadback
        ? 'États audités séparément; PBF et SPH n’ont ni unités, ni noyau, ni scène homologues.'
        : 'Readback Jean absent; activer --physics-readback pour auditer ses invariants.',
      commonScene: commonScene ? {
        id: CROSS_PROJECT_COMMON_SCENE.id,
        dt: water2d.runtime.commonScene.timing.dt,
        measuredSteps: water2d.runtime.commonScene.timing.steps,
        simulatedSecondsMeasured: water2d.runtime.commonScene.timing.simulatedSeconds,
        water2dSolverWallMs: round(
          water2d.runtime.commonScene.acrossRuns?.solverWallMs?.p50
            ?? water2d.runtime.commonScene.timing.solverWallMs,
        ),
        jeanTimexSolverWallMs: round(
          jeanTimex.runtime.commonScene.acrossRuns?.solverWallMs?.p50
            ?? jeanTimex.runtime.commonScene.timing.solverWallMs,
        ),
        water2dParticleStepsPerSecond: round(
          water2d.runtime.commonScene.acrossRuns?.particleStepsPerSecond?.p50
            ?? water2d.runtime.commonScene.timing.particleStepsPerSecond,
        ),
        jeanTimexParticleStepsPerSecond: round(
          jeanTimex.runtime.commonScene.acrossRuns?.particleStepsPerSecond?.p50
            ?? jeanTimex.runtime.commonScene.timing.particleStepsPerSecond,
        ),
        throughputRatio: null,
        throughputRatioReason: 'Valeurs séparées : le coût d’un pas PBF n’est pas celui d’un pas SPH.',
        steadyState: {
          windowCount: water2d.runtime.commonScene.acrossRuns?.steadyState?.windowCount
            ?? waterSteadyWindowCount,
          water2dSolverWallMs: water2d.runtime.commonScene.acrossRuns?.steadyState?.solverWallMs
            ?? water2d.runtime.commonScene.timing?.steadyState?.solverWallMs,
          jeanTimexSolverWallMs: jeanTimex.runtime.commonScene.acrossRuns?.steadyState?.solverWallMs
            ?? jeanTimex.runtime.commonScene.timing?.steadyState?.solverWallMs,
          water2dSolverWallMsVariation: water2d.runtime.commonScene.acrossRuns?.steadyState?.solverWallMsVariation
            ?? water2d.runtime.commonScene.timing?.steadyState?.solverWallMsVariation,
          jeanTimexSolverWallMsVariation: jeanTimex.runtime.commonScene.acrossRuns?.steadyState?.solverWallMsVariation
            ?? jeanTimex.runtime.commonScene.timing?.steadyState?.solverWallMsVariation,
          water2dGpuPassTiming: water2d.runtime.commonScene.acrossRuns?.steadyState?.gpuPassTiming
            ?? water2d.runtime.commonScene.timing?.steadyState?.gpuPassTiming,
          jeanTimexGpuPassTiming: jeanTimex.runtime.commonScene.acrossRuns?.steadyState?.gpuPassTiming
            ?? jeanTimex.runtime.commonScene.timing?.steadyState?.gpuPassTiming,
          water2dQuality: water2d.runtime.commonScene.acrossRuns?.steadyState?.quality
            ?? water2d.runtime.commonScene.timing?.steadyState?.quality,
          jeanTimexQuality: jeanTimex.runtime.commonScene.acrossRuns?.steadyState?.quality
            ?? jeanTimex.runtime.commonScene.timing?.steadyState?.quality,
        },
        finalCoreDensityAbsoluteP95: {
          water2d: round(water2d.runtime.commonScene.acrossRuns?.finalCoreDensityAbsoluteP95?.p50
            ?? water2d.runtime.commonScene.final?.densityRelativeError?.core?.absoluteRelativeError?.p95),
          jeanTimex: round(jeanTimex.runtime.commonScene.acrossRuns?.finalCoreDensityAbsoluteP95?.p50
            ?? jeanTimex.runtime.commonScene.final?.densityRelativeError?.core?.absoluteRelativeError?.p95),
        },
        finalSurfaceDensityAbsoluteP95: {
          water2d: round(water2d.runtime.commonScene.acrossRuns?.finalSurfaceDensityAbsoluteP95?.p50
            ?? water2d.runtime.commonScene.final?.densityRelativeError?.surface?.absoluteRelativeError?.p95),
          jeanTimex: round(jeanTimex.runtime.commonScene.acrossRuns?.finalSurfaceDensityAbsoluteP95?.p50
            ?? jeanTimex.runtime.commonScene.final?.densityRelativeError?.surface?.absoluteRelativeError?.p95),
        },
      } : null,
    },
  };
}
