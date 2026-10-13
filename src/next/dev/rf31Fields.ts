/** Geometry-only view accepted from either RF-30 f32 or the f64 MPM oracle. */
export interface Rf31ParticleInput {
  readonly particleSpacing: number;
  readonly particleCount: number;
  readonly records: ArrayLike<number>;
  readonly bounds: { readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number] };
}

export interface Rf31FieldGrid {
  readonly dimensions: readonly [number, number, number];
  readonly min: readonly [number, number, number];
  readonly voxelSize: number;
  readonly supportRadius: number;
  readonly particleRadius: number;
  readonly densityIso: number;
  /** f64 scalar samples at voxel centers, negative inside. */
  readonly sphereProxy: Float64Array<ArrayBuffer>;
  readonly densityPotential: Float64Array<ArrayBuffer>;
  readonly zhuBridsonPotential: Float64Array<ArrayBuffer>;
}

const MAX_CELLS = 2_000_000;
const MAX_BINS = 1_000_000;
const SPHERE_VOLUME_FACTOR = Math.cbrt(3 / (4 * Math.PI));

/** CPU f64 diagnostic: a geometric sphere-union proxy and two fields from the
 * same particles and grid. This is neither a certified SDF nor a GPU RF-31 build.
 * Zhu–Bridson follows its weighted-center/radius formula with a compact cubic
 * kernel and R=2×spacing; the density candidate is raw splatting, before the
 * blur/redistance stage. No independent heightfield enters any field. */
export function sampleRf31Fields(snapshot: Rf31ParticleInput, voxelSize: number,
options: { readonly minimumVoxelFraction?: number } = {}): Rf31FieldGrid {
  const spacing = snapshot?.particleSpacing;
  const minimumVoxelFraction = options.minimumVoxelFraction ?? 0.25;
  if (!Number.isFinite(minimumVoxelFraction) || minimumVoxelFraction < 0.125
    || minimumVoxelFraction > 0.25 || !Number.isFinite(voxelSize) || voxelSize <= 0
    || !Number.isFinite(spacing) || spacing <= 0 || voxelSize > spacing
    || voxelSize < spacing * minimumVoxelFraction || !Number.isSafeInteger(snapshot?.particleCount)
    || snapshot.particleCount < 1 || snapshot.records?.length !== snapshot.particleCount * 7) {
    throw Error('Invalid RF-31 field fixture');
  }
  const supportRadius = 2 * spacing, particleRadius = spacing * SPHERE_VOLUME_FACTOR;
  const min = snapshot.bounds.min.map(value => value - supportRadius) as [number, number, number];
  const length = snapshot.bounds.max.map((value, axis) => value - snapshot.bounds.min[axis] + 2 * supportRadius);
  const dimensions = length.map(value => Math.ceil(value / voxelSize)) as [number, number, number];
  const cells = dimensions[0] * dimensions[1] * dimensions[2];
  if (!Number.isSafeInteger(cells) || cells > MAX_CELLS || dimensions.some(value => value < 1)) {
    throw Error('RF-31 field grid exceeds budget');
  }
  const binDimensions = length.map(value => Math.ceil(value / supportRadius) + 2) as [number, number, number];
  const binCount = binDimensions[0] * binDimensions[1] * binDimensions[2];
  if (!Number.isSafeInteger(binCount) || binCount > MAX_BINS) throw Error('RF-31 bins exceed budget');
  const bins = new Map<number, number[]>();
  const binKey = (x: number, y: number, z: number) => (z * binDimensions[1] + y) * binDimensions[0] + x;
  for (let particle = 0; particle < snapshot.particleCount; particle++) {
    const offset = particle * 7;
    const xyz = [snapshot.records[offset], snapshot.records[offset + 1], snapshot.records[offset + 2]];
    if (xyz.some((value, axis) => !Number.isFinite(value)
      || value < snapshot.bounds.min[axis] || value > snapshot.bounds.max[axis])) {
      throw Error(`RF-31 particle ${particle} outside snapshot bounds`);
    }
    const bin = xyz.map((value, axis) => Math.floor((value - min[axis]) / supportRadius));
    const key = binKey(bin[0], bin[1], bin[2]);
    const contents = bins.get(key);
    if (contents) contents.push(particle); else bins.set(key, [particle]);
  }
  const densityIso = (1 - (particleRadius / supportRadius) ** 2) ** 3;
  const sphereProxy = new Float64Array(cells);
  const densityPotential = new Float64Array(cells);
  const zhuBridsonPotential = new Float64Array(cells);
  const supportSquared = supportRadius ** 2;
  let index = 0;
  for (let z = 0; z < dimensions[2]; z++) {
    const pz = min[2] + (z + 0.5) * voxelSize;
    for (let y = 0; y < dimensions[1]; y++) {
      const py = min[1] + (y + 0.5) * voxelSize;
      for (let x = 0; x < dimensions[0]; x++, index++) {
        const px = min[0] + (x + 0.5) * voxelSize;
        const bx = Math.floor((px - min[0]) / supportRadius);
        const by = Math.floor((py - min[1]) / supportRadius);
        const bz = Math.floor((pz - min[2]) / supportRadius);
        let sum = 0, sx = 0, sy = 0, sz = 0, closestSquared = supportSquared;
        for (let dz = -1; dz <= 1; dz++) {
          const cz = bz + dz;
          if (cz < 0 || cz >= binDimensions[2]) continue;
          for (let dy = -1; dy <= 1; dy++) {
            const cy = by + dy;
            if (cy < 0 || cy >= binDimensions[1]) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const cx = bx + dx;
              if (cx < 0 || cx >= binDimensions[0]) continue;
              const contents = bins.get(binKey(cx, cy, cz));
              if (!contents) continue;
              for (const particle of contents) {
                const offset = particle * 7;
                const rx = px - snapshot.records[offset];
                const ry = py - snapshot.records[offset + 1];
                const rz = pz - snapshot.records[offset + 2];
                const squared = rx * rx + ry * ry + rz * rz;
                if (squared >= supportSquared) continue;
                closestSquared = Math.min(closestSquared, squared);
                const weight = (1 - squared / supportSquared) ** 3;
                sum += weight;
                // Centered accumulation avoids cancellation for translated scenes.
                sx += weight * rx;
                sy += weight * ry;
                sz += weight * rz;
              }
            }
          }
        }
        sphereProxy[index] = Math.sqrt(closestSquared) - particleRadius;
        densityPotential[index] = densityIso - sum;
        zhuBridsonPotential[index] = sum > 0
          ? Math.hypot(sx / sum, sy / sum, sz / sum) - particleRadius
          : supportRadius - particleRadius;
      }
    }
  }
  return { dimensions, min, voxelSize, supportRadius, particleRadius, densityIso,
    sphereProxy, densityPotential, zhuBridsonPotential };
}

