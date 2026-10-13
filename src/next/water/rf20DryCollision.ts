import { FLEX_MU, resolveDisks2 } from '../../flex';

type Vec2 = [number, number];
type Geometry = 'axial' | 'oblique';
interface Body { position: Vec2; velocity: Vec2; mass: number; radius: number }
interface State { bodies: [Body, Body]; seconds: number }

/** Frozen diagnostic fixture in legacy units; these are not qualified SI masses. */
export const RF20_DRY_COLLISION_MANIFEST = {
  protocol: 'rf20-dry-collision-precorrection-v1',
  resolverSource: 'src/flex.ts#resolveDisks2',
  durationSeconds: 2,
  dtSeconds: 1 / 120,
  steps: 240,
  intendedFirstContactSeconds: 0.5,
  radiusWorldUnits: 20,
  contactPaddingWorldUnits: 2,
  approachSpeedWorldUnitsPerSecond: 20,
  obliqueTangentialSpeedWorldUnitsPerSecond: 10,
  massRatios: [1, 2, 10],
  geometries: ['axial', 'oblique'],
  units: { length: 'legacy world unit', mass: 'diagnostic mass unit', time: 'second',
    legacyMetresPerWorldUnit: null, kilogramsPerDiagnosticMassUnit: null },
  externalActions: { gravity: 'disabled', water: 'disabled', walls: 'disabled',
    drag: 'disabled', grab: 'disabled', emittersAndDrains: 'disabled' },
  resolver: { massInputSupported: false, restitutionInputSupported: false,
    normalVelocityExchangeCoefficient: 0.52, effectiveNormalRestitution: 0.04,
    frictionMu: FLEX_MU, tangentialExchangeCoefficient: FLEX_MU * 0.35,
    relativeTangentialRetention: 1 - 2 * FLEX_MU * 0.35,
    penetrationSplit: [0.5, 0.5], minimumRadiusWorldUnits: 1, minimumDistanceWorldUnits: 1e-3 },
} as const;

function cloneState(state: State): State {
  return { seconds: state.seconds, bodies: state.bodies.map(body => ({ ...body,
    position: [...body.position], velocity: [...body.velocity] })) as [Body, Body] };
}

/** Independent f64 sum of translational invariants about the fixed world origin. */
export function measureDryCollisionState(state: State) {
  const momentum: Vec2 = [0, 0];
  let kineticEnergy = 0, orbitalAngularMomentum = 0;
  for (const body of state.bodies) {
    const [x, y] = body.position, [vx, vy] = body.velocity;
    momentum[0] += body.mass * vx;
    momentum[1] += body.mass * vy;
    kineticEnergy += 0.5 * body.mass * (vx * vx + vy * vy);
    orbitalAngularMomentum += body.mass * (x * vy - y * vx);
  }
  return { ...cloneState(state), linearMomentumDiagnosticMassWorldUnitsPerSecond: momentum,
    translationalKineticEnergyDiagnosticMassWorldUnitsSquaredPerSecondSquared: kineticEnergy,
    orbitalAngularMomentumDiagnosticMassWorldUnitsSquaredPerSecond: orbitalAngularMomentum };
}

function fixture(massRatio: number, geometry: Geometry): State {
  const angle = geometry === 'axial' ? 0 : Math.PI / 4;
  const n: Vec2 = [Math.cos(angle), Math.sin(angle)];
  const t: Vec2 = [-n[1], n[0]];
  const tangential = geometry === 'axial' ? 0 : RF20_DRY_COLLISION_MANIFEST.obliqueTangentialSpeedWorldUnitsPerSecond;
  const velocity: Vec2 = n.map((component, axis) => 20 * component - tangential * t[axis]) as Vec2;
  // Relative motion reaches the padded contact circle at t=0.5, without external force.
  const separation = n.map((component, axis) => 42 * component + velocity[axis] * 0.5) as Vec2;
  return { seconds: 0, bodies: [
    { mass: 1, radius: 20, position: [-separation[0] / 2, -separation[1] / 2], velocity },
    { mass: massRatio, radius: 20, position: [separation[0] / 2, separation[1] / 2], velocity: [0, 0] },
  ] };
}

function relativeNormalVelocity(state: State, normal: Vec2): number {
  return (state.bodies[1].velocity[0] - state.bodies[0].velocity[0]) * normal[0]
    + (state.bodies[1].velocity[1] - state.bodies[0].velocity[1]) * normal[1];
}

