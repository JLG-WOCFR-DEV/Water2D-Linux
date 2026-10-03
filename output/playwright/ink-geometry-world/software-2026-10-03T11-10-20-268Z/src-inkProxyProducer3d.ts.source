import { ellipsoidProgram } from './shaders/3d/ssfrPass';

/** Extract exact historical equations rather than maintaining a second approximation. */
function between(source:string,start:string,end:string):string{
  const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
  if(a<0||b<0||source.indexOf(start,a+start.length)>=0)throw new Error('SSFR proxy provenance anchor changed: '+start);
  return source.slice(a,b);
}
export const INK_ELLIPSOID_HELPERS_3D=between(ellipsoidProgram,'fn sphBox(','struct FlexVS');
export const INK_ELLIPSOID_CENTER_3D=between(ellipsoidProgram,'  let code = renderCode(pi);','  var o : FlexVS;');
export const INK_ELLIPSOID_EXTENTS_3D=between(ellipsoidProgram,'  let Minv = kernelInverse(id)','  let pad =');
/** Prepared extraction only: no pipeline, buffer, index or optical union is allocated. */
export const INK_PROXY_PRODUCER_INVENTORY_3D=Object.freeze({
  descriptorBytes:80,
  descriptorLayout:'20 words: center/sc + raw symmetric G + neighbor/isolation + inverse row extents + code/weight/flags/slot/instance',
  positionSource:'smoothBuf',anisotropyBytesPerSlot:32,
  scalarParameters:Object.freeze(['ptR','mode','lip','pad','bmin','bmax','wallAdhesion']),
  producerSources:Object.freeze(['smoothBuf','gBuf','renderIndexBuf','renderIndirectBuf']),
  helpers:Object.freeze(['renderCode','renderWeight','lodScale','wallAdheredCenter','kernelG','kernelInverse']),
  isolatedScale:'mix(0.42,1.0,smoothstep(4.0,16.0,neighborCount))',
  bounds:'center +/- length(rows(kernelInverse(id)/sc))',
  clips:'tank min/max; top extended by lip near tap X/Z radius22; same producer quadratic and far clipping',
  indexRequirement:'cover every actual proxy AABB; displaced centers and extents may exceed canonical h28 cells',
  concentrationSource:'full CAP canonical PV/alive/material; never selected proxy IDs',
  geometryReady:false,
});

import type { GpuExclusive3D, GpuLease3D } from './gpuExclusive3d';
import type { InkRenderSource3D, InkSourceIdentity3D } from './inkRenderSource3d';
import type { HeightfieldPublication3D } from './heightfieldSurface3d';
import type { InkGeometryFrameHook3D } from './inkGeometry3d';
/** No buffer from this packet is owned by the descriptor consumer. */
export interface InkProxyFrameInputs3D {
  readonly source:Readonly<InkRenderSource3D>;readonly gate:GpuExclusive3D;readonly lease:GpuLease3D;
  readonly kind:'ssfr'|'hybrid';readonly capacity:number;readonly isCurrent:()=>boolean;readonly canPrepare:()=>boolean;
  readonly boundRanges:readonly Readonly<{binding:number;buffer:GPUBuffer;offset:number;size:number}>[];
  readonly r:GPUBuffer;readonly sph:GPUBuffer;readonly env:GPUBuffer;
  readonly parts:GPUBuffer;readonly gdata:GPUBuffer;readonly renderIndices:GPUBuffer;readonly waveState:GPUBuffer;
  readonly draw:Readonly<{kind:0|1|2;buffer?:GPUBuffer;offset:number;args?:readonly [number,number,number,number];stride:number}>;
  readonly guide?:Readonly<HeightfieldPublication3D>;
}
export interface InkProxyPublication3D extends InkProxyFrameInputs3D {
  readonly identity:Readonly<{source:InkSourceIdentity3D;renderer:object;allocationRevision:number;serial:number;kind:'ssfr'|'hybrid';
    guideOwner:number;guideRevision:number;fw:number;fh:number;bw:number;bh:number}>;
  readonly uniforms:Readonly<{sph:readonly number[];env:readonly number[];r:readonly number[]}>;
  readonly frontPipeline:GPURenderPipeline;readonly backPipeline:GPURenderPipeline;
  readonly isCurrent:()=>boolean;
}
export interface InkProxyFrameRequest3D {
  readonly gate:GpuExclusive3D;readonly lease:GpuLease3D;readonly source:Readonly<InkRenderSource3D>;
  /** All predictable owner/resource/budget refusals occur here before frame writes. */
  readonly preflight:(inputs:Readonly<InkProxyFrameInputs3D>)=>unknown;
  /** Same encoder; the caller cannot submit separately or change the producer. */
  readonly encode:(encoder:GPUCommandEncoder,packet:Readonly<InkProxyPublication3D>)=>unknown;
  /** Optional world union immediately after the same descriptor extraction. No shade is changed. */
  readonly geometry?:Readonly<InkGeometryFrameHook3D>;
}

export type InkProxyReason3D='busy'|'unsupported'|'source-unavailable'|'stale'|'budget'|'invalid'|'faulted'|'aborted'|'allocation';
export class InkProxyError3D extends Error {constructor(readonly reason:InkProxyReason3D){super(reason);this.name='InkProxyError3D';}}
