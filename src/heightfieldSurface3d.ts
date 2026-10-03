import { MaterialError } from './fluidMaterial';
import { GpuPassProfiler, type GpuPassTiming } from './gpuProfiler';
import { checkedRenderTargetAllocation3D } from './renderTargetAllocation3d';

export const HEIGHTFIELD_RESOLUTION_3D = 256;
export const HEIGHTFIELD_MAX_DISTURBANCES = 16;
export const HEIGHTFIELD_DOMAIN_SIZE_3D = 440;

/**
 * Impulsion verticale transmise par un flotteur au guide d'onde.
 * Une vitesse descendante creuse la surface, une remontée la soulève. La zone
 * morte évite qu'un objet au repos crée artificiellement une bosse permanente.
 */
export function bodyHeightfieldImpulse3D(verticalVelocity: number): number {
  const velocity = Number.isFinite(verticalVelocity) ? verticalVelocity : 0;
  const moving = Math.max(0, Math.abs(velocity) - 3);
  return Math.sign(velocity) * Math.min(22, moving * 0.18);
}

export interface HeightfieldDisturbance3D {
  x: number;
  z: number;
  radius: number;
  strength: number;
  source?: 'scripted' | 'pointer' | 'body' | 'rock';
}

export interface HeightfieldDiagnostics3D {
  resolution: number;
  finite: boolean;
  minHeight: number;
  maxHeight: number;
  maxAbsHeight: number;
  meanAbsHeight: number;
  rmsHeight: number;
  meanAbsVelocity: number;
  disturbanceCount: number;
  objectDisturbanceCount: number;
  pointerDisturbanceCount: number;
  stepCount: number;
  elapsedSeconds: number;
}

export interface HeightfieldPublication3D {
  readonly ownerGeneration:number;readonly revision:number;readonly stateBuffer:GPUBuffer;
  readonly resolution:number;readonly minX:number;readonly maxX:number;readonly minZ:number;readonly maxZ:number;readonly waterLevel:number;
  readonly isCurrent:()=>boolean;readonly isBorrowed:()=>boolean;
}
let nextHeightfieldOwner=0;
export interface HeightfieldRenderSource3D {
  readonly stateBuffer: GPUBuffer;
  readonly resolution: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly waterLevel: number;
  readonly withPublication?:<T>(use:(publication:Readonly<HeightfieldPublication3D>)=>T)=>T;
}

export const heightfieldWaveProgram = /* wgsl */`
struct Params {
  sizeDtSpeedDamping: vec4f,
  domainAndCount: vec4f,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> currentState: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> nextState: array<vec2f>;
@group(0) @binding(3) var<storage, read> disturbances: array<vec4f>;

fn stateAt(x: u32, z: u32, n: u32) -> vec2f {
  return currentState[min(z, n - 1u) * n + min(x, n - 1u)];
}

@compute @workgroup_size(8, 8)
fn step(@builtin(global_invocation_id) gid: vec3u) {
  let n = u32(params.sizeDtSpeedDamping.x);
  if (gid.x >= n || gid.y >= n) { return; }
  let index = gid.y * n + gid.x;
  if (gid.x == 0u || gid.y == 0u || gid.x + 1u == n || gid.y + 1u == n) {
    nextState[index] = vec2f(0.0);
    return;
  }
  let center = currentState[index];
  let laplacianX = stateAt(gid.x - 1u, gid.y, n).x
    + stateAt(gid.x + 1u, gid.y, n).x
    - 2.0 * center.x;
  let laplacianZ = stateAt(gid.x, gid.y - 1u, n).x
    + stateAt(gid.x, gid.y + 1u, n).x
    - 2.0 * center.x;
  let dt = params.sizeDtSpeedDamping.y;
  let acceleration = params.sizeDtSpeedDamping.z;
  let damping = params.sizeDtSpeedDamping.w;
  // The piston changes dx while dz stays constant. Preserve wave speed in world units.
  let aspect = params.domainAndCount.x / params.domainAndCount.y;
  var velocity = (center.y + (laplacianX + laplacianZ * aspect * aspect) * acceleration * dt) * exp(-damping * dt);
  let uv = vec2f(f32(gid.x), f32(gid.y)) / f32(n - 1u);
  let count = min(u32(params.domainAndCount.w), ${HEIGHTFIELD_MAX_DISTURBANCES}u);
  for (var i = 0u; i < count; i++) {
    let disturbance = disturbances[i];
    let delta = uv - disturbance.xy;
    let radius = max(disturbance.z, 1e-4);
    let weight = exp(-dot(delta, delta) / (radius * radius));
    velocity += disturbance.w * weight;
  }
  let height = clamp(center.x + velocity * dt, -32.0, 32.0);
  nextState[index] = vec2f(height, velocity);
}`;

