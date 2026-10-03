
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> contributions:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> blocks:array<vec4f>;
var<workgroup> sums:array<vec4f,64>;
@compute @workgroup_size(64) fn main(@builtin(local_invocation_id) l:vec3u,@builtin(global_invocation_id) g:vec3u,@builtin(workgroup_id) w:vec3u){
 sums[l.x]=vec4f(0.0);if(g.x<P.cap){sums[l.x]=contributions[g.x];}workgroupBarrier();
 for(var d=32u;d>0u;d>>=1u){if(l.x<d){sums[l.x]+=sums[l.x+d];}workgroupBarrier();}if(l.x==0u){blocks[w.x]=sums[0];}}
