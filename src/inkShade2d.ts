import { shadeProgram } from './wgsl';
import { INK_OPTICS_WGSL } from './inkOptics2d';

/** Guarded anchors keep the historical arithmetic byte-for-byte on c=0. */
export function inkShadeProgram2D():string {
 const change=(code:string,anchor:string,replacement:string)=>{
  if(code.split(anchor).length!==2)throw new Error('Ink shader anchor changed: '+anchor.slice(0,60));
  return code.replace(anchor,replacement);
 };
 let code=shadeProgram;
 code=change(code,'fn D(uv: vec2f) -> f32 {',INK_OPTICS_WGSL+'\nfn D(uv: vec2f) -> f32 {');
 code=change(code,'  let surface = smoothstep(P.iso - 0.30, P.iso + 0.30, Dt);',`
  let inkSnapshotValid=atomicLoad(&inkPixelDiagnostics[1])==0u
    &&atomicLoad(&inkPixelDiagnostics[2])==0u&&atomicLoad(&inkPixelDiagnostics[8])==0u
    &&atomicLoad(&inkPixelDiagnostics[9])==0u&&atomicLoad(&inkPixelDiagnostics[10])==0u;
  let inkColumn=min(u32(in.uv.x*IC.screen.y),u32(IC.screen.y)-1u);

  let inkSample=inkAB(p);
  let inkSource=inkCached(p,inkColumn);
  let inkSupported=inkSnapshotValid&&inkInside(p)&&inkSample.y>=IC.thresholds.y;
  let inkConcentration=select(0.0,inkSample.x/max(inkSample.y,IC.thresholds.x),inkSupported);
  let inkVisibleWater=Dt>=P.iso&&!inkSolid(p);
  if(inkSnapshotValid&&inkVisibleWater&&!inkSupported){atomicAdd(&inkPixelDiagnostics[11],1u);}
  if(inkSnapshotValid&&inkVisibleWater&&inkSource.w>0.0){atomicAdd(&inkPixelDiagnostics[12],1u);}
  if(inkSnapshotValid&&IC.thresholds.z>0.5){
    var inkColor=vec3f(0.0);
    if(IC.thresholds.z<1.5){inkColor=vec3f(inkConcentration);}
    else if(IC.thresholds.z<2.5){inkColor=exp(-IC.optics.xyz*inkConcentration*IC.optics.w);}
    else if(IC.thresholds.z<3.5){inkColor=exp(-IC.optics.xyz*inkSource.y);}
    else {inkColor=vec3f(inkSource.z)*exp(-IC.optics.xyz*(inkSource.y+inkConcentration*IC.optics.w));}
    if(inkVisibleWater&&(!inkSupported||inkSource.w>0.0)){inkColor=vec3f(1.0,0.0,1.0);}
    if(inkSolid(p)){inkColor=vec3f(0.0);}
    var inkOut:FOut;inkOut.col=vec4f(inkColor,1.0);return inkOut;
  }
  // Opaques occupy the whole slice. Pure-c=0 retains the exact legacy branch.
  if(inkSnapshotValid&&inkSourceCache[0].w==0.0&&inkSource.w<=0.0&&inkSolid(p)){
    var opaqueOut:FOut;opaqueOut.col=vec4f(pow(ACES(drawBodies(base,p)),vec3f(1.0/2.2)),1.0);return opaqueOut;
  }
  let surface = smoothstep(P.iso - 0.30, P.iso + 0.30, Dt);`);
 code=change(code,'  // Reflet du ciel : coupé en mode « seule source » (il n\'y a plus de ciel).',`
  // Historical interior L0, before all external reflections and whitewater.
  // La=L0-Ld, Ld=alpha*visibility*L0; the residue is explicitly artistic.
  if(inkSupported&&inkSource.w<=0.0&&(inkConcentration>0.0||inkSource.y>0.0)){
    let inkTcam=exp(-IC.optics.xyz*inkConcentration*IC.optics.w);
    let inkTsource=exp(-IC.optics.xyz*inkSource.y);
    let inkG=max(globalAmt(),0.0);let inkAlpha=inkG/(1.0+inkG)*inkSource.z;
    col=col*inkTcam*(vec3f(1.0-inkAlpha)+inkAlpha*inkTsource);
  }
  // Reflet du ciel : coupé en mode « seule source » (il n'y a plus de ciel).`);
 return code;
}
