import { PARAMS_SIZE, FX_SIZE, particlesProgram, blurProgram, brightProgram, shadeProgram } from './wgsl';

const MAX_PARTICLES = 4000;
const MAX_OBST = 16;
const FIELD_FORMAT = 'rgba16float';

export class Renderer {
  canvas: HTMLCanvasElement;
  device: GPUDevice;
  ctx: GPUCanvasContext;
  format: GPUTextureFormat;
  lastErr: string | null = null;
  debug = false;
  ptR = 27.0;
  blurRange = 2.0;
  viewZoom = 1.0; viewCx = 0.0; viewCy = 0.0;
  blurIterations = 2;
  stretch = true;
  onLost: ((reason: string) => void) | null = null;
  headless = false;
  skipShadeDbg = false;

  particleBuf!: GPUBuffer; paramsBuf!: GPUBuffer; obstacleBuf!: GPUBuffer;
  fxBuf!: GPUBuffer; bodyBuf!: GPUBuffer; sampler!: GPUSampler;
  dirBufs!: Record<string, GPUBuffer>;

  pipeParticles!: GPURenderPipeline; pipeBlur!: GPURenderPipeline;
  pipeBright!: GPURenderPipeline; pipeShade!: GPURenderPipeline;
  bgParticles!: GPUBindGroup; bgShade!: GPUBindGroup;
  bgFieldBlurAB_H!: GPUBindGroup; bgFieldBlurBA_V!: GPUBindGroup;
  bgBright!: GPUBindGroup; bgBloomBlurAB_H!: GPUBindGroup; bgBloomBlurBA_V!: GPUBindGroup;
  extParticles: GPUBuffer | null = null;
  extBodies: GPUBuffer | null = null;
  indirectBuf: GPUBuffer | null = null;
  cssW = 0; cssH = 0; bw = 0; bh = 0; qw = 0; qh = 0;
  _u?: Float32Array<ArrayBuffer>;
  fieldA!: GPUTexture; fieldB!: GPUTexture; bloomA!: GPUTexture; bloomB!: GPUTexture;
  offTex: GPUTexture | null = null;

