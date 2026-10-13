/** Low-resolution f64 MLS-MPM fluid oracle for RF-20/21/22.
 * Its transfers follow Hu et al.'s quadratic-kernel/APIC formulation:
 * https://github.com/taichi-dev/taichi/blob/master/python/taichi/examples/simulation/mpm88.py
 * Complete grid stencils are required. Optional static, free-slip wall planes
 * split transfer channels below the rim and record reaction impulses. This
 * is not the product backend or a general CPIC implementation.
 */
import { referenceGravityFieldAcceleration } from '../../src/next/scene-v2/gravity';
import { collideExteriorBoxParticle3d, projectExteriorBoxNode3d,
  type ExteriorBox3d } from '../../src/next/mpm/exteriorBox3d';
import type { SceneDoc4 } from '../../src/next/scene-v2/types';
import { projectMpmNodalDensity2d,
  type MpmNodalProjectionResult } from './mpmNodalProjection';
import { measureMpmNodalCellDivergence3d, projectMpmNodalDivergence3d,
  type MpmNodalProjection3dResult } from './mpmNodalProjection3d';
import { projectMpmParticleDivergence3d,
  type MpmParticleDivergence3dResult } from './mpmParticleDivergence3d';
import { advanceMpmDeformationExponential3d } from './mpmDeformationExponential3d';
import { makeTankFaceConstraints3d } from './mpmTankFaceConstraint3d';
import { makeRimChannelConstraints3d } from './mpmRimChannelConstraint3d';
import { stopAtFirstTankWall3d } from './mpmTankSweep3d';

export type MpmDimension = 2 | 3;

export interface MpmReferenceConfig {
  readonly dimension: MpmDimension;
  readonly cells: readonly number[];
  readonly origin: readonly number[];
  readonly dx: number;
  readonly gravity: readonly number[];
  readonly bulkModulus: number;
  /** Preserve historical linear-J probes by default; new 3D transfer uses det(F). */
  readonly volumeUpdate?: 'linear-trace' | 'determinant';
  /** Opt-in geometric f64 integrator for the particle-divergence study. */
  readonly deformationIntegrator?: 'euler' | 'exponential';
  /** Keep the open rim node free of horizontal side-wall projection. */
  readonly openRimNode?: boolean;
  /** Research-only tank wall band; default preserves the established oracle. */
  readonly tankWallBandFactor?: number;
  /** Research-only geometry-aligned no-flux pressure condition. */
  readonly tankBoundaryMode?: 'band' | 'face';
  /** Opt-in internal normal-pressure coupling at an aligned open rim. */
  readonly rimPressureCoupling?: boolean;
  /** Diagnostic ablation of the nodal contact pass; particle contact remains active. */
  readonly tankNodalContact?: boolean;
  /** Diagnostic ablation of the tank lock in the 3D pressure passes. */
  readonly tankPressureBoundary?: boolean;
  /** Opt-in swept particle contact for finite open-tank faces in 3D. */
  readonly tankParticleSweep3d?: boolean;
  /** Validated SceneDoc4; radial fields are prescribed external forces in SI. */
  readonly radialScene?: SceneDoc4;
  readonly jBounds: readonly [number, number];
  /** Bounded research prototype; the default oracle has no density feedback. */
  readonly densityCorrection?: {
    readonly relaxationRate: number;
    readonly compressionThreshold: number;
  };
  /** Research-only 2D projection on APIC nodes; static basin walls only. */
  readonly nodalProjection?: {
    readonly relaxationFraction: number;
    readonly compressionThreshold: number;
    readonly fluidCellThreshold: number;
    readonly surfaceMask?: 'cell-mass' | 'particle-field';
  };
  /** Bounded 3D divergence prototype; pressure does not yet couple rim channels. */
  readonly nodalProjection3d?: {
    readonly fluidCellThreshold: number;
    readonly tolerance?: number;
    readonly maxIterations?: number;
  };
  /** Optional f64 follow-up constrained on the APIC gradients used by G2P. */
  readonly particleDivergenceProjection3d?: {
    readonly tolerance?: number;
    readonly maxIterations?: number;
  };
  readonly walls?: {
    readonly min: readonly number[];
    readonly max: readonly number[];
    readonly openTop: boolean;
  };
  /** One static exterior AABB for the bounded 3D rim-to-plateau oracle. */
  readonly exteriorBox?: ExteriorBox3d;
}

export interface MpmReferenceParticle {
  readonly position: readonly number[];
  readonly velocity: readonly number[];
  readonly mass: number;
  readonly restVolume: number;
  readonly J?: number;
  /** Row-major APIC velocity gradient, in s^-1. */
  readonly affine?: readonly number[];
  /** Row-major material deformation, dimensionless; identity at undeformed rest. */
  readonly deformation?: readonly number[];
}

export interface MpmReferenceState {
  readonly particles: readonly {
    readonly position: readonly number[];
    readonly velocity: readonly number[];
    readonly mass: number;
    readonly restVolume: number;
    readonly J: number;
    readonly affine: readonly number[];
    readonly deformation: readonly number[];
  }[];
  readonly mass: number;
  readonly momentum: readonly number[];
  readonly kineticEnergy: number;
  /** Center-based classification only; not reconstructed fluid volume. */
  readonly tankMass: { readonly inside: number; readonly outside: number; readonly aboveRim: number } | null;
}

export interface MpmReferenceNodeMass {
  readonly mass: Float64Array<ArrayBuffer>;
  readonly dimensions: readonly number[];
  readonly origin: readonly number[];
  readonly dx: number;
  readonly channels: number;
}

export interface MpmReferenceNodeKinematics extends MpmReferenceNodeMass {
  /** Interleaved channel-separated nodal velocity before stress or external forces. */
  readonly velocity: Float64Array<ArrayBuffer>;
}

