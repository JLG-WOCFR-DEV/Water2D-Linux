/**
 * Oracle CPU APIC/PIC/FLIP 2D sur grille MAC.
 *
 * Ce module reste volontairement séparé de Sim/SimGPU : il établit le contrat
 * physique et les métriques avant toute intégration produit ou portage WebGPU.
 */

export type ParticleGridTransfer2D = 'apic' | 'pic' | 'flip';

export interface ApicContainer2D {
  minX: number;
  maxX: number;
  minY: number;
  openTopY: number;
  closedTop?: boolean;
  paddingCellsX?: number;
  paddingCellsTop?: number;
}

export interface ApicFlip2DOptions {
  container: ApicContainer2D;
  cellSize: number;
  particleRadius: number;
  particleCapacity: number;
  transfer?: ParticleGridTransfer2D;
  flipRatio?: number;
  pressureIterations?: number;
  particleSeparationIterations?: number;
  overRelaxation?: number;
  driftCompensation?: number;
  gravityX?: number;
  gravityY?: number;
  damping?: number;
}

export interface ApicParticleState2D {
  positions: ArrayLike<number>;
  velocities: ArrayLike<number>;
  affine?: ArrayLike<number>;
  particleCount?: number;
}

export interface ApicPhysicalState2D {
  particleCount: number;
  totalMass: number;
  finite: boolean;
  outsideDomain: number;
  escapedOpenTop: number;
  maximumBoundaryOvershoot: number;
  centreOfMass: { x: number; y: number };
  linearMomentum: { x: number; y: number; magnitude: number };
  orbitalAngularMomentum: number;
  kineticEnergy: number;
  potentialEnergy: number;
  mechanicalEnergy: number;
  maximumSpeed: number;
  gridDivergence: { maximumAbsolute: number; meanAbsolute: number; fluidCellCount: number };
  gridVorticity: {
    maximumAbsolute: number;
    meanAbsolute: number;
    rms: number;
    fluidCellCount: number;
  };
  particleVelocityNoise: {
    maximumResidualSpeed: number;
    meanResidualSpeed: number;
    rmsResidualSpeed: number;
    relativeKineticEnergy: number;
    particleCount: number;
  };
}

export interface ApicTransferConservation2D {
  reference: string;
  transfer: ParticleGridTransfer2D;
  particleCount: number;
  initial: ApicGridMomentum2D;
  roundTrip: ApicGridMomentum2D;
  relativeLinearMomentumError: number;
  relativeAngularMomentumError: number;
  relativeKineticEnergyChange: number;
  finite: boolean;
}

export interface ApicGridMomentum2D {
  linearX: number;
  linearY: number;
  angular: number;
  kineticEnergy: number;
}

const AIR = 0;
const FLUID = 1;
const SOLID = 2;
const EPSILON = 1e-12;

const clamp = (value: number, minimum: number, maximum: number): number => (
  Math.min(maximum, Math.max(minimum, value))
);

const finitePositive = (value: number, label: string): number => {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label} must be positive`);
  return value;
};

const integerInRange = (value: number, minimum: number, maximum: number, label: string): number => {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${label} must be an integer in [${minimum}, ${maximum}]`);
  }
  return value;
};

interface FaceStencil2D {
  indices: [number, number, number, number];
  weights: [number, number, number, number];
  gradientX: [number, number, number, number];
  gradientY: [number, number, number, number];
  x: [number, number, number, number];
  y: [number, number, number, number];
}

export class ApicFlip2D {
  readonly container: Required<ApicContainer2D>;
  readonly cellSize: number;
  readonly particleRadius: number;
  readonly particleCapacity: number;
  readonly nx: number;
  readonly ny: number;
  readonly originX: number;
  readonly originY: number;
  readonly maximumX: number;
  readonly maximumY: number;

  transfer: ParticleGridTransfer2D;
  flipRatio: number;
  pressureIterations: number;
  particleSeparationIterations: number;
  overRelaxation: number;
  driftCompensation: number;
  gravityX: number;
  gravityY: number;
  damping: number;

  particleCount = 0;
  readonly positions: Float64Array;
  readonly velocities: Float64Array;
  readonly affine: Float64Array;
  private readonly particleOnGrid: Uint8Array;

  private readonly u: Float64Array;
  private readonly v: Float64Array;
  private readonly uMass: Float64Array;
  private readonly vMass: Float64Array;
  private readonly uBeforeProjection: Float64Array;
  private readonly vBeforeProjection: Float64Array;
  private readonly uValid: Uint8Array;
  private readonly vValid: Uint8Array;
  private readonly cellType: Uint8Array;
  private readonly cellDensity: Float64Array;
  private readonly pressure: Float64Array;
  private fluidCells: number[] = [];
  private restCellDensity = 0;