export function normalizeHeightfieldDisturbance3D(
  disturbance: HeightfieldDisturbance3D,
  bounds = { minX: -220, maxX: 220, minZ: -220, maxZ: 220 },
): Required<HeightfieldDisturbance3D> {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const depth = Math.max(1, bounds.maxZ - bounds.minZ);
  const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;
  return {
    x: Math.min(1, Math.max(0, (finite(disturbance.x) - bounds.minX) / width)),
    z: Math.min(1, Math.max(0, (finite(disturbance.z) - bounds.minZ) / depth)),
    radius: Math.min(0.5, Math.max(1 / HEIGHTFIELD_RESOLUTION_3D,
      finite(disturbance.radius, 12) / Math.max(width, depth))),
    strength: Math.min(600, Math.max(-600, finite(disturbance.strength))),
    source: disturbance.source ?? 'scripted',
  };
}

export class HeightfieldSurface3D {
  readonly device: GPUDevice;
  readonly resolution: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  private _waterLevel=0;
  private readonly publicationOwner=++nextHeightfieldOwner;
  private publicationRevision=0;
  private publicationBorrow=false;
  private publicationClosed=false;
  get waterLevel():number{return this._waterLevel;}
  set waterLevel(value:number){this.assertPublicationMutable();if(value!==this._waterLevel){this._waterLevel=value;this.publicationRevision++;}}
  private assertPublicationMutable():void{if(this.publicationBorrow)throw new MaterialError('busy');if(this.publicationClosed)throw new MaterialError('aborted');}
  withPublication<T>(use:(publication:Readonly<HeightfieldPublication3D>)=>T):T{
    this.assertPublicationMutable();const revision=this.publicationRevision;
    const publication:Readonly<HeightfieldPublication3D>=Object.freeze({ownerGeneration:this.publicationOwner,revision,stateBuffer:this.stateBuffer,
      resolution:this.resolution,minX:this.minX,maxX:this.maxX,minZ:this.minZ,maxZ:this.maxZ,waterLevel:this.waterLevel,
      isBorrowed:()=>this.publicationBorrow,isCurrent:()=>!this.publicationClosed&&revision===this.publicationRevision&&publication.stateBuffer===this.stateBuffer&&publication.resolution===this.resolution
        &&publication.minX===this.minX&&publication.maxX===this.maxX&&publication.minZ===this.minZ&&publication.maxZ===this.maxZ&&publication.waterLevel===this.waterLevel});
    this.publicationBorrow=true;
    try{const result=use(publication);if(!publication.isCurrent())throw new MaterialError('stale');
      if(result&&typeof (result as {then?:unknown}).then==='function')throw new MaterialError('invalid');return result;
    }finally{this.publicationBorrow=false;}
  }
  stateBuffer!: GPUBuffer;
  private scratchBuffer!: GPUBuffer;
  private paramsBuffer!: GPUBuffer;
  private disturbanceBuffer!: GPUBuffer;
  private pipeline!: GPUComputePipeline;
  private bindGroup!: GPUBindGroup;
  private readonly profiler: GpuPassProfiler;
  private readbackBuffer!: GPUBuffer;
  private readonly queued: Required<HeightfieldDisturbance3D>[] = [];
  private readonly params = new Float32Array(8);
  private readonly packedDisturbances = new Float32Array(HEIGHTFIELD_MAX_DISTURBANCES * 4);
  disturbanceCount = 0;
  objectDisturbanceCount = 0;
  pointerDisturbanceCount = 0;
  stepCount = 0;
  elapsedSeconds = 0;