export interface Rf31FieldSummary {
  readonly cells: number;
  readonly insideCells: number;
  readonly insideVolumeWorldUnitsCubed: number;
  readonly outsideTankInsideCells: number;
  readonly aboveRimInsideCells: number;
  readonly belowFloorInsideCells: number;
  readonly beyondSideWallsInsideCells: number;
  readonly disagreementWithSphereProxyCells: number;
  readonly interfaceFaces: number;
}

export interface Rf31VolumeMatchedField {
  /** Signed diagnostic from the original potential; the zero level changes, not its spatial ordering. */
  readonly signed: Float64Array<ArrayBuffer>;
  readonly isoThreshold: number;
  readonly targetCells: number;
  readonly insideCells: number;
  readonly targetVolume: number;
  readonly representedVolume: number;
}

/** Exploratory mass-derived isovalue. Equal samples stay together to preserve symmetry;
 * a large tie can therefore miss the requested volume. This does not establish
 * temporal continuity, contact quality or a usable rendered surface. */
export function volumeMatchRf31Potential(grid: Rf31FieldGrid,
  potential: Float64Array, targetVolume: number): Rf31VolumeMatchedField {
  if (!grid || !Array.isArray(grid.dimensions) || grid.dimensions.length !== 3
    || grid.dimensions.some(size => !Number.isSafeInteger(size) || size < 1)) {
    throw Error('Invalid RF-31 volume match grid');
  }
  const cells = grid.dimensions.reduce((product, size) => product * size, 1);
  const voxelVolume = grid.voxelSize ** 3;
  if (!Number.isSafeInteger(cells) || cells < 1 || potential?.length !== cells
    || !Number.isFinite(voxelVolume) || voxelVolume <= 0
    || !Number.isFinite(targetVolume) || targetVolume < 0
    || targetVolume > cells * voxelVolume) {
    throw Error('Invalid RF-31 volume match input');
  }
  for (const value of potential) if (!Number.isFinite(value)) throw Error('Invalid RF-31 potential sample');
  const targetCells = Math.round(targetVolume / voxelVolume);
  const sorted = new Float64Array(potential).sort();
  const lowerBound = (value: number): number => {
    let low = 0, high = cells;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sorted[middle] < value) low = middle + 1; else high = middle;
    }
    return low;
  };
  const upperBound = (value: number): number => {
    let low = 0, high = cells;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sorted[middle] <= value) low = middle + 1; else high = middle;
    }
    return low;
  };
  let isoThreshold: number, insideCells: number;
  if (targetCells === 0) { isoThreshold = sorted[0]; insideCells = 0; }
  else if (targetCells === cells) {
    isoThreshold = sorted[cells - 1] + Math.max(1, Math.abs(sorted[cells - 1]));
    insideCells = cells;
  } else if (sorted[targetCells - 1] < sorted[targetCells]) {
    isoThreshold = sorted[targetCells]; insideCells = targetCells;
  } else {
    const tiedValue = sorted[targetCells];
    const below = lowerBound(tiedValue), through = upperBound(tiedValue);
    if (targetCells - below <= through - targetCells) {
      isoThreshold = tiedValue; insideCells = below;
    } else {
      isoThreshold = through < cells ? sorted[through]
        : tiedValue + Math.max(1, Math.abs(tiedValue));
      insideCells = through;
    }
  }
  if (!Number.isFinite(isoThreshold)) throw Error('RF-31 threshold is not representable');
  const signed = Float64Array.from(potential, value => value - isoThreshold);
  let actualInsideCells = 0;
  for (const value of signed) if (value < 0) actualInsideCells++;
  if (actualInsideCells !== insideCells) {
    throw Error('RF-31 threshold lost its selected cell count');
  }
  return { signed, isoThreshold, targetCells, insideCells,
    targetVolume, representedVolume: insideCells * voxelVolume };
}

