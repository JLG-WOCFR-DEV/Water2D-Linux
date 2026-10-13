/** Independent material-volume witness for an intact structured particle cube.
 * Each hexahedral cell is divided into six signed tetrahedra; it is not a
 * general free-surface reconstruction after tearing or topology changes. */
export interface ParticleLagrangianVolume3d {
  readonly signedVolume: number;
  readonly invertedTetrahedra: number;
  readonly minimumSignedTetrahedronVolume: number;
}

type Corner = readonly [number, number, number];
const origin: Corner = [0, 0, 0], opposite: Corner = [1, 1, 1];
const tetrahedra: readonly (readonly [Corner, Corner, Corner, Corner])[] = [
  [origin, [1, 0, 0], [1, 1, 0], opposite],
  [origin, [1, 0, 0], [1, 0, 1], opposite],
  [origin, [0, 1, 0], [1, 1, 0], opposite],
  [origin, [0, 1, 0], [0, 1, 1], opposite],
  [origin, [0, 0, 1], [1, 0, 1], opposite],
  [origin, [0, 0, 1], [0, 1, 1], opposite],
];

function triple(a: readonly number[], b: readonly number[], c: readonly number[]): number {
  return a[0] * (b[1] * c[2] - b[2] * c[1])
    + a[1] * (b[2] * c[0] - b[0] * c[2])
    + a[2] * (b[0] * c[1] - b[1] * c[0]);
}

export function particleLagrangianVolume3d(particles: readonly {
  readonly position: readonly number[];
}[], dimensions: readonly [number, number, number]): ParticleLagrangianVolume3d {
  if (dimensions.length !== 3 || dimensions.some(value => !Number.isSafeInteger(value)
    || value < 2 || value > 30) || particles.length !== dimensions[0] * dimensions[1] * dimensions[2]
    || particles.some(particle => particle.position.length !== 3
      || particle.position.some(value => !Number.isFinite(value)))) {
    throw new RangeError('Invalid 3D material lattice');
  }
  const [nx, ny, nz] = dimensions;
  const at = (x: number, y: number, z: number) => particles[(z * ny + y) * nx + x].position;
  let signedVolume = 0, invertedTetrahedra = 0, minimumSignedTetrahedronVolume = Infinity;
  for (let z = 0; z + 1 < nz; z++) for (let y = 0; y + 1 < ny; y++) for (let x = 0; x + 1 < nx; x++) {
    for (const [u, v, w, t] of tetrahedra) {
      const p = at(x + u[0], y + u[1], z + u[2]);
      const q = at(x + v[0], y + v[1], z + v[2]);
      const r = at(x + w[0], y + w[1], z + w[2]);
      const s = at(x + t[0], y + t[1], z + t[2]);
      const difference = (other: readonly number[]) => other.map((value, axis) => value - p[axis]);
      const referenceSign = Math.sign(triple(v, w, t));
      const volume = referenceSign * triple(difference(q), difference(r), difference(s)) / 6;
      signedVolume += volume;
      if (volume <= 0) invertedTetrahedra++;
      minimumSignedTetrahedronVolume = Math.min(minimumSignedTetrahedronVolume, volume);
    }
  }
  return { signedVolume, invertedTetrahedra, minimumSignedTetrahedronVolume };
}
