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

/** Separate 3D layout; existing 2D snapshot consumers retain their exact type. */
export interface MaterialSnapshot3DV1 {
  version:1; dimension:3; epoch:number; revision:number; profile:InkProfile; capacity:number;liveCount:number;
  units:MaterialSnapshotV1['units'];spacing:number;simulatedSeconds:number;
  /** Full authoritative vec4 channels, including the solver's existing w values. */
  positions:Float32Array<ArrayBuffer>;velocities:Float32Array<ArrayBuffer>;material:Uint32Array<ArrayBuffer>;
  particleIds:Uint32Array<ArrayBuffer>;materialIds:Uint32Array<ArrayBuffer>;concentrations:Float32Array<ArrayBuffer>;
  QLive:number;ledger:MaterialLedger;
}
export type MaterialSnapshot = MaterialSnapshotV1 | MaterialSnapshot3DV1;
export function materialSnapshot3D(
  epoch:number,revision:number,profile:InkProfile,capacity:number,liveCount:number,spacing:number,simulatedSeconds:number,
  positions:Float32Array<ArrayBuffer>,velocities:Float32Array<ArrayBuffer>,material:Uint32Array<ArrayBuffer>,ledger:MaterialLedger,
):MaterialSnapshot3DV1{
  if(!Number.isSafeInteger(capacity)||capacity<1||!Number.isSafeInteger(liveCount)||liveCount<0||liveCount>capacity
    ||positions.length!==capacity*4||velocities.length!==capacity*4||material.length!==capacity*4)throw new Error('Material 3D snapshot layout mismatch');
  const particleIds=new Uint32Array(liveCount),materialIds=new Uint32Array(liveCount),concentrations=new Float32Array(liveCount);
  const floats=new Float32Array(material.buffer,material.byteOffset,material.length),seen=new Set<number>();let QLive=0;
  for(let i=0;i<liveCount;i++){const id=material[i*4],c=floats[i*4+2];
    if(!id||seen.has(id)||material[i*4+1]!==0||material[i*4+3]!==0||!Number.isFinite(c)||c<0||c>1
      ||positions.subarray(i*4,i*4+4).some(v=>!Number.isFinite(v))||velocities.subarray(i*4,i*4+4).some(v=>!Number.isFinite(v)))throw new Error('Invalid 3D material particle');
    seen.add(id);particleIds[i]=id;concentrations[i]=c;QLive+=c;
  }
  if(material.subarray(liveCount*4).some(v=>v!==0))throw new Error('Nonzero inactive 3D material tail');
  return {version:1,dimension:3,epoch,revision,profile:copyInkProfile(profile),capacity,liveCount,units:{length:'simulation-unit',time:'second',concentration:'reference-fraction',carrierMass:1},spacing,simulatedSeconds,
    positions,velocities,material,particleIds,materialIds,concentrations,QLive,ledger};
}
