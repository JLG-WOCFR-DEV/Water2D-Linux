import { Sim3D, TUNE3, type Body3D } from '../../sim3d';
import type { Render3D } from '../../render3d';
import { createWaterRenderer } from './renderer';
import { HeightfieldSurface3D } from '../../heightfieldSurface3d';
import { estimateWaterLevel3, writeEnv3 } from '../../envUniform3d';
import { gpuDeviceDescriptor, isSoftwareAdapterInfo } from '../../renderSafety';
import { bindFluidRenderer3D } from '../../fluidRenderer3d';
import { WavePiston } from './WavePiston';
import { GpuSplash } from '../../splash';
import { StirCommand3D, applyStirCommand3D, heightfieldStirFromTick3D } from '../../stirCommand3d';
import { planTime } from '../contracts/time';
import { pickScene3D } from '../../pick3d';
import { cameraRay, intersectPlane, projectRadialField, ThrowGesture, waterCameraDistance, waveCompression, type Point3 } from './interaction';
import { stepWavePiston } from './waveDrive';
import { WaveBodyCoupling } from './waveBodyCoupling';
import { installMassAwareBodyCollision } from './massAwareBodyCollision';
import type { GravityField } from '../scene-v2/types';
import { packPreviewGravityFields, PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT,
  RadialGravityPass, type GravityBounds } from './radialGravity';

export const WATER_STEP = Math.fround(1 / 120) > 1 / 120 ? 0.00833333283662796 : Math.fround(1 / 120);
export interface WaterStatus { phase: 'loading' | 'ready' | 'fault'; count: number; bodies: number; seconds: number; held: boolean; piston: number; density?: number; error?: string;
  gravityMarkers?: readonly { id: string; kind: GravityField['kind']; x: number; y: number; radius: number }[] }
export type WaterTool = 'stir' | 'grab' | 'orbit';
type Gesture = { kind: 'orbit'; x: number; y: number } | { kind: 'stir'; x: number; y: number }
  | { kind: 'grab'; body: Body3D; point: Point3; plane: Point3; normal: Point3; offset: Point3; throw: ThrowGesture };

/** Product preview over the existing submitting PBF runtime. It does not claim SimBackend v1 conformity. */
export class WaterRuntime {
  private device?: GPUDevice;
  private adapterInfo: Record<string, string> = {};
  private sim?: Sim3D;
  private renderer?: Render3D;
  private surface?: HeightfieldSurface3D;
  private splash?: GpuSplash;
  private waveBodies?: WaveBodyCoupling;
  private radialGravity?: RadialGravityPass;
  private gravityFields: readonly GravityField[] = [];
  private readonly controller = new AbortController();
  private readonly piston = new WavePiston();
  private readonly stir = new StirCommand3D();
  private readonly env = new Float32Array(32);
  private mutations = new Map<unknown, () => void>();
  private ballsPending = 0;
  private gesture: Gesture | null = null;
  private pointer: number | null = null;
  private seedDirty = true;
  private size: { width: number; height: number; dpr: number } | null = null;
  private dirty = true;
  private busy = false;
  private closed = false;
  private previous = 0;
  private debt = 0;
  private tick = 0;
  private animation = 0;
  private splashPending = false;
  private selected = 0;
  private cursor: Point3 = [0, 180, 0];
  private audit: { resolve(value: unknown): void; reject(reason: unknown): void } | null = null;
  private auditSteps = 0;
  private auditOrigin: Point3 | null = null;
  running = true;
  tool: WaterTool = 'stir';
  waves = false;
  amplitude = 12;
  frequency = 0.4;
  density = 0.45;
  constructor(private canvas: HTMLCanvasElement, private publish: (status: WaterStatus) => void) {}

