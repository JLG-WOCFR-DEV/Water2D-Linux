/** Deterministic optical fixture. No simulation, no time stepping, no application import. */
import { Renderer } from '../renderer';
import { shadeProgram, FX_SIZE } from '../wgsl';

const W = 320, H = 240;
const samples = [
  { name: 'interior', x: 160, y: 160 },
  { name: 'floor', x: 160, y: 210 },
  { name: 'left', x: 30, y: 160 },
  { name: 'corner', x: 30, y: 210 },
  { name: 'floorEdge', x: 160, y: 215 },
  { name: 'leftEdge', x: 25, y: 160 },
  { name: 'freeSurface', x: 160, y: 85 },
] as const;

function imageFromBytes(raw: Uint8Array, bgra: boolean, points: typeof samples | { name: string; x: number; y: number }[]) {
  const pixels = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = raw[i + (bgra ? 2 : 0)];
    pixels[i + 1] = raw[i + 1];
    pixels[i + 2] = raw[i + (bgra ? 0 : 2)];
    pixels[i + 3] = 255;
  }
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  c.getContext('2d')!.putImageData(new ImageData(pixels, W, H), 0, 0);
  return { dataUrl: c.toDataURL(), samples: points.map(s => ({ ...s, rgba: Array.from(pixels.slice((s.y * W + s.x) * 4, (s.y * W + s.x) * 4 + 4)) })) };
}

