import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER } from '../liquid/apic/layout';
import { PRODUCT_TANK, productBaseScene } from '../liquid/productTank';
import { T1_SCENES, type GateSceneId } from '../content/scenes';
import { OrbitCamera, invert, multiply, transformPoint, type V3 } from '../render/core/math';
import { WaterRenderer, type WaterLook } from '../render/core/WaterRenderer';
import { heightSurfaceSupported } from '../render/core/surfaceMetrics';

/** Dev view for V2-13: `?count=65536&look=pool`. Left drag stirs, right drag orbits, wheel zooms, G gravity, R reset. */
const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement, hud = document.getElementById('hud')!;
const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
if (!adapter) throw new Error('WebGPU unavailable');
const device = await adapter.requestDevice();
const errors: string[] = []; device.addEventListener('uncapturederror', event => errors.push((event as GPUUncapturedErrorEvent).error.message));
const context = canvas.getContext('webgpu')!, format = navigator.gpu.getPreferredCanvasFormat();
context.configure({ device, format, alphaMode: 'opaque' });
const tier = { ...DEFAULT_TIER, targetParticles: Number(params.get('count') ?? DEFAULT_TIER.targetParticles) };
let sim = await create();
const renderer = await WaterRenderer.create(device, format);
renderer.look = (params.get('look') ?? 'pool') as WaterLook;
renderer.debugView = Number(params.get('debug') ?? 0);
const camera = new OrbitCamera();
let gravityOn = true, debt = 0, last = performance.now(), frames = 0, fpsTime = last, fps = 0;
const paused = params.get('paused') === '1';
let measuring = false;
let viewGravity: V3 = PRODUCT_TANK.gravityMPerSecond2;

async function create(): Promise<ApicSim3d> {
  const sceneId = params.get('scene') as GateSceneId | null;
  const created = await ApicSim3d.create(device, sceneId && T1_SCENES[sceneId] ? T1_SCENES[sceneId] : productBaseScene(), tier);
  if (!created.ok) throw new Error(created.detail);
  const warm = Math.round(Number(params.get('warm') ?? 0) / QUANTUM_SECONDS);
  for (let done = 0; done < warm; done += 10) {
    const encoder = device.createCommandEncoder(); created.value.encodeQuanta(encoder, Math.min(10, warm - done)); device.queue.submit([encoder.finish()]);
  }
  await device.queue.onSubmittedWorkDone();
  return created.value;
}
function resize() {
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr)); canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
}
new ResizeObserver(resize).observe(canvas); resize();

function rayAt(clientX: number, clientY: number): { origin: V3; direction: V3 } {
  const rect = canvas.getBoundingClientRect();
  const ndc: V3 = [((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2, 1];
  const m = camera.matrices(canvas.width / canvas.height);
  const far = transformPoint(invert(multiply(m.proj, m.view)), ndc), eye = camera.eye;
  const d = far.map((v, i) => v - eye[i]), l = Math.hypot(...d);
  return { origin: eye, direction: d.map(v => v / l) as unknown as V3 };
}
function surfacePoint(clientX: number, clientY: number): V3 | null {
  const { origin, direction } = rayAt(clientX, clientY), level = PRODUCT_TANK.defaultWaterDepthMetres - 0.02;
  if (Math.abs(direction[1]) < 1e-4) return null;
  const t = (level - origin[1]) / direction[1];
  if (t <= 0) return null;
  const p = origin.map((o, i) => o + direction[i] * t) as unknown as V3, b = PRODUCT_TANK.bounds;
  return [Math.min(b.max[0] - 0.03, Math.max(b.min[0] + 0.03, p[0])), p[1], Math.min(b.max[2] - 0.03, Math.max(b.min[2] + 0.03, p[2]))];
}
let drag: { button: number; x: number; y: number; point: V3 | null } | null = null;
canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('pointerdown', event => { canvas.setPointerCapture(event.pointerId); drag = { button: event.button, x: event.clientX, y: event.clientY, point: surfacePoint(event.clientX, event.clientY) }; });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointermove', event => {
  if (!drag) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.x = event.clientX; drag.y = event.clientY;
  if (drag.button === 2 || event.shiftKey) { camera.orbit(-dx * 0.006, dy * 0.006); return; }
  const point = surfacePoint(event.clientX, event.clientY);
  if (point && drag.point) {
    const velocity = point.map((v, i) => (v - drag!.point![i]) / (1 / 60)).map(v => Math.max(-1.5, Math.min(1.5, v))) as unknown as V3;
    sim.impulse([point[0], point[1] - 0.02, point[2]], 0.06, [velocity[0], -0.15, velocity[2]]);
  }
  drag.point = point;
});
canvas.addEventListener('wheel', event => { event.preventDefault(); camera.zoom(Math.exp(event.deltaY * 0.001)); }, { passive: false });
addEventListener('keydown', async event => {
  if (event.key === 'g') { gravityOn = !gravityOn; viewGravity = gravityOn ? PRODUCT_TANK.gravityMPerSecond2 : [0, 0, 0]; sim.setGravity(viewGravity); }
  if (event.key === 'r') { sim.dispose(); sim = await create(); sim.setGravity(viewGravity); }
  if (event.key === 'b') sim.addBody({ centerMetres: [0, 0.33, 0], radiusMetres: 0.025, densityKgPerM3: Number(params.get('density') ?? 510), colourLinear: [0.62, 0.42, 0.2] });
});

