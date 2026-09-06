#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = process.argv[2] || 'http://127.0.0.1:4200';
const output = process.argv[3] || '/tmp/water-stir';
const exe = process.argv[4] || process.env.CHROMIUM || (process.platform === 'linux' ? '/usr/bin/chromium' : undefined);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: exe, headless: false,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const AXIS = 120 * 8;
const report = {
  createdAt: new Date().toISOString(), browser: browser.version(), base,
  contract: { impulseTolerance: 0.02, energyRelative: 0.15, energyFloor: 2, center: 4 },
  cases: [], comparisons: [], failures: [], passed: false,
};
const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const assert = (condition, message) => { if (!condition) throw new Error(message); };

try {
  let reference;
  for (const [hz, repetition] of [[60, 1], [60, 2], [30, 1], [120, 1]]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage(), errors = [], resources = [], pending = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('response', response => { if (response.url().startsWith(base)) pending.push((async () => {
      const bytes = await response.body();
      resources.push({ path: new URL(response.url()).pathname, status: response.status(), sha256: createHash('sha256').update(bytes).digest('hex') });
    })()); });
    const entry = { hz, repetition, resources };
    try {
      const url = new URL(base);
      url.search = 'mode=3d&renderer=ssfr&preset=med&pcount=4000&cameraangle=close&selftest=1&warmup=180&visible=1';
      await page.goto(url.href);
      await page.waitForFunction(() => window.__done === true, null, { timeout: 60000 });
      entry.initial = await page.evaluate(() => window.__stirAudit.snapshot());
      const events = await page.evaluate(hz => window.__stirAudit.linear(0.5, 120, hz), hz);
      entry.command = await page.evaluate(({ events }) => window.__stirAudit.play(events, [1, 0, 0], [0, 1, 0]), { events });
      entry.final = await page.evaluate(() => window.__stirAudit.snapshot());
      const physical = entry.final.physical, initial = entry.initial.physical;
      assert(!errors.length, errors.join('\n'));
      assert(!physical.readError && physical.finitePositions && physical.finiteVelocities && physical.outsideDomain === 0, 'état physique');
      assert(physical.particleCount === initial.particleCount, 'perte de compte');
      const impulseError = Math.abs(entry.command.impulse[0] - AXIS) / AXIS;
      assert(impulseError <= 0.02, `impulsion ${entry.command.impulse[0]} hors ±2 %`);
      entry.impulseError = impulseError;
      if (hz === 60 && repetition === 1) reference = entry;
      else if (reference) {
        const energyError = Math.abs(physical.kineticEnergy / physical.particleCount
          - reference.final.physical.kineticEnergy / reference.final.physical.particleCount);
        const energyLimit = Math.max(2, Math.abs(reference.final.physical.kineticEnergy / reference.final.physical.particleCount) * 0.15);
        const centerError = dist(physical.centerOfMass, reference.final.physical.centerOfMass);
        const comparison = { hz, repetition, energyError, energyLimit, centerError,
          passed: energyError <= energyLimit && centerError <= 4 };
        report.comparisons.push(comparison);
        assert(comparison.passed, `réponse physique ${hz} Hz hors contrat`);
      }
      report.cases.push(entry);
    } catch (error) {
      entry.error = String(error);
      report.failures.push(entry);
      throw error;
    } finally {
      await Promise.allSettled(pending);
      await context.close();
    }
  }
  report.passed = report.failures.length === 0;
} catch (error) { report.error = String(error); }
finally { await browser.close(); }
await writeFile(`${output}/REPORT.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, error: report.error }));
process.exitCode = report.passed ? 0 : 1;