export async function runBasinContact2dProbe(options: { tank?: boolean; drain?: boolean; dryDrop?: boolean; aboveRim?: boolean; zoom?: number } = {}) {
  const canvas = document.createElement('canvas');
  const r = await Renderer.create(canvas, { headless: true });
  const device = r.device;
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const info = (self as unknown as { __gpuAdapter?: GPUAdapter }).__gpuAdapter?.info;
  const resources: (GPUBuffer | GPUTexture)[] = [];
  try {
    await r.resize(W, H, 1);
    const geo = new Float32Array([options.tank === false ? 0 : 1, 24, 296, options.aboveRim ? 190 : 24, 216, 160, 18, options.drain ? 1 : 0]);
    const zoom = options.zoom ?? 1;
    r.viewZoom = zoom; r.viewCx = 160; r.viewCy = 120;
    const points = samples.map(s => ({ ...s, x: Math.floor((s.x - 160) * zoom + 160), y: Math.floor((s.y - 120) * zoom + 120) }));
    const fx = new Float32Array(FX_SIZE / 4);
    fx.set([1, 0, 16, 140, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 240, 46, 1]);
    fx[29] = 1; fx[30] = 1;
    r.frame(null, 0, 0, 1.05, null, 0, null, 0, fx, geo);
    const fieldCode = `
      @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
        let x = select(-1.0, 3.0, i == 1u);
        let y = select(-1.0, 3.0, i == 2u);
        return vec4f(x, y, 0.0, 1.0);
      }
      @fragment fn fs(@builtin(position) q: vec4f) -> @location(0) vec4f {
        let p = (vec2f(q.x, 240.0 - q.y) - vec2f(160.0, 120.0)) / ${zoom.toFixed(8)} + vec2f(160.0, 120.0);
        let x = smoothstep(8.0, 40.0, p.x) * (1.0 - smoothstep(280.0, 312.0, p.x));
        let y = smoothstep(64.0, 96.0, p.y) * (1.0 - smoothstep(200.0, 232.0, p.y));
        let drop = 2.0 * exp(-dot(p - vec2f(28.0, 160.0), p - vec2f(28.0, 160.0)) / 64.0);
        return vec4f(${options.dryDrop ? 'drop' : '2.0 * x * y'}, 0.0, 0.0, 0.0);
      }`;
    const fieldModule = device.createShaderModule({ code: fieldCode });
    const fieldPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: fieldModule, entryPoint: 'vs' }, fragment: { module: fieldModule, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] }, primitive: { topology: 'triangle-list' } });
    // Instrument only the final output: normal + curvature are the values actually
    // consumed by the original shadeProgram's refraction and Fresnel branches.
    const outputProbe = shadeProgram.replace('o.col = vec4f(fin, 1.0);', 'o.col = vec4f(n, lap);');
    if (outputProbe === shadeProgram) throw new Error('Probe output seam moved');
    const probeCode = outputProbe.replace('if (surface <= 0.002 && Dt < P.iso - 0.25)', 'if (false && surface <= 0.002 && Dt < P.iso - 0.25)');
    const probeModule = device.createShaderModule({ code: probeCode });
    const compilation = await probeModule.getCompilationInfo();
    errors.push(...compilation.messages.filter(m => m.type === 'error').map(m => m.message));
    const probePipe = device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [r.pipeShade.getBindGroupLayout(0)] }), vertex: { module: probeModule, entryPoint: 'vs' }, fragment: { module: probeModule, entryPoint: 'fs', targets: [{ format: 'rgba32float' }] }, primitive: { topology: 'triangle-strip' } });
    const out = device.createTexture({ size: [W, H], format: 'rgba32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    resources.push(out);
    const enc = device.createCommandEncoder();
    const draw = (view: GPUTextureView, pipe: GPURenderPipeline, count: number, bg?: GPUBindGroup) => {
      const pass = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
      pass.setPipeline(pipe); if (bg) pass.setBindGroup(0, bg); pass.draw(count); pass.end();
    };
    draw(r.fieldAView, fieldPipe, 3);
    draw(r.offTex!.createView(), r.pipeShade, 4, r.bgShade);
    draw(out.createView(), probePipe, 4, r.bgShade);
    const normalRead = device.createBuffer({ size: W * H * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const imageRead = device.createBuffer({ size: W * H * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    resources.push(normalRead, imageRead);
    enc.copyTextureToBuffer({ texture: out }, { buffer: normalRead, bytesPerRow: W * 16 }, [W, H]);
    enc.copyTextureToBuffer({ texture: r.offTex! }, { buffer: imageRead, bytesPerRow: W * 4 }, [W, H]);
    device.queue.submit([enc.finish()]);
    await normalRead.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(normalRead.getMappedRange().slice(0));
    normalRead.unmap();
    await imageRead.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(imageRead.getMappedRange().slice(0));
    imageRead.unmap();
    const normals = points.map(s => {
      const at = (s.y * W + s.x) * 4;
      return { ...s, n: Array.from(values.slice(at, at + 3)), lap: values[at + 3] };
    });
    const failures: string[] = [];
    if (!normals.every(s => [...s.n, s.lap].every(Number.isFinite))) failures.push('non-finite-optics');
    const flat = options.dryDrop ? [] : options.tank === false ? ['interior'] : options.aboveRim ? ['interior', 'floor', 'floorEdge', 'corner'] : options.drain ? ['interior', 'left', 'leftEdge', 'corner'] : samples.filter(s => s.name !== 'freeSurface').map(s => s.name);
    for (const s of normals) if (flat.includes(s.name) && (s.n[2] < 0.995 || Math.abs(s.lap) > 0.005)) failures.push(s.name);
    const free = normals.find(s => s.name === 'freeSurface')!;
    if (!options.dryDrop && free.n[2] > 0.98) failures.push('lost-free-surface');
    const open = options.dryDrop ? ['left'] : options.tank === false ? ['floor', 'left', 'corner'] : options.aboveRim ? ['left'] : options.drain ? ['floor'] : [];
    for (const s of normals) if (open.includes(s.name) && s.n[2] > 0.98) failures.push('lost-open-boundary-' + s.name);
    if (errors.length) failures.push('gpu-error');
    return { ok: failures.length === 0, failures, errors, options, adapter: { vendor: info?.vendor, architecture: info?.architecture, device: info?.device }, normals, image: imageFromBytes(bytes, r.format.startsWith('bgra'), points) };
  } finally {
    for (const resource of resources) resource.destroy();
    device.destroy();
  }
}
