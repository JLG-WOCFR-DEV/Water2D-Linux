/** Shared world geometry. Consumers provide geomWord(u32)->u32 for their single readonly storage binding. */
export const INK_GEOMETRY_QUERY_3D_WGSL = /* wgsl */`
const IG_MIN_NORMAL:f32=1.1754943508222875e-38;
const IG_SENTINEL:u32=0xffffffffu;
fn igFinite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn igDown(x:f32)->f32{let b=bitcast<u32>(x);let magnitude=b&0x7fffffffu;if(magnitude<0x800000u){return -IG_MIN_NORMAL;}if(magnitude>=0x7f800000u){return x;}
 if((b&0x80000000u)==0u){return bitcast<f32>(b-8u);}return bitcast<f32>(min(b+8u,0xff800000u));}
fn igUp(x:f32)->f32{let b=bitcast<u32>(x);let magnitude=b&0x7fffffffu;if(magnitude<0x800000u){return IG_MIN_NORMAL;}if(magnitude>=0x7f800000u){return x;}
 if((b&0x80000000u)==0u){return bitcast<f32>(min(b+8u,0x7f800000u));}return bitcast<f32>(b-8u);}
fn igWrap(lo:f32,hi:f32)->vec2f{return vec2f(igDown(lo)-2.0*IG_MIN_NORMAL,igUp(hi)+2.0*IG_MIN_NORMAL);}
fn igExact(x:f32)->vec2f{let b=bitcast<u32>(x)&0x7fffffffu;if(b!=0u&&b<0x800000u){return vec2f(-IG_MIN_NORMAL,IG_MIN_NORMAL);}return vec2f(x);}
fn igNeg(x:vec2f)->vec2f{return -x.yx;}
fn igAdd(a:vec2f,b:vec2f)->vec2f{
 if(all(a==vec2f(0.0))){return b;}if(all(b==vec2f(0.0))){return a;}
 if(a.x==a.y&&b.x==b.y&&a.x==-b.x){return vec2f(0.0);}return igWrap(a.x+b.x,a.y+b.y);
}
fn igSub(a:vec2f,b:vec2f)->vec2f{return igAdd(a,igNeg(b));}
fn igPowerTwo(x:f32)->bool{let b=bitcast<u32>(abs(x));return (b&0x7fffffu)==0u&&(b&0x7f800000u)!=0u&&(b&0x7f800000u)!=0x7f800000u;}
fn igMul(a:vec2f,b:vec2f)->vec2f{
 if(all(a==vec2f(0.0))||all(b==vec2f(0.0))){return vec2f(0.0);}
 if(all(a==vec2f(1.0))){return b;}if(all(b==vec2f(1.0))){return a;}
 if(all(a==vec2f(-1.0))){return igNeg(b);}if(all(b==vec2f(-1.0))){return igNeg(a);}
 let v=vec4f(a.x*b.x,a.x*b.y,a.y*b.x,a.y*b.y);let lo=min(min(v.x,v.y),min(v.z,v.w));let hi=max(max(v.x,v.y),max(v.z,v.w));
 // Scaling a normal f32 by a power of two is exact when its result remains normal and finite.
 if(a.x==a.y&&b.x==b.y&&(igPowerTwo(a.x)||igPowerTwo(b.x))&&abs(lo)>=IG_MIN_NORMAL&&igFinite(lo)){return vec2f(lo);}
 return igWrap(lo,hi);
}
fn igDiv(a:vec2f,b:vec2f)->vec2f{
 if(all(a==vec2f(0.0))&&(b.x>0.0||b.y<0.0)){return vec2f(0.0);}if(all(b==vec2f(1.0))){return a;}if(all(b==vec2f(-1.0))){return igNeg(a);}
 let v=vec4f(a.x/b.x,a.x/b.y,a.y/b.x,a.y/b.y);let lo=min(min(v.x,v.y),min(v.z,v.w));let hi=max(max(v.x,v.y),max(v.z,v.w));
 if(a.x==a.y&&b.x==b.y&&igPowerTwo(b.x)&&abs(lo)>=IG_MIN_NORMAL&&igFinite(lo)){return vec2f(lo);}return igWrap(lo,hi);
}
fn igSquare(a:vec2f)->vec2f{if(a.x==a.y){return igMul(a,a);}var lo=0.0;if(a.x>0.0){lo=a.x*a.x;}else if(a.y<0.0){lo=a.y*a.y;}
 let result=igWrap(lo,max(a.x*a.x,a.y*a.y));return vec2f(max(0.0,result.x),result.y);}
fn igAbsUpper(a:vec2f)->f32{return max(abs(a.x),abs(a.y));}
fn igValid(a:vec2f)->bool{return igFinite(a.x)&&igFinite(a.y)&&a.x<=a.y;}
fn igF(at:u32)->f32{return bitcast<f32>(geomWord(at));}
fn igC()->u32{return geomWord(11u);}
fn igL()->u32{return geomWord(78u);}
fn igNode(at:u32)->u32{return 80u+20u*igC()+8u*at;}
fn igDescriptor(pi:u32)->u32{return 80u+20u*pi;}
struct IGBox{lo:vec3f,hi:vec3f,valid:u32,};
struct IGProxy{center:vec3f,sc:f32,m:array<vec2f,9>,valid:u32,};
fn igProxy(pi:u32)->IGProxy{
 let at=igDescriptor(pi);var p:IGProxy;p.center=vec3f(igF(at),igF(at+1u),igF(at+2u));p.sc=igF(at+3u);p.valid=1u;
 let xx=igMul(igExact(igF(at+4u)),igExact(p.sc));let xy=igMul(igExact(igF(at+5u)),igExact(p.sc));let xz=igMul(igExact(igF(at+6u)),igExact(p.sc));
 let yy=igMul(igExact(igF(at+7u)),igExact(p.sc));let yz=igMul(igExact(igF(at+8u)),igExact(p.sc));let zz=igMul(igExact(igF(at+9u)),igExact(p.sc));
 p.m=array<vec2f,9>(xx,xy,xz,xy,yy,yz,xz,yz,zz);if(!(p.sc>0.0)||!igFinite(p.sc)||any(abs(p.center)>vec3f(1048576.0))){p.valid=0u;}
 for(var j=0u;j<9u;j++){if(!igValid(p.m[j])){p.valid=0u;}}return p;
}
fn igProxyBox(p:IGProxy)->IGBox{
 var b:IGBox;b.valid=p.valid;var cof:array<vec2f,9>;
 cof[0]=igSub(igMul(p.m[4],p.m[8]),igMul(p.m[5],p.m[7]));cof[1]=igSub(igMul(p.m[2],p.m[7]),igMul(p.m[1],p.m[8]));cof[2]=igSub(igMul(p.m[1],p.m[5]),igMul(p.m[2],p.m[4]));
 cof[3]=igSub(igMul(p.m[5],p.m[6]),igMul(p.m[3],p.m[8]));cof[4]=igSub(igMul(p.m[0],p.m[8]),igMul(p.m[2],p.m[6]));cof[5]=igSub(igMul(p.m[2],p.m[3]),igMul(p.m[0],p.m[5]));
 cof[6]=igSub(igMul(p.m[3],p.m[7]),igMul(p.m[4],p.m[6]));cof[7]=igSub(igMul(p.m[1],p.m[6]),igMul(p.m[0],p.m[7]));cof[8]=igSub(igMul(p.m[0],p.m[4]),igMul(p.m[1],p.m[3]));
 let det=igAdd(igAdd(igMul(p.m[0],cof[0]),igMul(p.m[1],cof[3])),igMul(p.m[2],cof[6]));
 if(!igValid(det)||(det.x<=0.0&&det.y>=0.0)){b.valid=0u;return b;}
 for(var axis=0u;axis<3u;axis++){var extent=vec2f(0.0);for(var j=0u;j<3u;j++){let inv=igDiv(cof[3u*axis+j],det);extent=igAdd(extent,igExact(igAbsUpper(inv)));}
  let low=igSub(igExact(p.center[axis]),igExact(extent.y));let high=igAdd(igExact(p.center[axis]),igExact(extent.y));b.lo[axis]=low.x;b.hi[axis]=high.y;
  if(!igValid(extent)||!igValid(low)||!igValid(high)){b.valid=0u;}}
 return b;
}
fn igClip(p:IGProxy)->IGBox{
 var b=IGBox(vec3f(igF(64u),igF(65u),igF(66u)),vec3f(igF(68u),igF(69u),igF(70u)),1u);
 let dx=igSub(igExact(p.center.x),igExact(igF(67u)));let dz=igSub(igExact(p.center.z),igExact(igF(71u)));
 let radial=igAdd(igSquare(dx),igSquare(dz));if(radial.y<484.0){b.hi.y=igAdd(igExact(b.hi.y),igExact(igF(72u))).y;}
 else if(radial.x<484.0){b.valid=2u;}return b;
}
fn igClipSlab(p0:vec3f,p1:vec3f,p:IGProxy,lo:f32,hi:f32)->IGSlab{
 var s=IGSlab(vec2f(lo),vec2f(hi),1u,IG_SENTINEL,IG_SENTINEL,0u,0u);
 let dx=igSub(igExact(p.center.x),igExact(igF(67u)));let dz=igSub(igExact(p.center.z),igExact(igF(71u)));
 let radial=igAdd(igSquare(dx),igSquare(dz));var lip=false;if(radial.y<484.0){lip=true;}else if(radial.x<484.0){s.hit=2u;return s;}
 for(var k=0u;k<3u;k++){
  let low=igExact(igF(64u+k));var high=igExact(igF(68u+k));if(k==1u&&lip){high=igAdd(high,igExact(igF(72u)));}
  if(p0[k]==p1[k]){if(p0[k]<low.x||p0[k]>high.y){s.hit=0u;return s;}if(p0[k]>high.x){s.hit=2u;return s;}continue;}
  let d=igSub(igExact(p1[k]),igExact(p0[k]));if(d.x<=0.0&&d.y>=0.0){s.hit=2u;return s;}
  var near=igDiv(igSub(low,igExact(p0[k])),d);var far=igDiv(igSub(high,igExact(p0[k])),d);var np=2u*k;var fp=2u*k+1u;
  if(k==1u&&lip){fp+=6u;}if(p1[k]<p0[k]){let swap=near;near=far;far=swap;let id=np;np=fp;fp=id;}
  if(near.x>s.enter.y){s.enterPlane=np;s.enterMask=1u<<np;}else if(near.y>=s.enter.x){s.enterPlane=IG_SENTINEL;s.enterMask|=1u<<np;}
  if(far.y<s.exit.x){s.exitPlane=fp;s.exitMask=1u<<fp;}else if(far.x<=s.exit.y){s.exitPlane=IG_SENTINEL;s.exitMask|=1u<<fp;}
  s.enter=max(s.enter,near);s.exit=min(s.exit,far);if(!igValid(s.enter)||!igValid(s.exit)){s.hit=2u;return s;}if(s.enter.x>s.exit.y){s.hit=0u;return s;}
 }return s;
}
struct IGSlab{enter:vec2f,exit:vec2f,hit:u32,enterPlane:u32,exitPlane:u32,enterMask:u32,exitMask:u32,};
fn igSlab(p0:vec3f,p1:vec3f,b:IGBox,lo:f32,hi:f32)->IGSlab{
 var s=IGSlab(vec2f(lo),vec2f(hi),1u,IG_SENTINEL,IG_SENTINEL,0u,0u);
 for(var k=0u;k<3u;k++){
  if(p0[k]==p1[k]){if(p0[k]<b.lo[k]||p0[k]>b.hi[k]){s.hit=0u;return s;}continue;}
  let d=igSub(igExact(p1[k]),igExact(p0[k]));if(d.x<=0.0&&d.y>=0.0){s.hit=2u;return s;}
  let a=igDiv(igSub(igExact(b.lo[k]),igExact(p0[k])),d);let z=igDiv(igSub(igExact(b.hi[k]),igExact(p0[k])),d);
  var near=a;var far=z;var np=2u*k;var fp=2u*k+1u;if(p1[k]<p0[k]){near=z;far=a;np=2u*k+1u;fp=2u*k;}
  if(near.x>s.enter.y){s.enterPlane=np;s.enterMask=1u<<np;}else if(near.y>=s.enter.x){s.enterPlane=IG_SENTINEL;s.enterMask|=1u<<np;}
  if(far.y<s.exit.x){s.exitPlane=fp;s.exitMask=1u<<fp;}else if(far.x<=s.exit.y){s.exitPlane=IG_SENTINEL;s.exitMask|=1u<<fp;}
  s.enter=max(s.enter,near);s.exit=min(s.exit,far);if(!igValid(s.enter)||!igValid(s.exit)){s.hit=2u;return s;}
  if(s.enter.x>s.exit.y){s.hit=0u;return s;}
 }return s;
}
struct IGLocal{a:vec2f,b:vec2f,c:vec2f,origin:array<vec2f,3>,velocity:array<vec2f,3>,center:f32,scale:f32,};
fn igLocal(p0:vec3f,p1:vec3f,p:IGProxy,slab:IGSlab)->IGLocal{
 var q:IGLocal;q.center=(slab.enter.x+slab.exit.y)*0.5;let reach=max(abs(slab.enter.x-q.center),abs(slab.exit.y-q.center));q.scale=1.0;
 // Exact binary scaling; strictly encloses a nonzero local slab, never a substituted geometric epsilon.
 for(var j=0u;j<126u;j++){if(q.scale*0.5>=reach&&q.scale*0.5>=IG_MIN_NORMAL){q.scale*=0.5;}else{break;}}
 var offset:array<vec2f,3>;var delta:array<vec2f,3>;
 for(var k=0u;k<3u;k++){let d=igSub(igExact(p1[k]),igExact(p0[k]));offset[k]=igAdd(igSub(igExact(p0[k]),igExact(p.center[k])),igMul(igExact(q.center),d));delta[k]=igMul(igExact(q.scale),d);}
 q.a=vec2f(0.0);q.b=vec2f(0.0);q.c=vec2f(-1.0);
 for(var row=0u;row<3u;row++){var o=vec2f(0.0);var v=vec2f(0.0);for(var k=0u;k<3u;k++){o=igAdd(o,igMul(p.m[row*3u+k],offset[k]));v=igAdd(v,igMul(p.m[row*3u+k],delta[k]));}
  q.origin[row]=o;q.velocity[row]=v;q.a=igAdd(q.a,igSquare(v));q.b=igAdd(q.b,igMul(igExact(2.0),igMul(o,v)));q.c=igAdd(q.c,igSquare(o));}
 return q;
}
fn igEval(q:IGLocal,v:vec2f)->vec2f{var value=vec2f(-1.0);for(var k=0u;k<3u;k++){let t=igAdd(q.origin[k],igMul(q.velocity[k],v));value=igAdd(value,igSquare(t));}return value;}
// Evaluate the declared endpoint itself, independently of the rounded lambda->v conversion.
fn igEndpointEval(p:IGProxy,p0:vec3f,p1:vec3f,lambda:f32)->vec2f{
 var offset:array<vec2f,3>;for(var k=0u;k<3u;k++){var point=igExact(p0[k]);if(lambda==1.0){point=igExact(p1[k]);}
  else if(lambda!=0.0){point=igAdd(point,igMul(igExact(lambda),igSub(igExact(p1[k]),igExact(p0[k]))));}offset[k]=igSub(point,igExact(p.center[k]));}
 var value=vec2f(-1.0);for(var row=0u;row<3u;row++){var t=vec2f(0.0);for(var k=0u;k<3u;k++){t=igAdd(t,igMul(p.m[row*3u+k],offset[k]));}value=igAdd(value,igSquare(t));}return value;
}
struct IGBracket{value:f32,kind:u32,probes:u32,};
fn igBracket(q:IGLocal,start:f32,inside:f32,limit:f32,endpoint:vec2f,left:bool)->IGBracket{
 if(!igValid(endpoint)){return IGBracket(start,0u,1u);}if(endpoint.y<0.0){return IGBracket(limit,2u,1u);}
 if(endpoint.x==0.0&&endpoint.y==0.0){return IGBracket(limit,3u,1u);}
 var v=start;var probes=1u;
 // At most 32 binary expansions, never beyond the declared segment endpoint.
 // These sign probes are counted separately from each root's <=48 refinements.
 for(var j=0u;j<32u;j++){let value=igEval(q,igExact(v));probes++;
  if(!igValid(value)){return IGBracket(v,0u,probes);}if(value.x>0.0){return IGBracket(v,1u,probes);}
  if(v==limit){break;}let step=abs(v-inside)*2.0;var next=min(limit,inside+step);if(left){next=max(limit,inside-step);}
  if(!igFinite(next)||next==v){break;}v=next;
 }return IGBracket(v,0u,probes);
}
struct IGRoot{value:vec2f,ok:u32,iterations:u32,};
fn igRoot(q:IGLocal,outside:f32,inside:f32,limit:u32)->IGRoot{
 var lo=min(outside,inside);var hi=max(outside,inside);var count=0u;
 for(var j=0u;j<limit;j++){let mid=lo+(hi-lo)*0.5;if(mid<=lo||mid>=hi){break;}let value=igEval(q,igExact(mid));count++;
  if(!igValid(value)){return IGRoot(vec2f(lo,hi),0u,count);}if(value.x==0.0&&value.y==0.0){lo=mid;hi=mid;break;}
  if(value.x>0.0){if(outside<inside){lo=mid;}else{hi=mid;}}
  else if(value.y<0.0){if(outside<inside){hi=mid;}else{lo=mid;}}
  else{let derivative=igAdd(igMul(igExact(2.0),igMul(q.a,vec2f(lo,hi))),q.b);
   if(derivative.x<=0.0&&derivative.y>=0.0){
    // A midpoint near the root can be ambiguous while the inside anchor is still the minimum.
    // Contract only with strict signs at two interior quarters; ambiguous probes change no bound.
    let quarterLo=lo+(mid-lo)*0.5;let quarterHi=mid+(hi-mid)*0.5;
    if(quarterLo<=lo||quarterHi>=hi||quarterLo>=quarterHi){break;}
    var nextLo=lo;var nextHi=hi;let probes=array<f32,2>(quarterLo,quarterHi);
    for(var k=0u;k<2u;k++){let probe=probes[k];let sign=igEval(q,igExact(probe));count++;
     if(!igValid(sign)){return IGRoot(vec2f(lo,hi),0u,count);}
     if(sign.x==0.0&&sign.y==0.0){nextLo=probe;nextHi=probe;break;}
     if(sign.x>0.0){if(outside<inside){nextLo=max(nextLo,probe);}else{nextHi=min(nextHi,probe);}}
     else if(sign.y<0.0){if(outside<inside){nextHi=min(nextHi,probe);}else{nextLo=max(nextLo,probe);}}
    }
    if(nextLo>nextHi){return IGRoot(vec2f(lo,hi),0u,count);}if(nextLo==lo&&nextHi==hi){break;}
    lo=nextLo;hi=nextHi;continue;
   }let correction=igSub(igExact(mid),igDiv(value,derivative));
   let nextLo=max(lo,correction.x);let nextHi=min(hi,correction.y);if(nextLo>nextHi){return IGRoot(vec2f(lo,hi),0u,count);}if(nextLo==lo&&nextHi==hi){break;}lo=nextLo;hi=nextHi;}
 }
 let lambda=igAdd(igExact(q.center),igMul(igExact(q.scale),vec2f(lo,hi)));return IGRoot(lambda,select(0u,1u,igValid(lambda)),count);
}
struct IGInterval{enter:vec2f,exit:vec2f,roles:vec2u,pi:vec2u,planes:vec2u,hit:u32,};
struct IGCursor{p0:vec3f,p1:vec3f,range:vec2f,length:vec2f,cursor:vec2f,status:u32,reason:u32,nodes:u32,leaves:u32,sweeps:u32,roots:u32,count:u32,
 budgets:vec4u,finished:u32,inside:u32,lengthSum:vec2f,uncertainty:f32,maxWidth:f32,};
fn igStop(q:ptr<function,IGCursor>,status:u32,reason:u32){(*q).status=status;(*q).reason=reason;(*q).finished=1u;}
fn igLeaf(q:ptr<function,IGCursor>,pi:u32)->IGInterval{
 var result:IGInterval;result.hit=0u;result.pi=vec2u(pi);result.roles=vec2u(1u);result.planes=vec2u(IG_SENTINEL);
 (*q).leaves++;if((*q).leaves>(*q).budgets.y){igStop(q,3u,1u);return result;}
 let p=igProxy(pi);let b=igProxyBox(p);var slab=igSlab((*q).p0,(*q).p1,b,(*q).range.x,(*q).range.y);
 if(slab.hit==0u){return result;}if(b.valid==0u||slab.hit!=1u){igStop(q,2u,2u);return result;}
 let clip=igClip(p);if(clip.valid!=1u){igStop(q,3u,3u);return result;}let clipped=igClipSlab((*q).p0,(*q).p1,p,(*q).range.x,(*q).range.y);
 if(clipped.hit==0u){return result;}if(clipped.hit!=1u){igStop(q,3u,4u);return result;}
 // Recenter on the intersection of the conservative proxy box and the actual clip slabs.
 slab.enter=max(slab.enter,clipped.enter);slab.exit=min(slab.exit,clipped.exit);if(slab.enter.x>slab.exit.y){return result;}
 let local=igLocal((*q).p0,(*q).p1,p,slab);if(local.a.x<=0.0||!igValid(local.a)||!igValid(local.b)||!igValid(local.c)){igStop(q,3u,4u);return result;}
 let minimum=igDiv(igNeg(local.b),igMul(igExact(2.0),local.a));
 let activeLo=igDiv(igSub(igExact((*q).range.x),igExact(local.center)),igExact(local.scale));let activeHi=igDiv(igSub(igExact((*q).range.y),igExact(local.center)),igExact(local.scale));
 let boxLo=igDiv(igSub(igExact(slab.enter.x),igExact(local.center)),igExact(local.scale));let boxHi=igDiv(igSub(igExact(slab.exit.y),igExact(local.center)),igExact(local.scale));
 if(!igValid(activeLo)||!igValid(activeHi)||!igValid(boxLo)||!igValid(boxHi)){igStop(q,3u,4u);return result;}
 // Keep the complete outer domain for exclusion proofs; inward bounds are only for scalar probes.
 let outerLo=max(boxLo.x,activeLo.x);let outerHi=min(boxHi.y,activeHi.y);
 // Upper(lower) conversion bounds keep every scalar probe inside the declared lambda range.
 let vlo=max(boxLo.x,activeLo.y);let vhi=min(boxHi.y,activeHi.x);if(vlo>=vhi){igStop(q,3u,4u);return result;}
 let vm=clamp((minimum.x+minimum.y)*0.5,vlo,vhi);let middle=igEval(local,igExact(vm));
 if(middle.y>=0.0){let hull=igEval(local,vec2f(clamp(minimum.x,outerLo,outerHi),clamp(minimum.y,outerLo,outerHi)));
  if(hull.x>0.0||(middle.x==0.0&&middle.y==0.0&&minimum.x==minimum.y&&vm==minimum.x)){return result;}igStop(q,3u,4u);return result;}
 let left=igBracket(local,vlo,vm,activeLo.y,igEndpointEval(p,(*q).p0,(*q).p1,(*q).range.x),true);(*q).roots+=left.probes;
 if(left.kind==2u||left.kind==3u){result.enter=igExact((*q).range.x);result.roles.x=select(1u,16u,left.kind==2u);}
 else if(left.kind==1u){let root=igRoot(local,left.value,vm,(*q).budgets.w);(*q).roots+=root.iterations;result.enter=root.value;if(root.ok==0u){igStop(q,3u,4u);return result;}}
 else{igStop(q,3u,4u);return result;}
 let right=igBracket(local,vhi,vm,activeHi.x,igEndpointEval(p,(*q).p0,(*q).p1,(*q).range.y),false);(*q).roots+=right.probes;
 if(right.kind==2u||right.kind==3u){result.exit=igExact((*q).range.y);result.roles.y=select(1u,16u,right.kind==2u);}
 else if(right.kind==1u){let root=igRoot(local,right.value,vm,(*q).budgets.w);(*q).roots+=root.iterations;result.exit=root.value;if(root.ok==0u){igStop(q,3u,4u);return result;}}
 else{igStop(q,3u,4u);return result;}
 if(clipped.enterMask!=0u){if(clipped.enter.x>result.enter.y){result.roles.x=2u;result.planes.x=clipped.enterPlane;}else if(clipped.enter.y>=result.enter.x){
  if(result.enter.x!=result.enter.y||clipped.enter.x!=clipped.enter.y||result.enter.x!=clipped.enter.x){igStop(q,3u,9u);return result;}result.roles.x|=2u;result.planes.x=clipped.enterPlane;}}
 if(clipped.exitMask!=0u){if(clipped.exit.y<result.exit.x){result.roles.y=2u;result.planes.y=clipped.exitPlane;}else if(clipped.exit.x<=result.exit.y){
  if(result.exit.x!=result.exit.y||clipped.exit.x!=clipped.exit.y||result.exit.x!=clipped.exit.x){igStop(q,3u,9u);return result;}result.roles.y|=2u;result.planes.y=clipped.exitPlane;}}
 result.enter=max(result.enter,clipped.enter);result.exit=min(result.exit,clipped.exit);
 if(result.enter.x>result.exit.y){return result;}if(result.enter.y>result.exit.x){igStop(q,3u,9u);return result;}
 let flags=geomWord(igDescriptor(pi)+17u);if((flags&16u)!=0u){result.roles|=vec2u(4u);}
 let ew=igSub(igExact(result.enter.y),igExact(result.enter.x));let xw=igSub(igExact(result.exit.y),igExact(result.exit.x));
 let width=igMul(igExact(max(ew.y,xw.y)),(*q).length).y;let endpointLimit=max(0.001,igMul(igExact(0.00001),igExact((*q).length.x)).x);
 if(!igFinite(width)||width>endpointLimit){igStop(q,3u,4u);return result;}
 (*q).maxWidth=max((*q).maxWidth,width);result.hit=1u;return result;
}
fn queryBegin(p0:vec3f,p1:vec3f,lambdaRange:vec2f,budgets:vec4u,expectedGeometryRevision:u32)->IGCursor{
 var q:IGCursor;q.p0=p0;q.p1=p1;q.range=lambdaRange;q.cursor=vec2f(lambdaRange.x);q.budgets=budgets;q.status=1u;
 if(geomWord(0u)!=1u||geomWord(1u)!=0u||geomWord(76u)!=0u){q.status=5u;q.reason=5u;q.finished=1u;return q;}
 if(geomWord(14u)!=expectedGeometryRevision){q.status=5u;q.reason=6u;q.finished=1u;return q;}
 if(geomWord(15u)!=1u){q.status=geomWord(15u);q.reason=select(2u,3u,geomWord(9u)!=0u);q.finished=1u;return q;}
 if(any(abs(p0)>vec3f(1048576.0))||any(abs(p1)>vec3f(1048576.0))||!igFinite(lambdaRange.x)||!igFinite(lambdaRange.y)||lambdaRange.x<0.0||lambdaRange.y>1.0||lambdaRange.x>lambdaRange.y){q.status=4u;q.reason=8u;q.finished=1u;return q;}
 for(var k=0u;k<3u;k++){if(!igFinite(p0[k])||!igFinite(p1[k])){q.status=4u;q.reason=8u;q.finished=1u;return q;}}
 for(var k=0u;k<3u;k++){let a=bitcast<u32>(p0[k])&0x7fffffffu;let b=bitcast<u32>(p1[k])&0x7fffffffu;
  if((a!=0u&&a<0x800000u)||(b!=0u&&b<0x800000u)){q.status=3u;q.reason=4u;q.finished=1u;return q;}}
 let lr=bitcast<vec2u>(lambdaRange)&vec2u(0x7fffffffu);for(var k=0u;k<2u;k++){if(lr[k]!=0u&&lr[k]<0x800000u){q.status=3u;q.reason=4u;q.finished=1u;return q;}}
 var squares=vec2f(0.0);for(var k=0u;k<3u;k++){let d=igSub(igExact(p1[k]),igExact(p0[k]));squares=igAdd(squares,igSquare(d));}
 q.length=igWrap(sqrt(max(0.0,squares.x)),sqrt(max(0.0,squares.y)));q.length.x=max(q.length.x,0.0);
 if(all(p0==p1)||lambdaRange.x==lambdaRange.y){q.length=vec2f(0.0);q.finished=1u;q.inside=32u;}
 if(!igValid(q.length)){q.status=4u;q.reason=8u;q.finished=1u;}return q;
}
fn igSameRoot(a:u32,b:u32)->bool{if(a==b){return true;}if(a>=igC()||b>=igC()){return false;}let aa=igDescriptor(a);let bb=igDescriptor(b);for(var k=0u;k<10u;k++){if(geomWord(aa+k)!=geomWord(bb+k)){return false;}}return true;}
fn igTouch(a:IGInterval,b:IGInterval)->bool{
 // Equal clip quotients are symbolic identities, never epsilon merges.
 if(a.planes.y!=IG_SENTINEL&&a.planes.y==b.planes.x){return true;}
 return igSameRoot(a.pi.y,b.pi.x)&&all(a.exit==b.enter);
}
fn igMerge(a:IGInterval,b:IGInterval)->IGInterval{
 var r=a;r.enter=min(a.enter,b.enter);r.exit=max(a.exit,b.exit);
 if(b.enter.y<a.enter.x){r.roles.x=b.roles.x;r.pi.x=b.pi.x;r.planes.x=b.planes.x;}
 else if(b.enter.x<=a.enter.y){r.roles.x|=b.roles.x;if(!igSameRoot(a.pi.x,b.pi.x)){r.pi.x=IG_SENTINEL;r.roles.x|=8u;}if(a.planes.x!=b.planes.x){r.planes.x=IG_SENTINEL;}}
 if(b.exit.x>a.exit.y){r.roles.y=b.roles.y;r.pi.y=b.pi.y;r.planes.y=b.planes.y;}
 else if(b.exit.y>=a.exit.x){r.roles.y|=b.roles.y;if(!igSameRoot(a.pi.y,b.pi.y)){r.pi.y=IG_SENTINEL;r.roles.y|=8u;}if(a.planes.y!=b.planes.y){r.planes.y=IG_SENTINEL;}}
 return r;
}
fn igSweep(q:ptr<function,IGCursor>,seed:IGInterval,extension:bool)->IGInterval{
 var best=seed;var stack:array<u32,18>;var top=0u;var at=0u;(*q).sweeps++;
 loop{(*q).nodes++;if((*q).nodes>(*q).budgets.x){igStop(q,3u,1u);return best;}if(at>=2u*igL()-1u){igStop(q,5u,7u);return best;}
  let n=igNode(at);let count=geomWord(n+3u);var visit=count!=0u;
  if(visit){let box=IGBox(vec3f(igF(n),igF(n+1u),igF(n+2u)),vec3f(igF(n+4u),igF(n+5u),igF(n+6u)),1u);let slab=igSlab((*q).p0,(*q).p1,box,(*q).range.x,(*q).range.y);visit=slab.hit!=0u;}
  if(visit&&at<igL()-1u){if(top>=18u){igStop(q,5u,7u);return best;}stack[top]=2u*at+2u;top++;at=2u*at+1u;continue;}
  if(visit){let pi=at-(igL()-1u);if(pi>=igC()){igStop(q,5u,7u);return best;}let span=igLeaf(q,pi);if((*q).finished!=0u){return best;}
   if(span.hit!=0u&&span.exit.y>(*q).cursor.y){
    if(!extension){if(best.hit==0u){best=span;}else if(span.enter.y<best.enter.x){best=span;}
     else if(span.enter.x<=best.enter.y){if(max(span.enter.y,best.enter.y)<=min(span.exit.x,best.exit.x)){best=igMerge(best,span);}else{igStop(q,3u,9u);return best;}}}
    else if(!(span.exit.y<best.enter.x||span.enter.x>best.exit.y)){
     if(max(span.enter.y,best.enter.y)<=min(span.exit.x,best.exit.x)||igTouch(best,span)||igTouch(span,best)){best=igMerge(best,span);}
     else{igStop(q,3u,9u);return best;}}
   }
  }
  if(top==0u){break;}top--;at=stack[top];
 }return best;
}
fn queryNext(q:ptr<function,IGCursor>)->IGInterval{
 var empty:IGInterval;empty.hit=0u;if((*q).finished!=0u){return empty;}var result=igSweep(q,empty,false);if((*q).finished!=0u){return empty;}
 if(result.hit==0u){(*q).finished=1u;if((*q).count==0u){(*q).inside|=12u;}else if((*q).cursor.y<(*q).range.y){(*q).inside|=8u;}return empty;}
 var stable=false;for(var round=0u;round<=igC();round++){let next=igSweep(q,result,true);if((*q).finished!=0u){return empty;}
  if(all(next.enter==result.enter)&&all(next.exit==result.exit)){result=next;stable=true;break;}result=next;}
 if(!stable){igStop(q,3u,1u);return empty;}if((*q).count>=(*q).budgets.z){igStop(q,3u,1u);return empty;}
 if((*q).count==0u&&result.enter.x==(*q).range.x&&result.enter.y==(*q).range.x){(*q).inside|=5u;}
 else if((*q).count==0u&&result.enter.x>(*q).range.x){(*q).inside|=4u;}
 if(result.exit.x==(*q).range.y&&result.exit.y==(*q).range.y){(*q).inside|=10u;}
 if(((result.roles.x|result.roles.y)&8u)!=0u){(*q).inside|=16u;}
 (*q).count++;(*q).cursor=result.exit;var length=igMul(igSub(result.exit,result.enter),(*q).length);length.x=max(0.0,length.x);(*q).lengthSum=igAdd((*q).lengthSum,length);
 let widths=igAdd(igSub(igExact(result.enter.y),igExact(result.enter.x)),igSub(igExact(result.exit.y),igExact(result.exit.x)));(*q).uncertainty=igUp(igAdd(igExact((*q).uncertainty),igMul(widths,(*q).length)).y);
 return result;
}
`;

