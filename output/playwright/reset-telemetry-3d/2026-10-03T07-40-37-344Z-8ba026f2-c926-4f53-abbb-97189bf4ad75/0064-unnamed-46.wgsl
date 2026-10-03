
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> counters:array<u32>;
@group(0) @binding(2) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(3) var<storage,read_write> state:array<atomic<u32>>;
fn fail(bit:u32){atomicOr(&state[1],bit);}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 let n=counters[5];let finalTotal=counters[0];if(n>P.cap||finalTotal<n||finalTotal>P.cap||finalTotal>P.n||finalTotal-n>P.phase||n>atomicLoad(&state[4])){fail(4u);return;}
 let expected=select(0u,1u,i<n);if(atomicLoad(&marks[i])!=expected){fail(4u);}
}