export interface MpmReferenceStep {
  readonly dt: number;
  readonly massBefore: number;
  readonly gridMass: number;
  /** Channel 0 connects the basin to the space above an open rim; channel 1
   * is the exterior below the rim. Without walls only channel 0 exists. */
  readonly gridMassByChannel: readonly number[];
  /** Research diagnostic: both transfer channels occupying the same open-rim
   * normal node outside the tank footprint, before pressure projection. */
  readonly rimChannelOverlap?: {
    readonly activeNodes: number;
    readonly sharedMassKg: number;
    readonly potentialNormalExchangeKgMPerSecond: number;
    readonly maxNormalVelocityJumpMPerSecond: number;
  };
  readonly massAfter: number;
  readonly momentumBefore: readonly number[];
  readonly gridMomentumBeforeForce: readonly number[];
  readonly gravityImpulse: readonly number[];
  readonly radialFieldImpulse: readonly number[];
  /** Work of radial fields during the nodal force update, before wall contact. */
  readonly radialFieldWorkJoules: number;
  readonly wallImpulse: readonly number[];
  /** Same reaction split by static geometry; sums to wallImpulse per axis. */
  readonly wallImpulseByBoundary: {
    readonly tank: readonly number[];
    readonly exteriorBox: readonly number[];
  };
  readonly particleWallContacts: number;
  readonly particleContactsByBoundary: {
    readonly tank: number;
    readonly exteriorBox: number;
  };
  readonly momentumAfter: readonly number[];
  readonly momentumResidual: readonly number[];
  readonly minimumJ: number;
  readonly maximumJ: number;
  readonly densityCorrections: number;
  readonly nodalProjection: Omit<MpmNodalProjectionResult, 'velocity'> | null;
  readonly nodalProjection3d?: Omit<MpmNodalProjection3dResult, 'velocity' | 'lockedNormalOwner'>;
  readonly particleProjection3d?: Omit<MpmParticleDivergence3dResult, 'velocity'>;
  /** Exact cell operator re-measured on the final grid velocity, after APIC projection. */
  readonly finalCellDivergence3d?: { readonly maximum: number; readonly rms: number };
  readonly maximumDeformationJRelativeError: number;
}

interface Particle {
  position: number[];
  velocity: number[];
  mass: number;
  restVolume: number;
  J: number;
  affine: number[];
  deformation: number[];
}

interface NodeWeight {
  index: number;
  weight: number;
  dpos: number[];
}

const finite = (value: number, name: string) => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
};

