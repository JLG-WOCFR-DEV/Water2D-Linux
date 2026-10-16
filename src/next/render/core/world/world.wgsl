struct Frame {
  invView: mat4x4f, invProj: mat4x4f,
  eye: vec4f, tankMin: vec4f, tankMax: vec4f, particle: vec4f,
  gridMin: vec4f, gridMax: vec4f, certificate: vec4f, viewport: vec4f, absorb: vec4f, scatter: vec4f,
  decorGlass: vec4f, decorFrame: vec4f, decorTable: vec4f, decorFloor: vec4f, skyLow: vec4f, skyHigh: vec4f,
  windowDir: vec4f, windowColor: vec4f, ceilingDir: vec4f, ceilingColor: vec4f, sceneDetails: vec4f, sourceShape: vec4f,
}
// @shared-body
const WATER_IOR:f32=@water-ior;
struct PaneRay { origin: vec3f, direction: vec3f, reflection: vec3f, reflectance: f32 }
struct Hit { tn: vec4f, media: vec4u }
struct Path { initialEnd: vec4f, control: vec4u, hits: array<Hit, 16> }
struct Boundary { t: f32, normal: vec3f, after: u32, material: u32, status: u32 }
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var field: texture_3d<f32>;
@group(0) @binding(2) var<storage, read> bodies: array<Body>;
@group(0) @binding(3) var<storage, read_write> probes: array<Path>;
// @shared-scene
// @shared-tonemap

