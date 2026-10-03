
struct Control { image:vec4u, reserved0:vec4u, reserved1:vec4u, reserved2:vec4u, };
@group(0) @binding(0) var<uniform> ctl:Control;
@group(0) @binding(1) var<storage,read> actual:array<u32>;
@group(0) @binding(2) var<storage,read> legacy:array<u32>;
@group(0) @binding(3) var tags:texture_2d<u32>;
@group(0) @binding(4) var<storage,read_write> header:array<atomic<u32>>;
@group(0) @binding(5) var<storage,read> materialState:array<u32>;
@compute @workgroup_size(64) fn compareFront(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=ctl.image.x*ctl.image.y){return;}
 let x=i%ctl.image.x;let y=i/ctl.image.x;let at=y*ctl.image.z+2u*x;
 atomicAdd(&header[8],1u);
 if(actual[at]!=legacy[at]||actual[at+1u]!=legacy[at+1u]){atomicAdd(&header[10],1u);}
 let alpha=actual[at+1u]>>16u;
 if(alpha!=0u){
  atomicAdd(&header[9],1u);let t=textureLoad(tags,vec2i(i32(x),i32(y)),0);
  let slot=t.w&65535u;let pi=t.w>>16u;
  if(alpha!=0x3c00u||any((t.xyz&vec3u(0x7f800000u))==vec3u(0x7f800000u))||slot>=ctl.image.w||pi>=ctl.image.w){atomicOr(&header[1],1u);atomicAdd(&header[11],1u);}
 }
 if(i==0u&& (materialState[1]!=0u||materialState[2]!=atomicLoad(&header[4])||materialState[3]!=atomicLoad(&header[5]))){atomicOr(&header[1],2u);}
}
