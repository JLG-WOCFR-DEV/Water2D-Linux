
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

struct Event {epoch:u32,sequence:u32,revision:u32,kind:u32,quantity:vec4f};
@group(0) @binding(1) var<storage,read> blocks:array<vec4f>;
@group(0) @binding(2) var<storage,read_write> journal:array<Event>;
@group(0) @binding(3) var<storage,read_write> state:array<atomic<u32>>;
var<workgroup> sums:array<vec4f,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) l:vec3u){let t=l.x;var s=vec4f(0.0);
 for(var i=t;i<(P.cap+63u)/64u;i+=256u){s+=blocks[i];}sums[t]=s;workgroupBarrier();
 for(var d=128u;d>0u;d>>=1u){if(t<d){sums[t]+=sums[t+d];}workgroupBarrier();}
 if(t==0u&&atomicLoad(&state[1])==0u){journal[P.eventIndex]=Event(P.epoch,P.sequence,P.revision,P.kind,sums[0]);atomicStore(&state[3],P.revision);}}