fn phi(p: vec3f) -> f32 {
  let dims = vec3i(textureDimensions(field)); let q = clamp((p - F.gridMin.xyz) / F.gridMin.w, vec3f(0), vec3f(dims - 1));
  let base = min(vec3i(floor(q)), dims - 2); let f = q - vec3f(base); var value = 0.0;
  for (var z = 0; z < 2; z++) { for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) {
    let w = select(1.0 - f, f, vec3u(u32(x), u32(y), u32(z)) != vec3u(0));
    value += textureLoad(field, base + vec3i(x,y,z), 0).x * w.x * w.y * w.z;
  } } } return value;
}
fn cubicValue(c: vec4f, u: f32) -> f32 { return ((c.x*u+c.y)*u+c.z)*u+c.w; }
// All roots of a trilinear ray cell; derivative extrema prevent skipping a thin third interval.
fn cubicRoots(v: vec4f) -> vec4f {
  if(any(v!=v)||any(abs(v)>vec4f(1e30))){return vec4f(0,0,0,-1);}
  let d1=v.y-v.x; let d2=v.z-2.0*v.y+v.x; let d3=v.w-3.0*v.z+3.0*v.y-v.x;
  let c=vec4f(4.5*d3,4.5*(d2-d3),3.0*d1-1.5*d2+d3,v.x);
  let eps=max(max(max(abs(v.x),abs(v.y)),max(abs(v.z),abs(v.w))),1e-20)*4e-6;
  if (all(abs(c)<=vec4f(eps))) { return vec4f(0,0,0,-1); }
  var cuts=array<f32,4>(0.0,1.0,2.0,2.0); var n=2u;
  if (abs(c.x)<=eps) { if (abs(c.y)>eps) { let u=-c.z/(2.0*c.y); if (u>0.0&&u<1.0) { cuts[n]=u;n++; } } }
  else { let delta=c.y*c.y-3.0*c.x*c.z; if (delta>=0.0) { for (var j=0u;j<2u;j++) { let u=(-c.y+select(-1.0,1.0,j==1u)*sqrt(delta))/(3.0*c.x);if(u>0.0&&u<1.0){cuts[n]=u;n++;} } } }
  for(var i=1u;i<n;i++){for(var j=i;j>0u;j--){if(cuts[j]<cuts[j-1u]){let a=cuts[j];cuts[j]=cuts[j-1u];cuts[j-1u]=a;}}}
  for(var i=1u;i+1u<n;i++){if(abs(cubicValue(c,cuts[i]))<=eps){return vec4f(0,0,0,-1);}}
  var result=vec4f(-1,-1,-1,0); var count=0u;
  for(var i=0u;i+1u<n;i++){
    var lo=cuts[i];var hi=cuts[i+1u];var left=cubicValue(c,lo);let right=cubicValue(c,hi);
    if(abs(left)<=eps){if(count>=3u){return vec4f(0,0,0,-1);}result[count]=lo;count++;}
    if(left*right<0.0){for(var k=0;k<20;k++){let mid=(lo+hi)*0.5;let v=cubicValue(c,mid);if(v*left<=0.0){hi=mid;}else{lo=mid;left=v;}}
      if(count>=3u){return vec4f(0,0,0,-1);}result[count]=(lo+hi)*0.5;count++;}
    if(i+2u==n&&abs(right)<=eps){if(count>=3u){return vec4f(0,0,0,-1);}result[count]=cuts[i+1u];count++;}
  } result.w=f32(count);return result;
}
fn slab(o:vec3f,d:vec3f,lo:vec3f,hi:vec3f)->vec2f{
  var near=-1e20;var far=1e20;for(var a=0;a<3;a++){if(abs(d[a])<1e-12){if(o[a]<lo[a]||o[a]>hi[a]){return vec2f(1,-1);}}
    else{let x=(lo[a]-o[a])/d[a];let y=(hi[a]-o[a])/d[a];near=max(near,min(x,y));far=min(far,max(x,y));}}return vec2f(near,far);
}
fn inside(p:vec3f,lo:vec3f,hi:vec3f)->bool{return all(p>=lo)&&all(p<=hi);}
fn mediumAt(p:vec3f)->u32{
  if(!inside(p,F.tankMin.xyz-F.tankMin.w,F.tankMax.xyz+vec3f(F.tankMin.w,0,F.tankMin.w))){return 0u;}
  if(!inside(p,F.tankMin.xyz,F.tankMax.xyz)){return 1u;}return select(0u,2u,phi(p)<0.0);
}
fn fieldNormal(p:vec3f)->vec3f{
  let dims=vec3i(textureDimensions(field));let q=clamp((p-F.gridMin.xyz)/F.gridMin.w,vec3f(0),vec3f(dims-1));let base=min(vec3i(floor(q)),dims-2);let f=q-vec3f(base);var gradient=vec3f(0);
  for(var z=0;z<2;z++){for(var y=0;y<2;y++){for(var x=0;x<2;x++){let side=vec3u(u32(x),u32(y),u32(z))!=vec3u(0);let w=select(1.0-f,f,side);let sign=select(vec3f(-1),vec3f(1),side);
    gradient+=textureLoad(field,base+vec3i(x,y,z),0).x*vec3f(sign.x*w.y*w.z,w.x*sign.y*w.z,w.x*w.y*sign.z);}}}return normalize(gradient);
}
// Conservative field steps use the declared global L and error budget. Near zero, resolve the whole DDA cell's cubic.
fn fieldBoundary(o:vec3f,d:vec3f,limit:f32,current:u32)->Boundary{
  var miss=Boundary(limit,vec3f(0),255u,0u,0u);let interval=slab(o,d,F.tankMin.xyz,F.tankMax.xyz);
  var t=max(interval.x,0.0);let end=min(interval.y,limit);if(end<=t){return miss;}
  for(var iteration=0;iteration<1024;iteration++){
    if(t>=end){return miss;}let p=clamp(o+d*t,F.gridMin.xyz,F.gridMax.xyz);let value=phi(p);
    let support=min(p-F.gridMin.xyz,F.gridMax.xyz-p);let bound=min(max(abs(value)-F.certificate.x,0.0)/F.gridMax.w*0.5,min(support.x,min(support.y,support.z))*0.5);
    if(bound>F.gridMin.w*0.05){t=min(t+bound,end);continue;}
    let dims=vec3i(textureDimensions(field));let cell=clamp(vec3i(floor((p-F.gridMin.xyz)/F.gridMin.w+sign(d)*1e-4)),vec3i(0),dims-2);
    let edge=F.gridMin.xyz+(vec3f(cell)+select(vec3f(0),vec3f(1),d>vec3f(0)))*F.gridMin.w;var next=end;
    for(var axis=0;axis<3;axis++){if(abs(d[axis])>1e-12){next=min(next,(edge[axis]-o[axis])/d[axis]);}}
    if(next<=t){miss.status=3u;return miss;}let span=next-t;
    let roots=cubicRoots(vec4f(value,phi(o+d*(t+span/3.0)),phi(o+d*(t+span*2.0/3.0)),phi(o+d*next)));
    if(roots.w<0.0){miss.status=4u;return miss;}
    for(var root=0u;root<u32(roots.w);root++){
      let distance=t+roots[root]*span;if(distance<F.certificate.y){miss.status=5u;return miss;}
      let point=o+d*distance;let normal=fieldNormal(point);
      if(!(dot(normal,normal)>0.5)){miss.status=6u;return miss;}
      return Boundary(distance,normal,select(2u,0u,current==2u),0u,0u);
    }t=next;
  }miss.status=7u;return miss;
}
fn nearest(o:vec3f,d:vec3f,current:u32,limit:f32)->Boundary{
  var hit=Boundary(limit,vec3f(0),255u,0u,0u);let eps=F.certificate.y;
  let outerLo=F.tankMin.xyz-F.tankMin.w;let outerHi=F.tankMax.xyz+vec3f(F.tankMin.w,0,F.tankMin.w);
  if(o.y<outerLo.y||(o.y<F.tankMin.y&&all(o.xz>F.tankMin.xz)&&all(o.xz<F.tankMax.xz))){hit.status=11u;return hit;}
  // The table and the tiled inner floor are opaque; the twelve matte frame profiles use the same M5 width.
  if(d.y<0.0){let table=(outerLo.y-o.y)/d.y;if(table>0.0&&table<hit.t){hit=Boundary(table,vec3f(0,1,0),3u,5u,select(0u,5u,table<=eps));}
    let floor=(F.tankMin.y-o.y)/d.y;let p=o+d*floor;if(floor>0.0&&floor<hit.t&&all(p.xz>=F.tankMin.xz)&&all(p.xz<=F.tankMax.xz)){hit=Boundary(floor,vec3f(0,1,0),3u,4u,select(0u,5u,floor<=eps));}}
  for(var i=0u;i<u32(F.tankMax.w);i++){let body=bodies[i];if(body.velocity.w<0.5){continue;}let center=F.particle.xyz+body.posRadius.xyz*F.particle.w;let radius=body.posRadius.w*F.particle.w;
    let oc=o-center;if(dot(oc,oc)<radius*radius){hit.status=11u;return hit;}let b=dot(oc,d);let disc=b*b-dot(oc,oc)+radius*radius;if(disc>=0.0){let t=-b-sqrt(disc);if(t>0.0&&t<hit.t){hit=Boundary(t,normalize(o+d*t-center),3u,16u+i,select(0u,5u,t<=eps));}}}
  for(var axis=0;axis<3;axis++){for(var corner=0;corner<4;corner++){var lo=outerLo;var hi=outerHi;let a=(axis+1)%3;let b=(axis+2)%3;
    if((corner&1)==0){hi[a]=lo[a]+F.decorGlass.z;}else{lo[a]=hi[a]-F.decorGlass.z;}if((corner&2)==0){hi[b]=lo[b]+F.decorGlass.z;}else{lo[b]=hi[b]-F.decorGlass.z;}
    let box=slab(o,d,lo,hi);if(box.x<=0.0&&box.y>0.0){hit.status=11u;return hit;}if(box.x>0.0&&box.x<box.y&&box.x<hit.t){hit=Boundary(box.x,faceNormal(o+d*box.x,lo,hi),3u,6u,select(0u,5u,box.x<=eps));}}}
  for(var side=0;side<2;side++){let lo=select(outerLo,F.tankMin.xyz,side==1);let hi=select(outerHi,F.tankMax.xyz,side==1);let box=slab(o,d,lo,hi);
    for(var crossing=0;crossing<2;crossing++){let t=box[crossing];if(t<=0.0||t>=hit.t||box.x>=box.y){continue;}let p=o+d*t;let before=mediumAt(p-d*min(eps*2.0,t*0.5));let after=mediumAt(p+d*F.certificate.w*2.0);
      if(before==after){continue;}if(before!=current){hit.status=8u;continue;}
      hit=Boundary(t,paneNormal(p,lo,hi,select(F.decorGlass.z,0.0,side==1))*select(1.0,-1.0,side==1),after,0u,select(0u,5u,t<=eps));}}
  if(current!=1u){let surface=fieldBoundary(o,d,hit.t,current);if(surface.status!=0u||surface.after!=255u){return surface;}}return hit;
}
fn ior(m:u32)->f32{return select(select(1.0,F.decorGlass.x,m==1u),WATER_IOR,m==2u);}
fn opaqueColour(p:vec3f,n:vec3f,d:vec3f,id:u32)->vec3f{
  if(id>=16u){let rim=pow(1.0-max(dot(-d,n),0.0),3.0)*0.25;return bodies[id-16u].colour.rgb*illumination(n)+rim;}
  if(id==6u){return shadeFrame(n,d);}if(id==4u){return tiles(p)*illumination(n);}
  let receiver=p-vec3f(0,F.sceneDetails.z,0);let shadow=1.0-F.decorTable.w*boxPlaneOcclusion(receiver,F.tankMin.xyz-F.tankMin.w,F.tankMax.xyz+vec3f(F.tankMin.w,0,F.tankMin.w));
  return mix(sky(d),F.decorTable.rgb*illumination(n)*shadow,exp(-F.sceneDetails.w*distance(F.eye.xyz,p)));
}
@vertex fn mainVs(@builtin(vertex_index)i:u32)->@builtin(position)vec4f{let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);}
struct Output{@location(0)colour:vec4f,@location(1)status:u32}
@fragment fn mainFs(@builtin(position)pixel:vec4f)->Output{
  let ndc=vec2f(pixel.x*F.viewport.z*2.0-1.0,1.0-pixel.y*F.viewport.w*2.0);let far=F.invView*(F.invProj*vec4f(ndc,1,1));
  var origin=F.eye.xyz;var direction=normalize(far.xyz/far.w-origin);var current=mediumAt(origin);var arc=0.0;var colour=vec3f(0);var throughput=vec3f(1);
  var path:Path;path.initialEnd=vec4f(f32(current),0,F.eye.w,0);var count=0u;var error=0u;var reflections=0u;var reason=0u;var ended=false;
  for(var event=0u;event<32u;event++){
    let hit=nearest(origin,direction,current,F.eye.w-arc);if(hit.status!=0u){error=2u;reason=hit.status;break;}
    if(current==2u){let transmission=exp(-F.absorb.rgb*hit.t);colour+=throughput*F.scatter.rgb*F.scatter.w*(1.0-transmission.g);throughput*=transmission;}
    arc+=hit.t;if(hit.after==255u){colour+=throughput*sky(direction);path.initialEnd.z=arc;ended=true;break;}
    if(count>=u32(F.certificate.z)){error=1u;reason=1u;break;}let point=origin+direction*hit.t;let before=current;let normal=hit.normal;
    if(hit.after==3u){path.hits[count]=Hit(vec4f(arc,normal),vec4u(current,0,3,hit.material));count++;colour+=throughput*opaqueColour(point,normal,direction,hit.material);path.initialEnd.z=arc;path.initialEnd.w=1.0;ended=true;break;}
    let facing=normal*select(1.0,-1.0,dot(normal,direction)>0.0);let outgoing=refract(direction,facing,ior(before)/ior(hit.after));
    if(dot(outgoing,outgoing)<1e-8){direction=reflect(direction,facing);reflections++;if(reflections>8u){error=2u;reason=9u;break;}}
    else{path.hits[count]=Hit(vec4f(arc,normal),vec4u(before,0,hit.after,0));count++;let reflectance=dielectricFresnel(dot(-direction,facing),ior(before),ior(hit.after));
      colour+=throughput*reflectance*sky(reflect(direction,facing));throughput*=1.0-reflectance;direction=normalize(outgoing);current=hit.after;}
    // The field error bounds steps; it is not a licence to jump a nearby glass/air layer after a root.
    let shift=min(F.certificate.y*0.25,F.certificate.w*4.0);origin=point+normal*select(-shift,shift,dot(direction,normal)>0.0);arc+=shift;
    if(mediumAt(origin)!=current){error=2u;reason=11u;break;}
  }
  if(!ended&&error==0u){error=2u;reason=10u;}path.control=vec4u(count,error+(reflections<<4u)+(reason<<16u),u32(pixel.x),u32(pixel.y));
  let cell=min(vec2u(pixel.xy/F.viewport.xy*15.0),vec2u(14));let probe=vec2u((vec2f(cell)+0.5)*F.viewport.xy/15.0);
  if(all(vec2u(pixel.xy)==probe)){probes[cell.y*15u+cell.x]=path;}
  if(error!=0u){return Output(vec4f(select(vec3f(1,0.35,0),vec3f(1,0,1),error==1u),1),error*32u+count+(reason<<7u));}
  return Output(vec4f(tonemap(colour),1),count);
}
struct RootCase{samples:vec4f,roots:vec4f}
@group(0) @binding(6) var<storage,read_write> rootCases:array<RootCase>;
@compute @workgroup_size(64) fn rootCheck(@builtin(global_invocation_id)i:vec3u){if(i.x<arrayLength(&rootCases)){rootCases[i.x].roots=cubicRoots(rootCases[i.x].samples);}}
@compute @workgroup_size(64) fn sampleCheck(@builtin(global_invocation_id)i:vec3u){if(i.x<arrayLength(&rootCases)){rootCases[i.x].roots=vec4f(phi(rootCases[i.x].samples.xyz),0,0,0);}}
