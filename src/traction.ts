/** Contrat déterministe de traction libre pour qualifier les pressions négatives. */

export const TRACTION_SIDE_3D = 16;
export const TRACTION_PARTICLE_COUNT_3D = TRACTION_SIDE_3D ** 3;
export const TRACTION_REST_SPACING_3D = 16;
export const TRACTION_AXIAL_STRAIN_3D = 0.2;
export const TRACTION_KERNEL_RADIUS_3D = 28;
export const TRACTION_INTERIOR_NEIGHBORS_3D = 18;
export const TRACTION_DT_3D = 1 / 120;
export const TRACTION_STEPS_3D = 240;
export const TRACTION_SAMPLE_EVERY_3D = 4;

type F32 = Float32Array<ArrayBuffer>;

export interface TractionLattice3D {
  positions: F32;
  velocities: F32;
  particleCount: number;
  side: number;
  restSpacing: number;
  axialSpacing: number;
  initialAxialStrain: number;
  referenceSeparation: number;
}

export interface TractionDiagnosticsOptions3D {
  particleCount: number;
  restSpacing?: number;
  kernelRadius?: number;
  centerX?: number;
  referenceSeparation?: number;
  boxMin?: readonly [number, number, number];
  boxMax?: readonly [number, number, number];
}

export interface TractionDiagnostics3D {
  particleCount: number;
  finitePositions: boolean;
  finiteVelocities: boolean;
  outsideDomain: number;
  leftCount: number;
  rightCount: number;
  leftCentroidX: number;
  rightCentroidX: number;
  centroidSeparation: number;
  referenceSeparation: number;
  extension: number;
  axialStrain: number;
  relativeVelocity: number;
  kineticEnergy: number;
  kineticEnergyPerParticle: number;
  maxSpeed: number;
  spanX: number;
  spanY: number;
  spanZ: number;
  nearestNeighborMinimum: number;
  nearestNeighborP05: number;
  nearestNeighborP50: number;
  nearestNeighborP95: number;
  nearestNeighborMean: number;
  nearestNeighborCv: number;
  severeClumpRatio: number;
  compressedPairRatio: number;
  meanNeighborCount: number;
  interiorParticleCount: number;
  interiorRatio: number;
  interiorMeanDensityRatio: number;
  underdenseInteriorRatio: number;
}

export interface TractionSample3D {
  step: number;
  diagnostics: TractionDiagnostics3D;
}

const finite = (value: number): number => Number.isFinite(value) ? value : 0;
const round = (value: number): number => Number.isFinite(value) ? +value.toFixed(6) : 0;

const quantile = (sorted: readonly number[], q: number): number => {
  if (sorted.length === 0) return 0;
  const rank = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
};

export function createTractionLattice3D(
  side = TRACTION_SIDE_3D,
  restSpacing = TRACTION_REST_SPACING_3D,
  axialStrain = TRACTION_AXIAL_STRAIN_3D,
  center: readonly [number, number, number] = [0, 150, 0],
): TractionLattice3D {
  if (!Number.isSafeInteger(side) || side < 4 || side % 2 !== 0) {
    throw new RangeError('traction lattice side must be an even integer >= 4');
  }
  if (!Number.isFinite(restSpacing) || restSpacing <= 0) {
    throw new RangeError('traction rest spacing must be positive');
  }
  if (!Number.isFinite(axialStrain) || axialStrain < 0 || axialStrain > 1) {
    throw new RangeError('traction axial strain must be between 0 and 1');
  }
  const axialSpacing = restSpacing * (1 + axialStrain);
  const particleCount = side ** 3;
  const positions = new Float32Array(particleCount * 4);
  const velocities = new Float32Array(particleCount * 4);
  const half = (side - 1) * 0.5;
  let index = 0;
  for (let y = 0; y < side; y++) {
    for (let z = 0; z < side; z++) {
      for (let x = 0; x < side; x++) {
        const offset = index * 4;
        positions[offset] = center[0] + (x - half) * axialSpacing;
        positions[offset + 1] = center[1] + (y - half) * restSpacing;
        positions[offset + 2] = center[2] + (z - half) * restSpacing;
        positions[offset + 3] = 1;
        index++;
      }
    }
  }
  return {
    positions,
    velocities,
    particleCount,
    side,
    restSpacing,
    axialSpacing,
    initialAxialStrain: axialStrain,
    referenceSeparation: side * 0.5 * restSpacing,
  };
}

