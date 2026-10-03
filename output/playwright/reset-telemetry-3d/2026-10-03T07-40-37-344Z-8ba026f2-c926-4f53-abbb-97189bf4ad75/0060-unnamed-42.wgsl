
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> sidx:array<u32>;
@group(0) @binding(2) var<storage,read> starts:array<u32>;
@group(0) @binding(3) var<storage,read> alive:array<u32>;
@group(0) @binding(4) var<storage,read> current:array<Mat>;
@group(0) @binding(5) var<storage,read_write> work:array<Mat>;
@group(0) @binding(6) var<storage,read_write> marks:array<atomic<u32>>;
@group(0) @binding(7) var<storage,read_write> state:array<atomic<u32>>;
fn fail(bit:u32){atomicOr(&state[1],bit);}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 work[i]=zero();if(atomicLoad(&state[1])!=0u){return;}
 if(P.nCells>=arrayLength(&starts)){fail(2u);return;}let n=starts[P.nCells];
 if(n>P.n||n>P.cap){fail(2u);return;}if(i>=n){return;}let src=sidx[i];
 if(src>=P.n||src>=P.cap){fail(2u);return;}if(alive[src]==0u||!valid(current[src])){fail(2u);return;}
 if(atomicAdd(&marks[src],1u)!=0u){fail(2u);return;}work[i]=current[src];
}
