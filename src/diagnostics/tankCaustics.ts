import { HeightfieldRenderer3D, heightfieldSurfaceProgram } from '../heightfieldRender3d';
import { causticSunFade3D, lightingAmbiance3D } from '../lightingAmbiance3d';
import { writeLight3 } from '../light3d';
import { Render3D } from '../render3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { shade3Program } from '../shaders/3d/shade';

const report = document.querySelector('#report')!;
const W = 640, H = 480;
const midi = lightingAmbiance3D('midi');
const nuit = lightingAmbiance3D('nuit');
const N = 32;

type Pixels = Uint8ClampedArray;

function lum(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function applyAmbiance(env: Float32Array, id: 'midi' | 'nuit'): void {
  const lights = id === 'nuit' ? nuit : midi;
  env[12] = lights.sunAz;
  env[13] = lights.sunEl;
  env[16] = lights.keyI;
  env[17] = lights.fillI;
}

function stats(pixels: Pixels, region?: { x0: number; y0: number; x1: number; y1: number }) {
  let energy = 0, count = 0, red = 0;
  const x0 = region?.x0 ?? 0, y0 = region?.y0 ?? 0, x1 = region?.x1 ?? W, y1 = region?.y1 ?? H;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    energy += lum(pixels[i], pixels[i + 1], pixels[i + 2]);
    red += pixels[i];
    count++;
  }
  const mean = energy / Math.max(1, count);
  let varAcc = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    const d = lum(pixels[i], pixels[i + 1], pixels[i + 2]) - mean;
    varAcc += d * d;
  }
  return { mean, std: Math.sqrt(varAcc / Math.max(1, count)), red: red / Math.max(1, count), pixels: count };
}

function delta(a: Pixels, b: Pixels) {
  let changed = 0, energy = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    if (d > 3) changed++;
    energy += d;
  }
  return { changed, meanDelta: energy / (W * H * 3) };
}

async function readback(
  device: GPUDevice,
  renderer: { frameColorTex: GPUTexture | null; format: GPUTextureFormat },
  name: string,
): Promise<Pixels> {
  const stride = Math.ceil(W * 4 / 256) * 256;
  const read = device.createBuffer({ size: stride * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: renderer.frameColorTex! }, { buffer: read, bytesPerRow: stride }, [W, H]);
  device.queue.submit([encoder.finish()]);
  await read.mapAsync(GPUMapMode.READ);
  const bytes = new Uint8Array(read.getMappedRange().slice(0));
  read.unmap();
  read.destroy();
  const pixels = new Uint8ClampedArray(W * H * 4);
  const bgra = renderer.format.startsWith('bgra');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const s = y * stride + x * 4, d = (y * W + x) * 4;
    pixels[d] = bytes[s + (bgra ? 2 : 0)];
    pixels[d + 1] = bytes[s + 1];
    pixels[d + 2] = bytes[s + (bgra ? 0 : 2)];
    pixels[d + 3] = 255;
  }
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, W, H), 0, 0);
  const section = document.createElement('section');
  const title = document.createElement('h2');
  const image = document.createElement('img');
  title.textContent = name;
  image.alt = name;
  image.src = canvas.toDataURL();
  section.append(title, image);
  document.querySelector('#captures')!.append(section);
  return pixels;
}

function writeWaves(device: GPUDevice, buffer: GPUBuffer, strength: number): void {
  const data = new Float32Array(N * N * 2);
  const c = (N - 1) / 2;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const dx = x - c, dz = z - c;
    data[(z * N + x) * 2] = strength * Math.exp(-(dx * dx + dz * dz) / 18);
  }
  device.queue.writeBuffer(buffer, 0, data);
}

function makeEnv(): Float32Array<ArrayBuffer> {
  const env = new Float32Array(32);
  env.set([0, 240, -180, 0, -220, 0, -220, 1, 220, 300, 220, 0, 129, 59, 0, -1, 1, 0.42, 0, 0]);
  env[20] = 1;
  return env;
}

