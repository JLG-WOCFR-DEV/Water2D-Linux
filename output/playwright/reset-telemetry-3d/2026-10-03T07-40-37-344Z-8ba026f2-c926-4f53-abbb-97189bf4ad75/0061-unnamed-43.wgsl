
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> starts:array<u32>;
@group(0) @binding(3) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> state:array<atomic<u32>>;
fn fail(bit:u32){atomicOr(&state[1],bit);}
var<workgroup> counts:array<u32,256>;
@compute @workgroup_size(256) fn main(@builtin(local_invocation_id) l:vec3u){let t=l.x;var n=0u;
 for(var i=t;i<P.cap;i+=256u){let live=alive[i]!=0u;let mark=atomicLoad(&marks[i]);
 if(live){n++;if(i>=P.n||mark!=1u){fail(2u);}}else if(mark!=0u){fail(2u);}}
 counts[t]=n;workgroupBarrier();for(var d=128u;d>0u;d>>=1u){if(t<d){counts[t]+=counts[t+d];}workgroupBarrier();}
 if(t==0u){if(P.nCells>=arrayLength(&starts)){fail(2u);}else if(starts[P.nCells]!=counts[0]){fail(2u);}
 atomicStore(&state[4],counts[0]);}
}
