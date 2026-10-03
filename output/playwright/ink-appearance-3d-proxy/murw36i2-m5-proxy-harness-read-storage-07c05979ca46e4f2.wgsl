@group(0) @binding(0) var<storage,read> src:array<u32>;
@group(0) @binding(1) var<storage,read_write> dst:array<u32>;
@group(0) @binding(2) var<uniform> readControl:vec4u;
@compute @workgroup_size(64) fn readWords(@builtin(global_invocation_id) i:vec3u){if(i.x>=readControl.x){return;}dst[readControl.z+i.x]=src[readControl.y+i.x];}