const positive = (value: number, name: string) => {
  if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive`);
  return value;
};

function components(values: readonly number[], count: number, name: string): number[] {
  if (values.length !== count) throw new RangeError(`${name} must have ${count} components`);
  return Array.from(values, (value, axis) => finite(value, `${name}[${axis}]`));
}

function quadraticWeights(fx: number): readonly [number, number, number] {
  return [0.5 * (1.5 - fx) ** 2, 0.75 - (fx - 1) ** 2,
    0.5 * (fx - 0.5) ** 2];
}

function deformationDeterminant(values: readonly number[], dimension: MpmDimension): number {
  if (dimension === 2) return values[0] * values[3] - values[1] * values[2];
  return values[0] * (values[4] * values[8] - values[5] * values[7])
    - values[1] * (values[3] * values[8] - values[5] * values[6])
    + values[2] * (values[3] * values[7] - values[4] * values[6]);
}

export class MpmReference {
  readonly config: MpmReferenceConfig;
  readonly nodeDimensions: readonly number[];
  private particles: Particle[];
  private readonly nodeCount: number;
  private readonly channelCount: number;

  constructor(config: MpmReferenceConfig, initial: readonly MpmReferenceParticle[]) {
    const d = config.dimension;
    if (d !== 2 && d !== 3) throw new RangeError('MPM dimension must be 2 or 3');
    const cells = components(config.cells, d, 'cells');
    if (cells.some(value => !Number.isSafeInteger(value) || value < 6 || value > 128)) {
      throw new RangeError('MPM cells must be integers in [6, 128]');
    }
    const nodeDimensions = cells.map(value => value + 1);
    const nodeCount = nodeDimensions.reduce((a, b) => a * b, 1);
    if (nodeCount > 2_000_000) throw new RangeError('MPM reference grid exceeds CPU bound');
    const dx = positive(config.dx, 'dx');
    const tankWallBandFactor = config.tankWallBandFactor ?? 1;
    if (!Number.isFinite(tankWallBandFactor)
      || tankWallBandFactor <= 0 || tankWallBandFactor > 1) {
      throw new RangeError('Invalid tank wall band factor');
    }
    const origin = components(config.origin, d, 'origin');
    const gravity = components(config.gravity, d, 'gravity');
    if (config.radialScene && (config.radialScene.dimension !== d
      || gravity.some((value, axis) => value !== config.radialScene!.gravityMPerSecond2[axis])
      || d === 2 && config.radialScene.gravityMPerSecond2[2] !== 0)) {
      throw new RangeError('Radial scene dimension or global gravity differs from MPM config');
    }
    const bulkModulus = finite(config.bulkModulus, 'bulkModulus');
    if (bulkModulus < 0) throw new RangeError('bulkModulus must be nonnegative');
    if (config.volumeUpdate && config.volumeUpdate !== 'linear-trace'
      && config.volumeUpdate !== 'determinant') throw new RangeError('Invalid volume update');
    const [jMin, jMax] = config.jBounds;
    if (!(positive(jMin, 'jMin') < finite(jMax, 'jMax'))) throw new RangeError('Invalid J bounds');
    const densityCorrection = config.densityCorrection;
    if (densityCorrection) {
      if (finite(densityCorrection.relaxationRate, 'relaxationRate') < 0
        || finite(densityCorrection.compressionThreshold, 'compressionThreshold') < 0) {
        throw new RangeError('Density correction parameters must be nonnegative');
      }
    }
    if (config.nodalProjection && (d !== 2 || densityCorrection)) {
      throw new RangeError('Nodal projection needs 2D without local density feedback');
    }
    if (config.nodalProjection3d && (d !== 3 || densityCorrection || config.nodalProjection)) {
      throw new RangeError('3D nodal projection requires 3D without other density feedback');
    }
    if (config.tankBoundaryMode && config.tankBoundaryMode !== 'band'
      && config.tankBoundaryMode !== 'face') throw new RangeError('Invalid tank boundary mode');
    if (config.tankBoundaryMode === 'face' && (d !== 3 || !config.walls
      || !config.nodalProjection3d || config.tankPressureBoundary === false)) {
      throw new RangeError('Tank face mode requires 3D walls and pressure');
    }
    if (config.rimPressureCoupling && (d !== 3 || !config.walls?.openTop
      || !config.nodalProjection3d || config.tankBoundaryMode !== 'face')) {
      throw new RangeError('Rim coupling needs 3D face-mode pressure and an open tank');
    }
    if (config.particleDivergenceProjection3d && !config.nodalProjection3d) {
      throw new RangeError('Particle-divergence projection requires the 3D cell projection');
    }
    if (config.deformationIntegrator === 'exponential'
      && (d !== 3 || config.volumeUpdate !== 'determinant'
        || !config.particleDivergenceProjection3d)) {
      throw new RangeError('Exponential deformation requires determinant J and particle projection');
    }
    if (config.deformationIntegrator && config.deformationIntegrator !== 'euler'
      && config.deformationIntegrator !== 'exponential') {
      throw new RangeError('Invalid deformation integrator');
    }
    if (!initial.length || initial.length > 10_000) throw new RangeError('MPM reference particle bound');
    const walls = config.walls ? {
      min: components(config.walls.min, d, 'walls.min'),
      max: components(config.walls.max, d, 'walls.max'),
      openTop: config.walls.openTop,
    } : undefined;
    if (walls) {
      if (typeof walls.openTop !== 'boolean') throw new RangeError('walls.openTop must be boolean');
      for (let axis = 0; axis < d; axis++) {
        if (walls.min[axis] >= walls.max[axis]
          || walls.min[axis] < origin[axis] + 2 * dx
          || walls.max[axis] > origin[axis] + (cells[axis] - 2) * dx) {
          throw new RangeError(`walls on axis ${axis} need full grid margins`);
        }
      }
    }
    if (config.tankParticleSweep3d && (d !== 3 || !walls?.openTop))
      throw new RangeError('Swept tank particle contact needs an open 3D tank');
    const exteriorBox = config.exteriorBox;
    if (exteriorBox && (d !== 3 || !exteriorBox.id
      || ![0, 1, 2].every(axis => Number.isFinite(exteriorBox.min[axis])
        && Number.isFinite(exteriorBox.max[axis]) && exteriorBox.min[axis] < exteriorBox.max[axis]
        && exteriorBox.min[axis] >= origin[axis] + 2 * dx
        && exteriorBox.max[axis] <= origin[axis] + (cells[axis] - 2) * dx))) {
      throw new RangeError('Invalid exterior box for MPM oracle');
    }
    if (exteriorBox && walls) {
      const gaps = [0, 1, 2].map(axis => Math.max(0,
        walls.min[axis] - exteriorBox.max[axis],
        exteriorBox.min[axis] - walls.max[axis]));
      if (Math.hypot(...gaps) < 2 * dx) {
        throw new RangeError('Exterior box needs two grid cells of clearance from the tank');
      }
    }
    this.config = { dimension: d, cells, origin, dx, gravity, bulkModulus,
      volumeUpdate: config.volumeUpdate ?? 'linear-trace',
      deformationIntegrator: config.deformationIntegrator ?? 'euler',
      openRimNode: config.openRimNode ?? false,
      tankWallBandFactor,
      tankBoundaryMode: config.tankBoundaryMode ?? 'band',
      rimPressureCoupling: config.rimPressureCoupling ?? false,
      tankNodalContact: config.tankNodalContact ?? true,
      tankPressureBoundary: config.tankPressureBoundary ?? true,
      tankParticleSweep3d: config.tankParticleSweep3d ?? false,
      jBounds: [jMin, jMax], walls, radialScene: config.radialScene, densityCorrection,
      nodalProjection: config.nodalProjection, nodalProjection3d: config.nodalProjection3d,
      particleDivergenceProjection3d: config.particleDivergenceProjection3d,
      exteriorBox };
    this.nodeDimensions = nodeDimensions;
    this.nodeCount = nodeCount;
    this.channelCount = walls ? 2 : 1;
    this.particles = initial.map((source, index) => {
      const position = components(source.position, d, `particle ${index} position`);
      const velocity = components(source.velocity, d, `particle ${index} velocity`);
      const affine = components(source.affine ?? Array(d * d).fill(0), d * d, `particle ${index} affine`);
      const mass = positive(source.mass, `particle ${index} mass`);
      const restVolume = positive(source.restVolume, `particle ${index} restVolume`);
      const J = positive(source.J ?? 1, `particle ${index} J`);
      if (J < jMin || J > jMax) throw new RangeError(`particle ${index} J outside bounds`);
      const initialDeformation: number[] = Array.from({ length: d * d }, (_, slot) => slot % (d + 1) === 0 ? 1 : 0);
      initialDeformation[0] = J;
      const deformation = components(source.deformation ?? initialDeformation,
        d * d, `particle ${index} deformation`);
      const determinant = deformationDeterminant(deformation, d);
      if (!(determinant > 0) || Math.abs(determinant / J - 1) > 1e-6) {
        throw new RangeError(`particle ${index} deformation/J mismatch`);
      }
      return { position, velocity, affine, deformation, mass, restVolume, J };
    });
    for (const particle of this.particles) this.stencil(particle.position);
  }

  private stencil(position: readonly number[]): NodeWeight[] {
    const d = this.config.dimension, { dx, origin } = this.config;
    const base = position.map((value, axis) => Math.floor((value - origin[axis]) / dx - 0.5));
    if (base.some((value, axis) => value < 0 || value + 2 >= this.nodeDimensions[axis])) {
      throw new RangeError('MPM particle left full grid stencil');
    }
    const fx = position.map((value, axis) => (value - origin[axis]) / dx - base[axis]);
    const weights = fx.map(quadraticWeights);
    const count = d === 2 ? 9 : 27;
    const nodes: NodeWeight[] = [];
    for (let offsetCode = 0; offsetCode < count; offsetCode++) {
      let code = offsetCode, index = 0, stride = 1, weight = 1;
      const dpos = new Array<number>(d);
      for (let axis = 0; axis < d; axis++) {
        const offset = code % 3;
        code = Math.floor(code / 3);
        index += (base[axis] + offset) * stride;
        stride *= this.nodeDimensions[axis];
        weight *= weights[axis][offset];
        dpos[axis] = (offset - fx[axis]) * dx;
      }
      nodes.push({ index, weight, dpos });
    }
    return nodes;
  }

  snapshot(): MpmReferenceState {
    const d = this.config.dimension, momentum = Array<number>(d).fill(0);
    let mass = 0, kineticEnergy = 0;
    const tankMass = this.config.walls ? { inside: 0, outside: 0, aboveRim: 0 } : null;
    for (const particle of this.particles) {
      mass += particle.mass;
      let speedSquared = 0;
      for (let axis = 0; axis < d; axis++) {
        momentum[axis] += particle.mass * particle.velocity[axis];
        speedSquared += particle.velocity[axis] ** 2;
      }
      kineticEnergy += 0.5 * particle.mass * speedSquared;
      if (tankMass && this.config.walls) {
        const inside = particle.position.every((value, axis) => value >= this.config.walls!.min[axis]
          && value <= this.config.walls!.max[axis]);
        tankMass[inside ? 'inside' : 'outside'] += particle.mass;
        if (particle.position[1] > this.config.walls.max[1]) tankMass.aboveRim += particle.mass;
      }
    }
    return { particles: this.particles.map(particle => ({
      position: [...particle.position], velocity: [...particle.velocity],
      mass: particle.mass, restVolume: particle.restVolume, J: particle.J,
      affine: [...particle.affine], deformation: [...particle.deformation],
    })), mass, momentum, kineticEnergy, tankMass };
  }

  private wallActiveAt(position: readonly number[], axis: number, node = false): boolean {
    const walls = this.config.walls;
    if (!walls) return false;
    if (axis === 1) {
      return position.every((value, other) => other === 1
        || (value >= walls.min[other] && value <= walls.max[other]));
    }
    return position[1] >= walls.min[1]
      && (node && walls.openTop && this.config.openRimNode
        ? position[1] < walls.max[1] : position[1] <= walls.max[1]);
  }

  private channelFor(position: readonly number[]): number {
    const walls = this.config.walls;
    if (!walls || (walls.openTop && position[1] > walls.max[1])) return 0;
    return position.every((value, axis) => value >= walls.min[axis] && value <= walls.max[axis]) ? 0 : 1;
  }

  private nodePosition(index: number): number[] {
    const result = new Array<number>(this.config.dimension);
    let remainder = index;
    for (let axis = 0; axis < result.length; axis++) {
      const coordinate = remainder % this.nodeDimensions[axis];
      remainder = Math.floor(remainder / this.nodeDimensions[axis]);
      result[axis] = this.config.origin[axis] + coordinate * this.config.dx;
    }
    return result;
  }

  /** Particle-centered density from the same channel-separated quadratic splat.
   * Ratios near a free surface include kernel support outside the liquid, so
   * this is a local diagnostic rather than a reconstructed occupied volume. */
  densityRatios(): number[] {
    const stencils = this.particles.map(particle => this.stencil(particle.position));
    const channels = this.particles.map(particle => this.channelFor(particle.position));
    return this.sampleDensityRatios(stencils, channels);
  }

  /** Current P2G mass on the actual quadratic MPM node lattice, without
   * advancing time. Channels keep the basin/exterior split when walls exist. */
  nodeMassSnapshot(): MpmReferenceNodeMass {
    const mass = new Float64Array(this.nodeCount * this.channelCount);
    for (const particle of this.particles) {
      const channel = this.channelFor(particle.position);
      for (const node of this.stencil(particle.position)) {
        mass[node.index * this.channelCount + channel] += node.weight * particle.mass;
      }
    }
    return { mass, dimensions: this.nodeDimensions, origin: this.config.origin,
      dx: this.config.dx, channels: this.channelCount };
  }

  /** Kinematic P2G state on the same quadratic/APIC stencils as step(). This
   * omits constitutive stress and gravity, so callers must account for them. */
  nodeKinematicSnapshot(): MpmReferenceNodeKinematics {
    const mass = new Float64Array(this.nodeCount * this.channelCount);
    const momentum = new Float64Array(mass.length * this.config.dimension);
    const d = this.config.dimension;
    for (const particle of this.particles) {
      const channel = this.channelFor(particle.position);
      for (const node of this.stencil(particle.position)) {
        const slot = node.index * this.channelCount + channel;
        const weightedMass = node.weight * particle.mass;
        mass[slot] += weightedMass;
        for (let row = 0; row < d; row++) {
          let velocity = particle.velocity[row];
          for (let column = 0; column < d; column++) {
            velocity += particle.affine[row * d + column] * node.dpos[column];
          }
          momentum[slot * d + row] += weightedMass * velocity;
        }
      }
    }
    const velocity = new Float64Array(momentum.length);
    for (let slot = 0; slot < mass.length; slot++) {
      if (mass[slot] <= 0) continue;
      for (let axis = 0; axis < d; axis++) {
        velocity[slot * d + axis] = momentum[slot * d + axis] / mass[slot];
      }
    }
    return { mass, velocity, dimensions: this.nodeDimensions,
      origin: this.config.origin, dx: this.config.dx, channels: this.channelCount };
  }

  private sampleDensityRatios(stencils: readonly NodeWeight[][], channels: readonly number[]): number[] {
    const gridMass = new Float64Array(this.nodeCount * this.channelCount);
    for (let p = 0; p < this.particles.length; p++) {
      for (const node of stencils[p]) {
        gridMass[node.index * this.channelCount + channels[p]] += node.weight * this.particles[p].mass;
      }
    }
    const cellVolume = this.config.dx ** this.config.dimension;
    return this.particles.map((particle, p) => {
      let sampledMass = 0;
      for (const node of stencils[p]) {
        sampledMass += node.weight * gridMass[node.index * this.channelCount + channels[p]];
      }
      return sampledMass * particle.restVolume / (cellVolume * particle.mass);
    });
  }

  step(dt: number): MpmReferenceStep {
    positive(dt, 'dt');
    const d = this.config.dimension, { dx, gravity, bulkModulus, jBounds } = this.config;
    const before = this.snapshot();
    const stencils = this.particles.map(particle => this.stencil(particle.position));
    const channels = this.particles.map(particle => this.channelFor(particle.position));
    const densityCorrection = this.config.densityCorrection;
    const densityRatios = densityCorrection ? this.sampleDensityRatios(stencils, channels) : null;
    const relaxation = densityCorrection ? 1 - Math.exp(-densityCorrection.relaxationRate * dt) : 0;
    let densityCorrections = 0;
    const pressureJ = this.particles.map((particle, p) => {
      const ratio = densityRatios?.[p] ?? 0;
      if (!densityCorrection || ratio <= 1 + densityCorrection.compressionThreshold) return particle.J;
      const targetJ = 1 / ratio;
      if (targetJ < jBounds[0]) throw new RangeError(`MPM particle ${p} density target outside J bounds`);
      densityCorrections++;
      return particle.J + relaxation * (targetJ - particle.J);
    });
    const gridMass = new Float64Array(this.nodeCount * this.channelCount);
    const gridMomentum = new Float64Array(gridMass.length * d);
    const stressScale = -dt * 4 / (dx * dx);
    for (let p = 0; p < this.particles.length; p++) {
      const particle = this.particles[p];
      const pressureImpulse = stressScale * particle.restVolume * bulkModulus * (pressureJ[p] - 1);
      for (const node of stencils[p]) {
        const slot = node.index * this.channelCount + channels[p];
        gridMass[slot] += node.weight * particle.mass;
        for (let row = 0; row < d; row++) {
          let affineImpulse = pressureImpulse * node.dpos[row];
          for (let column = 0; column < d; column++) {
            affineImpulse += particle.mass * particle.affine[row * d + column] * node.dpos[column];
          }
          gridMomentum[slot * d + row] += node.weight
            * (particle.mass * particle.velocity[row] + affineImpulse);
        }
      }
    }
    const gridMomentumBeforeForce = Array<number>(d).fill(0);
    const wallImpulse = Array<number>(d).fill(0);
    const tankWallImpulse = Array<number>(d).fill(0);
    const exteriorBoxWallImpulse = Array<number>(d).fill(0);
    const radialFieldImpulse = Array<number>(d).fill(0);
    let radialFieldWorkJoules = 0;
    const gridMassByChannel = Array<number>(this.channelCount).fill(0);
    let massOnGrid = 0;
    for (let slot = 0; slot < gridMass.length; slot++) {
      massOnGrid += gridMass[slot];
      const channel = slot % this.channelCount;
      gridMassByChannel[channel] += gridMass[slot];
      for (let axis = 0; axis < d; axis++) gridMomentumBeforeForce[axis] += gridMomentum[slot * d + axis];
      if (gridMass[slot] <= 0) continue;
      const nodePosition = this.config.walls || this.config.radialScene || this.config.exteriorBox
        ? this.nodePosition(Math.floor(slot / this.channelCount)) : null;
      const radial = Array<number>(d).fill(0);
      if (this.config.radialScene && nodePosition) {
        const position = (d === 2 ? [...nodePosition, 0] : nodePosition) as [number, number, number];
        for (const field of this.config.radialScene.gravityFields) {
          // Exterior transfer slots must not receive tank-only force through
          // a grid node that happens to lie just inside the wall.
          if (channel === 1 && !field.affectOutsideTank) continue;
          const acceleration = referenceGravityFieldAcceleration(field, this.config.radialScene, position, 'fluid');
          for (let axis = 0; axis < d; axis++) radial[axis] += acceleration[axis];
        }
      }
      for (let axis = 0; axis < d; axis++) {
        const oldVelocity = gridMomentum[slot * d + axis] / gridMass[slot];
        const unbounded = oldVelocity + dt * (gravity[axis] + radial[axis]);
        const fieldImpulse = gridMass[slot] * dt * radial[axis];
        radialFieldImpulse[axis] += fieldImpulse;
        radialFieldWorkJoules += fieldImpulse * (oldVelocity + 0.5 * dt * (gravity[axis] + radial[axis]));
        let bounded = unbounded;
        const walls = this.config.walls;
        if (walls && this.config.tankBoundaryMode !== 'face'
          && this.config.tankNodalContact && nodePosition
          && this.wallActiveAt(nodePosition, axis, true)) {
          const wallBand = dx * this.config.tankWallBandFactor!;
          const atLower = Math.abs(nodePosition[axis] - walls.min[axis]) <= wallBand;
          const atUpper = Math.abs(nodePosition[axis] - walls.max[axis]) <= wallBand;
          if (atLower && (channel === 0 ? bounded < 0 : bounded > 0)) bounded = 0;
          if (atUpper && !(axis === 1 && walls.openTop)
            && (channel === 0 ? bounded > 0 : bounded < 0)) bounded = 0;
        }
        const impulse = gridMass[slot] * (bounded - unbounded);
        wallImpulse[axis] += impulse;
        tankWallImpulse[axis] += impulse;
        gridMomentum[slot * d + axis] = bounded;
      }
      const exteriorBox = this.config.exteriorBox;
      if (exteriorBox && nodePosition) {
        const projected = projectExteriorBoxNode3d(exteriorBox,
          [nodePosition[0], nodePosition[1], nodePosition[2]],
          [gridMomentum[slot * d], gridMomentum[slot * d + 1], gridMomentum[slot * d + 2]],
          gridMass[slot], dx);
        if (!projected.ok) throw new RangeError(projected.detail);
        for (let axis = 0; axis < 3; axis++) {
          const impulse = projected.value.impulseKgMPerSecond[axis];
          wallImpulse[axis] += impulse;
          exteriorBoxWallImpulse[axis] += impulse;
          gridMomentum[slot * d + axis] = projected.value.velocityMPerSecond[axis];
        }
      }
    }
    let rimChannelOverlap: MpmReferenceStep['rimChannelOverlap'];
    const rimWalls = this.config.walls;
    if (d === 3 && this.channelCount === 2 && rimWalls) {
      const rimCoordinate = (rimWalls.max[1] - this.config.origin[1]) / dx;
      const rimY = Math.round(rimCoordinate);
      if (Math.abs(rimCoordinate - rimY) <= 1e-9) {
        let activeNodes = 0, sharedMassKg = 0;
        let potentialNormalExchangeKgMPerSecond = 0;
        let maxNormalVelocityJumpMPerSecond = 0;
        for (let z = 0; z < this.nodeDimensions[2]; z++) for (let x = 0; x < this.nodeDimensions[0]; x++) {
          const px = this.config.origin[0] + x * dx;
          const pz = this.config.origin[2] + z * dx;
          if (px >= rimWalls.min[0] && px <= rimWalls.max[0]
            && pz >= rimWalls.min[2] && pz <= rimWalls.max[2]) continue;
          const node = (z * this.nodeDimensions[1] + rimY) * this.nodeDimensions[0] + x;
          const first = 2 * node, second = first + 1;
          const m0 = gridMass[first], m1 = gridMass[second];
          if (m0 <= 0 || m1 <= 0) continue;
          const sharedMass = m0 * m1 / (m0 + m1);
          const jump = Math.abs(gridMomentum[3 * first + 1] - gridMomentum[3 * second + 1]);
          activeNodes++;
          sharedMassKg += sharedMass;
          potentialNormalExchangeKgMPerSecond += sharedMass * jump;
          maxNormalVelocityJumpMPerSecond = Math.max(maxNormalVelocityJumpMPerSecond, jump);
        }
        rimChannelOverlap = { activeNodes, sharedMassKg,
          potentialNormalExchangeKgMPerSecond, maxNormalVelocityJumpMPerSecond };
      }
    }
    let nodalProjection: Omit<MpmNodalProjectionResult, 'velocity'> | null = null;
    if (this.config.nodalProjection) {
      if (this.channelCount === 2 && channels.some(channel => channel !== 0)) {
        throw new RangeError('Nodal projection prototype cannot include exterior particles');
      }
      const nodeMass = new Float64Array(this.nodeCount);
      const nodeVelocity = new Float64Array(this.nodeCount * 2);
      for (let node = 0; node < this.nodeCount; node++) {
        nodeMass[node] = gridMass[node * this.channelCount];
        nodeVelocity[2 * node] = gridMomentum[2 * node * this.channelCount];
        nodeVelocity[2 * node + 1] = gridMomentum[2 * node * this.channelCount + 1];
      }
      const walls = this.config.walls;
      const result = projectMpmNodalDensity2d({
        nodeWidth: this.nodeDimensions[0], nodeHeight: this.nodeDimensions[1],
        origin: [this.config.origin[0], this.config.origin[1]], dx, dt,
        particles: this.particles, nodeMass,
        nodeVelocity, ...this.config.nodalProjection,
        walls: walls ? { min: [walls.min[0], walls.min[1]],
          max: [walls.max[0], walls.max[1]], openTop: walls.openTop } : undefined,
      });
      for (let node = 0; node < this.nodeCount; node++) {
        gridMomentum[2 * node * this.channelCount] = result.velocity[2 * node];
        gridMomentum[2 * node * this.channelCount + 1] = result.velocity[2 * node + 1];
      }
      for (let axis = 0; axis < d; axis++) {
        wallImpulse[axis] += result.wallImpulse[axis];
        tankWallImpulse[axis] += result.wallImpulse[axis];
      }
      const { velocity: _velocity, ...metrics } = result;
      nodalProjection = metrics;
    }
    let nodalProjection3d: Omit<MpmNodalProjection3dResult,
      'velocity' | 'lockedNormalOwner'> | undefined;
    let particleProjection3d: Omit<MpmParticleDivergence3dResult, 'velocity'> | undefined;
    let finalCellDivergence3d: MpmReferenceStep['finalCellDivergence3d'];
    if (this.config.nodalProjection3d) {
      const walls = this.config.walls;
      const tankFaceConstraints = walls && this.config.tankBoundaryMode === 'face'
        ? makeTankFaceConstraints3d({
          nodeDimensions: [this.nodeDimensions[0], this.nodeDimensions[1], this.nodeDimensions[2]],
          origin: [this.config.origin[0], this.config.origin[1], this.config.origin[2]],
          dx, channels: this.channelCount as 1 | 2,
          walls: { min: [walls.min[0], walls.min[1], walls.min[2]],
            max: [walls.max[0], walls.max[1], walls.max[2]], openTop: walls.openTop },
        }) : undefined;
      const rimChannelConstraints = walls && this.config.rimPressureCoupling
        ? makeRimChannelConstraints3d({
          nodeDimensions: [this.nodeDimensions[0], this.nodeDimensions[1], this.nodeDimensions[2]],
          origin: [this.config.origin[0], this.config.origin[1], this.config.origin[2]],
          dx, nodeMass: gridMass,
          walls: { min: [walls.min[0], walls.min[1], walls.min[2]],
            max: [walls.max[0], walls.max[1], walls.max[2]], openTop: walls.openTop },
        }) : undefined;
      const result = projectMpmNodalDivergence3d({
        nodeDimensions: [this.nodeDimensions[0], this.nodeDimensions[1], this.nodeDimensions[2]],
        origin: [this.config.origin[0], this.config.origin[1], this.config.origin[2]],
        dx, channels: this.channelCount as 1 | 2,
        particles: this.particles.map((particle, index) => ({
          position: particle.position, mass: particle.mass, restVolume: particle.restVolume,
          channel: channels[index] })),
        nodeMass: gridMass, nodeVelocity: gridMomentum,
        ...this.config.nodalProjection3d,
        walls: walls && this.config.tankPressureBoundary ? { min: [walls.min[0], walls.min[1], walls.min[2]],
          max: [walls.max[0], walls.max[1], walls.max[2]], openTop: walls.openTop } : undefined,
        exteriorBox: this.config.exteriorBox,
        tankWallBandFactor: this.config.tankWallBandFactor,
        tankFaceConstraints, rimChannelConstraints,
      });
      gridMomentum.set(result.velocity);
      for (let axis = 0; axis < 3; axis++) {
        wallImpulse[axis] += result.wallImpulse[axis];
        tankWallImpulse[axis] += result.wallImpulseByBoundary.tank[axis];
        exteriorBoxWallImpulse[axis] += result.wallImpulseByBoundary.exteriorBox[axis];
      }
      const { velocity: _velocity, lockedNormalOwner: _lockedNormalOwner,
        ...metrics } = result;
      nodalProjection3d = metrics;
      if (this.config.particleDivergenceProjection3d) {
        const particleResult = projectMpmParticleDivergence3d({
          nodeDimensions: [this.nodeDimensions[0], this.nodeDimensions[1], this.nodeDimensions[2]],
          origin: [this.config.origin[0], this.config.origin[1], this.config.origin[2]],
          dx, channels: this.channelCount as 1 | 2,
          particles: this.particles.map((particle, index) => ({
            position: particle.position, channel: channels[index] })),
          nodeMass: gridMass, nodeVelocity: gridMomentum,
          lockedNormalOwner: result.lockedNormalOwner,
          tankFaceConstraints, rimChannelConstraints,
          ...this.config.particleDivergenceProjection3d,
        });
        gridMomentum.set(particleResult.velocity);
        for (let axis = 0; axis < 3; axis++) {
          wallImpulse[axis] += particleResult.wallImpulse[axis];
          tankWallImpulse[axis] += particleResult.wallImpulseByBoundary.tank[axis];
          exteriorBoxWallImpulse[axis] += particleResult.wallImpulseByBoundary.exteriorBox[axis];
        }
        const { velocity: _particleVelocity, ...particleMetrics } = particleResult;
        particleProjection3d = particleMetrics;
      }
      finalCellDivergence3d = measureMpmNodalCellDivergence3d({
        nodeDimensions: [this.nodeDimensions[0], this.nodeDimensions[1], this.nodeDimensions[2]],
        dx, channels: this.channelCount as 1 | 2,
        fluidMask: result.fluidMask, velocity: gridMomentum,
      });
    }
    const updated: Particle[] = [];
    let minimumJ = Infinity, maximumJ = -Infinity;
    let maximumDeformationJRelativeError = 0;
    let particleWallContacts = 0;
    let tankParticleContacts = 0;
    let exteriorBoxParticleContacts = 0;
    for (let p = 0; p < this.particles.length; p++) {
      const particle = this.particles[p];
      const velocity = Array<number>(d).fill(0), affine = Array<number>(d * d).fill(0);
      for (const node of stencils[p]) {
        const slot = node.index * this.channelCount + channels[p];
        for (let row = 0; row < d; row++) {
          const gridVelocity = gridMomentum[slot * d + row];
          velocity[row] += node.weight * gridVelocity;
          for (let column = 0; column < d; column++) {
            affine[row * d + column] += 4 * node.weight * gridVelocity * node.dpos[column] / (dx * dx);
          }
        }
      }
      const position = particle.position.map((value, axis) => value + dt * velocity[axis]);
      const walls = this.config.walls;
      if (walls) {
        if (d === 3 && this.config.tankParticleSweep3d) {
          const contact = stopAtFirstTankWall3d({
            start: [particle.position[0], particle.position[1], particle.position[2]],
            end: [position[0], position[1], position[2]], dt, mass: particle.mass,
            walls: { min: [walls.min[0], walls.min[1], walls.min[2]],
              max: [walls.max[0], walls.max[1], walls.max[2]],
              openTop: walls.openTop },
          });
          if (contact.hit) {
            for (let axis = 0; axis < 3; axis++) {
              position[axis] = contact.position[axis];
              velocity[axis] = contact.velocity[axis];
              wallImpulse[axis] += contact.impulseOnFluid[axis];
              tankWallImpulse[axis] += contact.impulseOnFluid[axis];
            }
            particleWallContacts++;
            tankParticleContacts++;
          }
        } else {
          for (let axis = 0; axis < d; axis++) {
            if (!this.wallActiveAt(particle.position, axis)
              || !this.wallActiveAt(position, axis)) continue;
            const lowerOut = particle.position[axis] >= walls.min[axis] && position[axis] < walls.min[axis];
            const lowerIn = particle.position[axis] < walls.min[axis] && position[axis] >= walls.min[axis];
            const lowerCrossed = lowerOut || lowerIn;
            const upperCrossed = !(axis === 1 && walls.openTop)
              && ((particle.position[axis] <= walls.max[axis] && position[axis] > walls.max[axis])
                || (particle.position[axis] > walls.max[axis] && position[axis] <= walls.max[axis]));
            if (!lowerCrossed && !upperCrossed) continue;
            const originalSide = particle.position[axis];
            const plane = lowerCrossed ? walls.min[axis] : walls.max[axis];
            position[axis] = originalSide < plane ? plane - dx * 1e-6
              : originalSide > plane ? plane + dx * 1e-6 : plane;
            const oldVelocity = velocity[axis];
            velocity[axis] = 0;
            const impulse = -particle.mass * oldVelocity;
            wallImpulse[axis] += impulse;
            tankWallImpulse[axis] += impulse;
            particleWallContacts++;
            tankParticleContacts++;
          }
        }
      }
      if (this.config.exteriorBox) {
        const contact = collideExteriorBoxParticle3d(this.config.exteriorBox,
          [particle.position[0], particle.position[1], particle.position[2]],
          [position[0], position[1], position[2]],
          [velocity[0], velocity[1], velocity[2]], particle.mass, dx);
        if (!contact.ok) throw new RangeError(contact.detail);
        for (let axis = 0; axis < 3; axis++) {
          position[axis] = contact.value.positionMetres[axis];
          velocity[axis] = contact.value.velocityMPerSecond[axis];
          const impulse = contact.value.impulseKgMPerSecond[axis];
          wallImpulse[axis] += impulse;
          exteriorBoxWallImpulse[axis] += impulse;
        }
        if (contact.value.face) {
          particleWallContacts++;
          exteriorBoxParticleContacts++;
        }
      }
      let trace = 0;
      for (let axis = 0; axis < d; axis++) trace += affine[axis * d + axis];
      const deformation = this.config.deformationIntegrator === 'exponential'
        ? advanceMpmDeformationExponential3d(affine, particle.deformation, dt)
        : Array<number>(d * d).fill(0);
      if (this.config.deformationIntegrator !== 'exponential') {
        for (let row = 0; row < d; row++) for (let column = 0; column < d; column++) {
          let value = particle.deformation[row * d + column];
          for (let axis = 0; axis < d; axis++) {
            value += dt * affine[row * d + axis] * particle.deformation[axis * d + column];
          }
          deformation[row * d + column] = value;
        }
      }
      const determinant = deformationDeterminant(deformation, d);
      if (!Number.isFinite(determinant) || determinant <= 0) {
        throw new RangeError(`MPM particle ${p} inverted material deformation`);
      }
      const J = this.config.volumeUpdate === 'determinant'
        ? determinant : pressureJ[p] * (1 + dt * trace);
      if (!Number.isFinite(J) || J < jBounds[0] || J > jBounds[1]) {
        throw new RangeError(`MPM particle ${p} J outside bounds after step`);
      }
      maximumDeformationJRelativeError = Math.max(maximumDeformationJRelativeError,
        Math.abs(determinant / J - 1));
      this.stencil(position);
      minimumJ = Math.min(minimumJ, J); maximumJ = Math.max(maximumJ, J);
      updated.push({ ...particle, position, velocity, affine, deformation, J });
    }
    this.particles = updated;
    const after = this.snapshot();
    const gravityImpulse = gravity.map(value => dt * before.mass * value);
    return { dt, massBefore: before.mass, gridMass: massOnGrid, gridMassByChannel,
      ...(rimChannelOverlap ? { rimChannelOverlap } : {}),
      massAfter: after.mass,
      momentumBefore: before.momentum, gridMomentumBeforeForce,
      gravityImpulse, radialFieldImpulse, radialFieldWorkJoules, wallImpulse,
      wallImpulseByBoundary: { tank: tankWallImpulse, exteriorBox: exteriorBoxWallImpulse },
      particleWallContacts,
      particleContactsByBoundary: { tank: tankParticleContacts,
        exteriorBox: exteriorBoxParticleContacts },
      momentumAfter: after.momentum,
      momentumResidual: after.momentum.map((value, axis) => value - before.momentum[axis]
        - gravityImpulse[axis] - radialFieldImpulse[axis] - wallImpulse[axis]),
      minimumJ, maximumJ, densityCorrections, nodalProjection,
      ...(nodalProjection3d ? { nodalProjection3d } : {}),
      ...(particleProjection3d ? { particleProjection3d } : {}),
      ...(finalCellDivergence3d ? { finalCellDivergence3d } : {}),
      maximumDeformationJRelativeError };
  }
}
