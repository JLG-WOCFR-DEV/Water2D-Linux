// Serialized by Playwright before application startup. No application imports or production hooks.
// CPU elapsed spans only: never interpret these as GPU-active time or mapAsync latency as CPU work.
export function installLiquidTrace() {
  if (new URLSearchParams(location.search).get('trace') !== '1' || !globalThis.GPUDevice) return;
  const state = {
    timeOrigin: performance.timeOrigin,
    frames: [],
    reads: [],
    readCpu: [],
    gpuErrors: [],
    adapter: null,
    watching: false,
  };
  window.__liquidTrace = state;
  let serial = 0;
  const buffers = new WeakMap(),
    encoders = new WeakMap(),
    mapped = new WeakMap();
  const wrap = (prototype, name, replacement) => {
    const original = prototype[name];
    prototype[name] = function (...args) {
      return replacement.call(this, original, args);
    };
  };
  wrap(GPUAdapter.prototype, 'requestDevice', async function (original, args) {
    const device = await original.apply(this, args);
    const info = this.info;
    state.adapter = {
      vendor: info.vendor,
      architecture: info.architecture,
      device: info.device,
      description: info.description,
    };
    device.addEventListener('uncapturederror', (event) => state.gpuErrors.push(event.error.message));
    return device;
  });
  wrap(GPUDevice.prototype, 'createCommandEncoder', function (original, args) {
    if (args[0]?.label !== 'liquid frame') return original.apply(this, args);
    const frame = {
      id: ++serial,
      start: performance.now(),
      passes: [],
      encodingMs: 0,
      finishMs: 0,
      submitMs: 0,
    };
    const encoder = original.call(this, { ...args[0], label: `P12 frame ${frame.id}` });
    encoder.pushDebugGroup(`P12 frame ${frame.id}`);
    encoders.set(encoder, frame);
    return encoder;
  });
  for (const method of ['beginComputePass', 'beginRenderPass']) {
    wrap(GPUCommandEncoder.prototype, method, function (original, args) {
      const frame = encoders.get(this),
        start = performance.now();
      const pass = original.apply(this, args);
      if (!frame) return pass;
      const label = args[0]?.label ?? method;
      pass.pushDebugGroup(`P12 ${label}`);
      const end = pass.end.bind(pass);
      pass.end = () => {
        pass.popDebugGroup();
        end();
        frame.passes.push({ label, start, end: performance.now() });
      };
      return pass;
    });
  }
  wrap(GPUCommandEncoder.prototype, 'finish', function (original, args) {
    const frame = encoders.get(this);
    if (!frame) return original.apply(this, args);
    this.popDebugGroup();
    const start = performance.now(),
      buffer = original.apply(this, args);
    frame.finishMs = performance.now() - start;
    frame.encodingMs = start - frame.start;
    buffers.set(buffer, frame);
    return buffer;
  });
  wrap(GPUQueue.prototype, 'submit', function (original, args) {
    const start = performance.now(),
      result = original.apply(this, args),
      end = performance.now();
    for (const buffer of args[0]) {
      const frame = buffers.get(buffer);
      if (!frame) continue;
      frame.submitMs = end - start;
      frame.end = end;
      if (state.watching && state.frames.length < 10000) state.frames.push(frame);
    }
    return result;
  });
  wrap(GPUBuffer.prototype, 'mapAsync', function (original, args) {
    const start = performance.now(),
      promise = original.apply(this, args),
      issueMs = performance.now() - start;
    if (!state.watching) return promise;
    const label = this.label;
    // Observe the original promise; return it unchanged and preserve its rejection semantics.
    void promise.then(
      () => {
        if (state.reads.length < 10000)
          state.reads.push({ label, start, issueMs, latencyMs: performance.now() - start });
      },
      () => {},
    );
    return promise;
  });
  wrap(GPUBuffer.prototype, 'getMappedRange', function (original, args) {
    const start = performance.now(),
      result = original.apply(this, args);
    if (state.watching && !mapped.has(this)) mapped.set(this, start);
    return result;
  });
  wrap(GPUBuffer.prototype, 'unmap', function (original, args) {
    const result = original.apply(this, args),
      start = mapped.get(this);
    if (start !== undefined) {
      if (state.readCpu.length < 10000)
        state.readCpu.push({ label: this.label, start, elapsedMs: performance.now() - start });
      mapped.delete(this);
    }
    return result;
  });
}
