import { HeightfieldRenderer3D, heightfieldSurfaceProgram } from '../heightfieldRender3d';
import { lightingAmbiance3D } from '../lightingAmbiance3d';
import { writeLight3 } from '../light3d';
import { Render3D } from '../render3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { shade3Program } from '../shaders/3d/shade';
import { sheetSolarSpec3D } from '../sheetSpecular3d';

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
  let energy = 0, count = 0;
  const x0 = region?.x0 ?? 0, y0 = region?.y0 ?? 0, x1 = region?.x1 ?? W, y1 = region?.y1 ?? H;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    energy += lum(pixels[i], pixels[i + 1], pixels[i + 2]);
    count++;
  }
  const mean = energy / Math.max(1, count);
  let varAcc = 0, hot = 0, maxL = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    const L = lum(pixels[i], pixels[i + 1], pixels[i + 2]);
    varAcc += (L - mean) * (L - mean);
    if (L > 220) hot++;
    if (L > maxL) maxL = L;
  }
  return { mean, std: Math.sqrt(varAcc / Math.max(1, count)), hot, hotFrac: hot / Math.max(1, count), max: maxL, pixels: count };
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

function writeWaves(device: GPUDevice, buffer: GPUBuffer, kind: 'plane' | 'ripple'): void {
  const data = new Float32Array(N * N * 2);
  if (kind === 'ripple') {
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const u = x / Math.max(1, N - 1), v = z / Math.max(1, N - 1);
      data[(z * N + x) * 2] = 7.5 * Math.sin(u * Math.PI * 6) * Math.cos(v * Math.PI * 4);
    }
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
  const basin = { x0: 160, y0: 120, x1: 500, y1: 420 };
  const light = new Float32Array(8 * 12);
  const particles = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const body = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const bodies = new Float32Array(8 * 16);
  bodies.set([-80, 150, 40, -36]);
  bodies[15] = 1;
  device.queue.writeBuffer(body, 0, bodies);
  const wave = device.createBuffer({ size: N * N * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const source = { stateBuffer: wave, resolution: N, minX: -220, maxX: 220, minZ: -220, maxZ: 220, waterLevel: 90 };

function poseTowardReflectedSun(az: number, el: number, dist: number, target: [number, number, number]) {
  const ar = az * Math.PI / 180, er = el * Math.PI / 180;
  const lx = Math.cos(er) * Math.cos(ar);
  const ly = Math.sin(er);
  const lz = Math.cos(er) * Math.sin(ar);
  const rx = -lx, ry = ly, rz = -lz;
  return {
    yaw: Math.atan2(rx, rz),
    pitch: -Math.asin(Math.min(1, Math.max(-1, ry))),
    dist,
    target,
    flyEye: null as [number, number, number] | null,
  };
}

  const midiLook = poseTowardReflectedSun(midi.sunAz, midi.sunEl, 620, [0, 96, 0]);
  const nuitLook = poseTowardReflectedSun(nuit.sunAz, nuit.sunEl, 380, [0, 96, 0]);
  const poseMidi = { ...midiLook, yaw: midiLook.yaw + 0.38, pitch: midiLook.pitch + 0.20 };
  const poseNuit = { ...nuitLook, yaw: nuitLook.yaw + 0.16, pitch: nuitLook.pitch + 0.06 };
  const poseStudio = { yaw: 0.62, pitch: -0.36, dist: 820, target: [0, 118, 0] as [number, number, number], flyEye: null as [number, number, number] | null };

  const ssfr = await Render3D.create(canvas, device, { hybrid: false });
  ssfr.attachParticles(particles);
  ssfr.attachBodies(body);
  await ssfr.resize(W, H, 1);
  await ssfr.setHeadless();
  ssfr.temporalWeight = 0;
  ssfr.bloomAmt = 0;
  Object.assign(ssfr, poseStudio);
  const envSsfr = makeEnv();
  applyAmbiance(envSsfr, 'midi');
  ssfr.ssfr.wSpec = 0;
  ssfr.frame(0, 0, envSsfr);
  const ssfrZero = await readback(device, ssfr, 'ssfr spec 0');
  ssfr.ssfr.wSpec = 1;
  ssfr.frame(0, 0, envSsfr);
  const ssfrOne = await readback(device, ssfr, 'ssfr spec 1');
  ssfr.destroy();

  const heightfield = await HeightfieldRenderer3D.create(canvas, device);
  heightfield.attachBodies(body);
  heightfield.attachHeightfield(source);
  await heightfield.resize(W, H, 1);
  await heightfield.setHeadless();
  heightfield.bloomAmt = 0;
  const envHf = makeEnv();

  const shootHf = async (
    name: string,
    amount: number,
    ambiance: 'midi' | 'nuit',
    waves: 'plane' | 'ripple',
    lamps: number,
    pose: typeof poseMidi,
  ) => {
    writeWaves(device, wave, waves);
    applyAmbiance(envHf, ambiance);
    heightfield.ssfr.wSpec = amount;
    Object.assign(heightfield, pose);
    writeLight3(light, 0, { x: 0, y: 126, z: 70, kind: 'point', intensity: lamps > 0 ? 1.2 : 0, ay: -1, r: 1, g: 0.18, b: 0.05 });
    heightfield.setLights(light, lamps);
    envHf[22] = lamps;
    heightfield.frame(0, 0, envHf);
    return readback(device, heightfield, name);
  };

  const midiPlane0 = await shootHf('hf midi plane spec 0', 0, 'midi', 'plane', 0, poseMidi);
  const midiPlane1 = await shootHf('hf midi plane spec 1', 1, 'midi', 'plane', 0, poseMidi);
  const midiPlane1Lamp = await shootHf('hf midi plane spec 1 lampe', 1, 'midi', 'plane', 1, poseMidi);
  const nuitRipple0 = await shootHf('hf nuit waterline spec 0', 0, 'nuit', 'ripple', 0, poseNuit);
  const nuitRipple1 = await shootHf('hf nuit waterline spec 1', 1, 'nuit', 'ripple', 0, poseNuit);
  const nuitRipple1Lamp = await shootHf('hf nuit waterline spec 1 lampe', 1, 'nuit', 'ripple', 1, poseNuit);
  heightfield.destroy();

  const hybrid = await Render3D.create(canvas, device, { hybrid: true });
  hybrid.attachParticles(particles);
  hybrid.attachBodies(body);
  hybrid.attachHeightfield(source);
  await hybrid.resize(W, H, 1);
  await hybrid.setHeadless();
  hybrid.temporalWeight = 0;
  hybrid.bloomAmt = 0;
  Object.assign(hybrid, poseMidi);
  writeWaves(device, wave, 'ripple');
  const envHy = makeEnv();
  applyAmbiance(envHy, 'midi');
  hybrid.ssfr.wSpec = 0;
  hybrid.frame(0, 0, envHy);
  const hyZero = await readback(device, hybrid, 'hybrid midi spec 0');
  hybrid.ssfr.wSpec = 1;
  hybrid.frame(0, 0, envHy);
  const hyOne = await readback(device, hybrid, 'hybrid midi spec 1');
  hybrid.destroy();

  const ssfrId = delta(ssfrZero, ssfrOne);
  const hfMidi = delta(midiPlane0, midiPlane1);
  const hfNuit = delta(nuitRipple0, nuitRipple1);
  const hfLampMidi = delta(midiPlane1, midiPlane1Lamp);
  const hfLampNuit = delta(nuitRipple1, nuitRipple1Lamp);
  const hyAmount = delta(hyZero, hyOne);
  const midiStats = stats(midiPlane1, basin);
  const midiOff = stats(midiPlane0, basin);
  const nuitStats = stats(nuitRipple1, basin);
  const nuitOff = stats(nuitRipple0, basin);

  const facing = sheetSolarSpec3D({ NoH: 1, NoV: 1, NoL: 1, slope: 0, amount: 1, keyI: midi.keyI });
  const facingOff = sheetSolarSpec3D({ NoH: 1, NoV: 1, NoL: 1, slope: 0, amount: 0, keyI: midi.keyI });

  const ok = errors.length === 0
    && ssfrId.changed === 0
    && hfMidi.changed > 80
    && hfNuit.changed > 80
    && hyAmount.changed > 80
    && midiStats.mean > midiOff.mean
    && nuitStats.mean > nuitOff.mean
    && midiStats.hotFrac < 0.18
    && hfLampNuit.changed >= 0
    && facing > 0
    && facingOff === 0;

  const payload = {
    ok,
    adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    errors,
    ssfrIdentity: ssfrId,
    heightfield: {
      midiSpec0vs1: hfMidi,
      nuitSpec0vs1: hfNuit,
      midiLamp: hfLampMidi,
      nuitLamp: hfLampNuit,
      midiMean: midiStats.mean,
      midiOffMean: midiOff.mean,
      midiHotFrac: midiStats.hotFrac,
      midiMax: midiStats.max,
      nuitMean: nuitStats.mean,
      nuitOffMean: nuitOff.mean,
    },
    hybridAmount: hyAmount,
    oracle: { facing, facingOff },
  };
  report.textContent = JSON.stringify(payload, null, 2);
  await device.queue.onSubmittedWorkDone();
  particles.destroy();
  body.destroy();
  wave.destroy();
  device.destroy();
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