/** Counts geometry on one shared voxel lattice; it is an occupancy diagnostic,
 * not an integral of continuous liquid volume or a marching-cubes mesh. */
export function summarizeRf31Field(grid: Rf31FieldGrid, field: Float64Array,
  tankBounds: { readonly min: readonly number[]; readonly max: readonly number[] }): Rf31FieldSummary {
  const [nx, ny, nz] = grid.dimensions;
  if (field.length !== nx * ny * nz || tankBounds?.min?.length !== 3 || tankBounds?.max?.length !== 3
    || [...tankBounds.min, ...tankBounds.max].some(value => !Number.isFinite(value))) {
    throw Error('Invalid RF-31 summary input');
  }
  let insideCells = 0, outsideTankInsideCells = 0, aboveRimInsideCells = 0;
  let belowFloorInsideCells = 0, beyondSideWallsInsideCells = 0;
  let disagreementWithSphereProxyCells = 0, interfaceFaces = 0;
  let index = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, index++) {
    const value = field[index], proxy = grid.sphereProxy[index];
    if (!Number.isFinite(value) || !Number.isFinite(proxy)) throw Error(`Non-finite RF-31 cell ${index}`);
    const inside = value < 0;
    if (inside !== (proxy < 0)) disagreementWithSphereProxyCells++;
    if (!inside) continue;
    insideCells++;
    const xyz = [x, y, z].map((cell, axis) => grid.min[axis] + (cell + 0.5) * grid.voxelSize);
    const above = xyz[1] > tankBounds.max[1];
    const below = xyz[1] < tankBounds.min[1];
    const beyondSide = xyz[0] < tankBounds.min[0] || xyz[0] > tankBounds.max[0]
      || xyz[2] < tankBounds.min[2] || xyz[2] > tankBounds.max[2];
    if (above || below || beyondSide) outsideTankInsideCells++;
    if (above) aboveRimInsideCells++;
    if (below) belowFloorInsideCells++;
    if (beyondSide) beyondSideWallsInsideCells++;
    for (const offset of [-1, 1, -nx, nx, -nx * ny, nx * ny]) {
      const neighbor = index + offset;
      const valid = offset === -1 ? x > 0 : offset === 1 ? x + 1 < nx
        : offset === -nx ? y > 0 : offset === nx ? y + 1 < ny
          : offset < 0 ? z > 0 : z + 1 < nz;
      if (!valid || field[neighbor] >= 0) interfaceFaces++;
    }
  }
  return { cells: field.length, insideCells, insideVolumeWorldUnitsCubed: insideCells * grid.voxelSize ** 3,
    outsideTankInsideCells, aboveRimInsideCells, belowFloorInsideCells,
    beyondSideWallsInsideCells, disagreementWithSphereProxyCells, interfaceFaces };
}
