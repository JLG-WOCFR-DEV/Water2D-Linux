/** Bounded unstructured 2D diagnostic: rasterize each material particle as the
 * image of a rest-area disc under its own deformation gradient. No topology or
 * nearby particle search is required, but overlaps/holes remain measurable. */
export interface ParticleDeformationArea2d {
  readonly area: number;
  readonly targetJArea: number;
  readonly targetDeformationArea: number;
  readonly maximumDeformationJMismatch: number;
  readonly gridCells: number;
}

export function particleDeformationArea2d(particles: readonly {
  readonly position: readonly number[];
  readonly restVolume: number;
  readonly J: number;
  readonly deformation: readonly number[];
}[], cellSize: number): ParticleDeformationArea2d {
  if (!particles.length || particles.length > 10_000 || !Number.isFinite(cellSize)
    || cellSize <= 0) throw new RangeError('Invalid deformation particle input');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let targetJArea = 0, targetDeformationArea = 0, maximumDeformationJMismatch = 0;
  const ellipses = particles.map((particle, index) => {
    const [x, y] = particle.position;
    const [a, b, c, d] = particle.deformation;
    const determinant = a * d - b * c;
    if (particle.position.length !== 2 || particle.deformation.length !== 4
      || ![x, y, a, b, c, d, particle.restVolume, particle.J].every(Number.isFinite)
      || particle.restVolume <= 0 || particle.J <= 0 || determinant <= 1e-8) {
      throw new RangeError(`Invalid deformation particle ${index}`);
    }
    const radius = Math.sqrt(particle.restVolume / Math.PI);
    const extentX = radius * Math.hypot(a, b), extentY = radius * Math.hypot(c, d);
    minX = Math.min(minX, x - extentX); maxX = Math.max(maxX, x + extentX);
    minY = Math.min(minY, y - extentY); maxY = Math.max(maxY, y + extentY);
    targetJArea += particle.restVolume * particle.J;
    targetDeformationArea += particle.restVolume * determinant;
    maximumDeformationJMismatch = Math.max(maximumDeformationJMismatch,
      Math.abs(determinant / particle.J - 1));
    return { x, y, radius, extentX, extentY,
      inverse00: d / determinant, inverse01: -b / determinant,
      inverse10: -c / determinant, inverse11: a / determinant };
  });
  const originX = minX - cellSize, originY = minY - cellSize;
  const width = Math.ceil((maxX - originX + cellSize) / cellSize);
  const height = Math.ceil((maxY - originY + cellSize) / cellSize);
  const gridCells = width * height;
  if (!Number.isSafeInteger(gridCells) || gridCells > 2_000_000) {
    throw new RangeError('Deformation particle grid exceeds budget');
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
        if (ux * ux + uy * uy <= ellipse.radius ** 2) occupied[row * width + column] = 1;
      }
    }
  }
  let occupiedCells = 0;
  for (const value of occupied) occupiedCells += value;
  return { area: occupiedCells * cellSize ** 2, targetJArea,
    targetDeformationArea, maximumDeformationJMismatch, gridCells };
}
