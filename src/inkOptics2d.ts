/** M2 shader functions shared by product shading and bounded numerical queries.
 * Bindings are private to the optional owner; the pure-water shader is unchanged. */
export const INK_OPTICS_WGSL = /* wgsl */ `
struct InkConfig { dims:vec4u, domain:vec4f, options:vec4u, optics:vec4f,
 thresholds:vec4f, view:vec4f, screen:vec4f, identity:vec4u };
@group(1) @binding(0) var<uniform> IC:InkConfig;
@group(1) @binding(1) var<storage,read> inkNodes:array<vec2f>;
@group(1) @binding(2) var<storage,read> inkSolids:array<vec4f>;
@group(1) @binding(3) var<storage,read> inkSourceCache:array<vec4f>;
@group(1) @binding(4) var<storage,read_write> inkPixelDiagnostics:array<atomic<u32>>;
const INK_EPS:f32=0.0001;
fn inkBoxHit(a:vec2f,b:vec2f,mn:vec2f,mx:vec2f)->f32 {
 let d=b-a; var lo=0.0; var hi=1.0;
 for(var k=0u;k<2u;k++) {
  if(abs(d[k])<INK_EPS){if(a[k]<mn[k]||a[k]>mx[k]){return 2.0;}}
  else {let t0=(mn[k]-a[k])/d[k];let t1=(mx[k]-a[k])/d[k];
   lo=max(lo,min(t0,t1));hi=min(hi,max(t0,t1));if(lo>hi){return 2.0;}}
 }
 return lo;
}
fn inkFirstOpaque(a:vec2f,b:vec2f)->f32 {
 var first=2.0; let d=b-a;
 for(var i=0u;i<IC.options.y;i++) {
  let s=inkSolids[i*2u];let t=inkSolids[i*2u+1u];var hit=2.0;
  if(s.x<0.5){let q=a-s.yz;let aa=dot(d,d);let radius=s.w+INK_EPS;let cc=dot(q,q)-radius*radius;
   if(cc<=0.0){hit=0.0;}else if(aa>1e-12){let bb=dot(q,d);let disc=bb*bb-aa*cc;
    if(disc>=0.0){let r=(-bb-sqrt(disc))/aa;if(r>=0.0&&r<=1.0){hit=r;}}}}
  else {hit=inkBoxHit(a,b,s.yz-vec2f(INK_EPS),vec2f(s.w,t.x)+vec2f(INK_EPS));}
  first=min(first,hit);
 }
 return first;
}
fn inkSolid(p:vec2f)->bool {return inkFirstOpaque(p,p)<=1.0;}
fn inkInside(p:vec2f)->bool {
 let hi=IC.domain.xy+vec2f(IC.dims.xy-vec2u(1u))*IC.domain.z;
 return all(p>=IC.domain.xy)&&all(p<=hi);
}
fn inkBilinearAB(n00:vec2f,n10:vec2f,n01:vec2f,n11:vec2f,f:vec2f)->vec2f {
 // Difference form preserves constant f32 A/B exactly, including Bliquid equality.
 // Both components use the same nonnegative bilinear basis and visibility mask.
 let upper=n00+(n10-n00)*f.x;
 let lower=n01+(n11-n01)*f.x;
 return upper+(lower-upper)*f.y;
}
fn inkCellAB(p:vec2f,probe:vec2f,cell:vec2u)->vec2f {
 let f=(p-IC.domain.xy)/IC.domain.z-vec2f(cell);
 var corners:array<vec2f,4>;
 for(var j=0u;j<2u;j++){for(var i=0u;i<2u;i++){
  let at=cell+vec2u(i,j);let pos=IC.domain.xy+vec2f(at)*IC.domain.z;
  corners[j*2u+i]=vec2f(0.0);
  if(inkFirstOpaque(probe,pos)>1.0){corners[j*2u+i]=inkNodes[at.y*IC.dims.x+at.x];}
 }}
 return inkBilinearAB(corners[0],corners[1],corners[2],corners[3],f);
}
fn inkAB(p:vec2f)->vec2f {
 if(!inkInside(p)||inkSolid(p)){return vec2f(0.0);}
 let cell=min(vec2u(floor((p-IC.domain.xy)/IC.domain.z)),IC.dims.xy-vec2u(2u));
 return inkCellAB(p,p,cell);
}
fn inkC(p:vec2f)->f32 {let ab=inkAB(p);return select(0.0,ab.x/max(ab.y,IC.thresholds.x),ab.y>=IC.thresholds.y);}
// Stable exact integral of an affine ratio, with an analytic proxy-interface cut.
fn inkRatio(a:vec2f,b:vec2f,length:f32)->f32 {
 var lo=0.0;var hi=1.0;let delta=b-a;
 if(abs(delta.y)<1e-10){if(a.y<IC.thresholds.y){return 0.0;}}
 else {let crossing=(IC.thresholds.y-a.y)/delta.y;
  if(delta.y>0.0){lo=max(lo,crossing);}else{hi=min(hi,crossing);}}
 lo=clamp(lo,0.0,1.0);hi=clamp(hi,0.0,1.0);if(hi<=lo){return 0.0;}
 let v=a+delta*lo;let dv=delta*(hi-lo);let z=dv.y/v.y;var integral=0.0;
 if(abs(z)<0.01){
  // Fourth-order expansion of 1/(1+z*t), avoiding subtractive log cancellation.
  var power=1.0;for(var k=0u;k<5u;k++){
   integral+=power*(v.x/f32(k+1u)+dv.x/f32(k+2u))/v.y;power *= -z;}
 }else{let ratio=dv.x/dv.y;integral=ratio+(v.x-ratio*v.y)*log(1.0+z)/dv.y;}
 return max(integral,0.0)*(hi-lo)*length;
}
fn inkNearSolid(a:vec2f,b:vec2f)->bool {
 let h=vec2f(IC.domain.z*1.01);let mn=min(a,b)-h;let mx=max(a,b)+h;
 for(var i=0u;i<IC.options.y;i++){
  let s=inkSolids[i*2u];let t=inkSolids[i*2u+1u];
  var smn=s.yz-vec2f(s.w);var smx=s.yz+vec2f(s.w);
  if(s.x>0.5){smn=s.yz;smx=vec2f(s.w,t.x);}
  if(all(smx>=mn)&&all(smn<=mx)){return true;}
 }
 return false;
}
fn inkCandidateCut(value:f32,after:f32,before:f32)->f32 {
 return select(before,value,value>after+0.000001&&value<before);
}
// Visibility changes only at rays through AABB corners or circle tangencies.
// Extra cuts outside the forward ray are harmless; no transition is skipped.
fn inkNextCut(x:f32,after:f32,before:f32,cell:vec2u)->f32 {
 var cut=before;
 for(var j=0u;j<2u;j++){for(var i=0u;i<2u;i++){
  let anchor=IC.domain.xy+vec2f(cell+vec2u(i,j))*IC.domain.z;
  for(var sidx=0u;sidx<IC.options.y;sidx++){
   let s=inkSolids[sidx*2u];let t=inkSolids[sidx*2u+1u];
   if(s.x>0.5){
    for(var ry=0u;ry<2u;ry++){for(var rx=0u;rx<2u;rx++){
     let corner=vec2f(select(s.y-INK_EPS,s.w+INK_EPS,rx==1u),select(s.z-INK_EPS,t.x+INK_EPS,ry==1u));
     if(abs(corner.x-anchor.x)>1e-10){let y=anchor.y+(corner.y-anchor.y)*(x-anchor.x)/(corner.x-anchor.x);
      cut=inkCandidateCut(y,after,cut);}
    }}
   }else{
    let d=s.yz-anchor;let r=s.w+INK_EPS;let distance2=dot(d,d);let denom=d.x*d.x-r*r;
    if(distance2>r*r&&abs(denom)>1e-10){let disc=r*sqrt(distance2-r*r);
     cut=inkCandidateCut(anchor.y+(d.x*d.y-disc)/denom*(x-anchor.x),after,cut);
     cut=inkCandidateCut(anchor.y+(d.x*d.y+disc)/denom*(x-anchor.x),after,cut);}
    else if(distance2>r*r&&abs(d.x*d.y)>1e-10){
     cut=inkCandidateCut(anchor.y+(d.y*d.y-r*r)/(2.0*d.x*d.y)*(x-anchor.x),after,cut);}
   }
  }
 }}
 return cut;
}
// Exact affine-ratio integration between proxy and visibility interfaces.
fn inkSegment(a:vec2f,b0:vec2f)->vec3f {
 let hit=inkFirstOpaque(a,b0);let b=mix(a,b0,min(hit,1.0));let length=max(b.y-a.y,0.0);
 if(length<=0.0){return vec3f(0.0);}
 let cell=min(vec2u(floor((mix(a,b,0.5)-IC.domain.xy)/IC.domain.z)),IC.dims.xy-vec2u(2u));
 if(!inkNearSolid(a,b)){
  let probe=mix(a,b,0.5);let integral=inkRatio(inkCellAB(a,probe,cell),inkCellAB(b,probe,cell),length);
  return vec3f(integral,integral,0.0);
 }
 var start=a.y;var integral=0.0;
 for(var k=0u;k<u32(IC.screen.z);k++){
  if(start>=b.y){return vec3f(integral,integral,0.0);}
  let end=inkNextCut(a.x,start,b.y,cell);let probe=vec2f(a.x,(start+end)*0.5);
  integral+=inkRatio(inkCellAB(vec2f(a.x,start),probe,cell),inkCellAB(vec2f(a.x,end),probe,cell),end-start);
  start=end;
 }
 return vec3f(integral,integral,3.0);
}
fn inkIntegral(p:vec2f,budget:u32)->vec4f {
 if(!inkInside(p)){return vec4f(0.0,0.0,1.0,1.0);}
 var integral=vec2f(0.0);let top=vec2f(p.x,IC.domain.y);let visible=select(0.0,1.0,inkFirstOpaque(top,p)>1.0);
 let cells=u32(ceil((p.y-IC.domain.y)/IC.domain.z));
 for(var k=0u;k<min(cells,budget);k++){
  let a=vec2f(p.x,IC.domain.y+f32(k)*IC.domain.z);let b=vec2f(p.x,min(p.y,a.y+IC.domain.z));
  let segment=inkSegment(a,b);integral+=segment.xy;if(segment.z>0.0){return vec4f(integral,visible,segment.z);}
  if(inkFirstOpaque(top,b)<=1.0){break;}
 }
 var status=select(0.0,2.0,cells>budget);
 let difference=max(max(abs(exp(-IC.optics.x*integral.x)-exp(-IC.optics.x*integral.y)),
  abs(exp(-IC.optics.y*integral.x)-exp(-IC.optics.y*integral.y))),abs(exp(-IC.optics.z*integral.x)-exp(-IC.optics.z*integral.y)));
 if(difference>0.001){status=3.0;}
 return vec4f(integral,visible,status);
}
fn inkCached(p:vec2f,column:u32)->vec4f {
 if(!inkInside(p)||column>=u32(IC.screen.y)){return vec4f(0.0,0.0,1.0,1.0);}
 let row=min(u32(floor((p.y-IC.domain.y)/IC.domain.z)),IC.dims.y-2u);
 let prefix=inkSourceCache[column*IC.dims.y+row];
 let a=vec2f(p.x,IC.domain.y+f32(row)*IC.domain.z);
 if(row>=IC.options.w&&p.y>a.y){return vec4f(prefix.xy,prefix.z,2.0);}
 var partial=vec2f(0.0);var partialStatus=0.0;
 if(prefix.z>0.5){let segment=inkSegment(a,p);partial=segment.xy;partialStatus=segment.z;}
 let integral=prefix.xy+partial;let visible=select(0.0,1.0,inkFirstOpaque(vec2f(p.x,IC.domain.y),p)>1.0);
 var status=max(prefix.w,partialStatus);
 let diff=abs(exp(-IC.optics.xyz*integral.x)-exp(-IC.optics.xyz*integral.y));
 if(max(max(diff.x,diff.y),diff.z)>0.001){status=3.0;}
 return vec4f(integral,visible,status);
}
`;

export const INK_QUERY_WGSL = /* wgsl */ `
${INK_OPTICS_WGSL}
@group(0) @binding(0) var<storage,read> queries:array<vec2f>;
@group(0) @binding(1) var<storage,read_write> results:array<vec4f>;
@compute @workgroup_size(64) fn query(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=arrayLength(&queries)){return;}let p=queries[id.x];let ab=inkAB(p);
 let c=inkC(p);let cam=c*IC.optics.w;let source=inkIntegral(p,IC.options.w);
 let out=id.x*4u;results[out]=vec4f(ab,c,cam);
 results[out+1u]=vec4f(source.y,source.z,source.w,abs(source.y-source.x));
 results[out+2u]=vec4f(exp(-IC.optics.xyz*cam),source.x);
 results[out+3u]=vec4f(exp(-IC.optics.xyz*source.y),select(0.0,1.0,inkInside(p)));
}
`;
