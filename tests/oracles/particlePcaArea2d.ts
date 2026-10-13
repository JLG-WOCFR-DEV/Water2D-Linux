/** Bounded unstructured 2D covariance-ellipse diagnostic for RF-31. Neighbor
 * directions follow weighted PCA, while each footprint area follows J. This
 * omits Yu–Turk center smoothing and is not their full implicit field. */
export interface ParticlePcaArea2d {
  readonly area: number;
  readonly targetMaterialArea: number;
  readonly occupiedCells: number;
  readonly gridCells: number;
  readonly fallbackParticles: number;
  readonly cappedParticles: number;
  readonly maximumAxisRatio: number;
  readonly meanNeighborCount: number;
}

export function particlePcaArea2d(particles: readonly {
  readonly position: readonly number[];
  readonly restVolume: number;
  readonly J: number;
}[], referenceSpacing: number, cellSize: number,
options: { readonly supportFactor?: number; readonly minimumNeighbors?: number;
  readonly maximumAxisRatio?: number } = {}): ParticlePcaArea2d {
  const supportFactor = options.supportFactor ?? 2;
  const minimumNeighbors = options.minimumNeighbors ?? 6;
  const maximumAxisRatio = options.maximumAxisRatio ?? 2.2;
  if (!particles.length || particles.length > 10_000 || !Number.isFinite(referenceSpacing)
    || referenceSpacing <= 0 || !Number.isFinite(cellSize) || cellSize <= 0
    || !Number.isFinite(supportFactor) || supportFactor < 1 || supportFactor > 4
    || !Number.isSafeInteger(minimumNeighbors) || minimumNeighbors < 2 || minimumNeighbors > 64
    || !Number.isFinite(maximumAxisRatio) || maximumAxisRatio < 1 || maximumAxisRatio > 8) {
    throw new RangeError('Invalid unstructured PCA particle input');
  }
  const support = referenceSpacing * supportFactor;
  const sources = particles.map((particle, index) => {
    const [x, y] = particle.position;
    if (particle.position.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(particle.restVolume) || particle.restVolume <= 0
      || !Number.isFinite(particle.J) || particle.J <= 0) {
      throw new RangeError(`Invalid unstructured PCA particle ${index}`);
    }
    return { x, y, radius: Math.sqrt(particle.restVolume / Math.PI), J: particle.J };
  });
  const bins = new Map<string, number[]>();
  const key = (x: number, y: number) => `${Math.floor(x / support)},${Math.floor(y / support)}`;
  sources.forEach((source, index) => {
    const address = key(source.x, source.y), list = bins.get(address);
    if (list) list.push(index); else bins.set(address, [index]);
  });
  let fallbackParticles = 0, cappedParticles = 0, maximumObservedAxisRatio = 1;
  let neighborCountTotal = 0, targetMaterialArea = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const ellipses = sources.map((source, index) => {
    const bx = Math.floor(source.x / support), by = Math.floor(source.y / support);
    let count = 0, weightSum = 0, weightedX = 0, weightedY = 0;
    const neighbors: { source: typeof source; weight: number }[] = [];
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const list = bins.get(`${bx + ox},${by + oy}`);
      if (!list) continue;
      for (const other of list) {
        const neighbor = sources[other];
        const distance = Math.hypot(neighbor.x - source.x, neighbor.y - source.y);
        if (distance >= support) continue;
        const weight = 1 - (distance / support) ** 3;
        neighbors.push({ source: neighbor, weight });
        count++; weightSum += weight;
        weightedX += weight * (neighbor.x - source.x);
        weightedY += weight * (neighbor.y - source.y);
      }
    }
    neighborCountTotal += count;
    let ratio = 1, angle = 0;
    if (count >= minimumNeighbors && weightSum > 0) {
      const meanX = weightedX / weightSum, meanY = weightedY / weightSum;
      let xx = 0, xy = 0, yy = 0;
      for (const neighbor of neighbors) {
        const dx = neighbor.source.x - source.x - meanX;
        const dy = neighbor.source.y - source.y - meanY;
        xx += neighbor.weight * dx * dx;
        xy += neighbor.weight * dx * dy;
        yy += neighbor.weight * dy * dy;
      }
      xx /= weightSum; xy /= weightSum; yy /= weightSum;
      const trace = xx + yy;
      const difference = Math.hypot(xx - yy, 2 * xy);
      const major = (trace + difference) / 2, minor = (trace - difference) / 2;
      if (minor > 1e-14 && Number.isFinite(major / minor)) {
        const rawRatio = Math.sqrt(major / minor);
        ratio = Math.min(maximumAxisRatio, rawRatio);
        if (rawRatio > maximumAxisRatio) cappedParticles++;
        angle = 0.5 * Math.atan2(2 * xy, xx - yy);
      } else fallbackParticles++;
    } else fallbackParticles++;
    maximumObservedAxisRatio = Math.max(maximumObservedAxisRatio, ratio);
    const scale = Math.sqrt(source.J);
    const majorAxis = source.radius * scale * Math.sqrt(ratio);
    const minorAxis = source.radius * scale / Math.sqrt(ratio);
    const cosine = Math.cos(angle), sine = Math.sin(angle);
    const a = majorAxis * cosine, b = -minorAxis * sine;
    const c = majorAxis * sine, d = minorAxis * cosine;
    const determinant = a * d - b * c;
    const extentX = Math.hypot(a, b), extentY = Math.hypot(c, d);
    minX = Math.min(minX, source.x - extentX); maxX = Math.max(maxX, source.x + extentX);
    minY = Math.min(minY, source.y - extentY); maxY = Math.max(maxY, source.y + extentY);
    targetMaterialArea += particles[index].restVolume * source.J;
    return { x: source.x, y: source.y, extentX, extentY,
      inverse00: d / determinant, inverse01: -b / determinant,
      inverse10: -c / determinant, inverse11: a / determinant };
  });
  const originX = minX - cellSize, originY = minY - cellSize;
  const width = Math.ceil((maxX - originX + cellSize) / cellSize);
  const height = Math.ceil((maxY - originY + cellSize) / cellSize);
  const gridCells = width * height;
  if (!Number.isSafeInteger(gridCells) || gridCells > 2_000_000) {
    throw new RangeError('Unstructured PCA particle grid exceeds budget');
  }
  const occupied = new Uint8Array(gridCells);
  for (const ellipse of ellipses) {
    const left = Math.max(0, Math.floor((ellipse.x - ellipse.extentX - originX) / cellSize));
    const right = Math.min(width - 1, Math.ceil((ellipse.x + ellipse.extentX - originX) / cellSize));
    const bottom = Math.max(0, Math.floor((ellipse.y - ellipse.extentY - originY) / cellSize));
    const top = Math.min(height - 1, Math.ceil((ellipse.y + ellipse.extentY - originY) / cellSize));
    for (let row = bottom; row <= top; row++) {
      const dy = originY + (row + 0.5) * cellSize - ellipse.y;
      for (let column = left; column <= right; column++) {
        const dx = originX + (column + 0.5) * cellSize - ellipse.x;
        const ux = ellipse.inverse00 * dx + ellipse.inverse01 * dy;
        const uy = ellipse.inverse10 * dx + ellipse.inverse11 * dy;
        if (ux * ux + uy * uy <= 1) occupied[row * width + column] = 1;
      }
    }
  }
  let occupiedCells = 0;
  for (const value of occupied) occupiedCells += value;
  return { area: occupiedCells * cellSize ** 2, targetMaterialArea,
    occupiedCells, gridCells, fallbackParticles, cappedParticles,
    maximumAxisRatio: maximumObservedAxisRatio,
    meanNeighborCount: neighborCountTotal / particles.length };
}
