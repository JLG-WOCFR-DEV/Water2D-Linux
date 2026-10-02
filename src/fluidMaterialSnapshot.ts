import type { InkDiffusionStatus } from './inkDiffusion2d';
import { MATERIAL_STRIDE, copyInkProfile, type InkProfile, type MaterialLedger } from './fluidMaterial';

export interface MaterialSnapshotV1 {
  version: 1;
  epoch: number;
  revision: number;
  dimension: 2;
  units: { length: 'simulation-unit'; time: 'second'; concentration: 'reference-fraction'; carrierMass: 1 };
  profile: InkProfile;
  capacity: number;
  liveCount: number;
  spacing: number;
  simulatedSeconds: number;
  /** Interleaved physical [x,y,vx,vy], and canonical 16-byte material slots. Owned copies, including zero material tails. */
  physical: Float32Array<ArrayBuffer>;
  material: Uint32Array<ArrayBuffer>;
  particleIds: Uint32Array<ArrayBuffer>;
  materialIds: Uint32Array<ArrayBuffer>;
  concentrations: Float32Array<ArrayBuffer>;
  QLive: number;
  ledger: MaterialLedger;
  diffusion?:Readonly<InkDiffusionStatus>;
}

export function materialSnapshot(
  epoch: number,
  revision: number,
  profile: InkProfile,
  capacity: number,
  liveCount: number,
  spacing: number,
  simulatedSeconds: number,
  physical: Float32Array<ArrayBuffer>,
  material: Uint32Array<ArrayBuffer>,
  ledger: MaterialLedger,
  diffusion?:Readonly<InkDiffusionStatus>,
): MaterialSnapshotV1 {
  if (
    material.byteLength !== capacity * MATERIAL_STRIDE ||
    physical.length !== capacity * 4 ||
    liveCount > capacity
  )
    throw new Error('Material snapshot layout mismatch');
  const floats = new Float32Array(material.buffer, material.byteOffset, material.length);
  const particleIds = new Uint32Array(liveCount),
    materialIds = new Uint32Array(liveCount),
    concentrations = new Float32Array(liveCount);
  let QLive = 0;
  const seen = new Set<number>();
  for (let i = 0; i < liveCount; i++) {
    particleIds[i] = material[i * 4];
    materialIds[i] = material[i * 4 + 1];
    concentrations[i] = floats[i * 4 + 2];
    QLive += concentrations[i];
    if (
      particleIds[i] === 0 ||
      seen.has(particleIds[i]) ||
      materialIds[i] !== 0 ||
      material[i * 4 + 3] !== 0 ||
      !Number.isFinite(concentrations[i]) ||
      concentrations[i] < 0 ||
      concentrations[i] > 1 ||
      physical.subarray(i * 4, i * 4 + 4).some((v) => !Number.isFinite(v))
    )
      throw new Error('Invalid material snapshot particle');
    seen.add(particleIds[i]);
  }
  if (material.subarray(liveCount * 4).some((word) => word !== 0))
    throw new Error('Nonzero inactive material tail');
  return {
    version: 1,
    epoch,
    revision,
    dimension: 2,
    units: { length: 'simulation-unit', time: 'second', concentration: 'reference-fraction', carrierMass: 1 },
    profile: copyInkProfile(profile),
    capacity,
    liveCount,
    spacing,
    simulatedSeconds,
    physical,
    material,
    particleIds,
    materialIds,
    concentrations,
    QLive,
    ledger,
    ...(diffusion?{diffusion:{...diffusion}}:{}),
  };
}
