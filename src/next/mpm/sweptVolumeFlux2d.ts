/** Bounded f64 finite-volume remap on one interior MAC face lattice.
 * The old/new disk cut fractions must be supplied from the same geometry as
 * the projection. This transports dual-cell momentum, not MPM particles.
 */
export interface SweptVolumeFlux2dInput {
  readonly oldArea: Float64Array;
  readonly newArea: Float64Array;
  readonly oldVelocity: Float64Array;
  readonly width: number;
  readonly height: number;
  readonly origin: readonly [number, number];
  readonly dx: number;
  readonly dt: number;
  readonly radius: number;
  readonly oldCenter: readonly [number, number];
  readonly newCenter: readonly [number, number];
  readonly axis: 'x' | 'y';
}

export interface SweptVolumeFlux2dResult {
  readonly velocity: Float64Array;
  readonly iterations: number;
  readonly components: number;
  readonly edges: number;
  readonly ignoredDustArea: number;
  readonly maximumVolumeResidual: number;
  /** Area-weighted velocity, before multiplication by water density. */
  readonly momentumResidual: number;
  readonly maximumOutgoingFraction: number;
  readonly maximumResolvedOutgoingFraction: number;
  readonly overOneAreaFraction: number;
  readonly overTenAreaFraction: number;
  readonly maximumEdgeSpeed: number;
  readonly totalFluxArea: number;
  readonly oldEnergy: number;
  readonly newEnergy: number;
}

interface Edge { readonly a: number; readonly b: number;
  readonly opening: number; readonly weight: number; }
interface OutgoingEdge { readonly to: number; readonly area: number; }

