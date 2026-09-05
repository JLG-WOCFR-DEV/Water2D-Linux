import {
  CROSS_PROJECT_COMMON_SCENE,
  CROSS_PROJECT_PARTICLE_COUNT,
  createCommonSceneState,
} from './crossProjectBenchmarkCore.mjs';

export const APIC_SCENE_IDS = Object.freeze(['rest', 'dam-break', 'rotation', 'impact']);

const DEFINITIONS = Object.freeze({
  rest: Object.freeze({
    id: 'rest-open-top-v1',
    seed: 43,
    gravity: 12,
    layout: Object.freeze({ kind: 'flat-pool', rows: 27, columns: 106, lastRowColumns: 104 }),
  }),
  'dam-break': Object.freeze({
    id: CROSS_PROJECT_COMMON_SCENE.id,
    seed: CROSS_PROJECT_COMMON_SCENE.seed,
    gravity: CROSS_PROJECT_COMMON_SCENE.gravity,
    layout: Object.freeze({ kind: 'dam-break', ...CROSS_PROJECT_COMMON_SCENE.grid }),
  }),
  rotation: Object.freeze({
    id: 'rigid-rotation-open-top-v1',
    seed: 44,
    gravity: 0,
    angularVelocity: 0.08,
    layout: Object.freeze({ kind: 'rotating-block', columns: 65, rows: 44 }),
  }),
  impact: Object.freeze({
    id: 'slug-impact-open-top-v1',
    seed: 45,
    gravity: 12,
    impactVelocityY: -3.5,
    layout: Object.freeze({
      kind: 'pool-and-slug',
      pool: Object.freeze({ columns: 100, rows: 24 }),
      slug: Object.freeze({ columns: 23, rows: 20 }),
    }),
  }),
});

export const APIC_SCENE_CONTRACTS = Object.freeze(Object.fromEntries(
  APIC_SCENE_IDS.map(scenario => [scenario, Object.freeze({
    id: DEFINITIONS[scenario].id,
    scenario,
    particleCount: CROSS_PROJECT_PARTICLE_COUNT,
    maximumEscapedOpenTopRatio: scenario === 'dam-break' ? 0.2 : scenario === 'impact' ? 0.02 : 0,
  })]),
));

export function isQualifiedApicScene(scene) {
  const contract = APIC_SCENE_CONTRACTS[scene?.scenario];
  return Boolean(contract
    && scene?.id === contract.id
    && scene?.particleCount === contract.particleCount);
}

const rng = seed => {
  let state = Number(seed) >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
};

const perturbation = (random, jitter) => {
  const angle = random() * Math.PI * 2;
  const magnitude = (random() - 0.5) * jitter;
  return { x: Math.cos(angle) * magnitude, y: Math.sin(angle) * magnitude };
};

const appendLattice = ({ positions, velocities, offset, columns, rows, centreX, centreY, spacing, jitter,
  random, velocityX = 0, velocityY = 0 }) => {
  let particle = offset;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++, particle++) {
      const delta = perturbation(random, jitter);
      positions[particle * 2] = centreX + (column - (columns - 1) * 0.5) * spacing + delta.x;
      positions[particle * 2 + 1] = centreY + (row - (rows - 1) * 0.5) * spacing + delta.y;
      velocities[particle * 2] = velocityX;
      velocities[particle * 2 + 1] = velocityY;
    }
  }
  return particle;
};

const createRestState = (scene, definition) => {
  const positions = new Float32Array(scene.particleCount * 2);
  const velocities = new Float32Array(positions.length);
  const random = rng(definition.seed);
  const halfHeight = scene.bounds.height * 0.5;
  const radius = scene.spacing * 0.5;
  const bottom = -halfHeight + radius + scene.jitter * 0.5 + 1e-4;
  let particle = 0;
  for (let row = 0; row < definition.layout.rows; row++) {
    const columns = row === definition.layout.rows - 1
      ? definition.layout.lastRowColumns
      : definition.layout.columns;
    for (let column = 0; column < columns; column++, particle++) {
      const delta = perturbation(random, scene.jitter);
      positions[particle * 2] = (column - (columns - 1) * 0.5) * scene.spacing + delta.x;
      positions[particle * 2 + 1] = bottom + row * scene.spacing + delta.y;
    }
  }
  if (particle !== scene.particleCount) throw new Error(`repos ${particle} != ${scene.particleCount}`);
  return { positions, velocities, particleCount: particle };
};

