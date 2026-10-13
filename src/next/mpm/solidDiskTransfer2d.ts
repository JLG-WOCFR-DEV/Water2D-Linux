/** Bounded 2D quadratic P2G/PIC transfer around one disk. Solid-interior nodes
 * are removed and the remaining positive stencil is corrected to reproduce
 * its particle's first moment. Affine/APIC state and moving geometry remain
 * outside this prototype.
 */
export interface SolidDiskTransfer2dInput {
  readonly nodeWidth: number;
  readonly nodeHeight: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly disk: { readonly center: readonly [number, number]; readonly radius: number };
  readonly particles: readonly {
    readonly position: readonly [number, number];
    readonly velocity: readonly [number, number];
    readonly mass: number;
  }[];
}

export interface SolidDiskTransfer2dResult {
  readonly nodeMass: Float64Array;
  readonly nodeVelocity: Float64Array;
  readonly stencils: readonly (readonly { readonly node: number; readonly weight: number }[])[];
  readonly mass: number;
  readonly nodeMassTotal: number;
  readonly momentumResidual: readonly [number, number];
  readonly orbitalAngularMomentumResidual: number;
  readonly interiorNodalMass: number;
  readonly clippedParticles: number;
  readonly minimumStencilNodes: number;
  readonly maximumFirstMomentErrorMetres: number;
  readonly maximumWeightChange: number;
  readonly activeSetCorrections: number;
  readonly triangleFallbackCorrections: number;
}

const finite = (value: number, name: string): number => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
  return value;
};

const weights = (fx: number): readonly [number, number, number] => [
  0.5 * (1.5 - fx) ** 2, 0.75 - (fx - 1) ** 2, 0.5 * (fx - 0.5) ** 2,
];

interface StencilEntry { node: number; x: number; y: number; weight: number }

/** Weighted minimum-change projection onto partition of unity and the two
 * first-moment constraints. At most nine nodes make exhaustive active-set
 * search bounded. Ill-conditioned cases use a feasible barycentric triangle
 * without claiming minimum weighted change; infeasible stencils are rejected. */
function correctFirstMoment(entries: StencilEntry[], px: number, py: number,
  dx: number): { maximumWeightChange: number; activeSet: boolean;
    triangleFallback: boolean } {
  const count = entries.length;
  const base = entries.map(entry => entry.weight);
  const offsets = entries.map(entry => [(entry.x - px) / dx,
    (entry.y - py) / dx] as const);
  const accurate = (values: readonly number[]): boolean => {
    let mass = 0, momentX = 0, momentY = 0;
    for (let index = 0; index < count; index++) {
      const value = values[index];
      if (!Number.isFinite(value) || value < -1e-13) return false;
      mass += Math.max(0, value);
      momentX += Math.max(0, value) * offsets[index][0];
      momentY += Math.max(0, value) * offsets[index][1];
    }
    return Math.abs(mass - 1) < 1e-10 && Math.hypot(momentX, momentY) < 1e-9;
  };
  const solve3 = (matrix: number[][], rhs: number[]): number[] | null => {
    const rows = matrix.map((row, index) => [...row, rhs[index]]);
    for (let column = 0; column < 3; column++) {
      let pivot = column;
      for (let row = column + 1; row < 3; row++) {
        if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
      }
      if (Math.abs(rows[pivot][column]) < 1e-12) return null;
      [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
      const scale = rows[column][column];
      for (let field = column; field < 4; field++) rows[column][field] /= scale;
      for (let row = 0; row < 3; row++) {
        if (row === column) continue;
        const factor = rows[row][column];
        for (let field = column; field < 4; field++) {
          rows[row][field] -= factor * rows[column][field];
        }
      }
    }
    return rows.map(row => row[3]);
  };
  const candidate = (mask: number): { corrected: number[]; cost: number } | null => {
    const gram = Array.from({ length: 3 }, () => [0, 0, 0]);
    const rhs = [1, 0, 0];
    for (let index = 0; index < count; index++) {
      if (!(mask & (1 << index))) continue;
      if (base[index] <= 1e-15) return null;
      const axis = [1, offsets[index][0], offsets[index][1]];
      for (let row = 0; row < 3; row++) {
        rhs[row] -= base[index] * axis[row];
        for (let column = 0; column < 3; column++) {
          gram[row][column] += base[index] * axis[row] * axis[column];
        }
      }
    }
    const multipliers = solve3(gram, rhs);
    if (!multipliers) return null;
    let cost = 0;
    const corrected = base.map((weight, index) => {
      const value = mask & (1 << index)
        ? weight * (1 + multipliers[0] + multipliers[1] * offsets[index][0]
          + multipliers[2] * offsets[index][1]) : 0;
      if (weight > 0) cost += (value - weight) ** 2 / weight;
      return value;
    });
    if (!accurate(corrected)) return null;
    return { corrected, cost };
  };
  const fullMask = (1 << count) - 1;
  let best = candidate(fullMask), bestMask = fullMask;
  if (!best) {
    for (let mask = 1; mask < fullMask; mask++) {
      if (mask.toString(2).replaceAll('0', '').length < 3) continue;
      const next = candidate(mask);
      if (next && (!best || next.cost < best.cost)) {
        best = next;
        bestMask = mask;
      }
    }
  }
  let triangleFallback = false;
  if (!best) {
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
      for (let k = j + 1; k < count; k++) {
        const [ix, iy] = offsets[i], [jx, jy] = offsets[j], [kx, ky] = offsets[k];
        const det = (jx - ix) * (ky - iy) - (jy - iy) * (kx - ix);
        if (Math.abs(det) < 1e-12) continue;
        const wj = (-ix * (ky - iy) + iy * (kx - ix)) / det;
        const wk = (-iy * (jx - ix) + ix * (jy - iy)) / det;
        const wi = 1 - wj - wk;
        if (Math.min(wi, wj, wk) < -1e-13) continue;
        const corrected = base.map(() => 0);
        corrected[i] = Math.max(0, wi);
        corrected[j] = Math.max(0, wj);
        corrected[k] = Math.max(0, wk);
        if (!accurate(corrected)) continue;
        const cost = corrected.reduce((sum, value, index) => sum
          + (value - base[index]) ** 2 / Math.max(base[index], 1e-15), 0);
        if (!best || cost < best.cost) best = { corrected, cost };
      }
    }
    triangleFallback = !!best;
  }
  if (!best) throw new RangeError('Solid-aware P2G first moment has no positive stencil');
  let maximumWeightChange = 0;
  for (let index = 0; index < count; index++) {
    maximumWeightChange = Math.max(maximumWeightChange,
      Math.abs(best.corrected[index] - base[index]));
    entries[index].weight = best.corrected[index] < 0 ? 0 : best.corrected[index];
  }
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const mx = entries.reduce((sum, entry) => sum + entry.weight * entry.x, 0);
  const my = entries.reduce((sum, entry) => sum + entry.weight * entry.y, 0);
  if (Math.abs(total - 1) > 1e-10 || Math.hypot(mx - px, my - py) > dx * 1e-9) {
    throw new RangeError('Solid-aware P2G first-moment correction is inaccurate');
  }
  return { maximumWeightChange, activeSet: bestMask !== fullMask,
    triangleFallback };
}