  static async create(canvas: HTMLCanvasElement, opts: { headless?: boolean } = {}){
    if (!navigator.gpu) throw new Error('WebGPU non disponible');
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) throw new Error('pas d\'adaptateur GPU');
    const device = await adapter.requestDevice();
    (self as unknown as { __gpuAdapter?: GPUAdapter }).__gpuAdapter = adapter;
    const r = new Renderer(canvas, device);
    r.headless = !!opts.headless;
    await r.initPipelines();
    return r;
  }
  constructor(canvas: HTMLCanvasElement, device: GPUDevice){
    this.canvas = canvas;
    this.device = device;
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
    this.lastErr = null;
    this.debug = false;
    this.ptR = 27.0;
    this.blurRange = 2.0;
    this.viewZoom = 1.0;
    this.viewCx = 0.0;
    this.viewCy = 0.0;
    this.blurIterations = 2;
    this.stretch = true;
    this.onLost = null;
    device.lost?.then(info => { if (this.onLost) this.onLost(info.reason || 'unknown'); });

    this.particleBuf = device.createBuffer({
      size: MAX_PARTICLES * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.paramsBuf = device.createBuffer({
      size: PARAMS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.obstacleBuf = device.createBuffer({
      size: MAX_OBST * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.fxBuf = device.createBuffer({
      size: FX_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.bodyBuf = device.createBuffer({
      size: 4 * 8 * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    this.dirBufs = {};
    device.addEventListener('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });
    for (const name of ['fh','fv','bh','bv']){
      this.dirBufs[name] = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
      });
    }
    this.sampler = device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });
  }
  mkModule(code: string): GPUShaderModule {
    return this.device.createShaderModule({ code });
  }
  async initPipelines(): Promise<void> {
    const d = this.device;
    const mods = {
      particles: this.mkModule(particlesProgram),
      blur: this.mkModule(blurProgram(4)),
      bright: this.mkModule(brightProgram),
      shade: this.mkModule(shadeProgram)
    };
    const errs = [];
    for (const [name, mod] of Object.entries(mods)){
      const info = await mod.getCompilationInfo();
      for (const msg of info.messages){
        if (msg.type === 'error') errs.push(name+': '+msg.lineNum+':'+msg.linePos+' '+msg.message);
      }
    }
    if (errs.length) throw new Error(errs.join('\n'));

    const L_particles = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }
      ]
    });
    const L_blur = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    const L_tex = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    const L_shade = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } }
      ]
    });

    const mkPipe = (mod: GPUShaderModule, layout: GPUBindGroupLayout, targets: Iterable<GPUColorTargetState>, topology: GPUPrimitiveTopology) => d.createRenderPipeline({
      layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: { module: mod, entryPoint: 'fs', targets },
      primitive: { topology }
    });
    const blendAdd: GPUBlendState = {
      color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
    };
    this.pipeParticles = mkPipe(mods.particles, L_particles,
      [{ format: FIELD_FORMAT, blend: blendAdd }], 'triangle-list');
    this.pipeBlur = mkPipe(mods.blur, L_blur,
      [{ format: FIELD_FORMAT }], 'triangle-strip');
    this.pipeBright = mkPipe(mods.bright, L_tex,
      [{ format: FIELD_FORMAT }], 'triangle-strip');
    this.pipeShade = mkPipe(mods.shade, L_shade,
      [{ format: this.format }], 'triangle-strip');

    this.bgParticles = d.createBindGroup({
      layout: L_particles,
      entries: [
        { binding: 0, resource: { buffer: this.particleBuf } },
        { binding: 1, resource: { buffer: this.paramsBuf } }
      ]
    });
  }
  mkTex(w: number, h: number): GPUTexture {
    return this.device.createTexture({
      size: [w, h],
      format: FIELD_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC
    });
  }
  resize(cssW: number, cssH: number, dpr: number): void {
    const bw = Math.max(8, Math.round(cssW * dpr));
    const bh = Math.max(8, Math.round(cssH * dpr));
    this.cssW = cssW; this.cssH = cssH; this.bw = bw; this.bh = bh;
    this.canvas.width = bw; this.canvas.height = bh;
    for (const t of [this.fieldA, this.fieldB, this.bloomA, this.bloomB, this.offTex]) t?.destroy();
    if (this.headless){
      this.offTex = this.device.createTexture({
        size: [bw, bh], format: this.format,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
      });
    }
    this.fieldA = this.mkTex(bw, bh);
    this.fieldB = this.mkTex(bw, bh);
    const qw = Math.max(4, bw >> 2), qh = Math.max(4, bh >> 2);
    this.qw = qw; this.qh = qh;
    this.bloomA = this.mkTex(qw, qh);
    this.bloomB = this.mkTex(qw, qh);
    const d = this.device;
    const wbuf = (name: string, x: number, y: number) => d.queue.writeBuffer(this.dirBufs[name], 0, new Float32Array([x, y, 0, 0]));
    wbuf('fh', 1/bw, 0); wbuf('fv', 0, 1/bh);
    wbuf('bh', 1/qw, 0); wbuf('bv', 0, 1/qh);
    const view = (t: GPUTexture) => t.createView();
    this.bgFieldBlurAB_H = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.fieldA) },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.fh } }
      ]});
    this.bgFieldBlurBA_V = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.fieldB) },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.fv } }
      ]});
    this.bgBright = d.createBindGroup({ layout: this.pipeBright.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.fieldA) },
        { binding: 2, resource: { buffer: this.paramsBuf } }
      ]});
    this.bgBloomBlurAB_H = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.bloomA) },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.bh } }
      ]});
    this.bgBloomBlurBA_V = d.createBindGroup({ layout: this.pipeBlur.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.bloomB) },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: { buffer: this.dirBufs.bv } }
      ]});
    this._rebuildShadeBg();
  }
  attachSimBuffers({ particles, bodies, indirect }: { particles?: GPUBuffer; bodies?: GPUBuffer; indirect?: GPUBuffer }): void {
    this.extParticles = particles || null;
    this.extBodies = bodies || null;
    this.indirectBuf = indirect || null;
    const d = this.device;
    if (this.extParticles){
      this.bgParticles = d.createBindGroup({
        layout: this.pipeParticles.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.extParticles } },
          { binding: 1, resource: { buffer: this.paramsBuf } }
        ]
      });
    }
    if (this.extBodies && this.bgShade){
      this._rebuildShadeBg();
    }
  }

  _rebuildShadeBg(): void {
    const view = (t: GPUTexture) => t.createView();
    this.bgShade = this.device.createBindGroup({ layout: this.pipeShade.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: view(this.fieldA) },
        { binding: 2, resource: { buffer: this.paramsBuf } },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: view(this.bloomA) },
        { binding: 5, resource: { buffer: this.obstacleBuf } },
        { binding: 6, resource: { buffer: this.fxBuf } },
        { binding: 7, resource: { buffer: this.extBodies || this.bodyBuf } }
      ]});
  }

  frame(data: Float32Array<ArrayBuffer> | null, count: number, time: number, iso: number, _mouse: unknown, maxPass = 99, obst: Float32Array<ArrayBuffer> | null = null, obstN = 0, fx: Float32Array<ArrayBuffer> | null = null, geo: Float32Array<ArrayBuffer> | null = null, bodies: Float32Array<ArrayBuffer> | null = null, bodyN = 0): void {
    const d = this.device;
    if (!this.extParticles && data) d.queue.writeBuffer(this.particleBuf, 0, data, 0, count * 4);
    if (obst) d.queue.writeBuffer(this.obstacleBuf, 0, obst);
    if (fx) d.queue.writeBuffer(this.fxBuf, 0, fx);
    if (bodies && !this.extBodies) d.queue.writeBuffer(this.bodyBuf, 0, bodies);
    const g = geo || new Float32Array(8);
    // uniforms réécrits en place — aucune allocation par frame
    const u = this._u || (this._u = new Float32Array(PARAMS_SIZE / 4));
    u[0] = this.cssW; u[1] = this.cssH;
    u[2] = 1 / this.bw; u[3] = 1 / this.bh;
    u[4] = iso; u[5] = time; u[6] = this.ptR; u[7] = this.blurRange;
    u[8] = obstN; u[9] = this.stretch ? 1 : 0;
    for (let k = 0; k < 8; k++) u[10 + k] = g[k];
    u[18] = this.viewZoom; u[19] = this.viewCx; u[20] = this.viewCy; u[21] = bodyN;
    d.queue.writeBuffer(this.paramsBuf, 0, u);

    const enc = d.createCommandEncoder();
    const pass = (colorView: GPUTextureView, loadValue: GPUColor, pipe: GPURenderPipeline, bg: GPUBindGroup, drawArgs: number[]) => {
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: colorView,
          clearValue: loadValue,
          loadOp: 'clear',
          storeOp: 'store'
        }]
      });
      p.setPipeline(pipe);
      p.setBindGroup(0, bg);
      if (drawArgs.length === 2) p.draw(drawArgs[0], drawArgs[1]);
      else p.draw(drawArgs[0]);
      p.end();
    };

    let pi = 0;
    if (++pi <= maxPass){
      const pView = this.fieldA.createView();
      const pClear = { r:0,g:0,b:0,a:0 };
      const p = enc.beginRenderPass({
        colorAttachments: [{ view: pView, clearValue: pClear, loadOp: 'clear', storeOp: 'store' }]
      });
      p.setPipeline(this.pipeParticles);
      p.setBindGroup(0, this.bgParticles);
      if (this.indirectBuf) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(6, count);
      p.end();
    }
    for (let it = 0; it < this.blurIterations; it++){
      if (++pi <= maxPass) pass(this.fieldB.createView(), { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgFieldBlurAB_H, [4]);
      if (++pi <= maxPass) pass(this.fieldA.createView(), { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgFieldBlurBA_V, [4]);
    }
    if (++pi <= maxPass) pass(this.bloomA.createView(), { r:0,g:0,b:0,a:0 }, this.pipeBright, this.bgBright, [4]);
    if (++pi <= maxPass) pass(this.bloomB.createView(), { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgBloomBlurAB_H, [4]);
    if (++pi <= maxPass) pass(this.bloomA.createView(), { r:0,g:0,b:0,a:0 }, this.pipeBlur, this.bgBloomBlurBA_V, [4]);

    pi++;
    if (pi <= maxPass){
      const cv = this.headless ? this.offTex!.createView() : this.ctx.getCurrentTexture().createView();
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: cv,
          clearValue: { r: 0.02, g: 0.04, b: 0.06, a: 1 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeShade);
      p.setBindGroup(0, this.bgShade);
      p.draw(4);
      p.end();
    }

    if (this.debug) d.pushErrorScope('validation');
    d.queue.submit([enc.finish()]);
    if (this.debug){
      d.popErrorScope().then(info => {
        if (info && !this.lastErr) this.lastErr = 'scope: ' + info.message;
      }).catch(()=>{});
    }
  }

  async debugReadback(mark?: (m: string) => void){
    const d = this.device;
    const w = 64, h = 40;
    if (mark) mark('RB0');
    const tex = d.createTexture({
      size: [w, h], format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
    const outBuf = d.createBuffer({ size: 256 * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const fldBuf = d.createBuffer({ size: 256 * this.bh, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });

    const enc = d.createCommandEncoder();
    if (!this.skipShadeDbg){
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: tex.createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeShade);
      p.setBindGroup(0, this.bgShade);
      p.draw(4);
      p.end();
      d.queue.submit([enc.finish()]);
    }
    const enc2 = d.createCommandEncoder();
    enc2.copyTextureToBuffer(
      { texture: tex },
      { buffer: outBuf, bytesPerRow: 256, rowsPerImage: h },
      [w, h]
    );
    enc2.copyTextureToBuffer(
      { texture: this.fieldA, origin: { x: this.bw >> 1, y: 0, z: 0 } },
      { buffer: fldBuf, bytesPerRow: 256, rowsPerImage: this.bh },
      [1, this.bh]
    );
    d.queue.submit([enc2.finish()]);
    if (mark) mark('RB1');
    let wdOk = false;
    try {
      wdOk = await Promise.race<boolean>([
        d.queue.onSubmittedWorkDone().then(() => true),
        new Promise(r => setTimeout(() => r(false), 4000))
      ]);
    } catch { wdOk = false; }
    if (mark) mark('RB1b:' + (wdOk ? 'workDone' : 'wd-TIMEOUT'));
    if (!wdOk){
      tex.destroy(); outBuf.destroy(); fldBuf.destroy();
      return { err: 'workdone-timeout', lastErr: this.lastErr || null };
    }

    const mapT = (buf: GPUBuffer, tag: string) => Promise.race<string | undefined>([
      buf.mapAsync(GPUMapMode.READ),
      new Promise((_, rej) => setTimeout(() => rej(new Error(tag + ' map-timeout')), 6000))
    ]).catch((e: unknown) => { if (mark) mark('MAPFAIL ' + (e instanceof Error ? e.message : String(e))); return 'fail'; });
    const m1 = await mapT(outBuf, 'out');
    const m2 = await mapT(fldBuf, 'fld');
    if (m1 === 'fail' && m2 === 'fail'){
      tex.destroy(); outBuf.destroy(); fldBuf.destroy();
      return { err: 'map-timeout', lastErr: this.lastErr || null };
    }
    if (mark) mark('RB2');
    const odat = (m1 === 'fail') ? null : new Uint8Array(outBuf.getMappedRange());
    let nonBlack = 0, rS = 0, gS = 0, bS = 0, maxC = 0;
    if (odat){
      for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++){
        const o = y * 256 + x * 4;
        rS += odat[o]; gS += odat[o+1]; bS += odat[o+2];
        if (odat[o] > maxC) maxC = odat[o];
        if (odat[o+1] > maxC) maxC = odat[o+1];
        if (odat[o+2] > maxC) maxC = odat[o+2];
        if (odat[o] > 12 || odat[o+1] > 12 || odat[o+2] > 12) nonBlack++;
      }
    }
    const fdat = (m2 === 'fail') ? null : new DataView(fldBuf.getMappedRange());
    const h2f = (u: number) => {
      const s = (u & 0x8000) ? -1 : 1, e = (u >> 10) & 31, m = u & 1023;
      if (e === 0) return s * Math.pow(2, -14) * (m / 1024);
      if (e === 31) return s * Infinity;
      return s * (1 + m / 1024) * Math.pow(2, e - 15);
    };
    let maxD = 0, rowMaxD = -1;
    if (fdat){
      for (let r = 0; r < this.bh; r++){
        const dv = h2f(fdat.getUint16(r * 256, true));
        if (dv > maxD){ maxD = dv; rowMaxD = r; }
      }
    }
    try { outBuf.unmap(); } catch {}
    try { fldBuf.unmap(); } catch {}
    tex.destroy(); outBuf.destroy(); fldBuf.destroy();
    return {
      shade: odat ? { nonBlack, total: w * h, avg: [(rS/(w*h))|0, (gS/(w*h))|0, (bS/(w*h))|0], maxC } : null,
      field: fdat ? { maxD: +maxD.toFixed(3), rowMaxD, bh: this.bh } : null,
      lastErr: this.lastErr || null
    };
  }

  async snapshotDataUrl(scale = 0.5): Promise<string> {
    const d = this.device;
    if (!this.headless || !this.offTex){
      throw new Error('snapshotDataUrl nécessite le mode headless (?selftest)');
    }
    const src = this.offTex;
    const w = this.bw, h = this.bh;
    const bytesPerRow = Math.ceil((w * 4) / 256) * 256;
    const buf = d.createBuffer({ size: bytesPerRow * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = d.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: src }, { buffer: buf, bytesPerRow, rowsPerImage: h }, [w, h]);
    d.queue.submit([enc.finish()]);
    await d.queue.onSubmittedWorkDone();
    await buf.mapAsync(GPUMapMode.READ);
    const raw = new Uint8Array(buf.getMappedRange());
    const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    const cnv = document.createElement('canvas');
    cnv.width = tw; cnv.height = th;
    const c2 = cnv.getContext('2d')!;
    const img = c2.createImageData(tw, th);
    const isBGRA = this.format === 'bgra8unorm';
    for (let y = 0; y < th; y++){
      const sy = Math.min(h - 1, Math.round((y + 0.5) / th * h));
      for (let x = 0; x < tw; x++){
        const sx = Math.min(w - 1, Math.round((x + 0.5) / tw * w));
        const so = sy * bytesPerRow + sx * 4;
        const dof = y * tw * 4 + x * 4;
        img.data[dof]     = isBGRA ? raw[so + 2] : raw[so];
        img.data[dof + 1] = raw[so + 1];
        img.data[dof + 2] = isBGRA ? raw[so] : raw[so + 2];
        img.data[dof + 3] = 255;
      }
    }
    c2.putImageData(img, 0, 0);
    buf.unmap(); buf.destroy();
    return cnv.toDataURL('image/png');
  }
}
