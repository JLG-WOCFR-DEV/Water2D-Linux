#!/usr/bin/env node
import { chromium } from 'playwright';
import { gridOrderReference } from './gridOrderReference.mjs';
import { installStableGridDiagnostic } from './stableGridDiagnostic.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const stableGrid = process.argv[7] === 'stable-grid';
const base = process.argv[2] || 'http://127.0.0.1:4200';
const output = process.argv[3] || '/tmp/water-clock';
const scenes = process.argv[4] ? [process.argv[4]] : ['rest', 'impact', 'duck'];
const substepsOverride = process.argv[5] ? Number(process.argv[5]) : null;
if (substepsOverride !== null && ![1, 2, 3, 4].includes(substepsOverride)) throw new Error('sous-pas audit invalide');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: false, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
const report = { createdAt: new Date().toISOString(), browser: browser.version(), base, scope: 'controlled callback timestamps; hardware GPU; 10 simulated seconds',
  substepsOverride, gridOrdering: stableGrid ? 'diagnostic sorted cell IDs' : 'production heapsort after atomic scatter', thresholds: { seconds: 1e-6, fluidCenter: 2, bodyCenter: 3, meanEnergyRelative: 0.1, meanEnergyFloor: 2, waveRmsRelative: 0.1, waveRmsFloor: 0.05, guideEnergyRatio: 1.05 }, cases: [], comparisons: [], failures: [] };
