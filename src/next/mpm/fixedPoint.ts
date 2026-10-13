/** Conservative admission for the RF-21 2D P2G spike. All bounds are per node. */
export interface MpmP2gLimits {
  particleCapacity: number;
  /** Maximum positive-weight contributors to one node; enforced by a GPU count pass. */
  nodeOccupancyMax?: number;
  massMax: number;
  speedMax: number;
  affineMax: number;
  restVolumeMax: number;
  bulkModulus: number;
  jBounds: readonly [number, number];
  dx: number;
  dt: number;
}

export interface MpmFixedPointPlan {
  nodeOccupancyMax: number;
  massScale: number;
  momentumScale: number;
  massAbsolutePerNode: number;
  momentumAbsolutePerNode: number;
  /** Conservative integer-rounding error per node, before f32 arithmetic error. */
  massQuantizationError: number;
  momentumQuantizationError: number;
}

export interface MpmP2gParticle {
  position: readonly [number, number];
  velocity: readonly [number, number];
  mass: number;
  restVolume: number;
  J: number;
  affine: readonly [number, number, number, number];
}

export interface MpmP2gFixture {
  width: number;
  height: number;
  origin: readonly [number, number];
  gravity: readonly [number, number];
  walls?: { readonly min: readonly [number, number];
    readonly max: readonly [number, number]; readonly openTop: boolean };
  limits: MpmP2gLimits;
  particles: readonly MpmP2gParticle[];
}

const I32_MAX = 2_147_483_647;
const requireFinite = (value: number, label: string, positive = true) => {
  if (!Number.isFinite(value) || (positive ? value <= 0 : value < 0)) {
    throw new RangeError(`${label} must be ${positive ? 'positive' : 'nonnegative'} and finite`);
  }
};

function scaleFor(absolutePerNode: number, maximumContribution: number, count: number): number {
  // Fourfold headroom covers f32 evaluation/rounding before i32 conversion.
  // Keep each f32 contribution below 2^23 so integer rounding still has
  // sub-unit spacing, even when the integer atomic node sum is much larger.
  for (let exponent = 40; exponent >= 0; exponent--) {
    const scale = 2 ** exponent;
    if (maximumContribution * scale + 1 < 2 ** 23
      && 4 * (absolutePerNode * scale + 9 * count) < I32_MAX) return scale;
  }
  throw new RangeError('P2G i32 atomic capacity exceeded even at unit scale');
}

export function createMpmFixedPointPlan(limits: MpmP2gLimits): MpmFixedPointPlan {
  const { particleCapacity, massMax, speedMax, affineMax, restVolumeMax,
    bulkModulus, jBounds: [jMin, jMax], dx, dt } = limits;
  if (!Number.isSafeInteger(particleCapacity) || particleCapacity < 1
    || particleCapacity > 0xffff_ffff) {
    throw new RangeError('particleCapacity must fit a positive u32');
  }
  const count = limits.nodeOccupancyMax ?? particleCapacity;
  if (!Number.isSafeInteger(count) || count < 1 || count > particleCapacity) {
    throw new RangeError('nodeOccupancyMax must be in [1, particleCapacity]');
  }
  requireFinite(massMax, 'massMax');
  requireFinite(speedMax, 'speedMax', false);
  requireFinite(affineMax, 'affineMax', false);
  requireFinite(restVolumeMax, 'restVolumeMax');
  requireFinite(bulkModulus, 'bulkModulus', false);
  requireFinite(jMin, 'jMin');
  requireFinite(jMax, 'jMax');
  if (jMin >= jMax) throw new RangeError('Invalid J bounds');
  requireFinite(dx, 'dx');
  requireFinite(dt, 'dt');
  if (Math.fround(dx) <= 0 || Math.fround(dt) <= 0) {
    throw new RangeError('P2G dx and dt must stay positive in f32');
  }
  // |dpos.axis| <= 1.5 dx for a complete quadratic B-spline stencil.
  const displacement = 1.5 * dx;
  const pressureMax = 4 * dt / (dx * dx) * restVolumeMax * bulkModulus
    * Math.max(Math.abs(jMin - 1), Math.abs(jMax - 1));
  const massAbsolutePerNode = count * massMax;
  const maximumMomentumContribution = massMax * speedMax
    + (2 * massMax * affineMax + pressureMax) * displacement;
  const momentumAbsolutePerNode = count * maximumMomentumContribution;
  if (![dx, dt, massMax, speedMax, affineMax, restVolumeMax, bulkModulus, jMin, jMax,
    pressureMax, massAbsolutePerNode, momentumAbsolutePerNode]
    .every(value => Number.isFinite(Math.fround(value)))) {
    throw new RangeError('P2G bound or intermediate is not representable in f32');
  }
  const massScale = scaleFor(massAbsolutePerNode, massMax, count);
  const momentumScale = scaleFor(momentumAbsolutePerNode, maximumMomentumContribution, count);
  return { nodeOccupancyMax: count, massScale, momentumScale,
    massAbsolutePerNode, momentumAbsolutePerNode,
    massQuantizationError: 9 * count / massScale,
    momentumQuantizationError: 9 * count / momentumScale };
}

