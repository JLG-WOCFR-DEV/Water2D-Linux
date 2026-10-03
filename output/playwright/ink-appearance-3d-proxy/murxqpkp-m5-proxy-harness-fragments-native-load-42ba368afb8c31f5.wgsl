
@group(0) @binding(0) var frontLoad:texture_2d<f32>;
@group(0) @binding(1) var backLoad:texture_2d<f32>;
@group(0) @binding(2) var<storage,read> loadQueries:array<vec4u>;
@group(0) @binding(3) var<storage,read_write> loadRecords:array<atomic<u32>>;
@group(0) @binding(4) var<uniform> loadControl:vec4u;
@compute @workgroup_size(1) fn readNative(){
  let qi=loadControl.x;let q=loadQueries[qi];let base=qi*80u+loadControl.y;
  let dimensions=textureDimensions(frontLoad);
  if(q.x>=dimensions.x||q.y>=dimensions.y){return;}
  var value=textureLoad(frontLoad,vec2i(q.xy),0);
  if(q.w==1u){value=textureLoad(backLoad,vec2i(q.xy),0);}
  for(var i=0u;i<4u;i++){atomicStore(&loadRecords[base+i],bitcast<u32>(value[i]));}
  atomicStore(&loadRecords[base+4u],pack2x16float(value.xy));
  atomicStore(&loadRecords[base+5u],pack2x16float(value.zw));
}