function encodeRender(encoder: GPUCommandEncoder) {
  const m = camera.matrices(canvas.width / canvas.height, 0.01, 20);
  renderer.render(encoder, context.getCurrentTexture().createView(), canvas.width, canvas.height, sim.particleView(),
    { view: m.view, proj: m.proj, eye: camera.eye, near: 0.01, far: 20 }, PRODUCT_TANK.bounds, PRODUCT_TANK.wallThicknessMetres, sim.bodyView(),
    sim.surfaceView(), viewGravity);
}
function frame(now: number) {
  if (measuring) { last = now; requestAnimationFrame(frame); return; }
  debt = Math.min(debt + (now - last) / 1000, 4 * QUANTUM_SECONDS); last = now;
  const quanta = paused ? 0 : Math.floor(debt / QUANTUM_SECONDS); debt -= quanta * QUANTUM_SECONDS;
  const encoder = device.createCommandEncoder();
  if (quanta) sim.encodeQuanta(encoder, quanta);
  encodeRender(encoder);
  device.queue.submit([encoder.finish()]);
  frames++; if (now - fpsTime > 500) { fps = frames * 1000 / (now - fpsTime); frames = 0; fpsTime = now; }
  hud.textContent = `${sim.count} particules · dx ${(sim.layout.dxMetres * 1000).toFixed(1)} mm · ${fps.toFixed(0)} i/s · gravité ${gravityOn ? 'oui' : 'non'} · ${renderer.look}${errors.length ? ' · ERREUR ' + errors[0] : ''}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
interface WaterViewDiagnostic {
  readonly errors: string[]; readonly ready: boolean; readonly ticks: number;
  setDebug(value: number): void;
  projection(): { width: number; height: number; matrix: number[]; tank: typeof PRODUCT_TANK.bounds; waterLevelMetres: number };
  measureRender(count: number): Promise<number[]>;
  surfaceProbe(): Promise<{ dims: readonly [number, number]; originMetres: V3; dxMetres: number; heights: number[] }>;
  setGravity(gravity: V3): void;
  heightSurfaceEnabled(): boolean;
}
declare global { interface Window { __waterView?: WaterViewDiagnostic } }
window.__waterView = { errors, ready: true, get ticks() { return sim.completedTicks; },
  setGravity(gravity) { const result = sim.setGravity(gravity); if (!result.ok) throw new Error(result.detail); viewGravity = [...gravity]; gravityOn = Math.hypot(...gravity) > 0; },
  heightSurfaceEnabled: () => heightSurfaceSupported(viewGravity),
  setDebug(value) { renderer.debugView = value; },
  projection: () => ({ width: canvas.width, height: canvas.height, matrix: Array.from(camera.matrices(canvas.width / canvas.height).viewProj),
    tank: PRODUCT_TANK.bounds, waterLevelMetres: PRODUCT_TANK.defaultWaterDepthMetres }),
  async surfaceProbe() {
    const surface = sim.surfaceView(), [nx, nz] = surface.dims;
    const bytesPerRow = Math.ceil(nx * 4 / 256) * 256;
    const staging = device.createBuffer({ size: bytesPerRow * nz, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try {
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture: surface.texture }, { buffer: staging, bytesPerRow }, [nx, nz]);
      device.queue.submit([encoder.finish()]); await staging.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(staging.getMappedRange()), heights: number[] = [];
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) heights.push(data[z * bytesPerRow / 4 + x]);
      staging.unmap();
      return { dims: surface.dims, originMetres: surface.originMetres, dxMetres: surface.dxMetres, heights };
    } finally { staging.destroy(); }
  },
  async measureRender(count) {
    if (!paused || !Number.isSafeInteger(count) || count < 1 || count > 120 || measuring) throw new Error('Measure 1–120 render-only submissions on a paused dev view');
    measuring = true;
    try {
      await device.queue.onSubmittedWorkDone();
      const milliseconds: number[] = [];
      for (let i = 0; i < count; i++) {
        const start = performance.now(), encoder = device.createCommandEncoder({ label: 'M4 render-only timing' });
        encodeRender(encoder); device.queue.submit([encoder.finish()]); await device.queue.onSubmittedWorkDone();
        milliseconds.push(performance.now() - start);
      }
      return milliseconds;
    } finally { measuring = false; }
  },
};