  static async create(
    device: GPUDevice,
    options: Partial<Pick<HeightfieldSurface3D, 'resolution' | 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'waterLevel'>> = {},
    signal?: AbortSignal,
  ): Promise<HeightfieldSurface3D> {
    signal?.throwIfAborted();
    const surface = new HeightfieldSurface3D(device, options);
    try {
      await surface.profiler.allocate(signal);
      await surface.allocateSurfaceBuffers(signal);
      surface.buildCompute();
      surface.reset();
      await surface.validateShader();
      signal?.throwIfAborted();
    } catch (error) { surface.destroy(); throw error; }
    return surface;
  }

  constructor(
    device: GPUDevice,
    options: Partial<Pick<HeightfieldSurface3D, 'resolution' | 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'waterLevel'>> = {},
  ) {
    this.device = device;
    this.resolution = Math.min(512, Math.max(32, Math.trunc(options.resolution ?? HEIGHTFIELD_RESOLUTION_3D)));
    this.minX = options.minX ?? -HEIGHTFIELD_DOMAIN_SIZE_3D / 2;
    this.maxX = options.maxX ?? HEIGHTFIELD_DOMAIN_SIZE_3D / 2;
    this.minZ = options.minZ ?? -HEIGHTFIELD_DOMAIN_SIZE_3D / 2;
    this.maxZ = options.maxZ ?? HEIGHTFIELD_DOMAIN_SIZE_3D / 2;
    this.waterLevel = options.waterLevel ?? 150;
    this.profiler = new GpuPassProfiler(device, 4);
  }

