/** Isolated RF-20 measurement of the historical 2D body/water exchange.
 * It calls only stepBodies: gravity and PBF transport are excluded from the
 * horizontal cases so their missing reciprocal impulse is measurable.
 */
import { S, Sim, TUNE } from '../../sim';
import { rf20LegacyRestCalibration } from './legacyRest2d';
import { RF20_MANIFEST } from './manifest';

const DT = 1 / 120;
const RADIUS_METRES = 0.08;
const SHELL_PARTICLES = 32;

export interface Rf20BodyTransferCase {
  readonly name: 'water-drives-body' | 'body-drives-water';
  readonly initialBodyVelocityMetresPerSecond: number;
  readonly initialWaterVelocityMetresPerSecond: number;
  readonly finalBodyVelocityMetresPerSecond: number;
  readonly finalWaterMomentumKilogramMetresPerSecond: number;
  readonly bodyImpulseKilogramMetresPerSecond: number;
  readonly waterImpulseKilogramMetresPerSecond: number;
  readonly internalMomentumResidualKilogramMetresPerSecond: number;
  readonly distanceToWallsMetres: number;
  readonly finite: boolean;
}

function measure(initialBodyVelocity: number, initialWaterVelocity: number): Rf20BodyTransferCase {
  const calibration = rf20LegacyRestCalibration();
  const scale = calibration.metresPerWorldUnit;
  const radius = RADIUS_METRES / scale;
  const sim = new Sim(calibration.viewportWidthWorldUnits, calibration.viewportHeightWorldUnits);
  sim.N = SHELL_PARTICLES;
  sim.hole.w = 0;
  sim.tap.on = false;
  const cx = (sim.tank.L + sim.tank.R) / 2;
  const cy = sim.tank.floor - 0.32 / scale;
  const body = sim.dropBody(1, cx, cy, radius);
  body.ratio = 0.7;
  body.vx = initialBodyVelocity / scale;
  body.vy = 0;
  const shellRadius = radius + 0.5 * S;
  for (let i = 0; i < SHELL_PARTICLES; i++) {
    const angle = 2 * Math.PI * i / SHELL_PARTICLES;
    sim.px[i] = cx + shellRadius * Math.cos(angle);
    sim.py[i] = cy + shellRadius * Math.sin(angle);
    sim.vx[i] = initialWaterVelocity / scale;
    sim.vy[i] = 0;
  }
  const bodyMass = RF20_MANIFEST.referenceDensityKgPerCubicMetre
    * Math.PI * RADIUS_METRES ** 2 * RF20_MANIFEST.twoDExtrusionDepthMetres * body.ratio;
  const waterMomentum = () => {
    let sum = 0;
    for (let i = 0; i < SHELL_PARTICLES; i++) sum += calibration.particleMassKg * sim.vx[i] * scale;
    return sum;
  };
  const waterBefore = waterMomentum();
  const bodyBefore = bodyMass * body.vx * scale;
  const distanceToWalls = Math.min(cx - radius - sim.tank.L, sim.tank.R - cx - radius,
    cy - radius - sim.tank.top, sim.tank.floor - cy - radius) * scale;
  sim.stepBodies(DT);
  const waterAfter = waterMomentum();
  const bodyAfter = bodyMass * body.vx * scale;
  const bodyImpulse = bodyAfter - bodyBefore;
  const waterImpulse = waterAfter - waterBefore;
  return {
    name: initialWaterVelocity > initialBodyVelocity ? 'water-drives-body' : 'body-drives-water',
    initialBodyVelocityMetresPerSecond: initialBodyVelocity,
    initialWaterVelocityMetresPerSecond: initialWaterVelocity,
    finalBodyVelocityMetresPerSecond: body.vx * scale,
    finalWaterMomentumKilogramMetresPerSecond: waterAfter,
    bodyImpulseKilogramMetresPerSecond: bodyImpulse,
    waterImpulseKilogramMetresPerSecond: waterImpulse,
    internalMomentumResidualKilogramMetresPerSecond: bodyImpulse + waterImpulse,
    distanceToWallsMetres: distanceToWalls,
    finite: [body.vx, body.vy, body.x, body.y, waterAfter, bodyImpulse, waterImpulse]
      .every(Number.isFinite),
  };
}

export function runRf20LegacyBodyTransfer2d() {
  const previousGravity = TUNE.grav;
  TUNE.grav = 0;
  try {
    const cases = [measure(0, 1), measure(1, 0)];
    return {
      schemaVersion: 1,
      measurementStatus: cases.every(item => item.finite && item.distanceToWallsMetres > 0)
        ? 'preliminary' as const : 'invalid' as const,
      physicsVerdict: 'not-assessed' as const,
      fixture: {
        backend: 'legacy CPU PBF 2D body step', dtSeconds: DT,
        radiusMetres: RADIUS_METRES, particleCount: SHELL_PARTICLES,
        particleMassKg: rf20LegacyRestCalibration().particleMassKg,
        bodyMassModel: 'rho * pi * radius^2 * extrusionDepth * body.ratio',
        gravityMetresPerSecondSquared: 0,
        initialShellOffsetWorldUnits: 0.5 * S,
      },
      cases,
      limits: [
        'This is one isolated body substep, not the full PBF transport or a buoyancy equilibrium.',
        'Body mass is inferred from ratio and disk area because the legacy body has no mass state.',
        'No walls or external forces act in the measured horizontal direction.',
        'The probe does not qualify RF-24, RF-20 or G-SOLVER.',
      ],
    };
  } finally {
    TUNE.grav = previousGravity;
  }
}