  async start(): Promise<void> {
    const signal = this.controller.signal;
    try {
      if (!navigator.gpu) throw Error('webgpu-unavailable');
      const adapter = await navigator.gpu.requestAdapter(); signal.throwIfAborted();
      if (!adapter || isSoftwareAdapterInfo(adapter.info)) throw Error('hardware-unavailable');
      this.adapterInfo = Object.fromEntries(['vendor', 'architecture', 'device', 'description'].map(key => [key, String(adapter.info[key as keyof GPUAdapterInfo] ?? '')]));
      this.device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
      if (signal.aborted) { this.device.destroy(); signal.throwIfAborted(); }
      this.device.addEventListener('uncapturederror', event => this.fault(event.error.message));
      void this.device.lost.then(info => { if (!this.closed) this.fault(`device-lost: ${info.reason}`); });
      this.renderer = await createWaterRenderer(this.canvas, this.device, signal);
      this.sim = await Sim3D.create(this.device, { aniso: true, capacity: 12000, signal });
      await installMassAwareBodyCollision(this.sim, signal);
      this.sim.maxN = 6000; this.sim.wwScale = 0.25; this.sim.spawn();
      this.radialGravity = await RadialGravityPass.create(this.device, this.gravityWorld(), signal);
      this.radialGravity.setFields(this.gravityFields, this.gravityTank(), this.tick);
      this.surface = await HeightfieldSurface3D.create(this.device, { resolution: 128,
        minX: -220, maxX: 220, minZ: -220, maxZ: 220, waterLevel: this.waterLevel() }, signal);
      this.splash = new GpuSplash(this.device, 3);
      this.waveBodies = await WaveBodyCoupling.create(this.device, signal);
      bindFluidRenderer3D(this.renderer, { particles: this.sim.smoothBuf ?? this.sim.outBuf, anisotropy: this.sim.gBuf,
        bodies: this.sim.bOutBuf, rocks: this.sim.obstBuf, whitewater: this.sim.wwBuf, indirect: this.sim.indirectBuf,
        heightfield: this.surface.renderSource() });
      Object.assign(this.renderer, { yaw: 0.42, pitch: -0.36, dist: 780, target: [0, 115, 0], bloomAmt: 0.12, temporalWeight: 0.55 });
      Object.assign(this.renderer.ssfr, { sigmaR: 0.0036, sigmaG: 0.0016, sigmaB: 0.0007, wFoam: 0.08, wCaustics: 1.1 });
      const ball = this.sim.dropBody(0, -65, 235, 0); ball.ratio = this.density;
      this.resize();
      this.canvas.addEventListener('pointerdown', this.pointerDown, { signal });
      this.canvas.addEventListener('pointermove', this.pointerMove, { signal });
      this.canvas.addEventListener('pointerup', this.pointerUp, { signal });
      this.canvas.addEventListener('pointercancel', this.cancelPointer, { signal });
      this.canvas.addEventListener('lostpointercapture', this.cancelPointer, { signal });
      this.canvas.addEventListener('blur', this.cancelPointer, { signal });
      this.canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal });
      this.canvas.addEventListener('wheel', this.wheel, { passive: false, signal });
      this.canvas.addEventListener('keydown', this.keyboard, { signal });
      window.addEventListener('blur', this.cancelPointer, { signal });
      document.addEventListener('visibilitychange', () => { this.previous = 0; if (document.hidden) this.cancelPointer(); }, { signal });
      this.schedule();
    } catch (error) { if (!this.closed) this.fault(error instanceof Error ? error.message : String(error)); }
  }
  private waterLevel(): number { return this.sim?.measuredWaterLevel ?? estimateWaterLevel3(this.sim?.N ?? 6000, 16, [-220, 0, -220], [220, 300, 220]); }
  private gravityWorld(): GravityBounds { return { min: [-220, 0, -220], max: [220, 300, 220] }; }
  private gravityTank(): GravityBounds { return { min: [...this.sim!.boxMin], max: [...this.sim!.boxMax] }; }
  /** Preview-only adapter. SceneDoc4-to-backend loading remains a separate RF-14 task. */
  setGravityFields(fields: readonly GravityField[]): void {
    packPreviewGravityFields(fields, { world: this.gravityWorld(), tank: this.gravityWorld() });
    const snapshot = fields.map(field => ({ ...field, centerMetres: [...field.centerMetres] as [number, number, number] }));
    this.enqueue(() => {
      this.gravityFields = snapshot;
      this.radialGravity?.setFields(snapshot, this.gravityTank(), this.tick);
    }, 'gravity-fields');
  }
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.size = { width: Math.max(8, rect.width), height: Math.max(8, rect.height), dpr: Math.min(devicePixelRatio || 1, 1.5) }; this.dirty = true;
  }
  setTool(tool: WaterTool): void { this.cancelPointer(); this.tool = tool; this.canvas.dataset.tool = tool; this.dirty = true; }
  setRunning(running: boolean): void { this.cancelPointer(); this.running = running; this.previous = 0; this.dirty = true; }
  setWaves(waves: boolean): void { this.waves = waves; this.dirty = true; }
  setDensity(ratio: number): void {
    if (![0.45, 1, 2.8].includes(ratio)) return;
    this.density = ratio;
    const body = this.sim?.bodies[this.selected];
    this.enqueue(() => { if (body && this.sim) { body.ratio = ratio; this.sim._bodyDirty = true; } }, 'density');
  }
  addBall(): void {
    this.ballsPending = Math.min(8, this.ballsPending + 1);
    this.enqueue(() => { const sim = this.sim!;
      for (let i = 0; i < this.ballsPending && sim.bodies.length < 8; i++) {
        const body = sim.dropBody(0, Math.min(sim.boxMax[0] - 24, -65 + sim.bodies.length * 35), 235, 0); body.ratio = this.density;
        this.selected = sim.bodies.length - 1;
      }
      this.ballsPending = 0;
    }, 'add');
  }
  liftBall(): void {
    this.cancelPointer(); const body = this.sim?.bodies[this.selected];
    this.enqueue(() => { if (!body || !this.sim) return;
      body.y = 235; body.vx = body.vy = body.vz = 0; this.sim._bodyDirty = true;
    }, 'lift');
  }
  impulse(): void { this.splashPending = true; this.dirty = true; }
  /** Serialized sparse readback, requested only by the explicit development audit UI. */
  diagnostics(pistonProbe: boolean | 'body-wave' | 'gravity-field' = false): Promise<unknown> {
    if (this.closed || !this.sim || !this.surface) return Promise.reject(Error('Water runtime is unavailable'));
    if (this.audit) return Promise.reject(Error('An audit is already pending'));
    if (pistonProbe && import.meta.env.DEV) {
      this.setRunning(false); this.reset();
      this.auditSteps = -1;
      this.enqueue(() => {
        const sim = this.sim!; sim.bodies.length = 0; sim._bodyDirty = true;
        this.gravityFields = pistonProbe === 'gravity-field' ? [{ id: 'dev-radial-probe', kind: 'repulsor',
          centerMetres: [0, 150 * PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT, 0], rangeMetres: 0.8,
          softeningMetres: 0.03, maxAccelerationMPerSecond2: 3,
          profile: 'softened-quadratic-v1', contribution: 'external', affectOutsideTank: false,
          affectFluid: true, affectBodies: true, enabled: true }] : [];
        this.radialGravity!.setFields(this.gravityFields, this.gravityTank(), this.tick);
        this.waves = pistonProbe !== 'body-wave'; this.auditOrigin = null;
        if (pistonProbe === 'body-wave') {
          const body = sim.dropBody(0, 80, 110, 0); body.ratio = 0.45; this.auditOrigin = [body.x, body.y, body.z];
          this.surface!.disturbWorld({ x: 125, z: 0, radius: 80, strength: 90, source: 'scripted' });
          this.surface!.disturbWorld({ x: 35, z: 0, radius: 80, strength: -90, source: 'scripted' });
        } else if (pistonProbe === 'gravity-field') {
          this.waves = false;
          const body = sim.dropBody(0, 40, 150, 0); body.ratio = 1;
          this.auditOrigin = [body.x, body.y, body.z];
        }
        this.auditSteps = pistonProbe === 'gravity-field' ? 60 : 240;
      }, 'probe');
    }
    return new Promise((resolve, reject) => { this.audit = { resolve, reject }; this.dirty = true; });
  }
  reset(): void {
    this.cancelPointer(); this.waves = false; this.mutations.clear(); this.ballsPending = 0;
    this.enqueue(() => { const sim = this.sim!; sim.boxMax[0] = 220; this.piston.reconcile({ left: -220, right: 220 });
      sim.bodies.length = 0; sim.spawn(); this.surface!.reset(); this.surface!.waterLevel = this.waterLevel();
      const ball = sim.dropBody(0, -65, 235, 0); ball.ratio = this.density; this.selected = 0;
      this.tick = 0; this.debt = 0; this.previous = 0; this.splashPending = false; this.seedDirty = true;
      this.radialGravity?.setFields(this.gravityFields, this.gravityTank(), this.tick);
    }, 'reset');
  }
  // Latest pose per body, and one entry per discrete command: input rate cannot drop a release.
  private enqueue(mutation: () => void, key: unknown): void { if (!this.closed) { this.mutations.set(key, mutation); this.dirty = true; } }
  private schedule(): void { if (!this.closed) this.animation = requestAnimationFrame(now => { void this.frame(now); }); }
  private async completion(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([this.device!.queue.onSubmittedWorkDone(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { this.device?.destroy(); reject(Error('gpu-timeout')); }, 5000);
    })]); } finally { clearTimeout(timer); }
    this.controller.signal.throwIfAborted();
  }
  private async frame(now: number): Promise<void> {
    if (this.closed || this.busy) return;
    this.busy = true;
    try {
      if (this.running && !document.hidden && this.previous) this.debt += (now - this.previous) / 1000;
      this.previous = document.hidden ? 0 : now;
      if (document.hidden) return;
      const sim = this.sim!, ren = this.renderer!, surface = this.surface!;
      const mutations = [...this.mutations.values()]; this.mutations.clear(); for (const mutation of mutations) mutation();
      if (this.size) {
        const size = this.size; this.size = null;
        await ren.resize(size.width, size.height, size.dpr, this.controller.signal);
        // The vessel stays in view on a narrow screen; this changes only the camera.
        ren.dist = waterCameraDistance(ren._camBasis(), size.width / size.height);
      }
      const advance = this.running;
      const plan = planTime(this.auditSteps ? Math.min(8, this.auditSteps) * WATER_STEP : advance ? this.debt : 0, WATER_STEP, 8);
      if (!plan.ok) throw Error(plan.detail);
      if (!plan.value.substeps && !this.dirty) return;
      this.dirty = false;
      const bodyClear = sim.bodies.map(body => body.y - body.r > surface.waterLevel);
      for (let i = 0; i < plan.value.substeps; i++) {
        sim.boxMax[0] = stepWavePiston(this.piston, { left: sim.boxMin[0], right: sim.boxMax[0] },
          this.waves ? waveCompression(this.tick * WATER_STEP, this.amplitude, this.frequency) : 0, WATER_STEP, surface);
        surface.setDomain(sim.boxMin[0], sim.boxMax[0], sim.boxMin[2], sim.boxMax[2]);
        if (this.splashPending) {
          this.splashPending = false; this.splash!.apply(sim.N, sim.pvBuf, sim.aliveBuf,
            { center: [0, this.waterLevel() - 12, 0], radius: 90, strength: 420 }, sim.velBuf);
          surface.disturbWorld({ x: 0, z: 0, radius: 45, strength: 26, source: 'pointer' });
        }
        const sample = this.stir.consume(WATER_STEP, this.tick); applyStirCommand3D(sim.mouse, sample, 0.8);
        const wave = heightfieldStirFromTick3D(sample, 0.8, 35);
        if (wave) {
          const hit = intersectPlane({ eye: sample.pose.ro, direction: sample.pose.rd }, [0, this.waterLevel(), 0], [0, 1, 0]);
          if (hit) surface.disturbWorld({ x: hit[0], z: hit[2], ...wave, source: 'pointer' });
        }
        if (sim._bodyDirty) sim.syncSceneForRender();
        this.radialGravity?.apply(sim, this.tick, WATER_STEP);
        this.waveBodies!.apply(surface, sim.bStateBuf, sim.bCtlBuf, sim.bodies.length, WATER_STEP, TUNE3.grav);
        sim.step(WATER_STEP, false, i === plan.value.substeps - 1); this.tick++;
        surface.step(WATER_STEP);
      }
      if (plan.value.substeps) {
        await sim.syncTelemetry(); this.controller.signal.throwIfAborted();
        surface.waterLevel = this.waterLevel();
        sim.bodies.forEach((body, index) => { if (bodyClear[index] && body.y - body.r <= surface.waterLevel && body.vy < -3)
          surface.disturbWorld({ x: body.x, z: body.z, radius: body.r * 1.2, strength: Math.max(-22, body.vy * 0.12), source: 'body' }); });
        this.seedDirty = false;
      } else {
        sim.syncSceneForRender();
        if (this.seedDirty && sim.smoothBuf) {
          const encoder = this.device!.createCommandEncoder(); encoder.copyBufferToBuffer(sim.outBuf, 0, sim.smoothBuf, 0, sim.CAP * 16);
          this.device!.queue.submit([encoder.finish()]); this.seedDirty = false;
        }
      }
      writeEnv3(this.env, { tap: sim.holeCenter3(), tapOn: 0, bmin: sim.boxMin, bmax: sim.boxMax, floorOn: 1,
        time: this.tick * WATER_STEP, sunAz: 130, sunEl: 55, cutawayOff: 0, sel: this.selected + 1,
        keyI: 0.9, fillI: 0.3, solidPts: 0, bloom: 0.12, bodies: sim.bodies.length, rocks: 0, lights: 0, solids: 0,
        waterY: surface.waterLevel });
      ren.frame(sim.N, this.tick * WATER_STEP, this.env);
      await this.completion();
      if (sim.lastErr || ren.lastErr) throw Error(sim.lastErr ?? ren.lastErr!);
      if (this.auditSteps > 0) this.auditSteps -= plan.value.substeps;
      else if (advance) this.debt = plan.value.returnedSeconds;
      if (this.audit && !this.auditSteps) {
        const request = this.audit; this.audit = null;
        try {
          const physical = await sim.getPhysicalDiagnostics(), waves = await surface.getDiagnostics();
          const externalGravity = this.gravityFields.length && this.tick > 0
            ? await this.radialGravity?.readExternalLedger(this.tick - 1, Math.min(this.tick, 256)) : undefined;
          const kernelProbe = import.meta.env.DEV && this.auditOrigin
            ? await (await import('../dev/waveBodyProbe')).runWaveBodyProbe(this.device!, this.waveBodies!, this.controller.signal) : undefined;
          await this.completion();
          request.resolve({ adapter: this.adapterInfo, tick: this.tick, seconds: this.tick * WATER_STEP, quantum: WATER_STEP,
            debt: this.debt, running: this.running, pendingImpulse: this.splashPending, held: this.gesture?.kind === 'grab',
            bounds: { min: [...sim.boxMin], max: [...sim.boxMax] }, piston: this.piston.percent,
            drive: { waves: this.waves, amplitude: this.amplitude, frequency: this.frequency },
            physical, waves, externalGravity, kernelProbe, bodyProbe: this.auditOrigin && { origin: this.auditOrigin,
              displacement: sim.bodies[0] && [sim.bodies[0].x - this.auditOrigin[0], sim.bodies[0].y - this.auditOrigin[1], sim.bodies[0].z - this.auditOrigin[2]] },
            bodies: sim.bodies.map(body => ({ position: [body.x, body.y, body.z], velocity: [body.vx, body.vy, body.vz],
              ratio: body.ratio, held: body.tx !== null })), errors: [sim.lastErr, ren.lastErr].filter(Boolean) });
        } catch (error) { request.reject(error); throw error; }
      }
      this.canvas.dataset.waterTick = String(this.tick); this.canvas.dataset.waterSeconds = String(this.tick * WATER_STEP);
      this.canvas.dataset.waterCount = String(sim.N);
      this.publish({ phase: 'ready', count: sim.N, bodies: sim.bodies.length, seconds: this.tick * WATER_STEP,
        held: this.gesture?.kind === 'grab', piston: this.piston.percent, density: sim.bodies[this.selected]?.ratio,
        gravityMarkers: this.gravityFields.filter(field => field.enabled).flatMap(field => {
          const marker = projectRadialField(ren._camBasis(), field.centerMetres.map(value =>
            value / PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT) as Point3,
          field.rangeMetres / PREVIEW_GRAVITY_METRES_PER_WORLD_UNIT, this.canvas.clientWidth, this.canvas.clientHeight);
          return marker ? [{ id: field.id, kind: field.kind, ...marker }] : [];
        }) });
    } catch (error) { if (!this.closed) this.fault(error instanceof Error ? error.message : String(error)); }
    finally { this.busy = false; this.schedule(); }
  }
  private ray(event: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return cameraRay(this.renderer!._camBasis(), event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
  }
  private pointerDown = (event: PointerEvent): void => {
    if (this.gesture || !this.sim || !this.renderer || this.closed || !event.isPrimary || ![0, 2].includes(event.button)) return;
    event.preventDefault(); this.canvas.focus(); this.canvas.setPointerCapture(event.pointerId);
    this.pointer = event.pointerId;
    const ray = this.ray(event), hit = pickScene3D({ eye: ray.eye, rd: ray.direction, bodies: this.sim.bodies, viewportHeight: this.canvas.clientHeight });
    if (event.button === 2 || this.tool === 'orbit') this.gesture = { kind: 'orbit', x: event.clientX, y: event.clientY };
    else if (hit?.kind === 'body') {
      this.selected = hit.index; const body = this.sim.bodies[hit.index], plane: Point3 = [body.x, body.y, body.z];
      const normal = this.renderer._camBasis().fwd as Point3, point = intersectPlane(ray, plane, normal) ?? plane;
      const gesture: Gesture = { kind: 'grab', body, point: plane, plane, normal, offset: plane.map((value, axis) => value - point[axis]) as Point3, throw: new ThrowGesture() };
      gesture.throw.add(plane, event.timeStamp); this.gesture = gesture;
      this.enqueue(() => { body.tx = body.x; body.ty = body.y; body.tz = body.z; body.vx = body.vy = body.vz = 0; this.sim!._bodyDirty = true; }, body);
    } else if (this.tool === 'stir' && this.running) {
      this.gesture = { kind: 'stir', x: event.clientX, y: event.clientY };
      this.stir.setPose({ ro: ray.eye, rd: ray.direction, force: 1 }); this.stir.begin();
    } else this.gesture = { kind: 'orbit', x: event.clientX, y: event.clientY };
    this.dirty = true;
  };
  private pointerMove = (event: PointerEvent): void => {
    const gesture = this.gesture; if (!gesture || !this.renderer || !this.sim || event.pointerId !== this.pointer) return;
    if (gesture.kind === 'grab') {
      const point = intersectPlane(this.ray(event), gesture.plane, gesture.normal); if (!point) return;
      const raw = point.map((value, axis) => value + gesture.offset[axis]);
      const position = raw.map((value, axis) => Math.min(this.sim!.boxMax[axis] - gesture.body.r - 2,
        Math.max(this.sim!.boxMin[axis] + gesture.body.r + 2, value))) as Point3;
      gesture.point = position; gesture.throw.add(position, event.timeStamp);
      this.enqueue(() => { const body = gesture.body; [body.x, body.y, body.z] = position; [body.tx, body.ty, body.tz] = position; this.sim!._bodyDirty = true; }, gesture.body);
    } else {
      const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y; gesture.x = event.clientX; gesture.y = event.clientY;
      if (gesture.kind === 'orbit') { this.renderer.yaw -= dx * 0.005; this.renderer.pitch = Math.min(-0.05, Math.max(-1.2, this.renderer.pitch - dy * 0.005)); }
      else { const camera = this.renderer._camBasis(), ray = this.ray(event); this.stir.setPose({ ro: ray.eye, rd: ray.direction, force: 1 }); this.stir.addPixelDelta(dx, dy, camera.right, camera.up); }
    }
    this.dirty = true;
  };
  private release(cancelled: boolean, ms: number): void {
    const gesture = this.gesture; this.gesture = null;
    if (gesture?.kind === 'grab') { const body = gesture.body, velocity = cancelled || !this.running ? [0, 0, 0] : gesture.throw.velocity(ms);
      const position = gesture.point;
      this.enqueue(() => { [body.x, body.y, body.z] = position; body.tx = body.ty = body.tz = null;
        [body.vx, body.vy, body.vz] = velocity; this.sim!._bodyDirty = true; }, body); }
    if (cancelled) this.stir.abort(); else this.stir.release();
    this.dirty = true;
  }
  private pointerUp = (event: PointerEvent): void => { if (event.pointerId !== this.pointer) return; this.pointer = null; this.release(false, event.timeStamp); if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId); };
  private cancelPointer = (event?: Event): void => {
    if (event instanceof PointerEvent && event.pointerId !== this.pointer) return;
    const pointer = this.pointer; this.pointer = null; this.release(true, 0);
    if (pointer !== null && this.canvas.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer);
  };
  private wheel = (event: WheelEvent): void => { event.preventDefault(); if (this.renderer) this.renderer.dist = Math.max(400, Math.min(2200, this.renderer.dist * Math.exp(event.deltaY * 0.001))); this.dirty = true; };
  private keyboard = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || !this.sim) return;
    const delta: Record<string, Point3> = { ArrowLeft: [-18, 0, 0], ArrowRight: [18, 0, 0], ArrowUp: [0, 18, 0], ArrowDown: [0, -18, 0] };
    if (delta[event.key]) {
      event.preventDefault(); this.cursor = this.cursor.map((value, axis) => Math.max(this.sim!.boxMin[axis] + 25,
        Math.min(this.sim!.boxMax[axis] - 25, value + delta[event.key][axis]))) as Point3;
      if (this.gesture?.kind === 'grab') { const body = this.gesture.body, point: Point3 = [...this.cursor]; this.gesture.point = point;
        this.enqueue(() => { [body.x, body.y, body.z] = point; [body.tx, body.ty, body.tz] = point; this.sim!._bodyDirty = true; }, body); }
    } else if (event.key === 'Escape') { event.preventDefault(); this.cancelPointer(); }
    else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (this.tool === 'grab') {
        if (this.gesture?.kind === 'grab') this.release(false, event.timeStamp);
        else { const body = this.sim.bodies[this.selected]; if (!body) return; this.cursor = [body.x, body.y, body.z];
          this.gesture = { kind: 'grab', body, point: [...this.cursor], plane: [...this.cursor], normal: [0, 0, 1], offset: [0, 0, 0], throw: new ThrowGesture() };
          this.enqueue(() => { [body.tx, body.ty, body.tz] = this.cursor; body.vx = body.vy = body.vz = 0; this.sim!._bodyDirty = true; }, body); }
      } else if (this.tool === 'stir') this.impulse();
      else { this.renderer!.yaw += 0.2; this.dirty = true; }
    }
  };
  private fault(error: string): void { if (this.closed) return; this.publish({ phase: 'fault', count: 0, bodies: 0, seconds: this.tick * WATER_STEP, held: false, piston: 0, error }); this.dispose(); }
  dispose(): void {
    if (this.closed) return; this.closed = true; this.controller.abort(); cancelAnimationFrame(this.animation); this.stir.abort();
    this.audit?.reject(Error('Water runtime disposed')); this.audit = null;
    // Device destruction revokes submitted work before any target can be reused by another route.
    this.device?.destroy(); this.sim?.disposePassiveInk(); this.radialGravity?.destroy(); this.waveBodies?.destroy(); this.surface?.destroy(); this.splash?.destroy(); this.renderer?.destroy();
  }
}