export function solidDiskP2g2d(input: SolidDiskTransfer2dInput): SolidDiskTransfer2dResult {
  const { nodeWidth: width, nodeHeight: height, origin, dx, disk, particles } = input;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 7 || height < 7 || width > 129 || height > 129
    || origin.length !== 2 || disk.center.length !== 2
    || !particles.length || particles.length > 10_000) {
    throw new RangeError('Invalid solid-aware P2G dimensions');
  }
  for (const value of [...origin, ...disk.center]) finite(value, 'coordinate');
  if (finite(dx, 'dx') <= 0 || finite(disk.radius, 'radius') <= 0) {
    throw new RangeError('Invalid solid-aware P2G scale');
  }
  const nodeMass = new Float64Array(width * height);
  const nodeMomentum = new Float64Array(2 * nodeMass.length);
  const stencils: { node: number; weight: number }[][] = [];
  let mass = 0, initialPx = 0, initialPy = 0, initialL = 0;
  let clippedParticles = 0, minimumStencilNodes = Infinity, maximumFirstMomentErrorMetres = 0;
  let maximumWeightChange = 0, activeSetCorrections = 0, triangleFallbackCorrections = 0;
  for (const [index, particle] of particles.entries()) {
    if (particle.position.length !== 2 || particle.velocity.length !== 2
      || [...particle.position, ...particle.velocity].some(value => !Number.isFinite(value))
      || finite(particle.mass, `particle ${index} mass`) <= 0) {
      throw new RangeError(`Invalid solid-aware P2G particle ${index}`);
    }
    const [px, py] = particle.position;
    if (Math.hypot(px - disk.center[0], py - disk.center[1]) <= disk.radius) {
      throw new RangeError('Particle center occupies the rigid disk');
    }
    const gx = (px - origin[0]) / dx, gy = (py - origin[1]) / dx;
    const bx = Math.floor(gx - 0.5 + 1e-9), by = Math.floor(gy - 0.5 + 1e-9);
    if (bx < 0 || by < 0 || bx + 2 >= width || by + 2 >= height) {
      throw new RangeError('Particle leaves complete quadratic stencil');
    }
    const wx = weights(gx - bx), wy = weights(gy - by);
    const admitted: StencilEntry[] = [];
    let available = 0;
    for (let oy = 0; oy < 3; oy++) for (let ox = 0; ox < 3; ox++) {
      const x = origin[0] + (bx + ox) * dx;
      const y = origin[1] + (by + oy) * dx;
      if (Math.hypot(x - disk.center[0], y - disk.center[1]) < disk.radius - dx * 1e-9) continue;
      const weight = wx[ox] * wy[oy];
      admitted.push({ node: (by + oy) * width + bx + ox, x, y, weight });
      available += weight;
    }
    if (admitted.length < 3 || !(available > 1e-8)) {
      throw new RangeError('Solid-aware P2G stencil is under-supported');
    }
    if (admitted.length < 9) clippedParticles++;
    minimumStencilNodes = Math.min(minimumStencilNodes, admitted.length);
    let meanX = 0, meanY = 0;
    for (const entry of admitted) {
      entry.weight /= available;
      meanX += entry.weight * entry.x;
      meanY += entry.weight * entry.y;
    }
    const initialFirstMomentError = Math.hypot(meanX - px, meanY - py);
    if (initialFirstMomentError > dx * 1e-10) {
      const correction = correctFirstMoment(admitted, px, py, dx);
      maximumWeightChange = Math.max(maximumWeightChange, correction.maximumWeightChange);
      if (correction.activeSet) activeSetCorrections++;
      if (correction.triangleFallback) triangleFallbackCorrections++;
    }
    const correctedMeanX = admitted.reduce((sum, entry) => sum + entry.weight * entry.x, 0);
    const correctedMeanY = admitted.reduce((sum, entry) => sum + entry.weight * entry.y, 0);
    maximumFirstMomentErrorMetres = Math.max(maximumFirstMomentErrorMetres,
      Math.hypot(correctedMeanX - px, correctedMeanY - py));
    const [vx, vy] = particle.velocity;
    const stencil = [];
    for (const entry of admitted) {
      const nodalMass = particle.mass * entry.weight;
      nodeMass[entry.node] += nodalMass;
      nodeMomentum[2 * entry.node] += nodalMass * vx;
      nodeMomentum[2 * entry.node + 1] += nodalMass * vy;
      stencil.push({ node: entry.node, weight: entry.weight });
    }
    stencils.push(stencil);
    mass += particle.mass;
    initialPx += particle.mass * vx;
    initialPy += particle.mass * vy;
    initialL += particle.mass * ((px - disk.center[0]) * vy - (py - disk.center[1]) * vx);
  }
  const nodeVelocity = new Float64Array(nodeMomentum.length);
  let nodeMassTotal = 0, gridPx = 0, gridPy = 0, gridL = 0, interiorNodalMass = 0;
  for (let node = 0; node < nodeMass.length; node++) {
    const nodalMass = nodeMass[node];
    if (!nodalMass) continue;
    nodeMassTotal += nodalMass;
    nodeVelocity[2 * node] = nodeMomentum[2 * node] / nodalMass;
    nodeVelocity[2 * node + 1] = nodeMomentum[2 * node + 1] / nodalMass;
    gridPx += nodeMomentum[2 * node]; gridPy += nodeMomentum[2 * node + 1];
    const x = origin[0] + node % width * dx - disk.center[0];
    const y = origin[1] + Math.floor(node / width) * dx - disk.center[1];
    gridL += x * nodeMomentum[2 * node + 1] - y * nodeMomentum[2 * node];
    if (Math.hypot(x, y) < disk.radius - dx * 1e-9) interiorNodalMass += nodalMass;
  }
  if (nodeVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Solid-aware P2G velocity overflow');
  }
  return { nodeMass, nodeVelocity, stencils, mass, nodeMassTotal,
    momentumResidual: [gridPx - initialPx, gridPy - initialPy],
    orbitalAngularMomentumResidual: gridL - initialL, interiorNodalMass,
    clippedParticles, minimumStencilNodes, maximumFirstMomentErrorMetres,
    maximumWeightChange, activeSetCorrections, triangleFallbackCorrections };
}