async function run() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU indisponible');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const compiled = await Promise.all([
    device.createShaderModule({ code: shade3Program }).getCompilationInfo(),
    device.createShaderModule({ code: heightfieldSurfaceProgram }).getCompilationInfo(),
  ]);
  for (const info of compiled) {
    errors.push(...info.messages.filter(m => m.type === 'error').map(m => m.message));
  }
  const canvas = document.querySelector<HTMLCanvasElement>('#live')!;
  const basin = { x0: 180, y0: 160, x1: 460, y1: 400 };
  const light = new Float32Array(8 * 12);
  const particles = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const body = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const bodies = new Float32Array(8 * 16);
  bodies.set([-80, 150, 40, -36]);
  bodies[15] = 1;
  device.queue.writeBuffer(body, 0, bodies);
  const wave = device.createBuffer({ size: N * N * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const source = { stateBuffer: wave, resolution: N, minX: -220, maxX: 220, minZ: -220, maxZ: 220, waterLevel: 90 };

  const ssfr = await Render3D.create(canvas, device, { hybrid: false });
  ssfr.attachParticles(particles);
  ssfr.attachBodies(body);
  await ssfr.resize(W, H, 1);
  await ssfr.setHeadless();
  ssfr.temporalWeight = 0;
  ssfr.bloomAmt = 0;
  ssfr.yaw = 0.62;
  ssfr.pitch = -0.36;
  ssfr.dist = 820;
  ssfr.target = [0, 118, 0];
  const envSsfr = makeEnv();
  applyAmbiance(envSsfr, 'midi');
  ssfr.ssfr.wCaustics = 0;
  ssfr.frame(0, 0, envSsfr);
  const ssfrZero = await readback(device, ssfr, 'ssfr amount 0');
  ssfr.ssfr.wCaustics = 1;
  ssfr.frame(0, 0, envSsfr);
  const ssfrOne = await readback(device, ssfr, 'ssfr amount 1');
  ssfr.destroy();

  const heightfield = await HeightfieldRenderer3D.create(canvas, device);
  heightfield.attachBodies(body);
  heightfield.attachHeightfield(source);
  await heightfield.resize(W, H, 1);
  await heightfield.setHeadless();
  heightfield.bloomAmt = 0;
  heightfield.yaw = 0.62;
  heightfield.pitch = -0.36;
  heightfield.dist = 820;
  heightfield.target = [0, 118, 0];
  const envHf = makeEnv();

  const shootHf = async (name: string, amount: number, ambiance: 'midi' | 'nuit', dip: number, lamps: number) => {
    writeWaves(device, wave, dip);
    applyAmbiance(envHf, ambiance);
    heightfield.ssfr.wCaustics = amount;
    writeLight3(light, 0, { x: 0, y: 126, z: 70, kind: 'point', intensity: lamps > 0 ? 1.2 : 0, ay: -1, r: 1, g: 0.18, b: 0.05 });
    heightfield.setLights(light, lamps);
    envHf[22] = lamps;
    heightfield.frame(0, 0, envHf);
    return readback(device, heightfield, name);
  };

  const planarMidi = await shootHf('hf plane midi 1', 1, 'midi', 0, 0);
  const dipMidi0 = await shootHf('hf creux midi 0', 0, 'midi', 22, 0);
  const dipMidi1 = await shootHf('hf creux midi 1', 1, 'midi', 22, 0);
  const dipNuit1 = await shootHf('hf creux nuit 1', 1, 'nuit', 22, 0);
  const dipNuitLamp = await shootHf('hf creux nuit lampe', 1, 'nuit', 22, 1);
  heightfield.destroy();

  const hybrid = await Render3D.create(canvas, device, { hybrid: true });
  hybrid.attachParticles(particles);
  hybrid.attachBodies(body);
  hybrid.attachHeightfield(source);
  await hybrid.resize(W, H, 1);
  await hybrid.setHeadless();
  hybrid.temporalWeight = 0;
  hybrid.bloomAmt = 0;
  hybrid.yaw = 0.62;
  hybrid.pitch = -0.36;
  hybrid.dist = 820;
  hybrid.target = [0, 118, 0];
  writeWaves(device, wave, 22);
  const envHy = makeEnv();
  applyAmbiance(envHy, 'midi');
  hybrid.ssfr.wCaustics = 0;
  hybrid.frame(0, 0, envHy);
  const hyZero = await readback(device, hybrid, 'hybrid creux midi 0');
  hybrid.ssfr.wCaustics = 1;
  hybrid.frame(0, 0, envHy);
  const hyOne = await readback(device, hybrid, 'hybrid creux midi 1');
  hybrid.destroy();

  const ssfrId = delta(ssfrZero, ssfrOne);
  const hfAmount = delta(dipMidi0, dipMidi1);
  const hfNight = delta(dipMidi1, dipNuit1);
  const hfDipVsPlane = delta(planarMidi, dipMidi1);
  const lamp = delta(dipNuit1, dipNuitLamp);
  const hyAmount = delta(hyZero, hyOne);
  const planeStats = stats(planarMidi, basin);
  const dipStats = stats(dipMidi1, basin);
  const nuitStats = stats(dipNuit1, basin);
  const midiStats = stats(dipMidi1, basin);
  const lampStats = stats(dipNuitLamp, basin);
  const nuitOnly = stats(dipNuit1, basin);

  const ok = errors.length === 0
    && ssfrId.changed === 0
    && hfAmount.changed > 400
    && hyAmount.changed > 200
    && hfDipVsPlane.changed > 400
    && dipStats.std > planeStats.std
    && nuitStats.mean < midiStats.mean * 0.85
    && hfNight.changed > 8000
    && lamp.changed > 80
    && lampStats.red > nuitOnly.red
    && causticSunFade3D(midi.sunEl, midi.keyI) > 0.99
    && causticSunFade3D(nuit.sunEl, nuit.keyI) < 0.08;

  const payload = {
    ok,
    adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    errors,
    fade: {
      midi: causticSunFade3D(midi.sunEl, midi.keyI),
      nuit: causticSunFade3D(nuit.sunEl, nuit.keyI),
    },
    ssfrIdentity: ssfrId,
    heightfield: {
      amount0vs1: hfAmount,
      dipVsPlane: hfDipVsPlane,
      midiVsNuit: hfNight,
      planarStd: planeStats.std,
      dipStd: dipStats.std,
      midiMean: midiStats.mean,
      nuitMean: nuitStats.mean,
      lamp,
      lampRed: lampStats.red,
      nuitRed: nuitOnly.red,
    },
    hybridAmount: hyAmount,
  };
  report.textContent = JSON.stringify(payload, null, 2);
  await device.queue.onSubmittedWorkDone();
  particles.destroy();
  body.destroy();
  wave.destroy();
  device.destroy();
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
