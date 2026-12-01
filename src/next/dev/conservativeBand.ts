/** Isolated P11a transport gate, a periodic 1-D extrusion of a 3-D divergence-free shear flow.
 * Common finite-volume fluxes carry volume, momentum and a material amount across the core/band interface.
 * MUSCL/minmod + SSPRK2; no pressure, APIC C reconstruction or free-surface reconstruction is claimed here.
 * Numerical protocol: L=.6 m, u=.8 m/s, dt=1/240 s, four seconds, same axial resolutions as the product tank.
 */
const f = Math.fround;
const minmod = (a: number, b: number) => (a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a), Math.abs(b)));
export function conservativeTransport(
  fields: readonly Float32Array[],
  courant: number,
): Float32Array<ArrayBuffer>[] {
  if (!(courant >= 0 && courant <= 0.5)) throw new RangeError('Transport requires 0 <= CFL <= 0.5');
  const n = fields[0].length;
  const euler = (q: Float32Array) => {
    const flux = new Float32Array(n),
      next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const left = q[(i + n - 1) % n],
        centre = q[i],
        right = q[(i + 1) % n];
      flux[i] = f(courant * f(centre + f(0.5 * minmod(f(centre - left), f(right - centre)))));
    }
    for (let i = 0; i < n; i++) next[i] = f(q[i] - f(flux[i] - flux[(i + n - 1) % n]));
    return next;
  };
  return fields.map((q) => {
    const a = euler(q),
      b = euler(a);
    return b.map((v, i) => f(f(q[i] + v) * 0.5));
  });
}
export function conservativeBandProbe(n: number) {
  const length = 0.6,
    speed = 0.8,
    amplitude = 0.5,
    dt = 1 / 240,
    seconds = 4,
    dx = length / n,
    courant = (speed * dt) / dx;
  const initial = Array.from({ length: 4 }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * dx;
    initial[0][i] = 1;
    initial[1][i] = speed;
    initial[2][i] = amplitude * Math.sin((2 * Math.PI * x) / length);
    initial[3][i] = x >= 0.1 && x <= 0.4 ? 0.01 : 0;
  }
  const sums = (fields: readonly Float32Array[]) => fields.map((q) => q.reduce((s, v) => s + v, 0));
  const start = sums(initial);
  let fields = initial,
    maxVolumeError = 0,
    maxMaterialError = 0,
    maxUniformVelocityError = 0;
  let maxInterfaceVelocityError = 0,
    exchangedCells = 0;
  const lastBand = Array<boolean>(n).fill(false);
  for (let tick = 0; tick < seconds / dt; tick++) {
    fields = conservativeTransport(fields, courant);
    const t = (tick + 1) * dt,
      totals = sums(fields);
    maxVolumeError = Math.max(maxVolumeError, Math.abs(totals[0] / start[0] - 1));
    maxMaterialError = Math.max(maxMaterialError, Math.abs(totals[3] / start[3] - 1));
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * dx,
        wrapped = (((x - speed * t) % length) + length) % length;
      const distance = Math.min(wrapped, length - wrapped) / dx;
      const band = distance <= 3;
      if (band !== lastBand[i]) exchangedCells++;
      lastBand[i] = band;
      maxUniformVelocityError = Math.max(
        maxUniformVelocityError,
        Math.abs(fields[1][i] / fields[0][i] - speed),
      );
      // Exact advected particle velocity of this shear wave; compare where the representation switches.
      if (distance >= 1.5 && distance <= 3)
        maxInterfaceVelocityError = Math.max(
          maxInterfaceVelocityError,
          Math.abs(fields[2][i] / fields[0][i] - amplitude * Math.sin((2 * Math.PI * wrapped) / length)),
        );
    }
  }
  let sine = 0,
    cosine = 0;
  for (let i = 0; i < n; i++) {
    const angle = (2 * Math.PI * ((i + 0.5) * dx - speed * seconds)) / length;
    sine += (fields[2][i] * Math.sin(angle) * 2) / n;
    cosine += (fields[2][i] * Math.cos(angle) * 2) / n;
  }
  const amplitudeRatio = Math.hypot(sine, cosine) / amplitude;
  return {
    n,
    length,
    speed,
    amplitude,
    dt,
    seconds,
    dx,
    courant,
    maxVolumeError,
    maxMaterialError,
    maxUniformVelocityError,
    maxInterfaceVelocityError,
    exchangedCells,
    amplitudeRatio,
    finite: fields.every((q) => q.every(Number.isFinite)),
    positiveVolume: fields[0].every((v) => v >= 0),
    positiveMaterial: fields[3].every((v) => v >= 0),
    transportGate:
      maxVolumeError <= 0.001 && maxMaterialError <= 0.0001 && Math.abs(amplitudeRatio - 1) <= 0.05,
    productQualified: false,
  };
}
