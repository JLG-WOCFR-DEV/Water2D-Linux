/** Mesures pures et sérialisables utilisées par les benchmarks de simulation. */

export interface TimingSummary {
  /** Nombre d'échantillons finis et positifs ou nuls retenus. */
  readonly count: number;
  readonly min: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly mean: number;
}

export interface PhysicalState {
  /** Nombre de particules actives. */
  readonly particleCount?: number;
  /** Volume total, dans l'unité de la scène. */
  readonly totalVolume?: number;
  /** Volume de référence N·s^d : conservation du compte, pas de l’occupation. */
  readonly referenceVolume?: number;
  /** Volume occupé estimé depuis la densité intérieure. */
  readonly occupiedVolume?: number;
  /** Densité moyenne. */
  readonly meanDensity?: number;
  readonly interiorMeanDensity?: number;
  readonly interiorMeanSignedRelativeError?: number;
  readonly interiorMeanAbsoluteRelativeError?: number;
  readonly interiorP95AbsoluteRelativeError?: number;
  readonly interiorParticleSamples?: number;
  readonly neighborsOmitted?: number;
  readonly particlesAtNeighborCap?: number;
  readonly cellsOverCandidateCap?: number;
  readonly saturatesNeighborCap?: boolean;
  readonly finitePositions?: boolean;
  readonly finiteVelocities?: boolean;
  /** Énergie cinétique totale. */
  readonly kineticEnergy?: number;
  /** Diagnostic lorsque le readback GPU n'a pas pu fournir les scalaires. */
  readonly readError?: string;
}

export interface DriftMetric {
  readonly initial: number;
  readonly final: number;
  readonly delta: number;
  /** null lorsque la valeur initiale est nulle : le ratio serait indéfini. */
  readonly relativeDelta: number | null;
}

export interface PhysicalDrift {
  readonly particleCount: DriftMetric;
  /** Présent seulement si les deux volumes sont valides. */
  readonly totalVolume?: DriftMetric;
  /** Présent seulement si les deux densités moyennes sont valides. */
  readonly meanDensity?: DriftMetric;
  /** Présent seulement si les deux énergies sont valides. */
  readonly kineticEnergy?: DriftMetric;
}

const EMPTY_TIMING_SUMMARY: TimingSummary = Object.freeze({
  count: 0,
  min: 0,
  p50: 0,
  p95: 0,
  max: 0,
  mean: 0,
});

/**
 * Construit une vue sur la plage réellement passée à mapAsync. Appeler
 * getMappedRange() sans taille redemande tout le buffer et échoue lorsque seul
 * le préfixe utile a été mappé.
 */
export function mappedFloat32(
  buffer: Pick<GPUBuffer, 'getMappedRange'>,
  byteLength: number,
): Float32Array<ArrayBuffer> {
  return new Float32Array(buffer.getMappedRange(0, byteLength));
}

function percentile(sorted: readonly number[], quantile: number): number {
  const rank = (sorted.length - 1) * quantile;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const fraction = rank - lower;
  const low = sorted[lower] ?? 0;
  const high = sorted[upper] ?? low;
  return low + (high - low) * fraction;
}

/**
 * Résume des durées en millisecondes. Les valeurs négatives, infinies et NaN
 * ne sont pas des durées exploitables et sont donc ignorées.
 */
export function summarizeTimings(samples: readonly number[] | null | undefined): TimingSummary {
  if (!samples?.length) return EMPTY_TIMING_SUMMARY;

  const valid = samples.filter((sample) => Number.isFinite(sample) && sample >= 0).sort((a, b) => a - b);
  if (valid.length === 0) return EMPTY_TIMING_SUMMARY;

  const sum = valid.reduce((total, sample) => total + sample, 0);
  return {
    count: valid.length,
    min: valid[0] ?? 0,
    p50: percentile(valid, 0.5),
    p95: percentile(valid, 0.95),
    max: valid[valid.length - 1] ?? 0,
    mean: sum / valid.length,
  };
}

function validParticleCount(value: number | undefined): number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function validScalar(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function drift(initial: number, final: number): DriftMetric {
  const delta = final - initial;
  return {
    initial,
    final,
    delta,
    relativeDelta: initial === 0 ? null : delta / initial,
  };
}

function optionalDrift(initial: number | undefined, final: number | undefined): DriftMetric | undefined {
  return initial === undefined || final === undefined ? undefined : drift(initial, final);
}

/**
 * Mesure la dérive entre deux snapshots. Un scalaire optionnel n'est publié que
 * lorsque les deux snapshots le fournissent sous une forme finie et positive ou
 * nulle; une mesure partielle serait trompeuse. Les nombres de particules
 * invalides sont ramenés à zéro afin de produire un résultat toujours exploitable.
 */
export function measurePhysicalDrift(
  initial: PhysicalState | null | undefined,
  final: PhysicalState | null | undefined,
): PhysicalDrift {
  const start = initial ?? {};
  const end = final ?? {};
  const totalVolume = optionalDrift(validScalar(start.totalVolume), validScalar(end.totalVolume));
  const meanDensity = optionalDrift(validScalar(start.meanDensity), validScalar(end.meanDensity));
  const kineticEnergy = optionalDrift(validScalar(start.kineticEnergy), validScalar(end.kineticEnergy));

  return {
    particleCount: drift(validParticleCount(start.particleCount), validParticleCount(end.particleCount)),
    ...(totalVolume === undefined ? {} : { totalVolume }),
    ...(meanDensity === undefined ? {} : { meanDensity }),
    ...(kineticEnergy === undefined ? {} : { kineticEnergy }),
  };
}
