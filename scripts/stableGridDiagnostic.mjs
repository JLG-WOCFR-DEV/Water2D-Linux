// Opt-in experiment. Installed before the FIRST solver tick. Never shipped in
// the application bundle. Bound each cell to 128 entries and fail on overflow.
export function installStableGridDiagnostic() {
  let reference;
  Object.defineProperty(window, '__simRef', { configurable: true, get: () => reference, set(value) {
    reference = value;
    if (!value) return;
    const sim = value(), device = sim.device;
    const status = device.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = device.createBuffer({ size: 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const module = device.createShaderModule({ code: `
      @group(0) @binding(0) var<storage, read> starts: array<u32>;
      @group(0) @binding(1) var<storage, read_write> ids: array<u32>;
      @group(0) @binding(2) var<storage, read_write> status: array<atomic<u32>>;
      @compute @workgroup_size(64)
      fn main(@builtin(global_invocation_id) gid: vec3u) {
        if (gid.x + 1u >= arrayLength(&starts)) { return; }
        let first = starts[gid.x]; let end = starts[gid.x + 1u];
        atomicMax(&status[0], end - first);
        if (end - first > 128u || end > arrayLength(&ids)) { atomicStore(&status[1], 1u); return; }
        for (var i = first + 1u; i < end; i++) {
          let value = ids[i]; var j = i;
          loop {
            if (j <= first) { break; }
            if (ids[j - 1u] <= value) { break; }
            ids[j] = ids[j - 1u]; j--;
          }
          ids[j] = value;
        }
      }` });
    const pipeline = device.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const original = sim._pass.bind(sim);
    let startBuffer, indexBuffer, group;
    sim._pass = (encoder, name, ...args) => {
      original(encoder, name, ...args);
      if (!name.startsWith('gridScatter')) return;
      if (sim.N > 4000) throw new Error('stable-grid diagnostic restricted to 4000 particles');
      if (startBuffer !== sim._gstart || indexBuffer !== sim.sidxBuf) {
        startBuffer = sim._gstart; indexBuffer = sim.sidxBuf;
        group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
          { binding: 0, resource: { buffer: startBuffer } }, { binding: 1, resource: { buffer: indexBuffer } }, { binding: 2, resource: { buffer: status } },
        ] });
      }
      const pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(sim._nc / 64)); pass.end();
    };
    window.__readGridOrdering = async () => {
      const encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(status, 0, readback, 0, 8);
      device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const data = Array.from(new Uint32Array(readback.getMappedRange())); readback.unmap();
      return { maxCellPopulation: data[0], overflow: data[1] !== 0 };
    };
  } });
}
