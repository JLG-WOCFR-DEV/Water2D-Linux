@group(0) @binding(0) var<storage,read> src:array<u32>;
@group(0) @binding(1) var<storage,read_write> dst:array<u32>;
@group(0) @binding(2) var<uniform> meta:vec4u;
@compute @workgroup_size(64) fn readWords(@builtin(global_invocation_id) i:vec3u){if(i.x>=meta.x){return;}dst[meta.z+i.x]=src[meta.y+i.x];}