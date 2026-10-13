/** Bounded f64 surface diagnostic: the union of rest-volume spheres mapped by
 * each particle's own 3×3 material deformation. This is a voxelized footprint,
 * not a continuous SDF or a proof that the fluid volume is conserved. */
export interface ParticleDeformationVolume3d {
  readonly volume: number;
  readonly targetJVolume: number;
  readonly targetDeformationVolume: number;
  readonly maximumDeformationJMismatch: number;
  readonly occupiedCells: number;
  readonly gridCells: number;
}

export interface ParticleMaterial3d {
  readonly position: readonly number[];
  readonly restVolume: number;
  readonly J: number;
  readonly deformation: readonly number[];
}

export interface ParticleEllipsoid3d {
  readonly p: readonly number[];
  readonly radius: number;
  readonly extent: readonly number[];
  readonly inverse: readonly number[];
}

/** Shared kernel geometry for the footprint union and common-grid RF-31 probe. */
export function buildParticleEllipsoids3d(particles: readonly ParticleMaterial3d[]): {
  readonly ellipsoids: readonly ParticleEllipsoid3d[];
  readonly min: readonly number[];
  readonly max: readonly number[];
  readonly targetJVolume: number;
  readonly targetDeformationVolume: number;
  readonly maximumDeformationJMismatch: number;
} {
  if (!particles.length || particles.length > 10_000) {
    throw new RangeError('Invalid 3D deformation particle input');
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let targetJVolume = 0, targetDeformationVolume = 0, maximumDeformationJMismatch = 0;
  const ellipsoids = particles.map((particle, index) => {
    const p = particle.position, f = particle.deformation;
    if (p.length !== 3 || f.length !== 9 || ![...p, ...f, particle.restVolume, particle.J]
      .every(Number.isFinite) || particle.restVolume <= 0 || particle.J <= 0) {
      throw new RangeError(`Invalid 3D deformation particle ${index}`);
    }
    const [a, b, c, d, e, g, h, i, j] = f;
    const cofactor00 = e * j - g * i, cofactor01 = c * i - b * j;
    const cofactor02 = b * g - c * e;
    const cofactor10 = g * h - d * j, cofactor11 = a * j - c * h;
    const cofactor12 = c * d - a * g;
    const cofactor20 = d * i - e * h, cofactor21 = b * h - a * i;
    const cofactor22 = a * e - b * d;
    const determinant = a * cofactor00 + b * cofactor10 + c * cofactor20;
    if (!Number.isFinite(determinant) || determinant <= 1e-8) {
      throw new RangeError(`3D deformation particle ${index} has inverted or singular F`);
    }
    const radius = Math.cbrt(3 * particle.restVolume / (4 * Math.PI));
    const extent = [Math.hypot(a, b, c), Math.hypot(d, e, g), Math.hypot(h, i, j)]
      .map(value => value * radius);
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], p[axis] - extent[axis]);
      max[axis] = Math.max(max[axis], p[axis] + extent[axis]);
    }
    targetJVolume += particle.restVolume * particle.J;
    targetDeformationVolume += particle.restVolume * determinant;
    maximumDeformationJMismatch = Math.max(maximumDeformationJMismatch,
      Math.abs(determinant / particle.J - 1));
    return { p, radius, extent, inverse: [
      cofactor00 / determinant, cofactor01 / determinant, cofactor02 / determinant,
      cofactor10 / determinant, cofactor11 / determinant, cofactor12 / determinant,
      cofactor20 / determinant, cofactor21 / determinant, cofactor22 / determinant,
    ] };
  });
  return { ellipsoids, min, max, targetJVolume,
    targetDeformationVolume, maximumDeformationJMismatch };
}

export function particleDeformationVolume3d(particles: readonly ParticleMaterial3d[],
voxelSize: number): ParticleDeformationVolume3d {
  if (!Number.isFinite(voxelSize) || voxelSize <= 0) {
    throw new RangeError('Invalid 3D deformation particle input');
  }
  const { ellipsoids, min, max, targetJVolume, targetDeformationVolume,
    maximumDeformationJMismatch } = buildParticleEllipsoids3d(particles);
  const origin = min.map(value => value - voxelSize);
  const dimensions = max.map((value, axis) => Math.ceil((value - origin[axis] + voxelSize) / voxelSize));
  const gridCells = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(gridCells) || gridCells > 8_000_000) {
    throw new RangeError(`3D deformation voxel grid exceeds budget: ${gridCells} cells`);
  }
  const occupied = new Uint8Array(gridCells);
  for (const ellipsoid of ellipsoids) {
    const low = ellipsoid.p.map((value, axis) => Math.max(0,
      Math.floor((value - ellipsoid.extent[axis] - origin[axis]) / voxelSize)));
    const high = ellipsoid.p.map((value, axis) => Math.min(dimensions[axis] - 1,
      Math.ceil((value + ellipsoid.extent[axis] - origin[axis]) / voxelSize)));
    for (let z = low[2]; z <= high[2]; z++) {
      const dz = origin[2] + (z + 0.5) * voxelSize - ellipsoid.p[2];
      for (let y = low[1]; y <= high[1]; y++) {
        const dy = origin[1] + (y + 0.5) * voxelSize - ellipsoid.p[1];
        for (let x = low[0]; x <= high[0]; x++) {
          const dx = origin[0] + (x + 0.5) * voxelSize - ellipsoid.p[0];
          const inverse = ellipsoid.inverse;
          const rx = inverse[0] * dx + inverse[1] * dy + inverse[2] * dz;
          const ry = inverse[3] * dx + inverse[4] * dy + inverse[5] * dz;
          const rz = inverse[6] * dx + inverse[7] * dy + inverse[8] * dz;
          if (rx * rx + ry * ry + rz * rz <= ellipsoid.radius ** 2) {
            occupied[(z * dimensions[1] + y) * dimensions[0] + x] = 1;
          }
        }
      }
    }
  }
  let occupiedCells = 0;
  for (const value of occupied) occupiedCells += value;
  return { volume: occupiedCells * voxelSize ** 3, targetJVolume,
    targetDeformationVolume, maximumDeformationJMismatch, occupiedCells, gridCells };
}