const BUILD_PREFIX = /* wgsl */`
struct IGControl{shape:vec4u,tokens:vec4u,batch:vec4u,reserved:array<vec4u,5>,};
@group(0) @binding(0) var<storage,read_write> geometry:array<atomic<u32>>;
@group(0) @binding(1) var<uniform> GC:IGControl;
fn geomWord(at:u32)->u32{return atomicLoad(&geometry[at]);}
fn igStore(at:u32,v:u32){atomicStore(&geometry[at],v);}
fn igStoreF(at:u32,v:f32){igStore(at,bitcast<u32>(v));}
`;
export const INK_GEOMETRY_BUILD_3D_WGSL = BUILD_PREFIX + INK_GEOMETRY_QUERY_3D_WGSL + /* wgsl */`
override igLevelStart:u32=0u;override igLevelCount:u32=1u;
@compute @workgroup_size(1) fn geometryBegin(){
 let sourceFault=geomWord(1u);let oldFault=geomWord(76u);let cap=geomWord(11u);
 if(geomWord(0u)!=1u||cap!=GC.shape.x||geomWord(2u)!=GC.tokens.y||geomWord(12u)!=GC.tokens.z||geomWord(13u)!=GC.tokens.w
  ||geomWord(4u)+geomWord(5u)+geomWord(6u)+geomWord(7u)!=cap){atomicOr(&geometry[76u],1u);}
 for(var j=0u;j<12u;j++){if(geomWord(20u+j)!=GC.reserved[1u+j/4u][j%4u]){atomicOr(&geometry[76u],1u);}}
 if(geomWord(14u)!=GC.reserved[4].x||geomWord(3u)>cap||geomWord(16u)!=6u||geomWord(17u)!=geomWord(3u)||geomWord(18u)!=0u||geomWord(19u)!=0u){atomicOr(&geometry[76u],1u);}
 atomicOr(&geometry[76u],sourceFault|oldFault);igStore(1u,geomWord(76u));igStore(8u,0u);igStore(9u,0u);igStore(10u,GC.shape.z);igStore(14u,GC.tokens.x);igStore(15u,0u);
 igStore(0u,1u);igStore(2u,GC.tokens.y);igStore(11u,GC.shape.x);igStore(12u,GC.tokens.z);igStore(13u,GC.tokens.w);
 for(var j=0u;j<4u;j++){igStore(40u+j,0u);}
 igStore(77u,GC.tokens.x);igStore(78u,GC.shape.y);igStore(79u,0u);
}
@compute @workgroup_size(64) fn geometryLeaves(@builtin(global_invocation_id) gid:vec3u){
 let pi=gid.x;if(pi>=GC.shape.y){return;}let n=igNode(GC.shape.y-1u+pi);var box:IGBox;box.valid=0u;var count=0u;
 if(pi<GC.shape.x){let at=igDescriptor(pi);let flags=geomWord(at+17u);let category=flags&3u;let code=geomWord(at+15u);let slot=geomWord(at+18u);
  if(geomWord(at+19u)!=pi){atomicOr(&geometry[76u],4u);}
  if(pi>=geomWord(3u)){atomicAdd(&geometry[43u],1u);if(flags!=0u){atomicOr(&geometry[76u],4u);}}
  else if(category==2u){atomicAdd(&geometry[40u],1u);if((flags&~158u)!=0u||slot>=GC.shape.x||slot!=(code&0x3fffffffu)||((flags&4u)!=0u)!=((code&0x80000000u)!=0u)||((flags&8u)!=0u)!=((code&0x40000000u)!=0u)
    ||(flags&96u)!=0u||(geomWord(27u)==2u&&(code&0x80000000u)==0u)){atomicOr(&geometry[76u],4u);}}
  else if(category==1u){atomicAdd(&geometry[41u],1u);if((flags&~253u)!=0u||(flags&96u)==0u||slot>=GC.shape.x||slot!=(code&0x3fffffffu)
   ||((flags&32u)!=0u&&(geomWord(27u)!=2u||(code&0x80000000u)!=0u))||((flags&64u)!=0u&&!(igF(at+1u)<-9000.0))){atomicOr(&geometry[76u],4u);}}
  else if(category==3u){atomicAdd(&geometry[42u],1u);atomicOr(&geometry[76u],4u);}
  else{atomicOr(&geometry[76u],4u);}
  if((flags&2u)!=0u&&(flags&1u)==0u){for(var j=0u;j<12u;j++){if(!igFinite(igF(at+j))){atomicOr(&geometry[76u],8u);}}
   let p=igProxy(pi);box=igProxyBox(p);let clip=igClip(p);
   if(box.valid==0u){atomicAdd(&geometry[8u],1u);}else if(clip.valid!=1u){atomicAdd(&geometry[9u],1u);box.valid=0u;}
   else{box.lo=max(box.lo,clip.lo);box.hi=min(box.hi,clip.hi);if(all(box.lo<=box.hi)){count=1u;}else{box.valid=0u;atomicAdd(&geometry[79u],1u);}}}
 }
 if(count==0u){box.lo=vec3f(0.0);box.hi=vec3f(0.0);}
 for(var k=0u;k<3u;k++){igStoreF(n+k,box.lo[k]);igStoreF(n+4u+k,box.hi[k]);}igStore(n+3u,count);igStore(n+7u,select(0u,1u,count!=0u));
}
@compute @workgroup_size(64) fn geometryReduce(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=igLevelCount){return;}let at=igLevelStart+i;let n=igNode(at);let a=igNode(2u*at+1u);let b=igNode(2u*at+2u);let ca=geomWord(a+3u);let cb=geomWord(b+3u);
 for(var k=0u;k<3u;k++){var lo=0.0;var hi=0.0;if(ca!=0u&&cb!=0u){lo=min(igF(a+k),igF(b+k));hi=max(igF(a+4u+k),igF(b+4u+k));}
  else if(ca!=0u){lo=igF(a+k);hi=igF(a+4u+k);}else if(cb!=0u){lo=igF(b+k);hi=igF(b+4u+k);}igStoreF(n+k,lo);igStoreF(n+4u+k,hi);}
 igStore(n+3u,ca+cb);igStore(n+7u,select(0u,1u,ca+cb!=0u));
}
@compute @workgroup_size(1) fn geometryFinalize(){var status=1u;if(geomWord(8u)!=0u){status=2u;}if(geomWord(9u)!=0u){status=3u;}
 for(var j=0u;j<4u;j++){if(geomWord(40u+j)!=geomWord(4u+j)){atomicOr(&geometry[76u],4u);}}
 if(status==1u&&geomWord(igNode(0u)+3u)+geomWord(79u)!=geomWord(4u)){atomicOr(&geometry[76u],2u);}
 igStore(1u,geomWord(76u));if(geomWord(76u)!=0u){status=5u;}igStore(15u,status);}
`;
export const INK_GEOMETRY_BATCH_3D_WGSL = BUILD_PREFIX + /* wgsl */`
@group(0) @binding(2) var<storage,read> geometryQueries:array<u32>;
@group(0) @binding(3) var<storage,read_write> geometryResults:array<u32>;
` + INK_GEOMETRY_QUERY_3D_WGSL + /* wgsl */`
@compute @workgroup_size(1) fn geometryQuery(@builtin(global_invocation_id) gid:vec3u){
 let qi=gid.x;if(qi>=GC.batch.x){return;}let queryAt=16u*qi;let resultAt=GC.batch.y*qi;
 if(queryAt+15u>=arrayLength(&geometryQueries)||GC.batch.y<16u||resultAt+GC.batch.y>arrayLength(&geometryResults)){return;}
 let p0=vec3f(bitcast<f32>(geometryQueries[queryAt]),bitcast<f32>(geometryQueries[queryAt+1u]),bitcast<f32>(geometryQueries[queryAt+2u]));
 let p1=vec3f(bitcast<f32>(geometryQueries[queryAt+4u]),bitcast<f32>(geometryQueries[queryAt+5u]),bitcast<f32>(geometryQueries[queryAt+6u]));
 let range=vec2f(bitcast<f32>(geometryQueries[queryAt+3u]),bitcast<f32>(geometryQueries[queryAt+7u]));
 var q=queryBegin(p0,p1,range,vec4u(geometryQueries[queryAt+12u],geometryQueries[queryAt+13u],geometryQueries[queryAt+14u],geometryQueries[queryAt+15u]),GC.tokens.x);
 if(geometryQueries[queryAt+8u]!=1u||q.budgets.x==0u||q.budgets.x>1048576u*GC.batch.w||q.budgets.y==0u||q.budgets.y>131072u*GC.batch.w
  ||q.budgets.z==0u||q.budgets.z>GC.batch.z||q.budgets.z>(GC.batch.y-16u)/8u||q.budgets.w==0u||q.budgets.w>48u){igStop(&q,4u,8u);}
 loop{let component=queryNext(&q);if(component.hit==0u){break;}let at=resultAt+16u+8u*(q.count-1u);geometryResults[at]=bitcast<u32>(component.enter.x);geometryResults[at+1u]=bitcast<u32>(component.enter.y);
  geometryResults[at+2u]=bitcast<u32>(component.exit.x);geometryResults[at+3u]=bitcast<u32>(component.exit.y);geometryResults[at+4u]=component.roles.x;geometryResults[at+5u]=component.roles.y;geometryResults[at+6u]=component.pi.x;geometryResults[at+7u]=component.pi.y;}
 geometryResults[resultAt]=q.status;geometryResults[resultAt+1u]=q.reason;geometryResults[resultAt+2u]=q.count;geometryResults[resultAt+3u]=q.inside;
 geometryResults[resultAt+4u]=q.nodes;geometryResults[resultAt+5u]=q.leaves;geometryResults[resultAt+6u]=q.sweeps;geometryResults[resultAt+7u]=q.roots;
 geometryResults[resultAt+8u]=geomWord(14u);geometryResults[resultAt+9u]=bitcast<u32>(q.lengthSum.x);geometryResults[resultAt+10u]=bitcast<u32>(q.lengthSum.y);geometryResults[resultAt+11u]=bitcast<u32>(q.uncertainty);
 geometryResults[resultAt+12u]=bitcast<u32>(q.maxWidth);geometryResults[resultAt+13u]=geomWord(4u);geometryResults[resultAt+14u]=GC.reserved[0].x;geometryResults[resultAt+15u]=geometryQueries[queryAt+9u];
}
`;
