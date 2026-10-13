import { parseSceneDocument, type ParseSceneOptions } from '../../sceneDocument';
import { CAP2D_MAX, CAP3D_MAX } from '../../renderSafety';
import { refusal, success, type Result } from '../contracts/common';

export interface LegacyWaterSeedRuntime {
  /** Effective setting before loading the scene, required when the file omits it. */
  readonly particleCount: number;
  /** Effective water control before loading the scene, required when the file omits it. */
  readonly waterFill: number;
  /** Actual allocation of the historical 3D simulator on this device. */
  readonly particleCapacity: number;
  /** Historical Sim.W/H. Only 2D uses this, and the file does not record it. */
  readonly viewportWorldUnits?: { readonly width: number; readonly height: number };
}

/** Particle census only: none of these counts is an SI water volume or level. */
export interface LegacyWaterSeedCensus {
  readonly requestedParticleCount: number;
  readonly appliedMaxParticleCount: number;
  readonly requestedFillFraction: number;
  readonly appliedFillFraction: number;
  readonly targetParticleCount: number;
  readonly latticeCapacity: number;
  readonly spawnedParticleCount: number;
  readonly limitedByLattice: boolean;
}

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const positiveFinite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * Reproduces the historical seed *count* when these settings are passed
 * directly to Sim.spawn/Sim3D.spawn after loading. The UI slider may normalize
 * a different value; a v1 file does not restore its live particle state.
 * The random jitter and GPU particle state cannot be reconstructed from a v1
 * file; callers must not infer an SI mass, volume or free-surface height here.
 */
export function censusLegacyWaterSeed(text: string, runtime: LegacyWaterSeedRuntime,
  options: ParseSceneOptions = {}): Result<LegacyWaterSeedCensus> {
  const parsed = parseSceneDocument(text, options);
  if (!parsed.ok) return refusal('invalid-input', `Legacy scene ${parsed.code}: ${parsed.message}`);
  const scene = parsed.document;
  const globalCap = scene.mode === '2d' ? CAP2D_MAX : CAP3D_MAX;
  if (!positiveInteger(runtime?.particleCount) || runtime.particleCount > globalCap
    || !positiveInteger(runtime.particleCapacity) || runtime.particleCapacity > globalCap
    || scene.mode === '2d' && runtime.particleCapacity !== CAP2D_MAX
    || typeof runtime.waterFill !== 'number' || !Number.isFinite(runtime.waterFill)) {
    return refusal('invalid-input', 'Explicit historical particle settings and actual capacity required');
  }
  const requestedParticleCount = scene.simulation?.particleCount ?? runtime.particleCount;
  const requestedFillFraction = scene.simulation?.waterFill ?? runtime.waterFill;
  const appliedMaxParticleCount = scene.mode === '2d'
    ? requestedParticleCount : Math.min(requestedParticleCount, runtime.particleCapacity);
  const appliedFillFraction = Math.min(Math.max(requestedFillFraction, 0.02), 1);
  const targetParticleCount = Math.min(Math.round(appliedMaxParticleCount * appliedFillFraction),
    scene.mode === '2d' ? CAP2D_MAX : runtime.particleCapacity);
  let latticeCapacity: number;
  if (scene.tank.kind === '2d') {
    const viewport = runtime.viewportWorldUnits;
    if (!viewport || !positiveFinite(viewport.width) || !positiveFinite(viewport.height)) {
      return refusal('invalid-input', 'Historical 2D canvas world width and height are required');
    }
    const width = Math.max(140, viewport.width * scene.tank.width);
    const height = Math.max(100, viewport.height * scene.tank.height);
    const center = viewport.width * scene.tank.centerX;
    const floor = viewport.height * 0.93;
    if (![width, height, center, floor].every(Number.isFinite)) {
      return refusal('invalid-input', 'Historical 2D tank exceeds representable range');
    }
    const left = Math.max(6, center - width / 2);
    const right = Math.min(viewport.width - 6, center + width / 2);
    const top = Math.max(30, floor - height);
    if (!Number.isFinite(left + right + floor + top) || !(left < right && top < floor)) {
      return refusal('invalid-input', 'Historical 2D tank cannot seed water');
    }
    // Sim.spawn and SimGPU.spawnUnreserved: S=11, MARGIN=4, M=MARGIN+S.
    const columns = Math.max(4, Math.floor((right - left - 30) / 11));
    const rows = Math.max(2, Math.floor((floor - top - 15) / 11));
    latticeCapacity = columns * rows;
  } else {
    const [minX, minY, minZ] = scene.tank.min;
    const [maxX, maxY, maxZ] = scene.tank.max;
    if (!(minX < maxX && minY < maxY && minZ < maxZ)) {
      return refusal('invalid-input', 'Historical 3D tank cannot seed water');
    }
    // Sim3D.spawnUnreserved: spacing=16, margin=10, full X/Z section first.
    const nx = Math.max(1, Math.floor((maxX - minX - 20) / 16));
    const nz = Math.max(1, Math.floor((maxZ - minZ - 20) / 16));
    const layers = Math.max(1, Math.floor((maxY - minY - 20) / 16));
    latticeCapacity = nx * nz * layers;
  }
  if (!Number.isSafeInteger(latticeCapacity) || latticeCapacity < 1) {
    return refusal('invalid-input', 'Historical water lattice exceeds representable range');
  }
  const spawnedParticleCount = Math.min(targetParticleCount, latticeCapacity);
  return success(Object.freeze({ requestedParticleCount, appliedMaxParticleCount,
    requestedFillFraction, appliedFillFraction, targetParticleCount, latticeCapacity,
    spawnedParticleCount, limitedByLattice: spawnedParticleCount < targetParticleCount }));
}