  constructor(options: ApicFlip2DOptions) {
    const source = options.container;
    if (![source.minX, source.maxX, source.minY, source.openTopY].every(Number.isFinite)) {
      throw new RangeError('container coordinates must be finite');
    }
    if (source.maxX <= source.minX || source.openTopY <= source.minY) {
      throw new RangeError('container extents must be positive');
    }
    this.cellSize = finitePositive(options.cellSize, 'cellSize');
    this.particleRadius = finitePositive(options.particleRadius, 'particleRadius');
    this.particleCapacity = integerInRange(options.particleCapacity, 1, 100_000, 'particleCapacity');
    this.container = {
      ...source,
      closedTop: source.closedTop ?? false,
      paddingCellsX: integerInRange(source.paddingCellsX ?? 8, 2, 128, 'paddingCellsX'),
      paddingCellsTop: integerInRange(source.paddingCellsTop ?? 18, 2, 256, 'paddingCellsTop'),
    };
    const innerColumns = Math.max(4, Math.round((source.maxX - source.minX) / this.cellSize));
    const innerRows = Math.max(4, Math.ceil((source.openTopY - source.minY) / this.cellSize));
    this.nx = innerColumns + this.container.paddingCellsX * 2;
    this.ny = innerRows + this.container.paddingCellsTop;
    this.originX = source.minX - this.container.paddingCellsX * this.cellSize;
    this.originY = source.minY;
    this.maximumX = this.originX + this.nx * this.cellSize;
    this.maximumY = this.originY + this.ny * this.cellSize;

    this.transfer = options.transfer ?? 'apic';
    this.flipRatio = clamp(options.flipRatio ?? 0.95, 0, 1);
    this.pressureIterations = integerInRange(options.pressureIterations ?? 60, 1, 240, 'pressureIterations');
    this.particleSeparationIterations = integerInRange(
      options.particleSeparationIterations ?? 2, 0, 8, 'particleSeparationIterations',
    );
    this.overRelaxation = clamp(options.overRelaxation ?? 1.7, 1, 1.95);
    this.driftCompensation = clamp(options.driftCompensation ?? 1, 0, 4);
    this.gravityX = Number.isFinite(options.gravityX) ? options.gravityX as number : 0;
    this.gravityY = Number.isFinite(options.gravityY) ? options.gravityY as number : -12;
    this.damping = clamp(options.damping ?? 1, 0.9, 1);

    this.positions = new Float64Array(this.particleCapacity * 2);
    this.velocities = new Float64Array(this.particleCapacity * 2);
    this.affine = new Float64Array(this.particleCapacity * 4);
    this.particleOnGrid = new Uint8Array(this.particleCapacity);
    this.u = new Float64Array((this.nx + 1) * this.ny);
    this.v = new Float64Array(this.nx * (this.ny + 1));
    this.uMass = new Float64Array(this.u.length);
    this.vMass = new Float64Array(this.v.length);
    this.uBeforeProjection = new Float64Array(this.u.length);
    this.vBeforeProjection = new Float64Array(this.v.length);
    this.uValid = new Uint8Array(this.u.length);
    this.vValid = new Uint8Array(this.v.length);
    this.cellType = new Uint8Array(this.nx * this.ny);
    this.cellDensity = new Float64Array(this.cellType.length);
    this.pressure = new Float64Array(this.cellType.length);
    this.classifyStaticCells();
  }

  loadParticles(state: ApicParticleState2D): void {
    const count = state.particleCount ?? Math.floor(state.positions.length / 2);
    integerInRange(count, 1, this.particleCapacity, 'particleCount');
    if (state.positions.length < count * 2 || state.velocities.length < count * 2) {
      throw new RangeError('particle state arrays are too short');
    }
    if (state.affine && state.affine.length < count * 4) {
      throw new RangeError('affine state array is too short');
    }
    this.particleCount = count;
    this.positions.fill(0);
    this.velocities.fill(0);
    this.affine.fill(0);
    for (let i = 0; i < count * 2; i++) {
      const position = Number(state.positions[i]);
      const velocity = Number(state.velocities[i]);
      if (!Number.isFinite(position) || !Number.isFinite(velocity)) {
        throw new RangeError('particle state must be finite');
      }
      this.positions[i] = position;
      this.velocities[i] = velocity;
    }
    if (state.affine) {
      for (let i = 0; i < count * 4; i++) {
        const value = Number(state.affine[i]);
        if (!Number.isFinite(value)) throw new RangeError('affine state must be finite');
        this.affine[i] = value;
      }
    }
    this.restCellDensity = 0;
    this.enforceParticleBoundaries();
  }