const createRotationState = (scene, definition) => {
  const positions = new Float32Array(scene.particleCount * 2);
  const velocities = new Float32Array(positions.length);
  const random = rng(definition.seed);
  const particleCount = appendLattice({
    positions,
    velocities,
    offset: 0,
    columns: definition.layout.columns,
    rows: definition.layout.rows,
    centreX: 0,
    centreY: -0.2,
    spacing: scene.spacing,
    jitter: scene.jitter,
    random,
  });
  let centreX = 0, centreY = 0;
  for (let particle = 0; particle < particleCount; particle++) {
    centreX += positions[particle * 2];
    centreY += positions[particle * 2 + 1];
  }
  centreX /= particleCount;
  centreY /= particleCount;
  for (let particle = 0; particle < particleCount; particle++) {
    const x = positions[particle * 2] - centreX;
    const y = positions[particle * 2 + 1] - centreY;
    velocities[particle * 2] = -definition.angularVelocity * y;
    velocities[particle * 2 + 1] = definition.angularVelocity * x;
  }
  return { positions, velocities, particleCount };
};

const createImpactState = (scene, definition) => {
  const positions = new Float32Array(scene.particleCount * 2);
  const velocities = new Float32Array(positions.length);
  const random = rng(definition.seed);
  const halfHeight = scene.bounds.height * 0.5;
  const radius = scene.spacing * 0.5;
  const bottom = -halfHeight + radius + scene.jitter * 0.5 + 1e-4;
  const pool = definition.layout.pool;
  const poolCentreY = bottom + (pool.rows - 1) * scene.spacing * 0.5;
  let particle = appendLattice({
    positions,
    velocities,
    offset: 0,
    columns: pool.columns,
    rows: pool.rows,
    centreX: 0,
    centreY: poolCentreY,
    spacing: scene.spacing,
    jitter: scene.jitter,
    random,
  });
  const slug = definition.layout.slug;
  particle = appendLattice({
    positions,
    velocities,
    offset: particle,
    columns: slug.columns,
    rows: slug.rows,
    centreX: 0,
    centreY: 1.7,
    spacing: scene.spacing,
    jitter: scene.jitter,
    random,
    velocityY: definition.impactVelocityY,
  });
  if (particle !== scene.particleCount) throw new Error(`impact ${particle} != ${scene.particleCount}`);
  return { positions, velocities, particleCount: particle };
};

export function createApicSceneCase(sceneId = 'dam-break') {
  const definition = DEFINITIONS[sceneId];
  if (!definition) throw new RangeError(`scène APIC inconnue: ${sceneId}`);
  const scene = Object.freeze({
    ...CROSS_PROJECT_COMMON_SCENE,
    id: definition.id,
    seed: definition.seed,
    gravity: definition.gravity,
    // Le readback Float32 PBF peut dépasser la surface géométrique de quelques
    // pixels entre deux projections. La profondeur brute reste publiée; au-delà
    // d'un quart d'espacement, la particule est réellement hors enveloppe.
    boundaryTolerance: CROSS_PROJECT_COMMON_SCENE.spacing * 0.25,
    grid: definition.layout,
    scenario: sceneId,
    initialCondition: definition.layout.kind,
  });
  let state;
  if (sceneId === 'dam-break') state = createCommonSceneState(CROSS_PROJECT_COMMON_SCENE);
  else if (sceneId === 'rest') state = createRestState(scene, definition);
  else if (sceneId === 'rotation') state = createRotationState(scene, definition);
  else state = createImpactState(scene, definition);
  if (state.particleCount !== CROSS_PROJECT_PARTICLE_COUNT) {
    throw new Error(`population ${sceneId} ${state.particleCount} != ${CROSS_PROJECT_PARTICLE_COUNT}`);
  }
  return { scene, state };
}
