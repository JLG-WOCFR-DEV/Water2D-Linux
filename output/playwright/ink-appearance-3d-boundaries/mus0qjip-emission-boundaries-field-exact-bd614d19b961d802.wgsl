
struct Params {shape:vec4u,cells:vec4u,offsets:vec4u,lo:vec4f,hi:vec4f,token:vec4u,pad0:vec4u,pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
@group(0) @binding(1) var<storage,read> pv:array<vec4f>;
@group(0) @binding(2) var<storage,read> alive:array<u32>;
@group(0) @binding(3) var<storage,read> mat:array<Mat>;
@group(0) @binding(4) var<storage,read> materialState:array<u32>;
@group(0) @binding(6) var<storage,read_write> data:array<atomic<u32>>;
@group(0) @binding(7) var AB:texture_storage_3d<rg32float,write>;
const END:u32=0xffffffffu;
const SOLID_EPS:f32=0.0001;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn fail(bits:u32){atomicOr(&data[1],bits);atomicOr(&data[15],bits);}
fn cell(p:vec3f)->vec3u{return vec3u(floor((p-P.lo.xyz)/28.0));}
fn flat(c:vec3u)->u32{return c.x+P.cells.x*(c.y+P.cells.y*c.z);}
fn val(at:u32)->f32{return bitcast<f32>(atomicLoad(&data[at]));}
fn solidPoint(p:vec3f,at:u32)->bool{
 let a=vec3f(val(at+1u),val(at+2u),val(at+3u));let b=vec3f(val(at+4u),val(at+5u),val(at+6u));
 if(atomicLoad(&data[at])==2u){let d=p-a;let r=b.x+SOLID_EPS;return dot(d,d)<=r*r;}
 return all(p>=a-vec3f(SOLID_EPS))&&all(p<=b+vec3f(SOLID_EPS));
}
fn solidSegment(p0:vec3f,q0:vec3f,at:u32)->bool{
 var p=p0;var q=q0;
 if(p.x>q.x||(p.x==q.x&&(p.y>q.y||(p.y==q.y&&p.z>q.z)))){p=q0;q=p0;}
 var a=vec3f(val(at+1u),val(at+2u),val(at+3u));var b=vec3f(val(at+4u),val(at+5u),val(at+6u));
 if(atomicLoad(&data[at])==2u){
   let radius=b.x+SOLID_EPS;
   if(any(max(p,q)<a-vec3f(radius))||any(min(p,q)>a+vec3f(radius))){return false;}
   let d=q-p;let dd=dot(d,d);var t=0.0;if(dd>0.0){t=clamp(dot(a-p,d)/dd,0.0,1.0);}
   let v=p+d*t-a;return dot(v,v)<=radius*radius;
 }
 a-=vec3f(SOLID_EPS);b+=vec3f(SOLID_EPS);
 if(any(max(p,q)<a)||any(min(p,q)>b)){return false;}
 var t0=0.0;var t1=1.0;
 for(var axis=0u;axis<3u;axis++){
   // Only crossed slabs need division; every quotient is in [0,1].
   if(p[axis]<a[axis]){t0=max(t0,(a[axis]-p[axis])/(q[axis]-p[axis]));}
   else if(p[axis]>b[axis]){t0=max(t0,(b[axis]-p[axis])/(q[axis]-p[axis]));}
   if(q[axis]<a[axis]){t1=min(t1,(a[axis]-p[axis])/(q[axis]-p[axis]));}
   else if(q[axis]>b[axis]){t1=min(t1,(b[axis]-p[axis])/(q[axis]-p[axis]));}
 }
 return t0<=t1;
}
fn blocked(p:vec3f,q:vec3f)->bool{
 for(var k=0u;k<P.offsets.w;k++){if(solidSegment(p,q,P.offsets.z+8u*k)){return true;}}
 return false;
}
@compute @workgroup_size(64) fn clear(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;if(i<15u){atomicStore(&data[i],0u);}storageBarrier();workgroupBarrier();if(i==0u){atomicStore(&data[2],P.token.x);atomicStore(&data[3],P.token.z);atomicStore(&data[4],P.token.y);}
 if(i<P.cells.w){atomicStore(&data[P.offsets.x+i],END);}if(i<P.shape.x){atomicStore(&data[P.offsets.y+i],END);}
}
@compute @workgroup_size(64) fn index(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;if(i>=P.shape.x||alive[i]==0u){return;}
 atomicAdd(&data[0],1u);if(alive[i]!=1u){fail(128u);return;}
 let p=pv[i];if(!finite(p.x)||!finite(p.y)||!finite(p.z)||!finite(p.w)){fail(1u);return;}
 if(any(p.xyz-vec3f(28.0)<P.lo.xyz)||any(p.xyz+vec3f(28.0)>P.hi.xyz)){fail(2u);return;}
 let m=mat[i];if(m.id==0u||m.material!=0u||m.reserved!=0u||!finite(m.c)||m.c<0.0||m.c>1.0){fail(4u);return;}
 let c=cell(p.xyz);if(any(c>=P.cells.xyz)){fail(16u);return;}
 let old=atomicExchange(&data[P.offsets.x+flat(c)],i);atomicStore(&data[P.offsets.y+i],old);atomicAdd(&data[6],1u);
}
@compute @workgroup_size(1) fn certify(){
 atomicStore(&data[5],materialState[0]);
 if(materialState[1]!=0u){fail(8u);}
 if(materialState[2]!=P.token.x||materialState[3]!=P.token.y){fail(32u);}
 if(atomicLoad(&data[0])!=materialState[0]||atomicLoad(&data[6])!=atomicLoad(&data[0])){fail(64u);}
 atomicOr(&data[1],atomicLoad(&data[15]));
}
@compute @workgroup_size(64) fn reconstruct(@builtin(global_invocation_id) g:vec3u){
 let i=g.x;let total=P.shape.y*P.shape.z*P.shape.w;if(i>=total){return;}
 let ix=i%P.shape.y;let iy=(i/P.shape.y)%P.shape.z;let iz=i/(P.shape.y*P.shape.z);let xyz=vec3u(ix,iy,iz);
 let x=P.lo.xyz+vec3f(xyz)*8.0;var sum=vec2f(0.0);
 // Online pairwise reduction: 17*vec2f=136 B private scratch/invocation.
 var bins:array<vec2f,17>;var contributions=0u;
 if(atomicLoad(&data[1])==0u&&atomicLoad(&data[15])==0u){
   var inside=false;for(var s=0u;s<P.offsets.w;s++){inside=inside||solidPoint(x,P.offsets.z+s*8u);}
   if(!inside){
     let c=vec3i(cell(x));
     for(var z=max(c.z-1,0);z<=min(c.z+1,i32(P.cells.z)-1);z++){
       for(var y=max(c.y-1,0);y<=min(c.y+1,i32(P.cells.y)-1);y++){
         for(var xx=max(c.x-1,0);xx<=min(c.x+1,i32(P.cells.x)-1);xx++){
           var j=atomicLoad(&data[P.offsets.x+flat(vec3u(u32(xx),u32(y),u32(z)))]);var visits=0u;
           loop{if(j==END){break;}if(j>=P.shape.x||visits>=P.shape.x){fail(16u);break;}
             visits++;atomicAdd(&data[8],1u);let p=pv[j].xyz;let d=x-p;
             if(all(abs(d)<vec3f(28.0))){let r2=dot(d,d);if(r2<784.0&&!blocked(x,p)){
               let q=1.0-r2/784.0;let w=q*q*q*P.lo.w;var value=vec2f(w*mat[j].c,w);
               var bits=contributions;var level=0u;
               loop{if((bits&1u)==0u){bins[level]=value;break;}
                 value=bins[level]+value;bins[level]=vec2f(0.0);bits>>=1u;level++;
                 if(level>=17u){fail(16u);break;}
               }
               contributions++;
             }}
             j=atomicLoad(&data[P.offsets.y+j]);
           }
         }
       }
     }
   }
 }
 for(var level=0u;level<17u;level++){sum+=bins[level];}
 textureStore(AB,vec3i(xyz),vec4f(sum,0.0,0.0));atomicAdd(&data[7],1u);
}
@compute @workgroup_size(1) fn finalize(){
 if(atomicLoad(&data[7])!=P.shape.y*P.shape.z*P.shape.w){fail(16u);}
 atomicOr(&data[1],atomicLoad(&data[15]));
}