  exportParticles(): { positions: Float64Array; velocities: Float64Array; affine: Float64Array; particleCount: number } {
    return {
      positions: this.positions.slice(0, this.particleCount * 2),
      velocities: this.velocities.slice(0, this.particleCount * 2),
      affine: this.affine.slice(0, this.particleCount * 4),
      particleCount: this.particleCount,
    };
  }

  setRigidRotation(omega: number, centreX: number, centreY: number): void {
    if (![omega, centreX, centreY].every(Number.isFinite)) throw new RangeError('rotation must be finite');
    for (let i = 0; i < this.particleCount; i++) {
      const x = this.positions[i * 2], y = this.positions[i * 2 + 1];
      this.velocities[i * 2] = -omega * (y - centreY);
      this.velocities[i * 2 + 1] = omega * (x - centreX);
      const offset = i * 4;
      this.affine[offset] = 0;
      this.affine[offset + 1] = -omega;
      this.affine[offset + 2] = omega;
      this.affine[offset + 3] = 0;
    }
  }

  step(dt: number): void {
    finitePositive(dt, 'dt');
    if (this.particleCount < 1) throw new Error('cannot step an empty APIC simulation');
    this.integrateParticles(dt);
    for (let iteration = 0; iteration < this.particleSeparationIterations; iteration++) {
      this.separateParticles();
      this.enforceParticleBoundaries();
    }
    this.enforceParticleBoundaries();
    this.particleToGrid();
    this.updateCellDensity();
    this.extrapolateFaces(this.u, this.uValid, true, 2);
    this.extrapolateFaces(this.v, this.vValid, false, 2);
    this.enforceGridBoundaries();
    this.uBeforeProjection.set(this.u);
    this.vBeforeProjection.set(this.v);
    this.projectPressure(dt);
    this.extrapolateFaces(this.u, this.uValid, true, 2);
    this.extrapolateFaces(this.v, this.vValid, false, 2);
    this.enforceGridBoundaries();
    this.gridToParticles();
  }

  run(steps: number, dt: number): void {
    integerInRange(steps, 0, 100_000, 'steps');
    for (let step = 0; step < steps; step++) this.step(dt);
  }

  /**
   * P→G→P→G sans force ni projection. Le moment est mesuré sur la grille MAC.
   * En APIC, il inclut la partie affine portée par chaque particule.
   */
  measureTransferRoundTrip(): ApicTransferConservation2D {
    this.particleToGrid();
    const initial = this.getGridMomentum();
    this.uBeforeProjection.set(this.u);
    this.vBeforeProjection.set(this.v);
    this.gridToParticles();
    this.particleToGrid();
    const roundTrip = this.getGridMomentum();
    const linearScale = Math.max(Math.hypot(initial.linearX, initial.linearY), 1);
    const angularScale = Math.max(Math.abs(initial.angular), 1);
    const energyScale = Math.max(Math.abs(initial.kineticEnergy), 1);
    return {
      reference: 'interior-affine-lattice-v1',
      transfer: this.transfer,
      particleCount: this.particleCount,
      initial,
      roundTrip,
      relativeLinearMomentumError: Math.hypot(
        roundTrip.linearX - initial.linearX,
        roundTrip.linearY - initial.linearY,
      ) / linearScale,
      relativeAngularMomentumError: Math.abs(roundTrip.angular - initial.angular) / angularScale,
      relativeKineticEnergyChange: (roundTrip.kineticEnergy - initial.kineticEnergy) / energyScale,
      finite: Object.values(initial).every(Number.isFinite) && Object.values(roundTrip).every(Number.isFinite),
    };
  }

