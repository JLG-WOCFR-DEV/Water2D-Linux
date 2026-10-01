import { HeightfieldRenderer3D } from '../heightfieldRender3d';
import { gpuDeviceDescriptor } from '../renderSafety';
import { writeLight3 } from '../light3d';
import { shade3Program } from '../shaders/3d/shade';

const report = document.querySelector('#report')!;
const W = 640, H = 480;
async function run() {
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('WebGPU indisponible');
  const device = await adapter.requestDevice(gpuDeviceDescriptor(adapter));
  const errors: string[] = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  const sharedShader = await device.createShaderModule({ code: shade3Program }).getCompilationInfo();
  errors.push(...sharedShader.messages.filter(m => m.type === 'error').map(m => m.message));
  const renderer = await HeightfieldRenderer3D.create(document.querySelector<HTMLCanvasElement>('#live')!, device);
  await renderer.resize(W, H, 1); await renderer.setHeadless();
  const wave = device.createBuffer({ size: 32 * 32 * 8, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const body = device.createBuffer({ size: 8 * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const bodies = new Float32Array(8 * 16); bodies.set([-100, 180, 0, -36]); bodies[15] = 1;
  device.queue.writeBuffer(body, 0, bodies); renderer.attachBodies(body);
  const source = { stateBuffer: wave, resolution: 32, minX: -220, maxX: 220, minZ: -220, maxZ: 220, waterLevel: 90 };
  renderer.attachHeightfield(source);
  const env = new Float32Array(32);
  env.set([0, 240, -180, 0, -220, 0, -220, 1, 220, 220, 220, 0, 129, 59, 0, -1, 0, 0, 0, 0]);
  env[22] = 1;
  const light = new Float32Array(8 * 12);
  const results = [];
  const capture = async (name: string, intensity: number, variant = 'point') => {
    const aimed = renderer.ssfr.view === 7;
    const sign = variant === 'spot-up' ? -1 : 1;
    writeLight3(light, 0, { x: renderer.ssfr.view === 7 ? -150 : 0, y: 220, z: renderer.ssfr.view === 7 ? -200 : 70, kind: variant.startsWith('spot') ? 'spot' : 'point', intensity,
      ay: (aimed ? -130 : -1) * sign, ax: aimed ? 150 * sign : 0, az: aimed ? 200 * sign : 0, r: 1, g: .08, b: .03, cone: 45 });
    renderer.setLights(light, variant === 'removed' ? 0 : 1);
    renderer.frame(0, 0, env);
    const stride = Math.ceil(W * 4 / 256) * 256;
    const readback = device.createBuffer({ size: stride * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: renderer.frameColorTex! }, { buffer: readback, bytesPerRow: stride }, [W, H]);
    device.queue.submit([encoder.finish()]); await readback.mapAsync(GPUMapMode.READ);
    const bytes = new Uint8Array(readback.getMappedRange().slice(0)); readback.unmap(); readback.destroy();
    const pixels = new Uint8ClampedArray(W * H * 4);
    const bgra = renderer.format.startsWith('bgra');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const s = y * stride + x * 4, d = (y * W + x) * 4;
      pixels[d] = bytes[s + (bgra ? 2 : 0)]; pixels[d + 1] = bytes[s + 1]; pixels[d + 2] = bytes[s + (bgra ? 0 : 2)]; pixels[d + 3] = 255;
    }
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    canvas.getContext('2d')!.putImageData(new ImageData(pixels, W, H), 0, 0);
    const section = document.createElement('section'), title = document.createElement('h2'), image = document.createElement('img');
    title.textContent = name; image.alt = name; image.src = canvas.toDataURL(); section.append(title, image); document.querySelector('#captures')!.append(section);
    return pixels;
  };
  const delta = (a: Uint8ClampedArray, b: Uint8ClampedArray, region?: { x: number; y: number; radius: number }) => {
    let changed = 0, energy = 0, red = 0, green = 0, blue = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (region && Math.hypot((i / 4) % W - region.x, Math.floor(i / 4 / W) - region.y) > region.radius) continue;
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 3) changed++; energy += d; red += a[i] - b[i]; green += a[i + 1] - b[i + 1]; blue += a[i + 2] - b[i + 2];
    }
    return { changed, meanDelta: energy / (W * H * 3), red, green, blue };
  };
  for (const scene of ['floor', 'body', 'water', 'water-specular']) {
    source.waterLevel = scene.startsWith('water') ? 90 : -60; env[20] = scene === 'body' ? 1 : 0;
    renderer.ssfr.view = scene === 'water-specular' ? 7 : 0;
    const zero = await capture(scene + ' — 0', 0);
    const one = await capture(scene + ' — 1', 1);
    const three = await capture(scene + ' — 3', 3);
    const off = await capture(scene + ' — extinction', 0);
    const removed = await capture(scene + ' — suppression', 3, 'removed');
    const down = await capture(scene + ' — spot bas', 3, 'spot-down');
    const up = await capture(scene + ' — spot haut', 3, 'spot-up');
    const d1 = delta(one, zero), d3 = delta(three, zero), dOff = delta(off, zero), dRemoved = delta(removed, zero), dSpot = delta(down, up);
    const cam = renderer._camBasis(), toBody = [-100 - cam.eye[0], 180 - cam.eye[1], 0 - cam.eye[2]];
    const dot = (v: number[]) => v.reduce((sum, value, i) => sum + value * toBody[i], 0);
    const depth = dot(cam.fwd), focal = H / 2 / Math.tan(25 * Math.PI / 180);
    const region = { x: W / 2 + dot(cam.right) / depth * focal, y: H / 2 - dot(cam.up) / depth * focal, radius: 8 };
    const bodyRegion = scene === 'body' ? { ...region, delta: delta(three, zero, region) } : null;
    results.push({ scene, intensity1: d1, intensity3: d3, extinction: dOff, removed: dRemoved, aimChange: dSpot,
      bodyRegion,
      ok: d1.changed > 100 && d3.meanDelta > d1.meanDelta && d3.red > d3.green && d3.red > d3.blue && dOff.changed === 0 && dRemoved.changed === 0 && dSpot.changed > 100 && (!bodyRegion || bodyRegion.delta.changed > 20) });
    report.textContent = JSON.stringify({ running: true, results }, null, 2);
  }
  await device.queue.onSubmittedWorkDone();
  report.textContent = JSON.stringify({ ok: results.every(r => r.ok) && !errors.length, adapter: { vendor: adapter.info.vendor, architecture: adapter.info.architecture }, errors, fixedTime: 0, waveSteps: 0, results }, null, 2);
  renderer.destroy(); wave.destroy(); body.destroy(); device.destroy();
}
run().catch(error => { report.textContent = JSON.stringify({ ok: false, error: String(error) }); });
