/** Geometric disc-union proxy for a 2D particle snapshot. It is independent of
 * MPM J and grid-density feedback, but it is not a liquid surface or proof of
 * volume conservation: gaps and overlaps depend on particle sampling. */
export interface ParticleAreaProxy2d {
  readonly area: number;
  readonly nominalArea: number;
  readonly occupiedCells: number;
  readonly gridCells: number;
  readonly cellSize: number;
}

export function particleAreaProxy2d(particles: readonly {
  readonly position: readonly number[];
  readonly restVolume: number;
}[], cellSize: number): ParticleAreaProxy2d {
  if (!particles.length || particles.length > 100_000
    || !Number.isFinite(cellSize) || cellSize <= 0) {
    throw new RangeError('Invalid particle-area proxy input');
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let nominalArea = 0;
  const circles = particles.map((particle, index) => {
    const [x, y] = particle.position;
    if (particle.position.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(particle.restVolume) || particle.restVolume <= 0) {
      throw new RangeError(`Invalid particle-area proxy particle ${index}`);
    }
    const radius = Math.sqrt(particle.restVolume / Math.PI);
    nominalArea += particle.restVolume;
    minX = Math.min(minX, x - radius); minY = Math.min(minY, y - radius);
    maxX = Math.max(maxX, x + radius); maxY = Math.max(maxY, y + radius);
    return { x, y, radius };
  });
  minX -= cellSize; minY -= cellSize;
  const width = Math.ceil((maxX - minX + cellSize) / cellSize);
  const height = Math.ceil((maxY - minY + cellSize) / cellSize);
  const gridCells = width * height;
  if (!Number.isSafeInteger(gridCells) || gridCells > 2_000_000) {
    throw new RangeError('Particle-area proxy grid exceeds budget');
  }
  const occupied = new Uint8Array(gridCells);
  for (const { x, y, radius } of circles) {
    const left = Math.max(0, Math.floor((x - radius - minX) / cellSize));
    const right = Math.min(width - 1, Math.ceil((x + radius - minX) / cellSize));
    const bottom = Math.max(0, Math.floor((y - radius - minY) / cellSize));
    const top = Math.min(height - 1, Math.ceil((y + radius - minY) / cellSize));
    for (let row = bottom; row <= top; row++) {
      const dy = minY + (row + 0.5) * cellSize - y;
      for (let column = left; column <= right; column++) {
        const dx = minX + (column + 0.5) * cellSize - x;
        if (dx * dx + dy * dy <= radius * radius) occupied[row * width + column] = 1;
      }
    }
  }
  let occupiedCells = 0;
  for (const value of occupied) occupiedCells += value;
  return { area: occupiedCells * cellSize * cellSize,
    nominalArea, occupiedCells, gridCells, cellSize };
}