  getPhysicalState(): ApicPhysicalState2D {
    let finite = true;
    let outsideDomain = 0, escapedOpenTop = 0;
    let centreX = 0, centreY = 0, momentumX = 0, momentumY = 0;
    let angular = 0, kineticEnergy = 0, potentialEnergy = 0, maximumSpeed = 0;
    let maximumBoundaryOvershoot = 0;
    const tolerance = this.cellSize * 0.05;
    for (let i = 0; i < this.particleCount; i++) {
      const x = this.positions[i * 2], y = this.positions[i * 2 + 1];
      const vx = this.velocities[i * 2], vy = this.velocities[i * 2 + 1];
      finite &&= [x, y, vx, vy].every(Number.isFinite);
      if (!this.container.closedTop && y > this.container.openTopY + tolerance) escapedOpenTop++;
      if ((y <= this.container.openTopY + tolerance
        && (x < this.container.minX - tolerance || x > this.container.maxX + tolerance))
        || y < this.container.minY - tolerance
        || (this.container.closedTop && y > this.container.openTopY + tolerance)) outsideDomain++;
      if (y <= this.container.openTopY + tolerance) {
        maximumBoundaryOvershoot = Math.max(
          maximumBoundaryOvershoot,
          this.container.minX - x,
          x - this.container.maxX,
        );
      }
      maximumBoundaryOvershoot = Math.max(maximumBoundaryOvershoot, this.container.minY - y);
      if (this.container.closedTop) {
        maximumBoundaryOvershoot = Math.max(maximumBoundaryOvershoot, y - this.container.openTopY);
      }
      centreX += x;
      centreY += y;
      momentumX += vx;
      momentumY += vy;
      angular += x * vy - y * vx;
      const speedSquared = vx * vx + vy * vy;
      kineticEnergy += 0.5 * speedSquared;
      potentialEnergy -= this.gravityX * (x - this.container.minX)
        + this.gravityY * (y - this.container.minY);
      maximumSpeed = Math.max(maximumSpeed, Math.sqrt(speedSquared));
    }
    let maximumDivergence = 0, divergenceSum = 0;
    for (const cell of this.fluidCells) {
      const ix = Math.floor(cell / this.ny), iy = cell - ix * this.ny;
      const divergence = Math.abs(
        this.u[this.uIndex(ix + 1, iy)] - this.u[this.uIndex(ix, iy)]
        + this.v[this.vIndex(ix, iy + 1)] - this.v[this.vIndex(ix, iy)]
      ) / this.cellSize;
      maximumDivergence = Math.max(maximumDivergence, divergence);
      divergenceSum += divergence;
    }
    let maximumVorticity = 0, vorticitySum = 0, vorticitySquareSum = 0, vorticityCells = 0;
    const cellVelocity = (ix: number, iy: number): { x: number; y: number } => ({
      x: 0.5 * (this.u[this.uIndex(ix, iy)] + this.u[this.uIndex(ix + 1, iy)]),
      y: 0.5 * (this.v[this.vIndex(ix, iy)] + this.v[this.vIndex(ix, iy + 1)]),
    });
    for (const cell of this.fluidCells) {
      const ix = Math.floor(cell / this.ny), iy = cell - ix * this.ny;
      if (ix < 1 || ix >= this.nx - 1 || iy < 1 || iy >= this.ny - 1) continue;
      const left = cellVelocity(ix - 1, iy), right = cellVelocity(ix + 1, iy);
      const bottom = cellVelocity(ix, iy - 1), top = cellVelocity(ix, iy + 1);
      const vorticity = (right.y - left.y - top.x + bottom.x) / (2 * this.cellSize);
      const absolute = Math.abs(vorticity);
      finite &&= Number.isFinite(vorticity);
      maximumVorticity = Math.max(maximumVorticity, absolute);
      vorticitySum += absolute;
      vorticitySquareSum += vorticity * vorticity;
      vorticityCells++;
    }
    let maximumResidualSpeed = 0, residualSpeedSum = 0, residualSquareSum = 0, noiseParticles = 0;
    if (this.fluidCells.length > 0) {
      for (let particle = 0; particle < this.particleCount; particle++) {
        if (!this.particleOnGrid[particle]) continue;
        const x = this.positions[particle * 2], y = this.positions[particle * 2 + 1];
        const smoothX = this.sampleFaceField(x, y, true).value;
        const smoothY = this.sampleFaceField(x, y, false).value;
        const residualX = this.velocities[particle * 2] - smoothX;
        const residualY = this.velocities[particle * 2 + 1] - smoothY;
        const residualSquared = residualX * residualX + residualY * residualY;
        const residualSpeed = Math.sqrt(residualSquared);
        finite &&= Number.isFinite(residualSpeed);
        maximumResidualSpeed = Math.max(maximumResidualSpeed, residualSpeed);
        residualSpeedSum += residualSpeed;
        residualSquareSum += residualSquared;
        noiseParticles++;
      }
    }
    return {
      particleCount: this.particleCount,
      totalMass: this.particleCount,
      finite,
      outsideDomain,
      escapedOpenTop,
      maximumBoundaryOvershoot,
      centreOfMass: {
        x: centreX / Math.max(this.particleCount, 1),
        y: centreY / Math.max(this.particleCount, 1),
      },
      linearMomentum: {
        x: momentumX,
        y: momentumY,
        magnitude: Math.hypot(momentumX, momentumY),
      },
      orbitalAngularMomentum: angular,
      kineticEnergy,
      potentialEnergy,
      mechanicalEnergy: kineticEnergy + potentialEnergy,
      maximumSpeed,
      gridDivergence: {
        maximumAbsolute: maximumDivergence,
        meanAbsolute: divergenceSum / Math.max(this.fluidCells.length, 1),
        fluidCellCount: this.fluidCells.length,
      },
      gridVorticity: {
        maximumAbsolute: maximumVorticity,
        meanAbsolute: vorticitySum / Math.max(vorticityCells, 1),
        rms: Math.sqrt(vorticitySquareSum / Math.max(vorticityCells, 1)),
        fluidCellCount: vorticityCells,
      },
      particleVelocityNoise: {
        maximumResidualSpeed,
        meanResidualSpeed: residualSpeedSum / Math.max(noiseParticles, 1),
        rmsResidualSpeed: Math.sqrt(residualSquareSum / Math.max(noiseParticles, 1)),
        relativeKineticEnergy: residualSquareSum / Math.max(2 * kineticEnergy, EPSILON),
        particleCount: noiseParticles,
      },
    };
  }

