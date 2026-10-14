import { refusal, success, type Result, type Vec3 } from '../contracts/common';
import type { SimCommand } from '../contracts/simulation';
import type { ToolPointerEvent } from '../contracts/tools';
import type { SceneDoc4 } from '../scene-v2/types';
import { OrbitCamera, invert, multiply, transformPoint, type V3 } from '../render/core/math';
import { WaterRenderer, type WaterLook } from '../render/core/WaterRenderer';
import {
  LIQUID_API_VERSION, isPlaybackRate, type AddBodyRequest, type LiquidCapability, type LiquidRuntimeHandle,
  type LiquidStatus, type LiquidTool, type LoadProgress, type PlaybackRate, type TimeControl,
} from './api';
import { ApicSim3d, QUANTUM_SECONDS } from './apic/ApicSim3d';
import { DEFAULT_TIER, type ApicTier } from './apic/layout';

/** Capabilities of the APIC runtime today; bodies arrive with V2-12, rewind with V2-21. */
export const APIC_RUNTIME_CAPABILITIES: readonly LiquidCapability[] = ['waves', 'gravity-vector'];
/** Display may fall behind: at most this many quanta per frame, the rest of the debt is dropped (slow motion, same physics). */
const MAX_QUANTA_PER_FRAME = 4;

export interface LiquidRuntimeOptions {
  readonly canvas: HTMLCanvasElement;
  readonly scene: SceneDoc4;
  readonly tier?: ApicTier;
  readonly look?: WaterLook;
}

/** Product runtime (V2-14): APIC core + surface renderer behind LiquidRuntimeHandle. */
export class LiquidRuntime implements LiquidRuntimeHandle {
  readonly apiVersion = LIQUID_API_VERSION;
  readonly camera = new OrbitCamera();
  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private sim: ApicSim3d | null = null;
  private renderer: WaterRenderer | null = null;
  private listeners = new Set<(status: LiquidStatus) => void>();
  private progressListeners = new Set<(progress: LoadProgress) => void>();
  private progress: LoadProgress = { stage: 'adapter', fraction: 0 };
  private current: LiquidStatus;
  private timeControl: TimeControl = { paused: false, rate: 1, rewindAvailableSeconds: 0 };
  private disposed = false;
  private frameHandle = 0;
  private last = 0;
  private debt = 0;
  private pendingSteps = 0;
  private drag: { tool: LiquidTool; x: number; y: number; point: V3 | null } | null = null;
  private size = { width: 1, height: 1 };

  constructor(private readonly options: LiquidRuntimeOptions) {
    this.current = { phase: 'loading', backend: 'mpm', particles: 0, bodies: [], simSeconds: 0, tick: 0,
      capabilities: [...APIC_RUNTIME_CAPABILITIES], liquidDensityKgPerM3: options.scene.fluidMaterials[0]?.densityKgPerM3 ?? 1000 };
  }

  private setProgress(progress: LoadProgress): void {
    this.progress = progress;
    for (const listener of [...this.progressListeners]) listener(progress);
  }
  private publish(patch: Partial<LiquidStatus>): void {
    if (this.disposed) return;
    this.current = { ...this.current, ...patch };
    for (const listener of [...this.listeners]) listener(this.current);
  }
  private fault(detail: string): void {
    cancelAnimationFrame(this.frameHandle);
    this.publish({ phase: 'fault', error: detail });
  }

