import { Render3D } from '../render3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { writeLight3 } from '../light3d';
import { shade3Program } from '../shaders/3d/shade';
import { preferredLightHeight } from '../lightPlacement3d';

const report = document.querySelector('#report')!;
const W = 640, H = 480;
const tank = { min: [-220, 0, -220], max: [220, 300, 220] };

async function run() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU indisponible');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const compiled = await device.createShaderModule({ code: shade3Program }).getCompilationInfo();
  errors.push(...compiled.messages.filter(m => m.type === 'error').map(m => m.message));
  const shader = {
    hasCeilingGlow: shade3Program.includes('1.2 + lamps') || shade3Program.includes('raySphere(ro, rd, a.xyz, 8.0)'),
    hasLocalLights: shade3Program.includes('localLampDiffuse3D'),
  };

  const renderer = await Render3D.create(document.querySelector<HTMLCanvasElement>('#live')!, device, { hybrid: true });
  const particles = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  const body = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
  renderer.attachParticles(particles);
  renderer.attachBodies(body);
  await renderer.resize(W, H, 1);
  await renderer.setHeadless();
  renderer.yaw = 0;
  renderer.pitch = 0;
  renderer.dist = 90;
  renderer.target = [0, 118, 0];
  renderer.flyEye = [0, 118, -36];
  renderer.temporalWeight = 0;
  renderer.bloomAmt = 0;

  const env = new Float32Array(32);
  env.set([0, 240, -180, 0, -220, 0, -220, 1, 220, 300, 220, 0, 129, 59, 0, -1, 0, 0, 0, 0]);
  const light = new Float32Array(8 * 12);
  const preferred = preferredLightHeight(tank.min, tank.max, 90);

  const capture = async (name: string, intensity: number, y: number, count = 1) => {
    writeLight3(light, 0, {
      x: 0, y, z: 0, kind: 'point', intensity,
      ay: -1, r: 1, g: 0.96, b: 0.82,
    });
    renderer.setLights(light, count);
    env[22] = count;
    renderer.frame(0, 0, env);
    const stride = Math.ceil(W * 4 / 256) * 256;
    const readback = device.createBuffer({ size: stride * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: renderer.frameColorTex! }, { buffer: readback, bytesPerRow: stride }, [W, H]);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(readback.getMappedRange().slice(0));
    readback.unmap();
    readback.destroy();
    const pixels = new Uint8ClampedArray(W * H * 4);
    const bgra = renderer.format.startsWith('bgra');
    for (let y0 = 0; y0 < H; y0++) for (let x = 0; x < W; x++) {
      const s = y0 * stride + x * 4, d = (y0 * W + x) * 4;
      pixels[d] = bytes[s + (bgra ? 2 : 0)];
      pixels[d + 1] = bytes[s + 1];
      pixels[d + 2] = bytes[s + (bgra ? 0 : 2)];
      pixels[d + 3] = 255;
    }
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, W, H), 0, 0);
    const section = document.createElement('section'), title = document.createElement('h2'), image = document.createElement('img');
    title.textContent = name; image.alt = name; image.src = canvas.toDataURL();
    section.append(title, image);
    document.querySelector('#captures')!.append(section);
    return pixels;
  };

  const delta = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    let changed = 0, energy = 0, white = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 3) changed++;
      energy += d;
      if (a[i] > 220 && a[i + 1] > 220 && a[i + 2] > 220) white++;
    }
    return { changed, meanDelta: energy / (W * H * 3), white };
  };

  const none = await capture('sans lampe', 3, preferred, 0);
  const zero = await capture('intensité 0, hauteur préférée', 0, preferred);
  const three = await capture('intensité 3, hauteur préférée', 3, preferred);
  const ceiling = await capture('intensité 3, ancien plafond +80', 3, tank.max[1] + 80);
  const dZero = delta(zero, none);
  const dThree = delta(three, none);
  const dHeight = delta(three, ceiling);
  const ok = !shader.hasCeilingGlow && shader.hasLocalLights && dZero.changed === 0 && dZero.white === 0
    && dThree.changed > 100 && dHeight.changed > 100 && !errors.length;
  const payload = {
    ok, adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture },
    errors, shader, preferredHeight: preferred, oldCeiling: tank.max[1] + 80,
    extinction: dZero, lighting: dThree, heightChange: dHeight,
  };
  report.textContent = JSON.stringify(payload, null, 2);
  await device.queue.onSubmittedWorkDone();
  renderer.destroy();
  particles.destroy();
  body.destroy();
  device.destroy();
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