  getGridMomentum(): ApicGridMomentum2D {
    let linearX = 0, linearY = 0, angular = 0, kineticEnergy = 0;
    for (let ix = 0; ix <= this.nx; ix++) {
      for (let iy = 0; iy < this.ny; iy++) {
        const index = this.uIndex(ix, iy);
        const mass = this.uMass[index];
        if (mass <= 0) continue;
        const velocity = this.u[index];
        const y = this.originY + (iy + 0.5) * this.cellSize;
        linearX += mass * velocity;
        angular -= y * mass * velocity;
        kineticEnergy += 0.5 * mass * velocity * velocity;
      }
    }
    for (let ix = 0; ix < this.nx; ix++) {
      for (let iy = 0; iy <= this.ny; iy++) {
        const index = this.vIndex(ix, iy);
        const mass = this.vMass[index];
        if (mass <= 0) continue;
        const velocity = this.v[index];
        const x = this.originX + (ix + 0.5) * this.cellSize;
        linearY += mass * velocity;
        angular += x * mass * velocity;
        kineticEnergy += 0.5 * mass * velocity * velocity;
      }
    }
    return { linearX, linearY, angular, kineticEnergy };
  }

  private cellIndex(ix: number, iy: number): number { return ix * this.ny + iy; }
  private uIndex(ix: number, iy: number): number { return ix * this.ny + iy; }
  private vIndex(ix: number, iy: number): number { return ix * (this.ny + 1) + iy; }

  private staticCellType(ix: number, iy: number): number {
    if (ix < 0 || ix >= this.nx || iy < 0 || iy >= this.ny) return SOLID;
    const x = this.originX + (ix + 0.5) * this.cellSize;
    const y = this.originY + (iy + 0.5) * this.cellSize;
    if (this.container.closedTop && y > this.container.openTopY) return SOLID;
    if (y <= this.container.openTopY
      && (x < this.container.minX || x > this.container.maxX)) return SOLID;
    return AIR;
  }

  private classifyStaticCells(): void {
    for (let ix = 0; ix < this.nx; ix++) {
      for (let iy = 0; iy < this.ny; iy++) {
        this.cellType[this.cellIndex(ix, iy)] = this.staticCellType(ix, iy);
      }
    }
  }

  private faceStencil(x: number, y: number, horizontal: boolean): FaceStencil2D {
    const columns = horizontal ? this.nx + 1 : this.nx;
    const rows = horizontal ? this.ny : this.ny + 1;
    const offsetX = horizontal ? 0 : 0.5;
    const offsetY = horizontal ? 0.5 : 0;
    const gx = (x - this.originX) / this.cellSize - offsetX;
    const gy = (y - this.originY) / this.cellSize - offsetY;
    const ix0 = clamp(Math.floor(gx), 0, columns - 2);
    const iy0 = clamp(Math.floor(gy), 0, rows - 2);
    const tx = clamp(gx - ix0, 0, 1), ty = clamp(gy - iy0, 0, 1);
    const ix1 = ix0 + 1, iy1 = iy0 + 1;
    const indexOf = horizontal
      ? (ix: number, iy: number) => this.uIndex(ix, iy)
      : (ix: number, iy: number) => this.vIndex(ix, iy);
    const invH = 1 / this.cellSize;
    return {
      indices: [indexOf(ix0, iy0), indexOf(ix1, iy0), indexOf(ix1, iy1), indexOf(ix0, iy1)],
      weights: [(1 - tx) * (1 - ty), tx * (1 - ty), tx * ty, (1 - tx) * ty],
      gradientX: [-(1 - ty) * invH, (1 - ty) * invH, ty * invH, -ty * invH],
      gradientY: [-(1 - tx) * invH, -tx * invH, tx * invH, (1 - tx) * invH],
      x: [
        this.originX + (ix0 + offsetX) * this.cellSize,
        this.originX + (ix1 + offsetX) * this.cellSize,
        this.originX + (ix1 + offsetX) * this.cellSize,
        this.originX + (ix0 + offsetX) * this.cellSize,
      ],
      y: [
        this.originY + (iy0 + offsetY) * this.cellSize,
        this.originY + (iy0 + offsetY) * this.cellSize,
        this.originY + (iy1 + offsetY) * this.cellSize,
        this.originY + (iy1 + offsetY) * this.cellSize,
      ],
    };
  }