export function sweptVolumeFluxRemap2d(input: SweptVolumeFlux2dInput): SweptVolumeFlux2dResult {
  const { oldArea, newArea, oldVelocity, width, height, origin, dx, dt,
    radius, oldCenter, newCenter, axis } = input;
  const count = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2
    || oldArea.length !== count || newArea.length !== count || oldVelocity.length !== count
    || !['x', 'y'].includes(axis) || !Number.isFinite(dx) || dx <= 0
    || !Number.isFinite(dt) || dt <= 0 || !Number.isFinite(radius) || radius <= 0) {
    throw new RangeError('Invalid swept-volume lattice');
  }
  if (origin.length !== 2 || oldCenter.length !== 2 || newCenter.length !== 2
    || ![...origin, ...oldCenter, ...newCenter].every(Number.isFinite)
    || width > 257 || height > 257
    || oldArea.some(value => !Number.isFinite(value) || value < 0)
    || newArea.some(value => !Number.isFinite(value) || value < 0)
    || oldVelocity.some(value => !Number.isFinite(value))) {
    throw new RangeError('Non-finite or out-of-range swept-volume state');
  }
  for (let i = 0; i < count; i++) {
    const full = axis === 'y' && Math.floor(i / width) === height - 1
      ? dx * dx / 2 : dx * dx;
    if (oldArea[i] > full + 1e-12 || newArea[i] > full + 1e-12) {
      throw new RangeError('Swept-volume area exceeds its MAC dual cell');
    }
  }
  const openSegment = (fixed: number, low: number, high: number,
    center: readonly [number, number], horizontal: boolean): number => {
    const offset = fixed - center[horizontal ? 0 : 1];
    if (Math.abs(offset) >= radius) return high - low;
    const half = Math.sqrt(Math.max(0, radius * radius - offset * offset));
    const middle = center[horizontal ? 1 : 0];
    const blocked = Math.max(0, Math.min(high, middle + half) - Math.max(low, middle - half));
    return Math.max(0, high - low - blocked);
  };
  const bounds = (index: number): readonly [number, number, number, number] => {
    const x = index % width, y = Math.floor(index / width);
    const cx = origin[0] + (x + (axis === 'x' ? 1 : 0.5)) * dx;
    const cy = origin[1] + (y + (axis === 'x' ? 0.5 : 1)) * dx;
    return [cx - dx / 2, cy - dx / 2, cx + dx / 2,
      cy + (axis === 'y' && y === height - 1 ? 0 : dx / 2)];
  };
  const edges: Edge[] = [], diagonal = new Float64Array(count);
  const adjacency: number[][] = Array.from({ length: count }, () => []);
  const addEdge = (a: number, b: number, horizontal: boolean): void => {
    if (Math.max(oldArea[a], newArea[a]) < 1e-13
      || Math.max(oldArea[b], newArea[b]) < 1e-13) return;
    const A = bounds(a), B = bounds(b);
    const fixed = horizontal ? (A[2] + B[0]) / 2 : (A[3] + B[1]) / 2;
    const low = horizontal ? Math.max(A[1], B[1]) : Math.max(A[0], B[0]);
    const high = horizontal ? Math.min(A[3], B[3]) : Math.min(A[2], B[2]);
    const opening = 0.5 * (openSegment(fixed, low, high, oldCenter, horizontal)
      + openSegment(fixed, low, high, newCenter, horizontal));
    if (opening <= dx * 1e-9) return;
    const weight = opening / dx;
    edges.push({ a, b, opening, weight });
    diagonal[a] += weight; diagonal[b] += weight;
    adjacency[a].push(b); adjacency[b].push(a);
  };
  for (let i = 0; i < count; i++) {
    const x = i % width, y = Math.floor(i / width);
    if (x + 1 < width) addEdge(i, i + 1, true);
    if (y + 1 < height) addEdge(i, i + width, false);
  }
  const anchor = new Uint8Array(count);
  const queue = new Int32Array(count), component = new Int32Array(count).fill(-1);
  const componentSources: number[] = [];
  let components = 0;
  for (let i = 0; i < count; i++) {
    if (Math.max(oldArea[i], newArea[i]) < 1e-13 || component[i] >= 0) continue;
    anchor[i] = 1;
    let head = 0, tail = 1, source = 0;
    queue[0] = i; component[i] = components;
    while (head < tail) {
      const cell = queue[head++];
      source += oldArea[cell] - newArea[cell];
      for (const neighbor of adjacency[cell]) if (component[neighbor] < 0) {
        component[neighbor] = components;
        queue[tail++] = neighbor;
      }
    }
    componentSources.push(source);
    components++;
  }
  if (componentSources.some(value => Math.abs(value) > 1e-9)) {
    throw new RangeError(`Cut-cell components cannot exchange water: ${componentSources.join(',')}`);
  }
  let ignoredDustArea = 0;
  const rhs = Float64Array.from({ length: count }, (_, i) => {
    if (Math.max(oldArea[i], newArea[i]) < 1e-13) {
      ignoredDustArea += Math.abs(oldArea[i] - newArea[i]);
      return 0;
    }
    return anchor[i] ? 0 : oldArea[i] - newArea[i];
  });
  if (ignoredDustArea > 1e-11) {
    throw new RangeError('Inactive cut-cell volume change exceeds the dust budget');
  }
  const dot = (a: Float64Array, b: Float64Array): number => { let value = 0; for (let i = 0; i < count; i++) value += a[i] * b[i]; return value; };
  const apply = (source: Float64Array, target: Float64Array): void => {
    target.fill(0);
    for (const { a, b, weight } of edges) {
      const flux = weight * (source[a] - source[b]);
      target[a] += flux; target[b] -= flux;
    }
    for (let i = 0; i < count; i++) if (anchor[i]) target[i] = source[i];
  };
  const pressure = new Float64Array(count), residual = Float64Array.from(rhs);
  const z = Float64Array.from(rhs, (value, i) => value / (anchor[i] ? 1 : Math.max(diagonal[i], 1e-12)));
  const direction = Float64Array.from(z), applied = new Float64Array(count);
  const rhsNorm = Math.sqrt(dot(rhs, rhs));
  let rz = dot(residual, z), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-10 && iterations < 4096) {
    apply(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0) || !Number.isFinite(denominator)) throw new RangeError('Geometric flux Laplacian lost definiteness');
    const alpha = rz / denominator;
    for (let i = 0; i < count; i++) {
      pressure[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      z[i] = residual[i] / (anchor[i] ? 1 : Math.max(diagonal[i], 1e-12));
    }
    const nextRz = dot(residual, z), beta = nextRz / rz;
    for (let i = 0; i < count; i++) direction[i] = z[i] + beta * direction[i];
    rz = nextRz; iterations++;
  }
  if (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-9) {
    throw new RangeError(`Geometric flux did not converge in ${iterations} steps; relative residual=${Math.sqrt(dot(residual, residual)) / rhsNorm}`);
  }
  // Pressure-gradient fluxes always run from greater to smaller potential.
  // The directed graph is acyclic, so process each donor before its receivers.
  // This implicit upwind update carries momentum through newly dry cells instead
  // of leaving a nonzero momentum in a cell with zero final water mass.
  const outgoing = new Float64Array(count), incomingArea = new Float64Array(count);
  const incomingMomentum = new Float64Array(count), volumeChange = new Float64Array(count);
  const outgoingEdges: OutgoingEdge[][] = Array.from({ length: count }, () => []);
  let maximumEdgeSpeed = 0, totalFluxArea = 0;
  for (const { a, b, weight, opening } of edges) {
    const signed = weight * (pressure[a] - pressure[b]);
    const from = signed >= 0 ? a : b, to = signed >= 0 ? b : a;
    const area = Math.abs(signed);
    outgoing[from] += area;
    incomingArea[to] += area;
    outgoingEdges[from].push({ to, area });
    volumeChange[a] -= signed; volumeChange[b] += signed;
    maximumEdgeSpeed = Math.max(maximumEdgeSpeed, area / (opening * dt));
    totalFluxArea += area;
  }
  const velocity = new Float64Array(count);
  const order = Array.from({ length: count }, (_, i) => i)
    .sort((a, b) => pressure[b] - pressure[a] || a - b);
  for (const i of order) {
    const availableArea = oldArea[i] + incomingArea[i];
    if (availableArea > 1e-15) {
      velocity[i] = (oldArea[i] * oldVelocity[i] + incomingMomentum[i]) / availableArea;
    }
    if (!Number.isFinite(velocity[i])) throw new RangeError('Swept upwind velocity overflow');
    for (const { to, area } of outgoingEdges[i]) incomingMomentum[to] += area * velocity[i];
  }
  let maximumVolumeResidual = 0, maximumOutgoingFraction = 0;
  let maximumResolvedOutgoingFraction = 0, overOneArea = 0, overTenArea = 0, totalOldArea = 0;
  let oldMomentum = 0, newMomentum = 0, oldEnergy = 0, newEnergy = 0;
  for (let i = 0; i < count; i++) {
    maximumVolumeResidual = Math.max(maximumVolumeResidual,
      Math.abs(oldArea[i] + volumeChange[i] - newArea[i]));
    totalOldArea += oldArea[i];
    if (oldArea[i] > 1e-13) {
      const fraction = outgoing[i] / oldArea[i];
      maximumOutgoingFraction = Math.max(maximumOutgoingFraction, fraction);
      if (oldArea[i] >= 0.1 * dx * dx) {
        maximumResolvedOutgoingFraction = Math.max(maximumResolvedOutgoingFraction, fraction);
      }
      if (fraction > 1) overOneArea += oldArea[i];
      if (fraction > 10) overTenArea += oldArea[i];
    }
    oldMomentum += oldArea[i] * oldVelocity[i]; newMomentum += newArea[i] * velocity[i];
    oldEnergy += 0.5 * oldArea[i] * oldVelocity[i] ** 2;
    newEnergy += 0.5 * newArea[i] * velocity[i] ** 2;
  }
  if (maximumVolumeResidual > 1e-9 || Math.abs(newMomentum - oldMomentum) > 1e-11
    || newEnergy > oldEnergy + 1e-10) {
    throw new RangeError('Swept geometric flux failed volume, momentum or energy bound');
  }
  return { velocity, iterations, components, edges: edges.length, ignoredDustArea,
    maximumVolumeResidual, momentumResidual: newMomentum - oldMomentum,
    maximumOutgoingFraction, maximumResolvedOutgoingFraction,
    overOneAreaFraction: overOneArea / totalOldArea,
    overTenAreaFraction: overTenArea / totalOldArea,
    maximumEdgeSpeed, totalFluxArea, oldEnergy, newEnergy };
}
