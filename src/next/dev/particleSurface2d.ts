/** Bounded 2D free-surface diagnostic from the same particles as the MPM oracle.
 * The compact weighted-center field is a Zhu–Bridson candidate, not a certified
 * signed distance or a volume-conserving liquid surface. No independent guide
 * or per-frame volume normalization enters the reconstruction. */
export interface ParticleSurface2dInput {
  readonly particles: readonly {
    readonly position: readonly number[];
    readonly restVolume: number;
  }[];
  readonly particleSpacing: number;
  readonly sampleSpacing: number;
  readonly tank?: {
    readonly min: readonly [number, number];
    readonly max: readonly [number, number];
  };
}

export interface ParticleSurface2dSummary {
  readonly origin: readonly [number, number];
  readonly dimensions: readonly [number, number];
  readonly sampleSpacing: number;
  readonly nominalArea: number;
  readonly reconstructedArea: number;
  readonly discUnionArea: number;
  readonly insideTankArea: number | null;
  readonly outsideTankArea: number | null;
  readonly aboveRimArea: number | null;
  readonly interfaceEdges: number;
  readonly field: Float64Array;
}

const MAX_SAMPLES = 2_000_000;

/** One particle-derived field evaluator shared by surface diagnostics and
 * bounded pressure-mask research. Its sign is a candidate, not a certified SDF. */
export function createParticleSurfaceField2d(
  particles: ParticleSurface2dInput['particles'], spacing: number,
): {
  readonly origin: readonly [number, number];
  readonly bounds: readonly [number, number, number, number];
  readonly support: number;
  readonly particleRadius: number;
  readonly nominalArea: number;
  sample(x: number, y: number): { readonly value: number; readonly closestSquared: number };
} {
  if (!particles.length || particles.length > 10_000
    || !Number.isFinite(spacing) || spacing <= 0) {
    throw new RangeError('Invalid 2D particle surface input');
  }
  const support = 2 * spacing;
  const particleRadius = Math.sqrt(particles[0].restVolume / Math.PI);
  if (!Number.isFinite(particleRadius) || particleRadius <= 0 || particleRadius >= support) {
    throw new RangeError('Invalid 2D surface particle radius');
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let nominalArea = 0;
  const sources = particles.map((particle, index) => {
    if (particle.position.length !== 2 || particle.position.some(value => !Number.isFinite(value))
      || !Number.isFinite(particle.restVolume) || particle.restVolume <= 0) {
      throw new RangeError(`Invalid 2D surface particle ${index}`);
    }
    const x = particle.position[0], y = particle.position[1];
    if (Math.abs(particle.restVolume / particles[0].restVolume - 1) > 1e-9) {
      throw new RangeError('2D surface diagnostic requires homogeneous particle volumes');
    }
    nominalArea += particle.restVolume;
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    return { x, y };
  });
  const origin: [number, number] = [minX - support, minY - support];
  const bins = new Map<string, number[]>();
  const binCoordinate = (value: number, axis: number) => Math.floor((value - origin[axis]) / support);
  for (let i = 0; i < sources.length; i++) {
    const source = sources[i];
    const key = `${binCoordinate(source.x, 0)},${binCoordinate(source.y, 1)}`;
    const list = bins.get(key);
    if (list) list.push(i); else bins.set(key, [i]);
  }
  const sample = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Invalid 2D surface sample');
    const bx = binCoordinate(x, 0), by = binCoordinate(y, 1);
    let sum = 0, centeredX = 0, centeredY = 0, closestSquared = Infinity;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const list = bins.get(`${bx + ox},${by + oy}`);
      if (!list) continue;
      for (const index of list) {
        const source = sources[index];
        const rx = x - source.x, ry = y - source.y;
        const distanceSquared = rx * rx + ry * ry;
        closestSquared = Math.min(closestSquared, distanceSquared);
        if (distanceSquared >= support * support) continue;
        const weight = (1 - distanceSquared / (support * support)) ** 3;
        sum += weight;
        centeredX += weight * rx;
        centeredY += weight * ry;
      }
    }
    return { value: sum > 0
      ? Math.hypot(centeredX / sum, centeredY / sum) - particleRadius : support,
    closestSquared };
  };
  return { origin, bounds: [minX, minY, maxX, maxY], support,
    particleRadius, nominalArea, sample };
}

export function sampleParticleSurface2d(input: ParticleSurface2dInput): ParticleSurface2dSummary {
  const { particles, particleSpacing: spacing, sampleSpacing: h, tank } = input;
  if (!Number.isFinite(h) || h <= 0 || h > spacing
    || tank && ([...tank.min, ...tank.max].some(value => !Number.isFinite(value))
      || tank.min.some((value, axis) => value >= tank.max[axis]))) {
    throw new RangeError('Invalid 2D particle surface input');
  }
  const surface = createParticleSurfaceField2d(particles, spacing);
  const { origin, bounds: [minX, minY, maxX, maxY], support,
    particleRadius, nominalArea } = surface;
  const width = Math.ceil((maxX - minX + 2 * support) / h);
  const height = Math.ceil((maxY - minY + 2 * support) / h);
  if (!Number.isSafeInteger(width * height) || width * height > MAX_SAMPLES) {
    throw new RangeError('2D particle surface grid exceeds budget');
  }
  const field = new Float64Array(width * height);
  let reconstructedCells = 0, discCells = 0, insideTankCells = 0, aboveRimCells = 0;
  let interfaceEdges = 0;
  for (let iy = 0; iy < height; iy++) {
    const y = origin[1] + (iy + 0.5) * h;
    for (let ix = 0; ix < width; ix++) {
      const x = origin[0] + (ix + 0.5) * h;
      const { value, closestSquared } = surface.sample(x, y);
      const cell = iy * width + ix;
      field[cell] = value;
      const inside = value < 0;
      if (inside) {
        reconstructedCells++;
        if (tank && x >= tank.min[0] && x < tank.max[0]
          && y >= tank.min[1] && y < tank.max[1]) insideTankCells++;
        if (tank && y >= tank.max[1]) aboveRimCells++;
      }
      if (closestSquared < particleRadius ** 2) discCells++;
      if (inside !== (ix > 0 && field[cell - 1] < 0)) interfaceEdges++;
      if (inside !== (iy > 0 && field[cell - width] < 0)) interfaceEdges++;
      if (inside && ix === width - 1) interfaceEdges++;
      if (inside && iy === height - 1) interfaceEdges++;
    }
  }
  const area = h * h;
  return { origin, dimensions: [width, height], sampleSpacing: h, nominalArea,
    reconstructedArea: reconstructedCells * area, discUnionArea: discCells * area,
    insideTankArea: tank ? insideTankCells * area : null,
    outsideTankArea: tank ? (reconstructedCells - insideTankCells) * area : null,
    aboveRimArea: tank ? aboveRimCells * area : null,
    interfaceEdges, field };
}
