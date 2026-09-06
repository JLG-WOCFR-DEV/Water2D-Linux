// Runs the production kernel/encoder against independently sorted fixtures.
export async function gridOrderReference() {
  const sim = window.__simRef(), device = sim.device, results = [];
  let seed = 17;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
  const fixtures = [
    { name: 'empty-single-descending-duplicates', cells: [[], [42], [9, 8, 7, 6, 5], [4, 1, 4, 0, 1]] },
    { name: 'dense-1025', cells: [Array.from({ length: 1025 }, (_, i) => 1024 - i)] },
    { name: 'random-disjoint', cells: Array.from({ length: 75 }, () => Array.from({ length: random() % 50 }, random)) },
    { name: 'grid-larger-than-particles-2d-dispatch', cells: Array.from({ length: 193 }, (_, i) => i === 192 ? [7, 3, 1] : []) },
  ];
  for (const { name, cells } of fixtures) {
    const starts = [0]; for (const cell of cells) starts.push(starts.at(-1) + cell.length);
    const values = cells.flat(), expected = cells.flatMap(cell => [...cell].sort((a, b) => a - b));
    const buffers = [];
    try {
      const storage = data => {
        const buffer = device.createBuffer({ size: Math.max(4, data.length * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
        buffers.push(buffer); device.queue.writeBuffer(buffer, 0, new Uint32Array(data)); return buffer;
      };
      const first = storage(starts), ids = storage(values);
      const readback = device.createBuffer({ size: values.length * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); buffers.push(readback);
      const group = device.createBindGroup({ layout: sim.kGridOrder.layout, entries: [
        { binding: 0, resource: { buffer: first } }, { binding: 1, resource: { buffer: ids } },
      ] });
      const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass();
      // Force a single column to exercise y dispatch and the cell-count guard.
      sim._encodeGridOrder.call({ _nc: cells.length, CAP: values.length,
        device: { limits: { maxComputeWorkgroupsPerDimension: 1 } },
        kGridOrder: sim.kGridOrder, _bg: () => group }, encoder, pass);
      pass.end(); encoder.copyBufferToBuffer(ids, 0, readback, 0, values.length * 4);
      device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
      const actual = Array.from(new Uint32Array(readback.getMappedRange())); readback.unmap();
      results.push({ name, cells: cells.length, particles: values.length, passed: actual.length === expected.length && actual.every((v, i) => v === expected[i]) });
    } finally { for (const buffer of buffers) buffer.destroy(); }
  }
  return results;
}