/** PIC gather using exactly the admitted P2G stencils; linear momentum on the
 * node grid is reproduced by the particle set. Angular conservation after
 * gather is not asserted because this prototype has no APIC state update. */
export function solidDiskG2p2d(input: SolidDiskTransfer2dInput,
  transfer: SolidDiskTransfer2dResult, nodeVelocity: Float64Array) {
  if (nodeVelocity.length !== 2 * transfer.nodeMass.length
    || transfer.stencils.length !== input.particles.length
    || nodeVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Invalid solid-aware G2P input');
  }
  let particlePx = 0, particlePy = 0, gridPx = 0, gridPy = 0;
  const velocities = input.particles.map((particle, index) => {
    let vx = 0, vy = 0;
    for (const { node, weight } of transfer.stencils[index]) {
      vx += weight * nodeVelocity[2 * node];
      vy += weight * nodeVelocity[2 * node + 1];
    }
    particlePx += particle.mass * vx;
    particlePy += particle.mass * vy;
    return [vx, vy] as const;
  });
  for (let node = 0; node < transfer.nodeMass.length; node++) {
    gridPx += transfer.nodeMass[node] * nodeVelocity[2 * node];
    gridPy += transfer.nodeMass[node] * nodeVelocity[2 * node + 1];
  }
  return { velocities, momentumResidual: [particlePx - gridPx,
    particlePy - gridPy] as readonly [number, number] };
}