  /** Loads in the five announced stages; resolves when the first frame is on screen or the runtime faulted. */
  async start(): Promise<void> {
    try {
      this.setProgress({ stage: 'adapter', fraction: 0 });
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) { this.fault('WebGPU adapter unavailable'); return; }
      const device = await adapter.requestDevice();
      if (this.disposed) { device.destroy(); return; }
      this.device = device;
      void device.lost.then(info => { if (!this.disposed) this.fault(`GPU device lost: ${info.message}`); });
      device.addEventListener('uncapturederror', event => this.fault((event as GPUUncapturedErrorEvent).error.message));
      this.setProgress({ stage: 'pipelines', fraction: 0.25 });
      const format = navigator.gpu.getPreferredCanvasFormat();
      const context = this.options.canvas.getContext('webgpu');
      if (!context) { this.fault('Canvas WebGPU context unavailable'); return; }
      context.configure({ device, format, alphaMode: 'opaque' });
      this.context = context;
      const [created, renderer] = await Promise.all([
        ApicSim3d.create(device, this.options.scene, this.options.tier ?? DEFAULT_TIER),
        WaterRenderer.create(device, format),
      ]);
      if (this.disposed) { renderer.dispose(); if (created.ok) created.value.dispose(); return; }
      if (!created.ok) { renderer.dispose(); this.fault(created.detail); return; }
      this.setProgress({ stage: 'scene', fraction: 0.5 });
      this.sim = created.value;
      this.renderer = renderer;
      renderer.look = this.options.look ?? 'pool';
      this.setProgress({ stage: 'first-frame', fraction: 0.75 });
      this.renderFrame(0);
      await device.queue.onSubmittedWorkDone();
      if (this.disposed) return;
      this.setProgress({ stage: 'ready', fraction: 1 });
      this.publish({ phase: 'ready', particles: created.value.count });
      this.last = performance.now();
      this.frameHandle = requestAnimationFrame(now => this.loop(now));
    } catch (error) {
      this.fault(error instanceof Error ? error.message : String(error));
    }
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    const dpr = Math.min(Math.max(devicePixelRatio, 1), 2);
    this.size = { width: Math.max(1, Math.round(cssWidth * dpr)), height: Math.max(1, Math.round(cssHeight * dpr)) };
    this.options.canvas.width = this.size.width;
    this.options.canvas.height = this.size.height;
  }

  private renderFrame(quanta: number): void {
    const { device, context, sim, renderer } = this;
    if (!device || !context || !sim || !renderer) return;
    const encoder = device.createCommandEncoder({ label: 'liquid frame' });
    if (quanta) sim.encodeQuanta(encoder, quanta);
    const { width, height } = this.size;
    const m = this.camera.matrices(width / height, 0.01, 20);
    renderer.render(encoder, context.getCurrentTexture().createView(), width, height, sim.particleView(),
      { view: m.view, proj: m.proj, eye: this.camera.eye, near: 0.01, far: 20 }, this.options.scene.tank.bounds, this.options.scene.tank.wallThicknessMetres);
    device.queue.submit([encoder.finish()]);
  }

  private loop(now: number): void {
    if (this.disposed || this.current.phase !== 'ready' || !this.sim) return;
    const elapsed = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    let quanta = this.pendingSteps;
    this.pendingSteps = 0;
    if (!this.timeControl.paused) {
      this.debt = Math.min(this.debt + elapsed * this.timeControl.rate, MAX_QUANTA_PER_FRAME * QUANTUM_SECONDS);
      const fromDebt = Math.floor(this.debt / QUANTUM_SECONDS + 1e-9);
      this.debt -= fromDebt * QUANTUM_SECONDS;
      quanta += fromDebt;
    }
    this.renderFrame(quanta);
    if (quanta) this.publish({ tick: this.sim.completedTicks, simSeconds: this.sim.completedTicks * QUANTUM_SECONDS });
    this.frameHandle = requestAnimationFrame(next => this.loop(next));
  }

  private ready(): Result<void> {
    if (this.disposed) return refusal('disposed', 'Runtime disposed');
    return this.current.phase === 'ready' ? success(undefined) : refusal('busy', `Runtime is ${this.current.phase}`);
  }

  // ---- LiquidRuntimeHandle ----
  status(): LiquidStatus { return this.current; }
  subscribe(listener: (status: LiquidStatus) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  onProgress(listener: (progress: LoadProgress) => void): () => void {
    this.progressListeners.add(listener); listener(this.progress);
    return () => { this.progressListeners.delete(listener); };
  }

  private ray(css: readonly [number, number]): { origin: V3; direction: V3 } {
    const rect = this.options.canvas.getBoundingClientRect();
    const ndc: V3 = [(css[0] / Math.max(rect.width, 1)) * 2 - 1, 1 - (css[1] / Math.max(rect.height, 1)) * 2, 1];
    const m = this.camera.matrices(this.size.width / this.size.height);
    const far = transformPoint(invert(multiply(m.proj, m.view)), ndc), eye = this.camera.eye;
    const d = far.map((v, i) => v - eye[i]), length = Math.hypot(...d);
    return { origin: eye, direction: d.map(v => v / length) as unknown as V3 };
  }
  /** Point on the resting water plane under the pointer, kept inside the tank. */
  private surfacePoint(css: readonly [number, number]): V3 | null {
    const { origin, direction } = this.ray(css), tank = this.options.scene.tank.bounds;
    const level = (this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15) - 0.02;
    if (Math.abs(direction[1]) < 1e-4) return null;
    const t = (level - origin[1]) / direction[1];
    if (t <= 0) return null;
    const p = origin.map((o, i) => o + direction[i] * t);
    return [Math.min(tank.max[0] - 0.03, Math.max(tank.min[0] + 0.03, p[0])), p[1], Math.min(tank.max[2] - 0.03, Math.max(tank.min[2] + 0.03, p[2]))];
  }

  pointer(event: ToolPointerEvent, tool: LiquidTool): void {
    if (!this.ready().ok || !this.sim) return;
    const css = event.canvasCssPixels;
    if (event.phase === 'start') { this.drag = { tool, x: css[0], y: css[1], point: this.surfacePoint(css) }; return; }
    if (event.phase === 'end' || event.phase === 'cancel') { this.drag = null; return; }
    const drag = this.drag;
    if (!drag) return;
    const dx = css[0] - drag.x, dy = css[1] - drag.y;
    drag.x = css[0]; drag.y = css[1];
    if (drag.tool === 'orbit') { this.camera.orbit(-dx * 0.006, dy * 0.006); return; }
    if (drag.tool !== 'stir') return;
    const point = this.surfacePoint(css);
    if (point && drag.point) {
      // the gesture sets a velocity, never a simulation step: displacement over one display frame (~1/60 s)
      const velocity = point.map((v, i) => Math.max(-1.5, Math.min(1.5, (v - drag.point![i]) * 60)));
      this.sim.impulse([point[0], point[1] - 0.02, point[2]], 0.06, [velocity[0], -0.15, velocity[2]]);
    }
    drag.point = point;
  }

  zoom(factor: number): void { this.camera.zoom(factor); }

  command(command: SimCommand): Result<void> {
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    if (command.kind === 'impulse') return this.sim.impulse(command.centerMetres, command.radiusMetres, command.deltaVelocityMPerSecond);
    return refusal('unsupported', `${command.kind} is not supported by the APIC runtime yet`);
  }
  addBody(_request: AddBodyRequest): Result<string> { return refusal('unsupported', 'Bodies arrive with V2-12'); }
  setBody(_id: string, _patch: { readonly densityKgPerM3?: number }): Result<void> { return refusal('unsupported', 'Bodies arrive with V2-12'); }
  removeBody(_id: string): Result<void> { return refusal('unsupported', 'Bodies arrive with V2-12'); }
  liftBody(_id: string): Result<void> { return refusal('unsupported', 'Bodies arrive with V2-12'); }

  makeWave(strength: number): Result<void> {
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    if (!Number.isFinite(strength) || strength < 0 || strength > 1) return refusal('invalid-input', 'Wave strength must be within 0–1');
    const tank = this.options.scene.tank.bounds, level = this.options.scene.initialFluidRegions?.[0]?.bounds.max[1] ?? 0.15;
    const depth = Math.max(0.04, level - tank.min[1]);
    for (const z of [-0.6, 0, 0.6].map(f => (tank.min[2] + tank.max[2]) / 2 + f * (tank.max[2] - tank.min[2]) / 2)) {
      const result = this.sim.impulse([tank.min[0] + 0.04, tank.min[1] + depth * 0.6, z], Math.max(0.08, depth * 0.6), [1.2 * strength, 0, 0]);
      if (!result.ok) return result;
    }
    return success(undefined);
  }
  setGravity(gravity: Vec3): Result<void> {
    const state = this.ready();
    if (!state.ok || !this.sim) return state;
    return this.sim.setGravity(gravity);
  }

  time(): TimeControl { return this.timeControl; }
  setTime(patch: { readonly paused?: boolean; readonly rate?: PlaybackRate }): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (patch.rate !== undefined && !isPlaybackRate(patch.rate)) return refusal('invalid-input', 'Unsupported playback rate');
    this.timeControl = { ...this.timeControl, ...(patch.paused === undefined ? {} : { paused: patch.paused }), ...(patch.rate === undefined ? {} : { rate: patch.rate }) };
    this.debt = 0;
    this.publish({});
    return success(undefined);
  }
  step(): Result<void> {
    const state = this.ready();
    if (!state.ok) return state;
    if (!this.timeControl.paused) return refusal('busy', 'Pause before stepping');
    this.pendingSteps++;
    return success(undefined);
  }
  rewind(_seconds: number): Result<void> { return refusal('unsupported', 'Rewind arrives with V2-21'); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.listeners.clear(); this.progressListeners.clear();
    this.sim?.dispose(); this.renderer?.dispose();
    this.context?.unconfigure();
    this.device?.destroy();
  }
}
