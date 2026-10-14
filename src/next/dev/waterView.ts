import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER } from '../liquid/apic/layout';
import { PRODUCT_TANK, productBaseScene } from '../liquid/productTank';
import { T1_SCENES, type GateSceneId } from '../content/scenes';
import { OrbitCamera, invert, multiply, transformPoint, type V3 } from '../render/core/math';
import { WaterRenderer, type WaterLook } from '../render/core/WaterRenderer';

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
  if (event.key === 'g') { gravityOn = !gravityOn; sim.setGravity(gravityOn ? PRODUCT_TANK.gravityMPerSecond2 : [0, 0, 0]); }
  if (event.key === 'r') { sim.dispose(); sim = await create(); }
  if (event.key === 'b') sim.addBody({ centerMetres: [0, 0.33, 0], radiusMetres: 0.025, densityKgPerM3: Number(params.get('density') ?? 510), colourLinear: [0.62, 0.42, 0.2] });
});

function frame(now: number) {
  debt = Math.min(debt + (now - last) / 1000, 4 * QUANTUM_SECONDS); last = now;
  const quanta = Math.floor(debt / QUANTUM_SECONDS); debt -= quanta * QUANTUM_SECONDS;
  const encoder = device.createCommandEncoder();
  if (quanta) sim.encodeQuanta(encoder, quanta);
  const m = camera.matrices(canvas.width / canvas.height, 0.01, 20);
  renderer.render(encoder, context.getCurrentTexture().createView(), canvas.width, canvas.height, sim.particleView(),
    { view: m.view, proj: m.proj, eye: camera.eye, near: 0.01, far: 20 }, PRODUCT_TANK.bounds, PRODUCT_TANK.wallThicknessMetres, sim.bodyView());
  device.queue.submit([encoder.finish()]);
  frames++; if (now - fpsTime > 500) { fps = frames * 1000 / (now - fpsTime); frames = 0; fpsTime = now; }
  hud.textContent = `${sim.count} particules · dx ${(sim.layout.dxMetres * 1000).toFixed(1)} mm · ${fps.toFixed(0)} i/s · gravité ${gravityOn ? 'oui' : 'non'} · ${renderer.look}${errors.length ? ' · ERREUR ' + errors[0] : ''}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
declare global { interface Window { __waterView?: { errors: string[]; ready: boolean } } }
window.__waterView = { errors, ready: true };
