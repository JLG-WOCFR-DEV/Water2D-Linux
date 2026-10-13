/** Bounded research remap for a fully immersed moving disk on one MAC face lattice.
 * Match shrinking and growing dual fluid areas through wet lattice cells. This
 * preserves mass/momentum numerically, but deposits donor momentum directly at
 * the remote receiver. It is intentionally a rejected transport diagnostic.
 */
export function matchFaceVolumeAndMomentum(oldArea, newArea, oldVelocity, width, height, options = {}) {
  const count = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2
    || oldArea.length !== count || newArea.length !== count || oldVelocity.length !== count) {
    throw new RangeError('Invalid MAC remap dimensions');
  }
  const epsilon = 1e-13;
  const supply = new Float64Array(count), demand = new Float64Array(count);
  const momentum = new Float64Array(count), velocity = new Float64Array(count);
  const accessible = new Uint8Array(count);
  let oldVolume = 0, newVolume = 0, oldMomentum = 0, oldEnergy = 0;
  for (let i = 0; i < count; i++) {
    const before = oldArea[i], after = newArea[i], speed = oldVelocity[i];
    if (![before, after, speed].every(Number.isFinite) || before < -epsilon || after < -epsilon) {
      throw new RangeError('Invalid MAC remap area or velocity');
    }
    const a = Math.max(0, before), b = Math.max(0, after);
    oldVolume += a; newVolume += b;
    accessible[i] = a > epsilon || b > epsilon ? 1 : 0;
    supply[i] = Math.max(0, a - b);
    demand[i] = Math.max(0, b - a);
    momentum[i] = a * speed;
    oldMomentum += momentum[i]; oldEnergy += 0.5 * a * speed * speed;
  }
  if (Math.abs(oldVolume - newVolume) > 1e-9) {
    throw new RangeError('Moving free surface needs a separate mass flux');
  }
  const queue = new Int32Array(count), distance = new Int32Array(count);
  const predecessor = new Int32Array(count);
  const edgeFlow = new Map();
  const outgoing = new Float64Array(count);
  const visited = new Int32Array(count);
  let stamp = 0, transferredArea = 0, weightedDistance = 0, maximumDistanceCells = 0;
  const nearestDemand = source => {
    stamp++;
    let head = 0, tail = 1;
    queue[0] = source; visited[source] = stamp; distance[source] = 0;
    while (head < tail) {
      const cell = queue[head++];
      if (cell !== source && demand[cell] > epsilon) return cell;
      const x = cell % width, y = Math.floor(cell / width);
      const neighbors = [x > 0 ? cell - 1 : -1, x + 1 < width ? cell + 1 : -1,
        y > 0 ? cell - width : -1, y + 1 < height ? cell + width : -1];
      for (const neighbor of neighbors) if (neighbor >= 0 && accessible[neighbor]
        && (!options.localEdges || oldArea[cell] - outgoing[cell] > epsilon)
        && visited[neighbor] !== stamp) {
        visited[neighbor] = stamp;
        distance[neighbor] = distance[cell] + 1;
        predecessor[neighbor] = cell;
        queue[tail++] = neighbor;
      }
    }
    throw new RangeError(`Wet MAC remap has no capacity from face ${source}; supply=${supply[source]}; remainingDemand=${demand.reduce((a, b) => a + b, 0)}`);
  };
  for (let source = 0; source < count; source++) {
    while (supply[source] > epsilon) {
      const target = nearestDemand(source);
      const path = [];
      if (options.localEdges) {
        for (let cell = target; cell !== source; cell = predecessor[cell]) {
          path.push([predecessor[cell], cell]);
        }
      }
      const capacity = options.localEdges
        ? path.reduce((limit, [from]) => Math.min(limit, oldArea[from] - outgoing[from]), Infinity)
        : Infinity;
      const area = Math.min(supply[source], demand[target], capacity);
      if (!(area > epsilon)) throw new RangeError('No positive local remap route capacity');
      supply[source] -= area; demand[target] -= area;
      if (options.localEdges) {
        for (const [from, to] of path) {
          const key = from * count + to;
          edgeFlow.set(key, (edgeFlow.get(key) ?? 0) + area);
          outgoing[from] += area;
        }
      } else {
        const carriedMomentum = area * oldVelocity[source];
        momentum[source] -= carriedMomentum;
        momentum[target] += carriedMomentum;
      }
      transferredArea += area;
      weightedDistance += area * distance[target];
      maximumDistanceCells = Math.max(maximumDistanceCells, distance[target]);
    }
  }
  if (options.localEdges) {
    for (const [key, gross] of edgeFlow) {
      const from = Math.floor(key / count), to = key % count;
      const net = gross - (edgeFlow.get(to * count + from) ?? 0);
      if (net <= 0) continue;
      momentum[from] -= net * oldVelocity[from];
      momentum[to] += net * oldVelocity[from];
    }
  }
  let maximumOutgoingFraction = 0;
  for (let i = 0; i < count; i++) {
    if (outgoing[i] > oldArea[i] + 1e-11) {
      throw new RangeError(`Local MAC flux exceeds old fluid area at face ${i}: ${outgoing[i]} > ${oldArea[i]}`);
    }
    if (oldArea[i] > epsilon) maximumOutgoingFraction = Math.max(maximumOutgoingFraction, outgoing[i] / oldArea[i]);
  }
  let newMomentum = 0, newEnergy = 0;
  for (let i = 0; i < count; i++) {
    if (demand[i] > 2e-11) throw new RangeError('Unmatched MAC fluid volume');
    velocity[i] = newArea[i] > epsilon ? momentum[i] / newArea[i] : 0;
    if (!Number.isFinite(velocity[i])) throw new RangeError('MAC remap velocity overflow');
    newMomentum += Math.max(0, newArea[i]) * velocity[i];
    newEnergy += 0.5 * Math.max(0, newArea[i]) * velocity[i] ** 2;
  }
  if (Math.abs(newMomentum - oldMomentum) > 1e-9
    || newEnergy > oldEnergy + 1e-9) {
    throw new RangeError('MAC remap lost momentum or increased kinetic energy');
  }
  return { velocity, transferredArea, meanDistanceCells: weightedDistance / (transferredArea || 1),
    maximumDistanceCells, volumeResidual: newVolume - oldVolume,
    momentumResidual: newMomentum - oldMomentum, oldEnergy, newEnergy,
    ...(options.localEdges ? { maximumOutgoingFraction, edgeCount: edgeFlow.size } : {}) };
}