function restKernelWeight3(spacing: number, radius: number): number {
  const reach = Math.ceil(radius / spacing);
  let weight = 0;
  for (let z = -reach; z <= reach; z++) {
    for (let y = -reach; y <= reach; y++) {
      for (let x = -reach; x <= reach; x++) {
        const distance2 = (x * x + y * y + z * z) * spacing * spacing;
        const t = radius * radius - distance2;
        if (t > 0) weight += t * t * t;
      }
    }
  }
  return weight;
}

export function analyzeTractionState3D(
  positions: Float32Array,
  velocities: Float32Array,
  options: TractionDiagnosticsOptions3D,
): TractionDiagnostics3D {
  const count = Math.trunc(options.particleCount);
  if (!Number.isSafeInteger(count) || count < 2 || positions.length < count * 4 || velocities.length < count * 4) {
    throw new RangeError('traction state arrays do not cover particleCount');
  }
  const spacing = Number.isFinite(options.restSpacing) && (options.restSpacing ?? 0) > 0
    ? options.restSpacing as number : TRACTION_REST_SPACING_3D;
  const radius = Number.isFinite(options.kernelRadius) && (options.kernelRadius ?? 0) > 0
    ? options.kernelRadius as number : TRACTION_KERNEL_RADIUS_3D;
  const centerX = finite(options.centerX ?? 0);
  const referenceSeparation = Number.isFinite(options.referenceSeparation) && (options.referenceSeparation ?? 0) > 0
    ? options.referenceSeparation as number
    : TRACTION_SIDE_3D * 0.5 * spacing;
  const boxMin = options.boxMin ?? [-Infinity, -Infinity, -Infinity];
  const boxMax = options.boxMax ?? [Infinity, Infinity, Infinity];
  const xs = new Float64Array(count), ys = new Float64Array(count), zs = new Float64Array(count);
  const validPosition = new Uint8Array(count);
  const cells = new Map<string, number[]>();
  let finitePositions = true, finiteVelocities = true, outsideDomain = 0;
  let leftCount = 0, rightCount = 0, leftX = 0, rightX = 0, leftVx = 0, rightVx = 0;
  let kineticEnergy = 0, maxSpeed = 0;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const keyOf = (x: number, y: number, z: number) => `${Math.floor(x / radius)},${Math.floor(y / radius)},${Math.floor(z / radius)}`;
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    const vx = velocities[offset], vy = velocities[offset + 1], vz = velocities[offset + 2];
    const positionFinite = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
    const velocityFinite = Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz);
    finitePositions &&= positionFinite;
    finiteVelocities &&= velocityFinite;
    if (!positionFinite) continue;
    validPosition[i] = 1;
    xs[i] = x; ys[i] = y; zs[i] = z;
    minX = Math.min(minX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); maxZ = Math.max(maxZ, z);
    if (x < boxMin[0] || x > boxMax[0] || y < boxMin[1] || y > boxMax[1] || z < boxMin[2] || z > boxMax[2]) {
      outsideDomain++;
    }
    if (x < centerX) { leftCount++; leftX += x; if (velocityFinite) leftVx += vx; }
    else { rightCount++; rightX += x; if (velocityFinite) rightVx += vx; }
    if (velocityFinite) {
      const speed = Math.hypot(vx, vy, vz);
      kineticEnergy += 0.5 * speed * speed;
      maxSpeed = Math.max(maxSpeed, speed);
    }
    const key = keyOf(x, y, z);
    const bucket = cells.get(key) ?? [];
    bucket.push(i);
    cells.set(key, bucket);
  }

  const nearest: number[] = [];
  const neighborCounts: number[] = [];
  const interiorDensityRatios: number[] = [];
  const restWeight = restKernelWeight3(spacing, radius);
  const radius2 = radius * radius;
  let severeClumps = 0, compressedPairs = 0, underdenseInterior = 0;
  for (let i = 0; i < count; i++) {
    if (!validPosition[i]) continue;
    const cx = Math.floor(xs[i] / radius), cy = Math.floor(ys[i] / radius), cz = Math.floor(zs[i] / radius);
    let nearest2 = Infinity, neighbors = 0;
    let densityWeight = radius2 * radius2 * radius2;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const j of cells.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            if (j === i) continue;
            const px = xs[i] - xs[j], py = ys[i] - ys[j], pz = zs[i] - zs[j];
            const distance2 = px * px + py * py + pz * pz;
            nearest2 = Math.min(nearest2, distance2);
            if (distance2 < radius2) {
              neighbors++;
              const t = radius2 - distance2;
              densityWeight += t * t * t;
            }
          }
        }
      }
    }
    const nearestDistance = Math.sqrt(nearest2);
    if (Number.isFinite(nearestDistance)) {
      nearest.push(nearestDistance);
      if (nearestDistance < spacing * 0.6) severeClumps++;
      if (nearestDistance < spacing * 0.8) compressedPairs++;
    }
    neighborCounts.push(neighbors);
    if (neighbors >= TRACTION_INTERIOR_NEIGHBORS_3D) {
      const ratio = restWeight > 0 ? densityWeight / restWeight : 0;
      interiorDensityRatios.push(ratio);
      if (ratio < 1) underdenseInterior++;
    }
  }
  nearest.sort((a, b) => a - b);
  const nearestMean = nearest.length > 0 ? nearest.reduce((sum, value) => sum + value, 0) / nearest.length : 0;
  const nearestVariance = nearest.length > 0
    ? nearest.reduce((sum, value) => sum + (value - nearestMean) ** 2, 0) / nearest.length : 0;
  const interiorMeanDensityRatio = interiorDensityRatios.length > 0
    ? interiorDensityRatios.reduce((sum, value) => sum + value, 0) / interiorDensityRatios.length : 0;
  const leftCentroidX = leftCount > 0 ? leftX / leftCount : centerX;
  const rightCentroidX = rightCount > 0 ? rightX / rightCount : centerX;
  const centroidSeparation = rightCentroidX - leftCentroidX;
  const extension = centroidSeparation - referenceSeparation;
  return {
    particleCount: count,
    finitePositions,
    finiteVelocities,
    outsideDomain,
    leftCount,
    rightCount,
    leftCentroidX: round(leftCentroidX),
    rightCentroidX: round(rightCentroidX),
    centroidSeparation: round(centroidSeparation),
    referenceSeparation: round(referenceSeparation),
    extension: round(extension),
    axialStrain: round(extension / referenceSeparation),
    relativeVelocity: round((rightCount > 0 ? rightVx / rightCount : 0) - (leftCount > 0 ? leftVx / leftCount : 0)),
    kineticEnergy: round(kineticEnergy),
    kineticEnergyPerParticle: round(kineticEnergy / count),
    maxSpeed: round(maxSpeed),
    spanX: round(maxX - minX),
    spanY: round(maxY - minY),
    spanZ: round(maxZ - minZ),
    nearestNeighborMinimum: round(nearest[0] ?? 0),
    nearestNeighborP05: round(quantile(nearest, 0.05)),
    nearestNeighborP50: round(quantile(nearest, 0.5)),
    nearestNeighborP95: round(quantile(nearest, 0.95)),
    nearestNeighborMean: round(nearestMean),
    nearestNeighborCv: round(nearestMean > 0 ? Math.sqrt(nearestVariance) / nearestMean : 0),
    severeClumpRatio: round(severeClumps / count),
    compressedPairRatio: round(compressedPairs / count),
    meanNeighborCount: round(neighborCounts.reduce((sum, value) => sum + value, 0) / count),
    interiorParticleCount: interiorDensityRatios.length,
    interiorRatio: round(interiorDensityRatios.length / count),
    interiorMeanDensityRatio: round(interiorMeanDensityRatio),
    underdenseInteriorRatio: round(interiorDensityRatios.length > 0 ? underdenseInterior / interiorDensityRatios.length : 0),
  };
}