function runCase(massRatio: number, geometry: Geometry) {
  const state = fixture(massRatio, geometry);
  const initial = measureDryCollisionState(state);
  const series = [initial];
  let firstContact: null | {
    beforeContact: ReturnType<typeof measureDryCollisionState>;
    beforeResolution: ReturnType<typeof measureDryCollisionState>;
    afterResolution: ReturnType<typeof measureDryCollisionState>;
    normal: Vec2; observedNormalRestitution: number;
  } = null;
  let afterSeparation: ReturnType<typeof measureDryCollisionState> | null = null;
  let resolutions = 0;
  for (let step = 1; step <= RF20_DRY_COLLISION_MANIFEST.steps; step++) {
    const previous = measureDryCollisionState(state);
    state.seconds = step * RF20_DRY_COLLISION_MANIFEST.dtSeconds;
    for (const body of state.bodies) {
      body.position[0] += body.velocity[0] * RF20_DRY_COLLISION_MANIFEST.dtSeconds;
      body.position[1] += body.velocity[1] * RF20_DRY_COLLISION_MANIFEST.dtSeconds;
    }
    const [a, b] = state.bodies;
    const dx = b.position[0] - a.position[0], dy = b.position[1] - a.position[1];
    const distance = Math.hypot(dx, dy);
    const contact = distance < 42 && distance > 1e-3;
    const beforeResolution = contact ? measureDryCollisionState(state) : null;
    // Invoke the actual unmodified resolver, including its default friction and padding.
    const hit = resolveDisks2(...a.position, ...a.velocity, a.radius, ...b.position, ...b.velocity, b.radius);
    a.position = [hit.ax, hit.ay]; a.velocity = [hit.avx, hit.avy];
    b.position = [hit.bx, hit.by]; b.velocity = [hit.bvx, hit.bvy];
    const sample = measureDryCollisionState(state);
    series.push(sample);
    if (contact && beforeResolution) {
      resolutions++;
      if (!firstContact) {
        const normal: Vec2 = [dx / distance, dy / distance];
        firstContact = { beforeContact: previous, beforeResolution, afterResolution: sample, normal,
          observedNormalRestitution: -relativeNormalVelocity(state, normal)
            / relativeNormalVelocity(beforeResolution, normal) };
      }
    } else if (firstContact && !afterSeparation) afterSeparation = sample;
  }
  const final = series[series.length - 1];
  const post = afterSeparation ?? final;
  const momentumStart = initial.linearMomentumDiagnosticMassWorldUnitsPerSecond;
  const momentumEnd = post.linearMomentumDiagnosticMassWorldUnitsPerSecond;
  const residual: Vec2 = [momentumEnd[0] - momentumStart[0], momentumEnd[1] - momentumStart[1]];
  const momentumScale = state.bodies.reduce((sum, body, index) => sum + body.mass * Math.hypot(...initial.bodies[index].velocity), 0);
  const kineticStart = initial.translationalKineticEnergyDiagnosticMassWorldUnitsSquaredPerSecondSquared;
  const energyChange = post.translationalKineticEnergyDiagnosticMassWorldUnitsSquaredPerSecondSquared - kineticStart;
  const finite = series.every(sample => [
    ...sample.linearMomentumDiagnosticMassWorldUnitsPerSecond,
    sample.translationalKineticEnergyDiagnosticMassWorldUnitsSquaredPerSecondSquared,
    sample.orbitalAngularMomentumDiagnosticMassWorldUnitsSquaredPerSecond,
    ...sample.bodies.flatMap(body => [...body.position, ...body.velocity]),
  ].every(Number.isFinite));
  return { id: `${geometry}-1-to-${massRatio}`, massRatio: [1, massRatio], geometry,
    measurementStatus: finite && firstContact && afterSeparation ? 'measured' : 'invalid',
    physicsVerdict: 'not-assessed', initial, firstContact, afterSeparation, final,
    contactResolutionCount: resolutions,
    residuals: { externalImpulse: [0, 0], linearMomentum: residual,
      linearMomentumNormalization: momentumScale,
      relativeLinearMomentumNorm: Math.hypot(...residual) / momentumScale,
      translationalKineticEnergyChange: energyChange,
      relativeTranslationalKineticEnergyChange: energyChange / kineticStart,
      apparentTranslationalEnergyDissipation: -energyChange,
      orbitalAngularMomentumChange: post.orbitalAngularMomentumDiagnosticMassWorldUnitsSquaredPerSecond
        - initial.orbitalAngularMomentumDiagnosticMassWorldUnitsSquaredPerSecond }, series };
}

/** Measures six dry two-disk fixtures; never adds mass handling or configurable restitution. */
export function runRf20DryCollision() {
  const cases = RF20_DRY_COLLISION_MANIFEST.massRatios.flatMap(ratio =>
    RF20_DRY_COLLISION_MANIFEST.geometries.map(geometry => runCase(ratio, geometry)));
  return { schemaVersion: 1, measurementStatus: cases.every(result => result.measurementStatus === 'measured')
    ? 'preliminary' : 'invalid', physicsVerdict: 'not-assessed', manifest: RF20_DRY_COLLISION_MANIFEST,
  requestedRestitutionCoverage: [0, 1].map(restitution => ({ requestedRestitution: restitution,
    measurementStatus: 'unsupported', reason: 'resolveDisks2 has no restitution parameter; no replacement resolver is used.' })),
  cases, limits: [
    'Diagnostic masses label invariants only: the legacy resolver has no mass input, and the equal-radius trajectories are independent of those masses.',
    'This isolates resolveDisks2 with ballistic drift; it is not a full Sim/body, GPU or SimBackend v1 execution.',
    'The fixed 0.52 normal velocity exchange implies restitution 0.04; it is not restitution 0.52.',
    'Default friction is active; apparent translational energy dissipation includes friction and normal response without a separately closed energy budget.',
    'Angular momentum is orbital about the fixed origin; the resolver has no spin/inertia state or contact torque output, so total rigid-body angular momentum is not measured.',
    'The contact includes a two-world-unit padding and equal penetration correction; discrete resolution can occur up to one dt after the intended contact time.',
    'Legacy SI conversion, approved tolerances and RF-20 qualification remain open; no RF-24 physics correction is performed.',
  ] };
}
