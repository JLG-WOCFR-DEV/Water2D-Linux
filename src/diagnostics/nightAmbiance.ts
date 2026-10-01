import { HeightfieldRenderer3D } from '../heightfieldRender3d';
import { lightingAmbiance3D, lightingSkyScale3D } from '../lightingAmbiance3d';
import { writeLight3 } from '../light3d';
import { Render3D } from '../render3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { shade3Program } from '../shaders/3d/shade';

const report = document.querySelector('#report')!;
const W = 640, H = 480;
const midi = lightingAmbiance3D('midi');
const nuit = lightingAmbiance3D('nuit');

type Pixels = Uint8ClampedArray;

function applyAmbiance(env: Float32Array, id: 'midi' | 'nuit'): void {
  const lights = id === 'nuit' ? nuit : midi;
  env[12] = lights.sunAz;
  env[13] = lights.sunEl;
  env[16] = lights.keyI;
  env[17] = lights.fillI;
}

function lum(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function stats(pixels: Pixels, region?: { x0: number; y0: number; x1: number; y1: number }) {
  let energy = 0, count = 0, white = 0, nonzero = 0;
  const x0 = region?.x0 ?? 0, y0 = region?.y0 ?? 0, x1 = region?.x1 ?? W, y1 = region?.y1 ?? H;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * W + x) * 4;
    const L = lum(pixels[i], pixels[i + 1], pixels[i + 2]);
    energy += L;
    count++;
    if (L > 3) nonzero++;
    if (pixels[i] > 220 && pixels[i + 1] > 220 && pixels[i + 2] > 220) white++;
  }
  return { mean: energy / Math.max(1, count), white, nonzero, pixels: count };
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

function judge(
  midiPx: Pixels, nuitPx: Pixels, none: Pixels, zero: Pixels, one: Pixels, three: Pixels,
) {
  const sky = { x0: 0, y0: 0, x1: W, y1: 90 };
  const basin = { x0: 180, y0: 160, x1: 460, y1: 400 };
  const midiSky = stats(midiPx, sky), nuitSky = stats(nuitPx, sky);
  const midiBasin = stats(midiPx, basin), nuitBasin = stats(nuitPx, basin);
  const midiAll = stats(midiPx), nuitAll = stats(nuitPx);
  const lamp0 = delta(zero, none);
  const lamp1 = delta(one, none);
  const lamp3 = delta(three, none);
  const oneStats = stats(one, basin);
  const ok = midiSky.mean > nuitSky.mean * 2.2
    && nuitSky.mean < midiSky.mean * 0.45
    && nuitBasin.mean < midiBasin.mean * 0.72
    && nuitAll.nonzero > 800
    && delta(midiPx, nuitPx).changed > 20000
    && lamp0.changed === 0
    && lamp1.changed > 200
    && lamp3.meanDelta > lamp1.meanDelta
    && oneStats.white < oneStats.pixels * 0.08;
  return {
    ok,
    midi: { all: midiAll, sky: midiSky, basin: midiBasin },
    nuit: { all: nuitAll, sky: nuitSky, basin: nuitBasin },
    midiVsNuit: delta(midiPx, nuitPx),
    extinction: lamp0,
    lamp1,
    lamp3,
    lamp1White: oneStats.white,
  };
}

