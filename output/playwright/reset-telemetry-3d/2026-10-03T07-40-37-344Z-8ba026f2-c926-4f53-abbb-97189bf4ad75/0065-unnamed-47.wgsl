
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<storage,read> work:array<Mat>;
@group(0) @binding(3) var<storage,read_write> current:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> state:array<atomic<u32>>;
fn fail(bit:u32){atomicOr(&state[1],bit);}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap||atomicLoad(&state[1])!=0u){return;}
 let live=counters[5];let total=counters[0];if(total>P.n||total>P.cap||live>total){fail(8u);return;}
 if(i==0u){atomicStore(&state[0],total);}
 if(i<live){current[i]=work[i];}else if(i<total){current[i]=Mat(P.idBase+i-live,0u,P.emitter,0u);contributions[i].y=P.emitter;}else{current[i]=zero();}
}