const rms = values => Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
function valid(snapshot, initial, time) {
  const p = snapshot.physical, h = snapshot.health, g = snapshot.guide;
  assert(h.ready && !h.fatalGpuError && !h.rendererError && !h.simulationError && !h.queuePending, 'GPU health');
  assert(!p.readError && p.finitePositions && p.finiteVelocities && p.finiteBodies && p.outsideDomain === 0 && p.particleCount === initial.physical.particleCount, 'physical state');
  assert(g.finite && snapshot.wave.every(Number.isFinite) && snapshot.bodyPack.flat().every(Number.isFinite), 'finite wave/body');
  assert(Math.abs(h.simulationElapsedTime - initial.health.simulationElapsedTime - time) < 1e-6, 'PBF elapsed');
  assert(Math.abs(g.elapsedSeconds - initial.guide.elapsedSeconds - time) < 1e-6, 'guide elapsed');
  assert(Math.abs(h.simulationElapsedTime - g.elapsedSeconds) < 1e-6, 'PBF/guide mismatch');
  assert(snapshot.clock.droppedSeconds < 1e-6 && snapshot.clock.pendingSeconds < 1e-6, 'unexpected clock loss');
}
function compare(ref, current) {
  return current.snapshots.map((s, index) => {
    const r = ref.snapshots[index];
    const centerError = dist(s.physical.centerOfMass, r.physical.centerOfMass);
    const bodyError = Math.max(0, ...s.bodyPack.map((p, i) => dist(p.slice(0, 3), r.bodyPack[i].slice(0, 3))));
    const meanEnergy = s.physical.kineticEnergy / s.physical.particleCount, referenceEnergy = r.physical.kineticEnergy / r.physical.particleCount;
    const energyError = Math.abs(meanEnergy - referenceEnergy), waveError = rms(s.wave.map((v, i) => v - r.wave[i]));
    const energyLimit = Math.max(2, Math.abs(referenceEnergy) * 0.1), waveLimit = Math.max(0.05, rms(r.wave) * 0.1);
    return { time: index + 1, centerError, bodyError, energyError, energyLimit, waveError, waveLimit,
      passed: centerError <= 2 && bodyError <= 3 && energyError <= energyLimit && waveError <= waveLimit };
  });
}
try {
  for (const scene of scenes) {
    let reference;
    for (const [hz, repetition] of (process.argv[6] === 'repeat-only' ? [[60, 1], [60, 2]] : [[60, 1], [60, 2], [30, 1], [15, 1]])) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
      if (stableGrid) await context.addInitScript(installStableGridDiagnostic);
      await context.addInitScript(() => {
        window.__clockDevices = [];
        const request = GPUAdapter.prototype.requestDevice;
        GPUAdapter.prototype.requestDevice = async function(...args) {
          const device = await request.apply(this, args);
          const record = { createdAt: performance.now(), destroyedAt: null, stack: null, lost: null };
          window.__clockDevices.push(record);
          const destroy = device.destroy.bind(device);
          device.destroy = () => { record.destroyedAt = performance.now(); record.stack = new Error('device.destroy').stack; destroy(); };
          device.lost.then(info => { record.lost = { reason: info.reason, message: info.message }; });
          return device;
        };
        let seed = 0x20260906;
        Math.random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
      });
      const page = await context.newPage(), errors = [], resources = [], pending = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      page.on('response', response => { if (response.url().startsWith(base)) pending.push((async () => {
        const bytes = await response.body(); resources.push({ path: new URL(response.url()).pathname, status: response.status(), sha256: createHash('sha256').update(bytes).digest('hex') });
      })()); });
      const entry = { scene, hz, repetition, snapshots: [], resources };
      try {
        const url = new URL(base); url.search = 'mode=3d&renderer=ssfr&preset=med&pcount=4000&cameraangle=close&selftest=1&warmup=180&visible=1';
        await page.goto(url.href);
        await page.waitForFunction(() => window.__done === true, null, { timeout: 60000 });
        if (substepsOverride !== null) await page.evaluate(value => {
          const input = document.getElementById('o_sub'); input.value = String(value); input.dispatchEvent(new Event('input'));
        }, substepsOverride);
        entry.substeps = await page.locator('#o_sub').inputValue();
        await page.evaluate(scene => window.__clockAudit.prepare(scene), scene);
        entry.initial = await page.evaluate(() => window.__clockAudit.snapshot());
        for (let second = 1; second <= 10; second++) {
          const times = Array.from({ length: hz }, (_, i) => ((second - 1) * hz + i + 1) * 1000 / hz);
          await page.evaluate(times => window.__clockAudit.advance(times), times);
          const snapshot = await page.evaluate(() => window.__clockAudit.snapshot());
          valid(snapshot, entry.initial, second); entry.snapshots.push(snapshot);
        }
        if (!reference) reference = entry;
        else {
          const samples = compare(reference, entry), passed = samples.every(s => s.passed);
          report.comparisons.push({ scene, hz, repetition, samples, passed });
          if (!passed) report.failures.push(`${scene}/${hz}/${repetition}: trajectory mismatch`);
        }
        if (substepsOverride === null && scene === scenes[0] && hz === 60 && repetition === 1) {
          report.gridOrderReference = await page.evaluate(gridOrderReference);
          assert(report.gridOrderReference.every(r => r.passed), 'grid ordering reference');
          report.guideReference = await page.evaluate(() => window.__clockAudit.guideReference());
          for (const r of report.guideReference) {
            assert(Math.abs(r.coarseSeconds - 10) < 1e-6 && Math.abs(r.fineSeconds - 10) < 1e-6, 'reference elapsed');
            for (const c of r.checkpoints) {
              c.rmsError = rms(c.coarse.map((v, i) => v - c.fine[i])); c.limit = Math.max(0.05, rms(c.fine) * 0.1);
              c.passed = c.finite && c.rmsError <= c.limit && Math.max(c.coarseEnergy, c.fineEnergy) <= 1.05 * r.initialEnergy;
              if (!c.passed) report.failures.push(`guide-reference/${r.kind}/${c.time}`);
            }
          }
        }
        entry.screenshot = `${scene}-${hz}-${repetition}.png`;
        await page.screenshot({ path: `${output}/${entry.screenshot}` });
        await Promise.all(pending);
        assert(!errors.length && resources.every(r => r.status === 200 && !/^\/(src|@vite|@id)\//.test(r.path)), 'browser/production resources');
        if (stableGrid) {
          entry.grid = await page.evaluate(() => window.__readGridOrdering());
          assert(!entry.grid.overflow, 'stable-grid cell overflow');
        }
        entry.devices = await page.evaluate(() => window.__clockDevices);
        entry.ok = true;
      } catch (error) {
        entry.ok = false; entry.error = String(error);
        try { entry.failureState = await page.evaluate(() => ({ health: window.__gpuHealth?.(), boot: window.__bootState, devices: window.__clockDevices })); } catch {}
        report.failures.push(`${scene}/${hz}/${repetition}: ${error}`);
      } finally { report.cases.push(entry); await context.close(); }
      console.error(`${scene}/${hz}/${repetition}: ${entry.ok ? 'captured' : entry.error}`);
      await writeFile(`${output}/progress.json`, JSON.stringify(report, null, 2) + '\n');
      if (!entry.ok) throw new Error(entry.error);
    }
  }
} catch (error) { report.error = String(error); }
finally { await browser.close(); }
report.passed = report.failures.length === 0 && !report.error;
await writeFile(`${output}/REPORT.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, failures: report.failures }));
process.exitCode = report.passed ? 0 : 1;