  /**
   * État, travail, paramètres, perturbations et lecture. Publiés après les
   * scopes, hors plafond 384/768. Le pipeline est construit ensuite.
   */
  async allocateSurfaceBuffers(signal?: AbortSignal): Promise<void> {
    if (this.stateBuffer && this.readbackBuffer) return;
    signal?.throwIfAborted();
    const device = this.device;
    const created: GPUBuffer[] = [];
    const bytes = this.resolution * this.resolution * 8;
    const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const make = (size: number, usage: GPUBufferUsageFlags) => {
      const buffer = device.createBuffer({ size, usage });
      created.push(buffer);
      return buffer;
    };
    const owned = await checkedRenderTargetAllocation3D(device, () => ({
      stateBuffer: make(bytes, storage),
      scratchBuffer: make(bytes, storage),
      paramsBuffer: make(32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
      disturbanceBuffer: make(HEIGHTFIELD_MAX_DISTURBANCES * 16, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
      readbackBuffer: make(bytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ),
    }), () => { for (const buffer of created) buffer.destroy(); }, signal);
    try { signal?.throwIfAborted(); }
    catch (error) {
      for (const buffer of created) buffer.destroy();
      throw error;
    }
    this.stateBuffer = owned.stateBuffer;
    this.scratchBuffer = owned.scratchBuffer;
    this.paramsBuffer = owned.paramsBuffer;
    this.disturbanceBuffer = owned.disturbanceBuffer;
    this.readbackBuffer = owned.readbackBuffer;
  }

  private buildCompute(): void {
    const device = this.device;
    const module = device.createShaderModule({ code: heightfieldWaveProgram });
    const layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
    ] });
    const pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint: 'step' },
    });
    const bindGroup = device.createBindGroup({ layout, entries: [
      { binding: 0, resource: { buffer: this.paramsBuffer } },
      { binding: 1, resource: { buffer: this.stateBuffer } },
      { binding: 2, resource: { buffer: this.scratchBuffer } },
      { binding: 3, resource: { buffer: this.disturbanceBuffer } },
    ] });
    this.pipeline = pipeline;
    this.bindGroup = bindGroup;
  }

  private async validateShader(): Promise<void> {
    const module = this.device.createShaderModule({ code: heightfieldWaveProgram });
    const info = await module.getCompilationInfo();
    const error = info.messages.find(message => message.type === 'error');
    if (error) throw new Error(`heightfield wave ${error.lineNum}:${error.linePos} ${error.message}`);
  }

  renderSource(): HeightfieldRenderSource3D {
    const readSurface = () => this;
    return {
      stateBuffer: this.stateBuffer,
      resolution: this.resolution,
      get minX() { return readSurface().minX; },
      get maxX() { return readSurface().maxX; },
      get minZ() { return readSurface().minZ; },
      get maxZ() { return readSurface().maxZ; },
      get waterLevel() { return readSurface().waterLevel; },
      withPublication:use=>this.withPublication(use),
    };
  }

  /** Keep the guide and every renderer on the current collision domain. */
  setDomain(minX: number, maxX: number, minZ: number, maxZ: number): void {
    this.assertPublicationMutable();
    if (![minX, maxX, minZ, maxZ].every(Number.isFinite) || maxX <= minX || maxZ <= minZ) throw new Error('Domaine de surface invalide');
    const changed=this.minX!==minX||this.maxX!==maxX||this.minZ!==minZ||this.maxZ!==maxZ;
    this.minX = minX; this.maxX = maxX; this.minZ = minZ; this.maxZ = maxZ;
    if(changed)this.publicationRevision++;
  }

  reset(): void {
    this.assertPublicationMutable();
    this.device.queue.writeBuffer(this.stateBuffer, 0, new Float32Array(this.resolution * this.resolution * 2));
    this.device.queue.writeBuffer(this.scratchBuffer, 0, new Float32Array(this.resolution * this.resolution * 2));
    this.queued.length = 0;
    this.disturbanceCount = 0;
    this.objectDisturbanceCount = 0;
    this.pointerDisturbanceCount = 0;
    this.stepCount = 0;
    this.elapsedSeconds = 0;
    this.publicationRevision++;
  }

  disturbWorld(disturbance: HeightfieldDisturbance3D): boolean {
    this.assertPublicationMutable();
    if (this.queued.length >= HEIGHTFIELD_MAX_DISTURBANCES) return false;
    const normalized = normalizeHeightfieldDisturbance3D(disturbance, this);
    if (Math.abs(normalized.strength) < 1e-4) return false;
    this.queued.push(normalized);
    this.disturbanceCount++;
    if (normalized.source === 'body' || normalized.source === 'rock') this.objectDisturbanceCount++;
    if (normalized.source === 'pointer') this.pointerDisturbanceCount++;
    return true;
  }

  step(dt: number): void {
    this.assertPublicationMutable();
    if (!Number.isFinite(dt) || dt <= 0 || dt > 1 / 30) throw new Error('pas de guide invalide');
    // Conservative CFL bound for the explicit 2D wave stencil; preserve ALL dt.
    const dx = Math.min(this.maxX - this.minX, this.maxZ - this.minZ) / (this.resolution - 1);
    const count = Math.max(1, Math.ceil(dt / Math.min(1 / 60, dx / (42 * Math.SQRT2) * 0.9)));
    for (let i = 0; i < count; i++) this.stepStable(dt / count);
  }

  private stepStable(safeDt: number): void {
    const dx = (this.maxX - this.minX) / (this.resolution - 1);
    const waveSpeed = 42;
    const acceleration = (waveSpeed * waveSpeed) / (dx * dx);
    this.params.set([
      this.resolution, safeDt, acceleration, 0.85,
      this.maxX - this.minX, this.maxZ - this.minZ, this.waterLevel, this.queued.length,
    ]);
    this.packedDisturbances.fill(0);
    for (let index = 0; index < this.queued.length; index++){
      const disturbance = this.queued[index];
      this.packedDisturbances.set([
        disturbance.x, disturbance.z, disturbance.radius, disturbance.strength,
      ], index * 4);
    }
    this.device.queue.writeBuffer(this.paramsBuffer, 0, this.params);
    if (this.queued.length > 0) this.device.queue.writeBuffer(this.disturbanceBuffer, 0, this.packedDisturbances);
    this.queued.length = 0;
    const encoder = this.device.createCommandEncoder();
    this.profiler.beginFrame();
    const pass = encoder.beginComputePass(this.profiler.computePassDescriptor('waveStep'));
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.resolution / 8), Math.ceil(this.resolution / 8));
    pass.end();
    encoder.copyBufferToBuffer(this.scratchBuffer, 0, this.stateBuffer, 0, this.resolution * this.resolution * 8);
    this.profiler.resolve(encoder);
    this.device.queue.submit([encoder.finish()]);
    this.publicationRevision++;
    this.stepCount++;
    this.elapsedSeconds += safeDt;
  }

  get gpuTimestampSupported(): boolean { return this.profiler.supported; }
  readGpuProfile(): Promise<GpuPassTiming[] | null> { return this.profiler.read(); }

  async readState(): Promise<Float32Array> {
    this.assertPublicationMutable();
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.stateBuffer, 0, this.readbackBuffer, 0, this.resolution * this.resolution * 8);
    this.device.queue.submit([encoder.finish()]);
    await this.device.queue.onSubmittedWorkDone();
    await this.readbackBuffer.mapAsync(GPUMapMode.READ);
    const values = new Float32Array(this.readbackBuffer.getMappedRange().slice(0));
    this.readbackBuffer.unmap();
    return values;
  }

  async getDiagnostics(): Promise<HeightfieldDiagnostics3D> {
    const values = await this.readState();
    let finite = true;
    let minHeight = Number.POSITIVE_INFINITY;
    let maxHeight = Number.NEGATIVE_INFINITY;
    let sumAbsHeight = 0;
    let sumSquaredHeight = 0;
    let sumAbsVelocity = 0;
    for (let index = 0; index < values.length; index += 2){
      const height = values[index], velocity = values[index + 1];
      finite &&= Number.isFinite(height) && Number.isFinite(velocity);
      minHeight = Math.min(minHeight, height);
      maxHeight = Math.max(maxHeight, height);
      sumAbsHeight += Math.abs(height);
      sumSquaredHeight += height * height;
      sumAbsVelocity += Math.abs(velocity);
    }
    const count = this.resolution * this.resolution;
    return {
      resolution: this.resolution,
      finite,
      minHeight,
      maxHeight,
      maxAbsHeight: Math.max(Math.abs(minHeight), Math.abs(maxHeight)),
      meanAbsHeight: sumAbsHeight / count,
      rmsHeight: Math.sqrt(sumSquaredHeight / count),
      meanAbsVelocity: sumAbsVelocity / count,
      disturbanceCount: this.disturbanceCount,
      objectDisturbanceCount: this.objectDisturbanceCount,
      pointerDisturbanceCount: this.pointerDisturbanceCount,
      stepCount: this.stepCount,
      elapsedSeconds: this.elapsedSeconds,
    };
  }

  destroy(): void {
    if(this.publicationBorrow)throw new MaterialError('busy');if(this.publicationClosed)return;
    this.publicationClosed=true;this.publicationRevision++;
    this.profiler?.destroy();
    this.stateBuffer?.destroy();
    this.scratchBuffer?.destroy();
    this.paramsBuffer?.destroy();
    this.disturbanceBuffer?.destroy();
    this.readbackBuffer?.destroy();
  }
}