export function summarizeTractionCurve3D(samples: readonly TractionSample3D[], dt = TRACTION_DT_3D) {
  if (samples.length < 2 || !Number.isFinite(dt) || dt <= 0) {
    throw new RangeError('traction curve needs at least two ordered samples and a positive dt');
  }
  const ordered = [...samples].sort((a, b) => a.step - b.step);
  const points = ordered.map((sample, index) => {
    const previous = ordered[Math.max(0, index - 1)];
    const elapsed = Math.max(dt, (sample.step - previous.step) * dt);
    const specificReaction = index === 0 ? 0
      : -(sample.diagnostics.relativeVelocity - previous.diagnostics.relativeVelocity) / elapsed;
    return {
      step: sample.step,
      time: round(sample.step * dt),
      extension: sample.diagnostics.extension,
      axialStrain: sample.diagnostics.axialStrain,
      relativeVelocity: sample.diagnostics.relativeVelocity,
      specificReaction: round(specificReaction),
      kineticEnergyPerParticle: sample.diagnostics.kineticEnergyPerParticle,
      severeClumpRatio: sample.diagnostics.severeClumpRatio,
      compressedPairRatio: sample.diagnostics.compressedPairRatio,
      nearestNeighborP05: sample.diagnostics.nearestNeighborP05,
      nearestNeighborCv: sample.diagnostics.nearestNeighborCv,
      interiorMeanDensityRatio: sample.diagnostics.interiorMeanDensityRatio,
    };
  });
  let fitNumerator = 0, fitDenominator = 0;
  for (const point of points.slice(1)) {
    if (point.extension <= 0 || point.specificReaction <= 0) continue;
    fitNumerator += point.extension * point.specificReaction;
    fitDenominator += point.extension * point.extension;
  }
  const initial = ordered[0].diagnostics;
  const final = ordered.at(-1)!.diagnostics;
  return {
    points,
    initialAxialStrain: initial.axialStrain,
    finalAxialStrain: final.axialStrain,
    strainRecovery: round(initial.axialStrain - final.axialStrain),
    effectiveSpecificStiffness: round(fitDenominator > 0 ? fitNumerator / fitDenominator : 0),
    peakInwardReaction: round(Math.max(0, ...points.map(point => point.specificReaction))),
    peakOutwardReaction: round(Math.max(0, ...points.map(point => -point.specificReaction))),
    peakKineticEnergyPerParticle: round(Math.max(...points.map(point => point.kineticEnergyPerParticle))),
    peakRelativeSpeed: round(Math.max(...points.map(point => Math.abs(point.relativeVelocity)))),
    maximumSevereClumpRatio: round(Math.max(...points.map(point => point.severeClumpRatio))),
    maximumCompressedPairRatio: round(Math.max(...points.map(point => point.compressedPairRatio))),
    minimumNearestNeighborP05: round(Math.min(...points.map(point => point.nearestNeighborP05))),
    maximumNearestNeighborCv: round(Math.max(...points.map(point => point.nearestNeighborCv))),
    maximumParticleSpeed: round(Math.max(...ordered.map(sample => sample.diagnostics.maxSpeed))),
    minimumInteriorDensityRatio: round(Math.min(...points.map(point => point.interiorMeanDensityRatio))),
    finalInteriorDensityRatio: final.interiorMeanDensityRatio,
    finite: ordered.every(sample => sample.diagnostics.finitePositions && sample.diagnostics.finiteVelocities),
    countConserved: ordered.every(sample => sample.diagnostics.particleCount === initial.particleCount),
    domainConserved: ordered.every(sample => sample.diagnostics.outsideDomain === 0),
  };
}
