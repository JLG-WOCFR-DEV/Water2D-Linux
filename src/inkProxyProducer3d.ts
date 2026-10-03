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
  descriptorBytes:64,
  descriptorLayout:'center.xyz/id + packed symmetric G/sc + inverse row extents/provenance',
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
