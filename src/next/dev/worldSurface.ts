import '../ui/tokens.css';
import { success, refusal, type Lease, type Result } from '../contracts/common';
import type { SurfaceField, SurfaceViews } from '../contracts/surface';
import { GATE_SCENE_IDS, T1_SCENES, type GateSceneId } from '../content/scenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { DEFAULT_TIER, PARTICLES_PER_CELL } from '../liquid/apic/layout';
import { OrbitCamera } from '../render/core/math';
import { WaterRenderer, type WaterLook } from '../render/core/WaterRenderer';
import { reconstructWorldDensity, redistanceWorldDensity, sampleWorldField, type WorldGrid, type WorldParticleSnapshot } from '../render/core/world/reconstruction';
import { uploadSnapshotWorldField } from '../render/core/world/gpuField';
import { WorldRenderer } from '../render/core/world/WorldRenderer';
import { worldShader } from '../render/core/world/shader';

const must = <T>(result: Result<T>): T => { if (!result.ok) throw new Error(`${result.code}: ${result.detail}`); return result.value; };
interface WorldDiagnostic { ready: boolean; errors: string[]; details?: Record<string, unknown>; device?: GPUDevice; shader?: string; grid?: WorldGrid; snapshot?: WorldParticleSnapshot; field?: SurfaceField;
  measure?: (count: number) => Promise<{ current: number[]; world: number[] }>;
  diagnostics?: () => Promise<Awaited<ReturnType<WorldRenderer['diagnostics']>> & { fieldParity: { nodes: number; maxError: number }; samplerParity: { count: number; maxError: number; bound: number } }> }