/** Packs a fully admitted fixture; callers must use the returned plan and bytes together. */
export function packMpmP2gFixture(fixture: MpmP2gFixture): {
  plan: MpmFixedPointPlan; particles: Float32Array; params: ArrayBuffer;
} {
  const { width, height, origin, gravity, walls, limits, particles } = fixture;
  if (![width, height].every(value => Number.isSafeInteger(value) && value >= 7 && value <= 4096)
    || particles.length < 1 || particles.length > limits.particleCapacity) {
    throw new RangeError('Invalid P2G grid or particle count');
  }
  origin.forEach((value, axis) => { if (!Number.isFinite(value)) throw new RangeError(`origin[${axis}]`); });
  gravity.forEach((value, axis) => {
    if (!Number.isFinite(Math.fround(value))) throw new RangeError(`gravity[${axis}]`);
  });
  if (walls) {
    if (typeof walls.openTop !== 'boolean') throw new RangeError('walls.openTop must be boolean');
    for (const axis of [0, 1] as const) {
      const min = walls.min[axis], max = walls.max[axis], cells = axis === 0 ? width - 1 : height - 1;
      if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max
        || min < origin[axis] + 2 * limits.dx
        || max > origin[axis] + (cells - 2) * limits.dx) {
        throw new RangeError(`walls on axis ${axis} need full grid margins`);
      }
    }
  }
  const plan = createMpmFixedPointPlan(limits);
  const packed = new Float32Array(particles.length * 12);
  particles.forEach((particle, index) => {
    const values = [...particle.position, ...particle.velocity, particle.mass,
      particle.restVolume, particle.J, 0, ...particle.affine];
    if (values.some(value => !Number.isFinite(value))) throw new RangeError(`particle ${index} is nonfinite`);
    const [x, y, vx, vy, mass, volume, J, , ...affine] = values.map(Math.fround);
    if (mass <= 0 || mass > limits.massMax || volume <= 0 || volume > limits.restVolumeMax
      || Math.abs(vx) > limits.speedMax || Math.abs(vy) > limits.speedMax
      || affine.some(value => Math.abs(value) > limits.affineMax)
      || J < limits.jBounds[0] || J > limits.jBounds[1]) {
      throw new RangeError(`particle ${index} exceeds admitted P2G bounds`);
    }
    for (const [axis, coordinate, cells] of [[0, x, width], [1, y, height]] as const) {
      const relative = Math.fround(Math.fround(coordinate - Math.fround(origin[axis])) / Math.fround(limits.dx));
      const base = Math.floor(relative - 0.5);
      if (base < 0 || base + 2 >= cells || relative < 1 || relative > cells - 2) {
        throw new RangeError(`particle ${index} lacks full P2G stencil`);
      }
    }
    packed.set(values, index * 12);
  });
  const params = new ArrayBuffer(96), view = new DataView(params);
  [width, height, particles.length, limits.nodeOccupancyMax ?? limits.particleCapacity]
    .forEach((value, index) => view.setUint32(index * 4, value, true));
  [limits.dx, limits.dt, limits.bulkModulus, plan.massScale,
    plan.momentumScale, ...origin, 0, ...gravity, ...limits.jBounds,
    limits.speedMax, limits.affineMax, walls ? 1 : 0,
    walls?.openTop ? 1 : 0, ...(walls ? [...walls.min, ...walls.max] : [0, 0, 0, 0])]
    .forEach((value, index) => view.setFloat32(16 + index * 4, value, true));
  return { plan, particles: packed, params };
}