  private integrateParticles(dt: number): void {
    for (let i = 0; i < this.particleCount; i++) {
      const velocityOffset = i * 2;
      this.velocities[velocityOffset] = (this.velocities[velocityOffset] + this.gravityX * dt) * this.damping;
      this.velocities[velocityOffset + 1] = (this.velocities[velocityOffset + 1] + this.gravityY * dt) * this.damping;
      this.positions[velocityOffset] += this.velocities[velocityOffset] * dt;
      this.positions[velocityOffset + 1] += this.velocities[velocityOffset + 1] * dt;
      const affineOffset = i * 4;
      this.affine[affineOffset] *= this.damping;
      this.affine[affineOffset + 1] *= this.damping;
      this.affine[affineOffset + 2] *= this.damping;
      this.affine[affineOffset + 3] *= this.damping;
    }
  }

  private enforceParticleBoundaries(): void {
    const radius = this.particleRadius;
    for (let i = 0; i < this.particleCount; i++) {
      const offset = i * 2;
      let x = this.positions[offset], y = this.positions[offset + 1];
      let vx = this.velocities[offset], vy = this.velocities[offset + 1];
      if (y < this.container.minY + radius) {
        y = this.container.minY + radius;
        if (vy < 0) vy = 0;
      }
      if (this.container.closedTop && y > this.container.openTopY - radius) {
        y = this.container.openTopY - radius;
        if (vy > 0) vy = 0;
      }
      if (y <= this.container.openTopY + radius) {
        if (x < this.container.minX + radius) {
          x = this.container.minX + radius;
          if (vx < 0) vx = 0;
        }
        if (x > this.container.maxX - radius) {
          x = this.container.maxX - radius;
          if (vx > 0) vx = 0;
        }
      }
      this.positions[offset] = x;
      this.positions[offset + 1] = y;
      this.velocities[offset] = vx;
      this.velocities[offset + 1] = vy;
    }
  }