declare global { interface Window { __worldSurface: WorldDiagnostic } }
async function checkSampler(device: GPUDevice, grid: WorldGrid, lease: Lease<SurfaceViews>) {
  const rows = new Float32Array(512 * 8), frame = new Float32Array(120); frame.set([...grid.bounds.min, grid.dxMetres], 48); let seed = 0x9e3779b9;
  for (let i = 0; i < 512; i++) for (let axis = 0; axis < 3; axis++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; const u = i < 8 ? (i >> axis) & 1 : (seed + 0.5) / 2 ** 32;
    const inset = Math.min(grid.dxMetres / 4, 8 * 2 ** -23 * Math.max(1, Math.abs(grid.bounds.min[axis]), Math.abs(grid.bounds.max[axis]))); rows[i * 8 + axis] = grid.bounds.min[axis] + inset + u * (grid.bounds.max[axis] - grid.bounds.min[axis] - 2 * inset); }
  const upload = (data: Float32Array, usage: number) => { const buffer = device.createBuffer({ size: data.byteLength, usage, mappedAtCreation: true }); new Float32Array(buffer.getMappedRange()).set(data); buffer.unmap(); return buffer; };
  const uniform = upload(frame, GPUBufferUsage.UNIFORM), cases = upload(rows, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC), staging = device.createBuffer({ size: rows.byteLength, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  try { const module = device.createShaderModule({ code: worldShader }), pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'sampleCheck' } });
    const field = must(lease.read()); if (field.storage.kind !== 'texture') throw new Error('Expected world texture');
    const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: field.storage.texture.createView() }, { binding: 6, resource: { buffer: cases } }] });
    const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, group); pass.dispatchWorkgroups(8); pass.end(); encoder.copyBufferToBuffer(cases, 0, staging, 0, rows.byteLength); device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ); const current = must(lease.read()), values = new Float32Array(staging.getMappedRange()); let maxError = 0;
    for (let i = 0; i < 512; i++) { const expected = sampleWorldField(grid, [rows[i * 8], rows[i * 8 + 1], rows[i * 8 + 2]]); if (expected === null || !Number.isFinite(values[i * 8 + 4])) throw new Error('Invalid sampler probe'); maxError = Math.max(maxError, Math.abs(values[i * 8 + 4] - expected)); }
    return { count: 512, maxError, bound: current.certificate.evaluationError + current.certificate.quantizationError };
  } finally { if (staging.mapState === 'mapped') staging.unmap(); staging.destroy(); cases.destroy(); uniform.destroy(); }
}
const state: WorldDiagnostic = { ready: false, errors: [] }; window.__worldSurface = state;
const status = document.getElementById('status')!, output = document.getElementById('measurements')!, select = document.getElementById('scene') as HTMLSelectElement, button = document.getElementById('measure') as HTMLButtonElement;
const parameters = new URLSearchParams(location.search), sceneId = (parameters.get('scene') ?? 'calme') as GateSceneId;
select.value = sceneId; select.addEventListener('change', () => { parameters.set('scene', select.value); location.search = parameters.toString(); });
void (async () => {
  if (!GATE_SCENE_IDS.includes(sceneId)) throw new Error('Unknown T1 snapshot scene');
  const seconds = Number(parameters.get('seconds') ?? 5), budget = Number(parameters.get('budget') ?? 16), look = (parameters.get('look') ?? 'pool') as WaterLook;
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 6 || !Number.isSafeInteger(budget) || budget < 4 || budget > 16 || !['clear', 'pool', 'sea'].includes(look)) throw new Error('Invalid prototype options');
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!adapter) throw new Error('WebGPU unavailable');
  const device = await adapter.requestDevice(); state.device = device; state.shader = worldShader;
  device.addEventListener('uncapturederror', event => state.errors.push((event as GPUUncapturedErrorEvent).error.message));
  void device.lost.then(info => { if (info.reason !== 'destroyed') state.errors.push(info.message); });
  const sim = must(await ApicSim3d.create(device, T1_SCENES[sceneId], DEFAULT_TIER)), ticks = Math.round(seconds / QUANTUM_SECONDS);
  for (let done = 0; done < ticks; done += 10) { const encoder = device.createCommandEncoder(); sim.encodeQuanta(encoder, Math.min(10, ticks - done)); device.queue.submit([encoder.finish()]); }
  await device.queue.onSubmittedWorkDone(); const frozen = await sim.snapshot(), raw = new Float32Array(frozen.particles), positions = new Float32Array(sim.count * 4);
  for (let i = 0; i < sim.count; i++) for (let axis = 0; axis < 3; axis++) positions[i * 4 + axis] = sim.layout.originMetres[axis] + raw[i * 20 + axis] * sim.layout.dxMetres;
  const snapshot: WorldParticleSnapshot = { positions, count: sim.count, particleVolumeMetres3: sim.layout.dxMetres ** 3 / PARTICLES_PER_CELL,
    simulationDxMetres: sim.layout.dxMetres, simulationOriginMetres: sim.layout.originMetres, simulationDims: sim.layout.dims };
  const start = performance.now(), density = reconstructWorldDensity(snapshot), densityMs = performance.now() - start, redistanceStart = performance.now(), grid = redistanceWorldDensity(density), redistanceMs = performance.now() - redistanceStart;
  state.grid = grid; state.snapshot = snapshot;
  const uploaded = uploadSnapshotWorldField(device, snapshot, grid, `world-${sceneId}-${crypto.randomUUID()}`), source = must(uploaded.sourceOwner.acquire()); state.field = uploaded.field;
  const [reference, world] = await Promise.all([WaterRenderer.create(device, navigator.gpu.getPreferredCanvasFormat()), WorldRenderer.create(device, navigator.gpu.getPreferredCanvasFormat())]); reference.look = look;
  const currentCanvas = document.getElementById('current') as HTMLCanvasElement, worldCanvas = document.getElementById('world') as HTMLCanvasElement;
  const currentContext = currentCanvas.getContext('webgpu')!, worldContext = worldCanvas.getContext('webgpu')!, format = navigator.gpu.getPreferredCanvasFormat();
  currentContext.configure({ device, format, alphaMode: 'opaque' }); worldContext.configure({ device, format, alphaMode: 'opaque' });
  const camera = new OrbitCamera(), matrices = camera.matrices(600 / 375, 0.01, 20), view = { ...matrices, eye: camera.eye, near: 0.01, far: 20 }, tank = T1_SCENES[sceneId].tank;
  const renderCurrent = (encoder: GPUCommandEncoder) => reference.render(encoder, currentContext.getCurrentTexture().createView(), 600, 375, sim.particleView(), view, tank.bounds, tank.wallThicknessMetres, sim.bodyView(), sim.surfaceView(), T1_SCENES[sceneId].gravityMPerSecond2);
  const renderWorld = (encoder: GPUCommandEncoder, field: SurfaceViews) => world.render(encoder, worldContext.getCurrentTexture().createView(), field, view, tank.bounds, sim.particleView(), sim.bodyView(), look, budget);
  const encoder = device.createCommandEncoder(), transaction = must(uploaded.field.encodeBuild(encoder, source)), candidate = must(transaction.acquireEncodedField());
  renderCurrent(encoder); renderWorld(encoder, must(candidate.read())); candidate.release();
  const submitted = performance.now(); device.queue.submit([encoder.finish()]);
  const completed = device.queue.onSubmittedWorkDone().then(() => success(undefined), error => refusal('device-lost', String(error)));
  const fieldRevision = must(await transaction.submit({ id: crypto.randomUUID(), deviceGeneration: 1, completed })); const initialSubmissionMs = performance.now() - submitted;
  source.release();
  state.details = { scene: sceneId, ticks: frozen.ticks, seconds: ticks * QUANTUM_SECONDS, width: 600, height: 375, fieldRevision, sourceRevision: uploaded.metadata.sourceRevision,
    gridDims: grid.dims, dxMetres: grid.dxMetres, bandMetres: grid.bandMetres, certificate: uploaded.metadata.certificate, look, budget, densityMs, redistanceMs, initialSubmissionMs,
    sourceVolumeMetres3: snapshot.count * snapshot.particleVolumeMetres3, integratedDensityMetres3: density.density.reduce((sum, v) => sum + v, 0) * grid.dxMetres ** 3,
    thresholdVolumeMetres3: grid.values.reduce((sum, v) => sum + Number(v < 0), 0) * grid.dxMetres ** 3, residentFieldBytes: uploaded.residentBytes };
  let measuring = false;
  state.measure = async count => {
    if (measuring || !Number.isSafeInteger(count) || count < 1 || count > 30) throw new Error('Measure 1–30 frozen rendering submissions'); measuring = true;
    try { const times = { current: [] as number[], world: [] as number[] }; await device.queue.onSubmittedWorkDone();
      for (const kind of ['current', 'world'] as const) for (let i = -2; i < count; i++) {
        const at = performance.now(), encoder = device.createCommandEncoder();
        if (kind === 'current') renderCurrent(encoder); else { const lease = must(uploaded.field.acquire()); renderWorld(encoder, must(lease.read())); lease.release(); }
        device.queue.submit([encoder.finish()]); await device.queue.onSubmittedWorkDone(); if (i >= 0) times[kind].push(performance.now() - at);
      } return times;
    } finally { measuring = false; }
  };
  state.diagnostics = async () => {
    const diagnostics = await world.diagnostics(), lease = must(uploaded.field.acquire()), field = must(lease.read());
    if (field.storage.kind !== 'texture') throw new Error('Expected texture');
    const [nx, ny, nz] = grid.dims, bytesPerRow = Math.ceil(nx * 4 / 256) * 256, readback = device.createBuffer({ size: bytesPerRow * ny * nz, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    try { const encoder = device.createCommandEncoder(); encoder.copyTextureToBuffer({ texture: field.storage.texture }, { buffer: readback, bytesPerRow, rowsPerImage: ny }, [...grid.dims]); device.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ); must(lease.read()); const data = new Float32Array(readback.getMappedRange()); let maxError = 0;
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) maxError = Math.max(maxError, Math.abs(data[(z * ny + y) * bytesPerRow / 4 + x] - grid.values[(z * ny + y) * nx + x]));
      readback.unmap(); const samplerParity = await checkSampler(device, grid, lease);
      return { ...diagnostics, samplerParity, fieldParity: { nodes: grid.values.length, maxError } };
    } finally { lease.release(); if (readback.mapState === 'mapped') readback.unmap(); readback.destroy(); }
  };
  output.textContent = JSON.stringify(state.details, null, 2); status.textContent = `Instantané figé / Frozen snapshot · ${ticks} quanta · aucun pas pendant le rendu / no render-time stepping`;
  button.disabled = false; button.addEventListener('click', async () => { button.disabled = true; try { const times = await state.measure!(10); output.textContent = JSON.stringify({ ...state.details, submissionMilliseconds: times, note: 'Encodage + attente, charge concurrente ; pas un coût exclusif GPU / Encoding + wait, concurrent load; not exclusive GPU time' }, null, 2); } finally { button.disabled = false; } });
  addEventListener('pagehide', () => { uploaded.field.dispose(); reference.dispose(); world.dispose(); sim.dispose(); currentContext.unconfigure(); worldContext.unconfigure(); });
  state.ready = true;
})().catch(error => { state.errors.push(String(error)); status.textContent = `Échec du prototype / Prototype failed: ${String(error)}`; status.setAttribute('role', 'alert'); console.error(error); });