async function run() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU indisponible');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const compiled = await device.createShaderModule({ code: shade3Program }).getCompilationInfo();
  errors.push(...compiled.messages.filter(m => m.type === 'error').map(m => m.message));
  const canvas = document.querySelector<HTMLCanvasElement>('#live')!;
  const light = new Float32Array(8 * 12);
  const results: Record<string, unknown>[] = [];

  const captureEngine = async (
    engine: string,
    renderer: Render3D | HeightfieldRenderer3D,
    extra: (env: Float32Array) => void,
  ) => {
    await renderer.resize(W, H, 1);
    await renderer.setHeadless();
    renderer.yaw = 0.62;
    renderer.pitch = -0.36;
    renderer.dist = 820;
    renderer.target = [0, 118, 0];
    if (renderer instanceof Render3D) {
      renderer.temporalWeight = 0;
      renderer.bloomAmt = 0;
    } else {
      renderer.bloomAmt = 0;
    }
    const env = new Float32Array(32);
    env.set([0, 240, -180, 0, -220, 0, -220, 1, 220, 300, 220, 0, 129, 59, 0, -1, 1, 0.42, 0, 0]);
    extra(env);
    const shoot = async (name: string, ambiance: 'midi' | 'nuit', intensity: number, count: number, immersed: boolean) => {
      applyAmbiance(env, ambiance);
      writeLight3(light, 0, { x: 0, y: 126, z: 70, kind: 'point', intensity, ay: -1, r: 1, g: 0.18, b: 0.05 });
      renderer.setLights(light, count);
      env[22] = count;
      renderer.flyEye = immersed ? [0, 42, 8] : null;
      extra(env);
      renderer.frame(0, 0, env);
      return readback(device, renderer, name);
    };
    const overheadMidi = await shoot(`${engine} dessus midi`, 'midi', 0, 0, false);
    const overheadNuit = await shoot(`${engine} dessus nuit`, 'nuit', 0, 0, false);
    const none = await shoot(`${engine} nuit sans lampe`, 'nuit', 3, 0, false);
    const zero = await shoot(`${engine} nuit intensité 0`, 'nuit', 0, 1, false);
    const one = await shoot(`${engine} nuit intensité 1`, 'nuit', 1, 1, false);
    const three = await shoot(`${engine} nuit intensité 3`, 'nuit', 3, 1, false);
    const immersedMidi = await shoot(`${engine} immergé midi`, 'midi', 0, 0, true);
    const immersedNuit = await shoot(`${engine} immergé nuit`, 'nuit', 0, 0, true);
    const immersedOne = await shoot(`${engine} immergé nuit 1`, 'nuit', 1, 1, true);
    const overhead = judge(overheadMidi, overheadNuit, none, zero, one, three);
    const immersed = {
      midiVsNuit: delta(immersedMidi, immersedNuit),
      lamp: delta(immersedOne, immersedNuit),
      midi: stats(immersedMidi),
      nuit: stats(immersedNuit),
    };
    const ok = overhead.ok && immersed.midiVsNuit.changed > 8000 && immersed.lamp.changed > 80
      && immersed.nuit.mean < immersed.midi.mean * 0.85;
    results.push({ engine, ok, overhead, immersed });
    renderer.destroy();
  };

  const particles = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const body = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const bodies = new Float32Array(8 * 16);
  bodies.set([-80, 150, 40, -36]);
  bodies[15] = 1;
  device.queue.writeBuffer(body, 0, bodies);

  for (const hybrid of [true, false]) {
    const renderer = await Render3D.create(canvas, device, { hybrid });
    renderer.attachParticles(particles);
    renderer.attachBodies(body);
    await captureEngine(hybrid ? 'hybrid' : 'ssfr', renderer, env => { env[20] = 1; });
  }

  const heightfield = await HeightfieldRenderer3D.create(canvas, device);
  const wave = device.createBuffer({ size: 32 * 32 * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  heightfield.attachBodies(body);
  heightfield.attachHeightfield({
    stateBuffer: wave, resolution: 32, minX: -220, maxX: 220, minZ: -220, maxZ: 220, waterLevel: 90,
  });
  await captureEngine('heightfield', heightfield, env => { env[20] = 1; });

  const ok = results.every(r => r.ok === true) && !errors.length;
  const payload = {
    ok,
    adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    errors,
    skyScale: {
      midi: lightingSkyScale3D(midi.sunEl, midi.keyI),
      nuit: lightingSkyScale3D(nuit.sunEl, nuit.keyI),
    },
    results,
  };
  report.textContent = JSON.stringify(payload, null, 2);
  await device.queue.onSubmittedWorkDone();
  particles.destroy();
  body.destroy();
  wave.destroy();
  device.destroy();
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
