/**
 * Fluid view (src/next/liquid/smoothView.ts): the same batches, whole and in pieces, must give the same water to the bit,
 * with gestures arriving while pieces wait and across a rewind. Then a held view: from an unmoved camera it must be the
 * picture of the finished water, although the solver is in the middle of the next batch.
 *
 *   node scripts/smooth-view-check.mjs --url http://127.0.0.1:4394 [--scenes debordement,bocal-rond:high]
 */
import { launchHeadless } from './headless-gpu.mjs';
import { acquire, defaultLockPath, release } from './gpu-lock.mjs';

const value = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const url = value('url', 'http://127.0.0.1:4394');
const scenes = value('scenes', 'debordement,lacher-balle,canard:high').split(',');
const TICKS = 90;

const lock = defaultLockPath();
for (let waited = 0; !acquire(lock, 'smooth-view-check', { ttlMinutes: 15 }).ok; waited++) {
  if (waited > 1800) throw new Error('The GPU stayed busy');
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
const browser = await launchHeadless();
let failed = false;
try {
  for (const item of scenes) {
    const [scene, tier = 'default'] = item.split(':');
    const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
    page.on('pageerror', (error) => console.log('ERR', String(error).slice(0, 300)));
    await page.goto(`${url}/?tier=${tier}&paused=1&dynamicScale=0#/play/${scene}`);
    await page.waitForFunction(() => globalThis.__water2dDev?.runtime?.status().phase === 'ready', null, {
      timeout: 120_000,
    });
    const result = await page.evaluate(async (ticks) => {
      const { runtime, renderer } = globalThis.__water2dDev,
        sim = runtime.sim,
        done = () => sim.device.queue.onSubmittedWorkDone();
      runtime.setOpening([]);
      runtime.benchFrame(0); // the page's own loop stops drawing
      const errors = [];
      sim.device.addEventListener('uncapturederror', (event) =>
        errors.push(event.error.message.slice(0, 200)),
      );
      const hash = async (data) =>
        [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
          .slice(0, 6)
          .map((v) => v.toString(16).padStart(2, '0'))
          .join('');
      const state = async () => {
        const s = await sim.snapshot();
        return `${await hash(s.particles)} ${await hash(s.bodies)}`;
      };
      const tank = sim.layout.tank,
        middle = tank.min.map((v, a) => (v + tank.max[a]) / 2);
      const gesture = (tick) => {
        if (tick % 12 === 4) sim.impulse([middle[0], middle[1], middle[2]], 0.05, [0.6, 0.2, -0.3]);
        if (tick === 40) sim.setGravity([1.5, -9.7, 0]);
        if (tick === 60) sim.setGravity([0, -9.81, 0]);
      };
      const start = sim.cursor();
      // A gesture reaches the solver between two batches of two; in pieces, it is asked while the first one waits.
      const play = async (inPieces) => {
        for (let q = 0; q < ticks; q += 2) {
          if (inPieces) {
            sim.holdQuanta(2);
            sim.submitPieces(1 + (q % 5));
            gesture(q + 2);
            while (sim.waitingPieces.length) sim.submitPieces(3);
          } else {
            const encoder = sim.device.createCommandEncoder();
            sim.encodeQuanta(encoder, 2);
            sim.device.queue.submit([encoder.finish()]);
            gesture(q + 2);
          }
          if (q % 16 === 0) await done();
        }
      };
      await play(false);
      const whole = await state();
      const back = () => sim.restoreCursor(start);
      const restored = back();
      if (!restored.ok) return { error: restored.detail };
      await play(true);
      const pieces = await state();
      // A rewind asked while pieces wait.
      sim.holdQuanta(2);
      sim.submitPieces(2);
      back();
      await play(true);
      const rewound = await state();

      // Held view (the objects carry on without it): same camera, solver in the middle of a batch.
      const pixels = async (held, middleOfBatch) => {
        const width = 320,
          height = 200,
          target = sim.device.createTexture({ size: [width, height], format: 'rgba8unorm', usage: 0x11 }),
          read = sim.device.createBuffer({ size: 1280 * height, usage: 0x9 }),
          encoder = sim.device.createCommandEncoder(),
          m = runtime.camera.matrices(width / height, 0.01, 20);
        if (middleOfBatch) {
          sim.holdQuanta(2);
          sim.submitPieces(Math.floor(sim.waitingPieces.length * 0.7));
        }
        renderer.stepSeconds = 0;
        renderer.restartFrameCount();
        const particles = sim.particleView();
        renderer.render(encoder, target.createView(), width, height, particles,
          { view: m.view, proj: m.proj, eye: runtime.camera.eye, near: 0.01, far: 20 },
          runtime.options.scene.tank.bounds, runtime.options.scene.tank.wallThicknessMetres,
          sim.bodyView(), sim.surfaceView(), runtime.renderGravity, 'rgba8unorm', held); // prettier-ignore
        encoder.copyTextureToBuffer({ texture: target }, { buffer: read, bytesPerRow: 1280 }, [
          width,
          height,
        ]);
        runtime.device.queue.submit([encoder.finish()]); // the card's own queue: the waiting pieces stay
        await read.mapAsync(1);
        return new Uint8Array(read.getMappedRange().slice(0));
      };
      renderer.holdViews = true;
      const finished = await pixels(false, false),
        held = await pixels(true, true),
        rebuilt = await pixels(false, false),
        differ = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
      return {
        whole,
        pieces,
        rewound,
        kinds: new Set(sim.waitingPieces).size,
        heldDiffers: differ(finished, held),
        movedOn: differ(finished, rebuilt),
        errors,
      };
    }, TICKS);
    const ok =
      result.whole === result.pieces &&
      result.whole === result.rewound &&
      result.heldDiffers === 0 &&
      result.movedOn > 0 &&
      result.errors.length === 0;
    failed ||= !ok;
    console.log(ok ? 'OK    ' : 'FAILED', item, JSON.stringify(result));
    await page.close();
  }
} finally {
  await browser.close();
  release(lock, 'smooth-view-check');
}
process.exit(failed ? 1 : 0);
