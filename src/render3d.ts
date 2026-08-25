import { sphereProgram, blurDProgram, shade3Program, CORNERS_PER_PARTICLE } from './wgsl3d';

const FIELD_FORMAT = 'rgba16float';

function icosphereCorners(){
  const t = (1 + Math.sqrt(5)) / 2;
  const nrm = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
  const verts = [[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(nrm);
  const faces = [[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const cache = new Map<number, number>();
  const mid = (a: number, b: number) => {
    const key = a < b ? a * 100 + b : b * 100 + a;
    if (cache.has(key)) return cache.get(key)!;
    verts.push(nrm([(verts[a][0]+verts[b][0])/2, (verts[a][1]+verts[b][1])/2, (verts[a][2]+verts[b][2])/2]));
    cache.set(key, verts.length - 1);
    return verts.length - 1;
  };
  const out: number[] = [];
  for (let sub = 0; sub < 1; sub++){
    const nf = [];
    for (const [a,b,c] of faces){
      const ab = mid(a,b), bc = mid(b,c), ca = mid(c,a);
      nf.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]);
    }
    faces.length = 0;
    faces.push(...nf);
  }
  for (const [a,b,c] of faces){
    for (const v of [verts[a], verts[b], verts[c]]) out.push(v[0], v[1], v[2], 0);
  }
  return new Float32Array(out);
}

const sub = (a: number[], b: number[]): number[] => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const cross = (a: number[], b: number[]): number[] => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = (a: number[]) => { const l = Math.hypot(a[0],a[1],a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

function persp(fovy: number, aspect: number, near: number, far: number, out: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const f = 1 / Math.tan(fovy / 2);
  // WebGPU : z NDC dans [0,1]
  out[0] = f/aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = far/(near-far); out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = far*near/(near-far); out[15] = 0;
  return out;
}

export class Render3D {
  canvas: HTMLCanvasElement;
  device: GPUDevice;
  ctx: GPUCanvasContext;
  format: GPUTextureFormat;
  lastErr: string | null = null;
  ptR = 15.0;
  blurRange = 0.0004;
  blurIterations = 2;
  yaw = 0.7; pitch = -0.45; dist = 900;
  target: [number, number, number] = [0, 110, 0];

  r3pBuf!: GPUBuffer; sphBuf!: GPUBuffer; dirBufH!: GPUBuffer; dirBufV!: GPUBuffer;
  envBuf!: GPUBuffer; icoBuf!: GPUBuffer; sphBufBody!: GPUBuffer;
  pipeSph!: GPURenderPipeline; pipeBlur!: GPURenderPipeline; pipeShade!: GPURenderPipeline;
  L_cam!: GPUBindGroupLayout; L_blur!: GPUBindGroupLayout; L_shade!: GPUBindGroupLayout;
  sampler!: GPUSampler;
  particleBuf?: GPUBuffer; bodyBuf?: GPUBuffer; rockGpuBuf?: GPUBuffer;
  bgSph?: GPUBindGroup; bgSphBody?: GPUBindGroup; bgSphRock?: GPUBindGroup;
  bgBlurAH?: GPUBindGroup; bgBlurBV?: GPUBindGroup; bgShade?: GPUBindGroup;
  cssW = 0; cssH = 0; bw = 0; bh = 0;
  fieldA!: GPUTexture; fieldB!: GPUTexture; depthTex!: GPUTexture;
  viewA!: GPUTextureView; viewB!: GPUTextureView; viewDepth!: GPUTextureView;
  offscreen = false; offTex: GPUTexture | null = null; headlessSet = false;
  indirectBuf: GPUBuffer | null = null;
  _r3p?: Float32Array<ArrayBuffer>;
  _sph4?: Float32Array<ArrayBuffer>;
  _maxPass = 99;
  _renderPassCount = 0;

  static async create(canvas: HTMLCanvasElement, device: GPUDevice){
    const r = new Render3D(canvas, device);
    await r.init();
    return r;
  }

  constructor(canvas: HTMLCanvasElement, device: GPUDevice){
    this.canvas = canvas;
    this.device = device;
    this.ctx = canvas.getContext('webgpu') as GPUCanvasContext;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
    this.lastErr = null;
    this.ptR = 15.0;
    this.blurRange = 0.0004;
    this.blurIterations = 2;
    // caméra orbitale
    this.yaw = 0.7;
    this.pitch = -0.45;
    this.dist = 900;
    this.target = [0, 110, 0];
    device.addEventListener?.('uncapturederror', e => {
      this.lastErr = (e.error && e.error.message) || String(e.error || e);
    });
  }

  async init(): Promise<void> {
    const d = this.device;
    const mods = {
      sph: d.createShaderModule({ code: sphereProgram }),
      blur: d.createShaderModule({ code: blurDProgram(6) }),
      shade: d.createShaderModule({ code: shade3Program })
    };
    for (const [name, mod] of Object.entries(mods)){
      const info = await Promise.race<GPUCompilationInfo | null>([
        mod.getCompilationInfo(),
        new Promise(r => setTimeout(() => r(null), 2500))
      ]);
      if (!info) continue;
      for (const msg of info.messages){
        if (msg.type === 'error') throw new Error(name + ' ' + msg.lineNum + ':' + msg.linePos + ' ' + msg.message);
      }
    }
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.r3pBuf = d.createBuffer({ size: 128, usage: U });
    this.sphBuf = d.createBuffer({ size: 16, usage: U });
    this.dirBufH = d.createBuffer({ size: 32, usage: U });
    this.dirBufV = d.createBuffer({ size: 32, usage: U });
    this.envBuf = d.createBuffer({ size: 16, usage: U });
    d.queue.writeBuffer(this.envBuf, 0, new Float32Array([0, 0, 0, 0]));

    const corners = icosphereCorners();
    if (corners.length / 4 !== CORNERS_PER_PARTICLE){
      throw new Error('icosphère: ' + corners.length / 4 + ' coins != ' + CORNERS_PER_PARTICLE);
    }
    this.icoBuf = d.createBuffer({
      size: corners.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    d.queue.writeBuffer(this.icoBuf, 0, corners);

    const L_cam = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
      ]
    });
    this.pipeSph = d.createRenderPipeline({
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_cam] }),
      vertex: { module: mods.sph, entryPoint: 'vs' },
      fragment: {
        module: mods.sph, entryPoint: 'fs',
        targets: [{ format: FIELD_FORMAT }]
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'less'
      }
    });

    const L_blur = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    this.pipeBlur = d.createRenderPipeline({
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_blur] }),
      vertex: { module: mods.blur, entryPoint: 'vs' },
      fragment: { module: mods.blur, entryPoint: 'fs', targets: [{ format: FIELD_FORMAT }] },
      primitive: { topology: 'triangle-strip' }
    });

    const L_shade = d.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    this.pipeShade = d.createRenderPipeline({
      layout: d.createPipelineLayout({ bindGroupLayouts: [L_shade] }),
      vertex: { module: mods.shade, entryPoint: 'vs' },
      fragment: { module: mods.shade, entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-strip' }
    });

    this.L_cam = L_cam; this.L_blur = L_blur; this.L_shade = L_shade;
    // uniform sphères : eau (mode 0) et corps (mode 1, rayon absolu)
    this.sphBufBody = d.createBuffer({ size: 16, usage: U });
    d.queue.writeBuffer(this.sphBuf, 0, new Float32Array([this.ptR, 0, 0, 0]));
    d.queue.writeBuffer(this.sphBufBody, 0, new Float32Array([this.ptR, 1, 0, 0]));
    this.sampler = d.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge'
    });
    if (!this.headlessSet) this.resize(this.cssW || 1280, this.cssH || 800, Math.min(devicePixelRatio || 1, 1.5));
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = cssW; this.cssH = cssH;
    const bw = Math.max(8, Math.round(cssW * dpr));
    const bh = Math.max(8, Math.round(cssH * dpr));
    this.bw = bw; this.bh = bh;
    this.canvas.width = bw; this.canvas.height = bh;
    const d = this.device;
    for (const t of [this.fieldA, this.fieldB, this.depthTex]) t?.destroy();
    this.fieldA = d.createTexture({ size: [bw, bh], format: FIELD_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.fieldB = d.createTexture({ size: [bw, bh], format: FIELD_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.depthTex = d.createTexture({ size: [bw, bh], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.viewA = this.fieldA.createView();
    this.viewB = this.fieldB.createView();
    this.viewDepth = this.depthTex.createView();

    d.queue.writeBuffer(this.dirBufH, 0, new Float32Array([1/bw, 0, this.blurRange, 0, 0, 0]));
    d.queue.writeBuffer(this.dirBufV, 0, new Float32Array([0, 1/bh, this.blurRange, 0, 0, 0]));

    const view = (t: GPUTexture) => t.createView();
    if (this.particleBuf) this._rebuildSphBg();
    this.bgBlurAH = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(this.fieldA) },
      { binding: 2, resource: { buffer: this.dirBufH } }
    ]});
    this.bgBlurBV = d.createBindGroup({ layout: this.L_blur, entries: [
      { binding: 0, resource: this.sampler },
      { binding: 1, resource: view(this.fieldB) },
      { binding: 2, resource: { buffer: this.dirBufV } }
    ]});
    this._rebuildShadeBg();
    if (this.offscreen){
      this.offTex?.destroy();
      this.offTex = d.createTexture({ size: [bw, bh], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    }
  }

  attachParticles(buf: GPUBuffer): void {
    this.particleBuf = buf;
    if (this.bgSph) this._rebuildSphBg();
  }

  attachBodies(buf: GPUBuffer): void {
    this.bodyBuf = buf;
    this._rebuildBodyBg();
  }

  attachRocks(buf: GPUBuffer): void {
    this.rockGpuBuf = buf;
    if (this.L_cam){
      this.bgSphRock = this.device.createBindGroup({
        layout: this.L_cam,
        entries: [
          { binding: 0, resource: { buffer: this.r3pBuf } },
          { binding: 1, resource: { buffer: this.sphBufBody } },
          { binding: 2, resource: { buffer: this.rockGpuBuf } },
          { binding: 3, resource: { buffer: this.icoBuf } }
        ]
      });
    }
  }

  _rebuildBodyBg(){
    if (!this.bodyBuf) return;
    this.bgSphBody = this.device.createBindGroup({
      layout: this.L_cam,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: { buffer: this.sphBufBody } },
        { binding: 2, resource: { buffer: this.bodyBuf! } },
        { binding: 3, resource: { buffer: this.icoBuf } }
      ]
    });
  }

  _rebuildSphBg(){
    this.bgSph = this.device.createBindGroup({
      layout: this.L_cam,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: { buffer: this.sphBuf } },
        { binding: 2, resource: { buffer: this.particleBuf! } },
        { binding: 3, resource: { buffer: this.icoBuf } }
      ]
    });
  }

  _rebuildShadeBg(){
    const view = (t: GPUTexture) => t.createView();
    this.bgShade = this.device.createBindGroup({
      layout: this.L_shade,
      entries: [
        { binding: 0, resource: { buffer: this.r3pBuf } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: view(this.fieldA) },
        { binding: 3, resource: view(this.fieldB) },
        { binding: 4, resource: { buffer: this.envBuf } }
      ]
    });
  }

  setHeadless(): void {
    this.offscreen = true;
    this.headlessSet = true;
    this.offTex?.destroy();
    this.offTex = this.device.createTexture({
      size: [this.bw, this.bh], format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
  }

  frame(count: number, _time: number, env: Float32Array<ArrayBuffer> | null, maxPass = 99): void {
    this._maxPass = maxPass;
    const d = this.device;
    if (env) d.queue.writeBuffer(this.envBuf, 0, env);
    const cam = this._camBasis();
    const tanF = Math.tan(50 * Math.PI / 360);
    const aspect = this.bw / this.bh;
    const vp = this._viewProj(cam, aspect, tanF);
    this._r3p ||= new Float32Array(32);
    const r3p = this._r3p;
    r3p.set(vp, 0);
    const e2 = cam.eye, rt2 = cam.right, up2 = cam.up, fw2 = cam.fwd;
    r3p[4] = e2[0]; r3p[5] = e2[1]; r3p[6] = e2[2]; r3p[7] = tanF;
    r3p[8] = rt2[0]; r3p[9] = rt2[1]; r3p[10] = rt2[2]; r3p[11] = aspect;
    r3p[12] = up2[0]; r3p[13] = up2[1]; r3p[14] = up2[2]; r3p[15] = 0;
    r3p[16] = fw2[0]; r3p[17] = fw2[1]; r3p[18] = fw2[2]; r3p[19] = 0;
    d.queue.writeBuffer(this.r3pBuf, 0, r3p);
    this._sph4 ||= new Float32Array(4);
    this._sph4[0] = this.ptR;
    d.queue.writeBuffer(this.sphBuf, 0, this._sph4);

    const enc = d.createCommandEncoder();

    // 1) profondeur sphérique
    let pi = 0;
    if (++pi <= maxPass){
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: this.viewA,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear', storeOp: 'store'
        }],
        depthStencilAttachment: {
          view: this.viewDepth,
          depthClearValue: 1.0,
          depthLoadOp: 'clear',
          depthStoreOp: 'store'
        }
      });
      p.setPipeline(this.pipeSph);
      p.setBindGroup(0, this.bgSph);
      if (this.indirectBuf) p.drawIndirect(this.indirectBuf, 0);
      else p.draw(CORNERS_PER_PARTICLE * count);
      if (this.bgSphBody){
        p.setBindGroup(0, this.bgSphBody);
        p.draw(CORNERS_PER_PARTICLE * 4);
      }
      if (this.bgSphRock){
        p.setBindGroup(0, this.bgSphRock);
        p.draw(CORNERS_PER_PARTICLE * 16);
      }
      p.end();
    }

    // 2) lissage bilatéral H/V
    for (let it = 0; it < this.blurIterations; it++){
      if (++pi <= maxPass){
        const p1 = enc.beginRenderPass({
          colorAttachments: [{ view: this.viewB, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p1.setPipeline(this.pipeBlur);
        p1.setBindGroup(0, this.bgBlurAH);
        p1.draw(4);
        p1.end();
      }
      if (++pi <= maxPass){
        const p2 = enc.beginRenderPass({
          colorAttachments: [{ view: this.viewA, clearValue: { r:0,g:0,b:0,a:0 }, loadOp: 'clear', storeOp: 'store' }]
        });
        p2.setPipeline(this.pipeBlur);
        p2.setBindGroup(0, this.bgBlurBV);
        p2.draw(4);
        p2.end();
      }
    }

    // 3) shade final
    if (++pi <= maxPass){
      const cv = this.offscreen ? this.offTex!.createView() : this.ctx.getCurrentTexture().createView();
      const p = enc.beginRenderPass({
        colorAttachments: [{
          view: cv,
          clearValue: { r: 0.02, g: 0.03, b: 0.05, a: 1 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      p.setPipeline(this.pipeShade);
      p.setBindGroup(0, this.bgShade);
      p.draw(4);
      p.end();
    }
    this._renderPassCount = pi;

    d.queue.submit([enc.finish()]);
  }

  _camBasis(): { eye: number[]; fwd: number[]; right: number[]; up: number[] } {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const eye = [
      this.target[0] + this.dist * cp * sy,
      this.target[1] + this.dist * -sp,
      this.target[2] + this.dist * cp * cy
    ];
    const fwd = norm(sub(this.target, eye));
    const right = norm(cross(fwd, [0, 1, 0]));
    const up = cross(right, fwd);
    return { eye, fwd, right, up };
  }

  _vpV?: Float32Array<ArrayBuffer>;
  _vpP?: Float32Array<ArrayBuffer>;
  _vpO?: Float32Array<ArrayBuffer>;

  _viewProj(cam: { eye: number[]; fwd: number[]; right: number[]; up: number[] }, aspect: number, tanF: number): Float32Array<ArrayBuffer> {
    const e = cam.eye, r = cam.right, u = cam.up, f = cam.fwd;
    // view matrix (lookAt) — buffers réutilisés
    const V = this._vpV || (this._vpV = new Float32Array(16));
    V[0] = r[0]; V[1] = u[0]; V[2] = -f[0]; V[3] = 0;
    V[4] = r[1]; V[5] = u[1]; V[6] = -f[1]; V[7] = 0;
    V[8] = r[2]; V[9] = u[2]; V[10] = -f[2]; V[11] = 0;
    V[12] = -(r[0]*e[0]+r[1]*e[1]+r[2]*e[2]);
    V[13] = -(u[0]*e[0]+u[1]*e[1]+u[2]*e[2]);
    V[14] = (f[0]*e[0]+f[1]*e[1]+f[2]*e[2]);
    V[15] = 1;
    const Pm = persp(2 * Math.atan(tanF), aspect, 5, 6000, this._vpP || (this._vpP = new Float32Array(16)));
    // multiplication colonne-major : out[col*4+row] = sum_k Pm[row + k*4] * V[k + col*4]
    const out = this._vpO || (this._vpO = new Float32Array(16));
    for (let col = 0; col < 4; col++){
      for (let row = 0; row < 4; row++){
        let s = 0;
        for (let k = 0; k < 4; k++) s += Pm[row + k*4] * V[k + col*4];
        out[col*4+row] = s;
      }
    }
    return out;
  }
}
