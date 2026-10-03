
struct Params {cap:u32,n:u32,idBase:u32,eventIndex:u32,epoch:u32,sequence:u32,revision:u32,kind:u32,
 sphere:vec4f,dose:f32,emitter:f32,nCells:u32,phase:u32,_pad0:vec4u,_pad1:vec4u};
struct Mat {id:u32,material:u32,c:f32,reserved:u32};
@group(0) @binding(0) var<uniform> P:Params;
fn finite(x:f32)->bool{return (bitcast<u32>(x)&0x7f800000u)!=0x7f800000u;}
fn valid(m:Mat)->bool{return m.id!=0u&&m.material==0u&&m.reserved==0u&&finite(m.c)&&m.c>=0.0&&m.c<=1.0;}
fn zero()->Mat{return Mat(0u,0u,0.0,0u);}

@group(0) @binding(1) var<storage,read> alive:array<u32>;
@group(0) @binding(2) var<storage,read> pv:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> mat:array<Mat>;
@group(0) @binding(4) var<storage,read_write> contributions:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> state:array<atomic<u32>>;
fn fail(bit:u32){atomicOr(&state[1],bit);}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g:vec3u){let i=g.x;if(i>=P.cap){return;}
 contributions[i]=vec4f(0.0);if(atomicLoad(&state[1])!=0u||alive[i]==0u){return;}
 let m=mat[i];let p=pv[i].xyz;if(!valid(m)||!finite(p.x)||!finite(p.y)||!finite(p.z)){fail(1u);return;}
 if(any(abs(p)>vec3f(2e12))){return;}let delta=p-P.sphere.xyz;if(any(abs(delta)>vec3f(P.sphere.w))){return;}
 let d=delta/P.sphere.w;let w=max(0.0,1.0-dot(d,d));let dose=P.dose*w*w*w;
 let c=min(1.0,m.c+dose);mat[i].c=c;contributions[i]=vec4f(c-m.c,0.0,0.0,max(0.0,dose-(1.0-m.c)));
}
