/** Structured-sheet ellipse diagnostic. The local deformation basis comes from
 * neighboring particle positions; each footprint area is restVolume × J.
 * Topology is required, so this is not a general droplet/3D reconstruction. */
export interface ParticleAnisotropicArea2d {
  readonly area: number;
  readonly targetMaterialArea: number;
  readonly occupiedCells: number;
  readonly gridCells: number;
  readonly maximumStretch: number;
}

export function particleAnisotropicArea2d(particles: readonly {
  readonly position: readonly number[];
  readonly restVolume: number;
  readonly J: number;
}[], columns: number, restSpacing: readonly [number, number], cellSize: number): ParticleAnisotropicArea2d {
  if (!Number.isSafeInteger(columns) || columns < 2 || particles.length < columns * 2
    || particles.length % columns !== 0 || particles.length > 10_000
    || restSpacing.some(value => !Number.isFinite(value) || value <= 0)
    || !Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError('Invalid anisotropic particle sheet');
  }
  const rows = particles.length / columns;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let targetMaterialArea = 0, maximumStretch = 0;
  const ellipses = particles.map((particle, index) => {
    const [x, y] = particle.position;
    if (particle.position.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(particle.restVolume) || particle.restVolume <= 0
      || !Number.isFinite(particle.J) || particle.J <= 0) {
      throw new RangeError(`Invalid anisotropic particle ${index}`);
    }
    const px = index % columns, py = Math.floor(index / columns);
    const left = particles[index - (px > 0 ? 1 : 0)].position;
    const right = particles[index + (px + 1 < columns ? 1 : 0)].position;
    const down = particles[index - (py > 0 ? columns : 0)].position;
    const up = particles[index + (py + 1 < rows ? columns : 0)].position;
    const xScale = (px > 0 && px + 1 < columns ? 2 : 1) * restSpacing[0];
    const yScale = (py > 0 && py + 1 < rows ? 2 : 1) * restSpacing[1];
    const f00 = (right[0] - left[0]) / xScale, f10 = (right[1] - left[1]) / xScale;
    const f01 = (up[0] - down[0]) / yScale, f11 = (up[1] - down[1]) / yScale;
    const determinant = f00 * f11 - f01 * f10;
    if (!Number.isFinite(determinant) || determinant <= 1e-8) {
      throw new RangeError(`Anisotropic particle ${index} has inverted or singular basis`);
    }
    const scale = Math.sqrt(particle.J / determinant);
    const a = f00 * scale, b = f01 * scale, c = f10 * scale, d = f11 * scale;
    const detA = a * d - b * c;
    const radius = Math.sqrt(particle.restVolume / Math.PI);
    const extentX = radius * Math.hypot(a, b), extentY = radius * Math.hypot(c, d);
    minX = Math.min(minX, x - extentX); maxX = Math.max(maxX, x + extentX);
    minY = Math.min(minY, y - extentY); maxY = Math.max(maxY, y + extentY);
    maximumStretch = Math.max(maximumStretch, Math.hypot(a, b, c, d));
    targetMaterialArea += particle.restVolume * particle.J;
    return { x, y, radius, extentX, extentY,
      inverse00: d / detA, inverse01: -b / detA,
      inverse10: -c / detA, inverse11: a / detA };
  });
  const originX = minX - cellSize, originY = minY - cellSize;
  const width = Math.ceil((maxX - originX + cellSize) / cellSize);
  const height = Math.ceil((maxY - originY + cellSize) / cellSize);
  const gridCells = width * height;
  if (!Number.isSafeInteger(gridCells) || gridCells > 2_000_000) {
    throw new RangeError('Anisotropic particle grid exceeds budget');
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
  return { area: occupiedCells * cellSize ** 2, targetMaterialArea,
    occupiedCells, gridCells, maximumStretch };
}