  private separateParticles(): void {
    const minimumDistance = this.particleRadius * 2;
    const cellSize = minimumDistance;
    const buckets = new Map<string, number[]>();
    const key = (x: number, y: number): string => `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`;
    for (let i = 0; i < this.particleCount; i++) {
      const bucketKey = key(this.positions[i * 2], this.positions[i * 2 + 1]);
      const bucket = buckets.get(bucketKey) ?? [];
      bucket.push(i);
      buckets.set(bucketKey, bucket);
    }
    for (let i = 0; i < this.particleCount; i++) {
      const x = this.positions[i * 2], y = this.positions[i * 2 + 1];
      const cx = Math.floor(x / cellSize), cy = Math.floor(y / cellSize);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (const j of buckets.get(`${cx + ox},${cy + oy}`) ?? []) {
            if (j <= i) continue;
            let dx = this.positions[j * 2] - x;
            let dy = this.positions[j * 2 + 1] - y;
            let distance = Math.hypot(dx, dy);
            if (distance >= minimumDistance) continue;
            if (distance < EPSILON) {
              const angle = ((i * 73856093 ^ j * 19349663) >>> 0) / 0xffffffff * Math.PI * 2;
              dx = Math.cos(angle);
              dy = Math.sin(angle);
              distance = 1;
            }
            const correction = (minimumDistance - distance) * 0.5 / distance;
            const moveX = dx * correction, moveY = dy * correction;
            this.positions[i * 2] -= moveX;
            this.positions[i * 2 + 1] -= moveY;
            this.positions[j * 2] += moveX;
            this.positions[j * 2 + 1] += moveY;
          }
        }
      }
    }
  }

  private particleToGrid(): void {
    this.u.fill(0); this.v.fill(0);
    this.uMass.fill(0); this.vMass.fill(0);
    this.uValid.fill(0); this.vValid.fill(0);
    this.classifyStaticCells();
    this.fluidCells = [];
    this.particleOnGrid.fill(0);
    for (let particle = 0; particle < this.particleCount; particle++) {
      const x = this.positions[particle * 2], y = this.positions[particle * 2 + 1];
      if (x < this.originX || x >= this.maximumX || y < this.originY || y >= this.maximumY) continue;
      this.particleOnGrid[particle] = 1;
      const cellX = clamp(Math.floor((x - this.originX) / this.cellSize), 0, this.nx - 1);
      const cellY = clamp(Math.floor((y - this.originY) / this.cellSize), 0, this.ny - 1);
      const cell = this.cellIndex(cellX, cellY);
      if (this.cellType[cell] !== SOLID) this.cellType[cell] = FLUID;
      const affineOffset = particle * 4;
      this.splatParticleComponent(
        x, y, this.velocities[particle * 2],
        this.affine[affineOffset], this.affine[affineOffset + 1], true,
      );
      this.splatParticleComponent(
        x, y, this.velocities[particle * 2 + 1],
        this.affine[affineOffset + 2], this.affine[affineOffset + 3], false,
      );
    }
    for (let index = 0; index < this.u.length; index++) {
      if (this.uMass[index] > EPSILON) {
        this.u[index] /= this.uMass[index];
        this.uValid[index] = 1;
      }
    }
    for (let index = 0; index < this.v.length; index++) {
      if (this.vMass[index] > EPSILON) {
        this.v[index] /= this.vMass[index];
        this.vValid[index] = 1;
      }
    }
    for (let ix = 0; ix < this.nx; ix++) {
      for (let iy = 0; iy < this.ny; iy++) {
        const cell = this.cellIndex(ix, iy);
        if (this.cellType[cell] === FLUID) this.fluidCells.push(cell);
      }
    }
    this.enforceGridBoundaries();
  }

  private splatParticleComponent(
    x: number,
    y: number,
    velocity: number,
    affineX: number,
    affineY: number,
    horizontal: boolean,
  ): void {
    const stencil = this.faceStencil(x, y, horizontal);
    const field = horizontal ? this.u : this.v;
    const mass = horizontal ? this.uMass : this.vMass;
    for (let corner = 0; corner < 4; corner++) {
      const weight = stencil.weights[corner];
      const localVelocity = this.transfer === 'apic'
        ? velocity + affineX * (stencil.x[corner] - x) + affineY * (stencil.y[corner] - y)
        : velocity;
      const index = stencil.indices[corner];
      field[index] += weight * localVelocity;
      mass[index] += weight;
    }
  }

  private updateCellDensity(): void {
    this.cellDensity.fill(0);
    for (let particle = 0; particle < this.particleCount; particle++) {
      if (!this.particleOnGrid[particle]) continue;
      const x = this.positions[particle * 2], y = this.positions[particle * 2 + 1];
      const gx = (x - this.originX) / this.cellSize - 0.5;
      const gy = (y - this.originY) / this.cellSize - 0.5;
      const ix0 = clamp(Math.floor(gx), 0, this.nx - 2);
      const iy0 = clamp(Math.floor(gy), 0, this.ny - 2);
      const tx = clamp(gx - ix0, 0, 1), ty = clamp(gy - iy0, 0, 1);
      const weights = [(1 - tx) * (1 - ty), tx * (1 - ty), tx * ty, (1 - tx) * ty];
      const cells = [
        this.cellIndex(ix0, iy0), this.cellIndex(ix0 + 1, iy0),
        this.cellIndex(ix0 + 1, iy0 + 1), this.cellIndex(ix0, iy0 + 1),
      ];
      for (let corner = 0; corner < 4; corner++) this.cellDensity[cells[corner]] += weights[corner];
    }
    if (this.restCellDensity <= 0 && this.fluidCells.length > 0) {
      this.restCellDensity = this.fluidCells.reduce((sum, cell) => sum + this.cellDensity[cell], 0)
        / this.fluidCells.length;
    }
  }

  private projectPressure(_dt: number): void {
    this.pressure.fill(0);
    for (let iteration = 0; iteration < this.pressureIterations; iteration++) {
      for (const cell of this.fluidCells) {
        const ix = Math.floor(cell / this.ny), iy = cell - ix * this.ny;
        const leftOpen = this.staticCellType(ix - 1, iy) !== SOLID ? 1 : 0;
        const rightOpen = this.staticCellType(ix + 1, iy) !== SOLID ? 1 : 0;
        const bottomOpen = this.staticCellType(ix, iy - 1) !== SOLID ? 1 : 0;
        const topOpen = this.staticCellType(ix, iy + 1) !== SOLID ? 1 : 0;
        const openFaces = leftOpen + rightOpen + bottomOpen + topOpen;
        if (openFaces === 0) continue;
        const uLeft = this.uIndex(ix, iy), uRight = this.uIndex(ix + 1, iy);
        const vBottom = this.vIndex(ix, iy), vTop = this.vIndex(ix, iy + 1);
        let divergence = this.u[uRight] - this.u[uLeft] + this.v[vTop] - this.v[vBottom];
        if (this.restCellDensity > EPSILON && this.driftCompensation > 0) {
          const compression = this.cellDensity[cell] - this.restCellDensity;
          if (compression > 0) divergence -= compression * this.driftCompensation;
        }
        const correction = -divergence / openFaces * this.overRelaxation;
        this.pressure[cell] += correction;
        this.u[uLeft] -= leftOpen * correction;
        this.u[uRight] += rightOpen * correction;
        this.v[vBottom] -= bottomOpen * correction;
        this.v[vTop] += topOpen * correction;
      }
    }
    this.enforceGridBoundaries();
  }

  private gridToParticles(): void {
    for (let particle = 0; particle < this.particleCount; particle++) {
      if (!this.particleOnGrid[particle]) continue;
      const x = this.positions[particle * 2], y = this.positions[particle * 2 + 1];
      const uSample = this.sampleFaceField(x, y, true);
      const vSample = this.sampleFaceField(x, y, false);
      const velocityOffset = particle * 2;
      if (this.transfer === 'flip') {
        const oldX = this.velocities[velocityOffset], oldY = this.velocities[velocityOffset + 1];
        const uBefore = this.sampleFaceField(x, y, true, this.uBeforeProjection).value;
        const vBefore = this.sampleFaceField(x, y, false, this.vBeforeProjection).value;
        const flipX = oldX + uSample.value - uBefore;
        const flipY = oldY + vSample.value - vBefore;
        this.velocities[velocityOffset] = uSample.value * (1 - this.flipRatio) + flipX * this.flipRatio;
        this.velocities[velocityOffset + 1] = vSample.value * (1 - this.flipRatio) + flipY * this.flipRatio;
        this.affine.fill(0, particle * 4, particle * 4 + 4);
      } else {
        this.velocities[velocityOffset] = uSample.value;
        this.velocities[velocityOffset + 1] = vSample.value;
        const affineOffset = particle * 4;
        if (this.transfer === 'apic') {
          this.affine[affineOffset] = uSample.gradientX;
          this.affine[affineOffset + 1] = uSample.gradientY;
          this.affine[affineOffset + 2] = vSample.gradientX;
          this.affine[affineOffset + 3] = vSample.gradientY;
        } else this.affine.fill(0, affineOffset, affineOffset + 4);
      }
    }
  }

  private sampleFaceField(
    x: number,
    y: number,
    horizontal: boolean,
    override?: Float64Array,
  ): { value: number; gradientX: number; gradientY: number } {
    const stencil = this.faceStencil(x, y, horizontal);
    const field = override ?? (horizontal ? this.u : this.v);
    let value = 0, gradientX = 0, gradientY = 0;
    for (let corner = 0; corner < 4; corner++) {
      const faceValue = field[stencil.indices[corner]];
      value += stencil.weights[corner] * faceValue;
      gradientX += stencil.gradientX[corner] * faceValue;
      gradientY += stencil.gradientY[corner] * faceValue;
    }
    return { value, gradientX, gradientY };
  }

  private extrapolateFaces(field: Float64Array, valid: Uint8Array, horizontal: boolean, layers: number): void {
    const columns = horizontal ? this.nx + 1 : this.nx;
    const rows = horizontal ? this.ny : this.ny + 1;
    const nextField = new Float64Array(field.length);
    const nextValid = new Uint8Array(valid.length);
    for (let layer = 0; layer < layers; layer++) {
      nextField.set(field);
      nextValid.set(valid);
      for (let ix = 0; ix < columns; ix++) {
        for (let iy = 0; iy < rows; iy++) {
          const index = horizontal ? this.uIndex(ix, iy) : this.vIndex(ix, iy);
          if (valid[index]) continue;
          let sum = 0, count = 0;
          const visit = (x: number, y: number) => {
            if (x < 0 || x >= columns || y < 0 || y >= rows) return;
            const neighbor = horizontal ? this.uIndex(x, y) : this.vIndex(x, y);
            if (!valid[neighbor]) return;
            sum += field[neighbor];
            count++;
          };
          visit(ix - 1, iy); visit(ix + 1, iy); visit(ix, iy - 1); visit(ix, iy + 1);
          if (count > 0) {
            nextField[index] = sum / count;
            nextValid[index] = 1;
          }
        }
      }
      field.set(nextField);
      valid.set(nextValid);
      this.enforceGridBoundaries();
    }
  }

  private enforceGridBoundaries(): void {
    for (let ix = 0; ix <= this.nx; ix++) {
      for (let iy = 0; iy < this.ny; iy++) {
        const left = this.staticCellType(ix - 1, iy);
        const right = this.staticCellType(ix, iy);
        if (left === SOLID || right === SOLID) this.u[this.uIndex(ix, iy)] = 0;
      }
    }
    for (let ix = 0; ix < this.nx; ix++) {
      for (let iy = 0; iy <= this.ny; iy++) {
        const bottom = this.staticCellType(ix, iy - 1);
        const top = this.staticCellType(ix, iy);
        if (bottom === SOLID || top === SOLID) this.v[this.vIndex(ix, iy)] = 0;
      }
    }
  }
}
