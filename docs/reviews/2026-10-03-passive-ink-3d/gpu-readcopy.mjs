// Read-only diagnostic bridge for product STORAGE buffers lacking COPY_SRC.
// Copies raw u32 words in the same encoder/boundary into a diagnostic buffer;
// no field, permutation, expected value or product usage flags are changed.
const pipelines=new WeakMap();
function pipeline(device){let p=pipelines.get(device);if(p)return p;
  const layout=device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},{binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]});
  const module=device.createShaderModule({label:'m4-oracle-raw-u32-read-copy',code:`
@group(0) @binding(0) var<storage,read> source:array<u32>;
@group(0) @binding(1) var<storage,read_write> destination:array<u32>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3u){
 if(id.x<arrayLength(&destination)&&id.x<arrayLength(&source)){destination[id.x]=source[id.x];}}
`});
  p={layout,pipeline:device.createComputePipeline({label:'m4-oracle-raw-u32-read-copy',layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module,entryPoint:'main'}})};pipelines.set(device,p);return p;
}
export function copyObservedU32(device,encoder,source,destination,destinationOffset,size,ownedBridges){
  if(!Number.isSafeInteger(size)||size<=0||size%4||size>source.size||destinationOffset%4||destinationOffset+size>destination.size)throw Error('Invalid diagnostic raw copy range');
  if(source.usage&GPUBufferUsage.COPY_SRC){encoder.copyBufferToBuffer(source,0,destination,destinationOffset,size);return 0;}
  if(!(source.usage&GPUBufferUsage.STORAGE))throw Error('Observed source has neither COPY_SRC nor STORAGE usage');
  const bridge=device.createBuffer({label:'m4-oracle-storage-read-bridge',size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});ownedBridges.push(bridge);
  const p=pipeline(device),group=device.createBindGroup({layout:p.layout,entries:[{binding:0,resource:{buffer:source,size}},{binding:1,resource:{buffer:bridge,size}}]}),pass=encoder.beginComputePass();
  pass.setPipeline(p.pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(size/256));pass.end();
  encoder.copyBufferToBuffer(bridge,0,destination,destinationOffset,size);return size;
}
