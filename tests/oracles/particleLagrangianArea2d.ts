/** Signed material area of a structured 2D particle sheet. Valid as a
 * deformation diagnostic while neighbors retain their topology; a folded or
 * torn sheet is reported, not silently converted to positive fluid volume. */
export interface ParticleLagrangianArea2d {
  readonly signedArea: number;
  readonly absoluteArea: number;
  readonly invertedQuads: number;
  readonly minimumQuadArea: number;
  readonly maximumQuadArea: number;
  /** 1 for a square, greater for elongated or sheared quads. */
  readonly maximumShapeDistortion: number;
  readonly minimumAdjacentDistance: number;
  readonly maximumAdjacentDistance: number;
}

export function particleLagrangianArea2d(particles: readonly {
  readonly position: readonly number[];
}[], columns: number): ParticleLagrangianArea2d {
  if (!Number.isSafeInteger(columns) || columns < 2 || particles.length < columns * 2
    || particles.length % columns !== 0 || particles.length > 100_000) {
    throw new RangeError('Invalid structured particle sheet');
  }
  const rows = particles.length / columns;
  for (const particle of particles) {
    if (particle.position.length !== 2 || particle.position.some(value => !Number.isFinite(value))) {
      throw new RangeError('Invalid structured particle position');
    }
  }
  let signedArea = 0, absoluteArea = 0, invertedQuads = 0;
  let minimumQuadArea = Infinity, maximumQuadArea = -Infinity;
  let maximumShapeDistortion = 0, minimumAdjacentDistance = Infinity;
  let maximumAdjacentDistance = 0;
  for (let y = 0; y < rows - 1; y++) for (let x = 0; x < columns - 1; x++) {
    const lowerLeft = particles[y * columns + x].position;
    const lowerRight = particles[y * columns + x + 1].position;
    const upperRight = particles[(y + 1) * columns + x + 1].position;
    const upperLeft = particles[(y + 1) * columns + x].position;
    const corners = [lowerLeft, lowerRight, upperRight, upperLeft];
    let twiceArea = 0;
    for (let i = 0; i < 4; i++) {
      const first = corners[i], second = corners[(i + 1) % 4];
      twiceArea += first[0] * second[1] - second[0] * first[1];
    }
    const area = 0.5 * twiceArea;
    let perimeter = 0;
    for (let i = 0; i < 4; i++) {
      const first = corners[i], second = corners[(i + 1) % 4];
      const length = Math.hypot(first[0] - second[0], first[1] - second[1]);
      perimeter += length;
      minimumAdjacentDistance = Math.min(minimumAdjacentDistance, length);
      maximumAdjacentDistance = Math.max(maximumAdjacentDistance, length);
    }
    maximumShapeDistortion = Math.max(maximumShapeDistortion,
      area === 0 ? Infinity : perimeter * perimeter / (16 * Math.abs(area)));
    signedArea += area;
    absoluteArea += Math.abs(area);
    if (area <= 0) invertedQuads++;
    minimumQuadArea = Math.min(minimumQuadArea, area);
    maximumQuadArea = Math.max(maximumQuadArea, area);
  }
  return { signedArea, absoluteArea, invertedQuads,
    minimumQuadArea, maximumQuadArea, maximumShapeDistortion,
    minimumAdjacentDistance, maximumAdjacentDistance };
}
