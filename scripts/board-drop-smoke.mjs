#!/usr/bin/env node
/**
 * Surfboard drop and bubble regression on the hardware WebGPU adapter.
 *
 * Replays the reference drop of PLAN-CORRECTIONS-2026-12-01.md (6,000
 * particles, board released 37 units above the water at vy = -160, vz = 138,
 * rolled ±25°) and an open tap. It checks the crown at contact, the air shed
 * by the plunging rail, the board floating after the drop, and floating
 * bubbles held at the water surface directly above them.
 *
 * Usage: node scripts/board-drop-smoke.mjs [base URL] [--measure]
 * --measure prints every value and skips the assertions.
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { hardwareAdapterProblem, webgpuLaunchOptions } from './webgpuLaunch.mjs';

const args = process.argv.slice(2);
const base = (args.find(arg => !arg.startsWith('--')) ?? 'http://127.0.0.1:4484').replace(/\/$/, '');
const measureOnly = args.includes('--measure');
const { adapter: _adapter, ...launch } = webgpuLaunchOptions({});
const browser = await chromium.launch(launch);
const errors = [];

const quantile = (values, p) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.round(p * (sorted.length - 1)))] : NaN;
};

async function openAquarium(seed) {
  const page = await browser.newPage({ viewport: { width: 640, height: 420 } });
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text().slice(0, 200)); });
  page.on('pageerror', error => errors.push(error.message.slice(0, 200)));
  await page.addInitScript(seed => {
    let x = 2463534242 + seed * 7919;
    Math.random = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  }, seed);
  await page.goto(`${base}/?mode=3d&renderer=ssfr&pcount=6000&cameraangle=close`);
  await page.waitForFunction(() => window.__gpuHealth?.()?.frameCount >= 2, null, { timeout: 90_000 });
  const problem = hardwareAdapterProblem(await page.evaluate(() => {
    const info = window.__gpuAdapter?.info;
    return info ? { vendor: info.vendor, architecture: info.architecture, description: info.description,
      isFallbackAdapter: info.isFallbackAdapter } : null;
  }));
  if (problem) throw new Error(problem);
  await page.evaluate(() => document.querySelector('#o_pause').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const sim = window.__simRef();
    window.smokeSim = sim;
    window.smokeRead = sim.device.createBuffer({ size: sim.wwBuf.size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    // Live whitewater records [x, y, z, life, vx, vy, vz, type] and the body.
    window.smokeStep = async ticks => {
      if (ticks > 0) await window.__ink3D.advance(ticks);
      await sim.syncTelemetry();
      const encoder = sim.device.createCommandEncoder();
      encoder.copyBufferToBuffer(sim.wwBuf, 0, window.smokeRead, 0, sim.wwBuf.size);
      sim.device.queue.submit([encoder.finish()]);
      await window.smokeRead.mapAsync(GPUMapMode.READ);
      const data = new Float32Array(window.smokeRead.getMappedRange());
      const records = [];
      let finite = true;
      for (let k = 0; k < data.length / 8; k++) {
        const rec = data.subarray(8 * k, 8 * k + 8);
        if (!rec.every(Number.isFinite)) { finite = false; continue; }
        if (rec[3] > 0.02) records.push([k, ...rec]);
      }
      window.smokeRead.unmap();
      const body = window.smokeBody;
      return { records, finite, level: sim.measuredWaterLevel,
        body: body ? { p: [body.x, body.y, body.z], v: [body.vx, body.vy, body.vz], q: [body.qx, body.qy, body.qz, body.qw] } : null };
    };
  });
  return page;
}

const rotate = ([x, y, z, w], [vx, vy, vz]) => {
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const isUnderwater = type => type > 2.99 && type < 3.45;
const isFloating = type => type > 2.04 && type < 2.5;

async function boardDrop(seed, rollDegrees) {
  const page = await openAquarium(seed);
  await page.evaluate(async rollDegrees => {
    const sim = window.smokeSim;
    sim.tap.on = false; sim.pour = null; sim.bodies.length = 0; sim._bodyDirty = true; sim.clearRocks(); sim.wwScale = 0;
    await window.__ink3D.reset(1);
    await window.__ink3D.advance(65);
    await sim.syncTelemetry();
    const body = sim.dropBody(2, 0, sim.measuredWaterLevel + 37, -19);
    const roll = rollDegrees * Math.PI / 180;
    Object.assign(body, { vy: -160, vz: 138, qz: Math.sin(roll / 2), qw: Math.cos(roll / 2) });
    sim.wwScale = 1;
    window.smokeBody = body;
  }, rollDegrees);
  let impact = null, crown = null, rest = null, finite = true;
  const births = new Map();
  const firstSlots = new Set();
  const tagView = new DataView(new ArrayBuffer(4));
  for (let t = 0; t <= 130; t++) {
    const state = await page.evaluate(ticks => window.smokeStep(ticks), t === 0 ? 0 : 1);
    finite &&= state.finite;
    const rim = state.records.filter(r => r[8] < 0);
    if (impact === null && rim.length) {
      impact = t;
      // Crown points going more to the side of the board than along it, once
      // the share carried by the board's own glide is removed.
      const forward = rotate(state.body.q, [0, 0, 1]);
      const along = Math.hypot(forward[0], forward[2]) > 1e-3 ? [forward[0], forward[2]].map(v => v / Math.hypot(forward[0], forward[2])) : [0, 1];
      const sideways = rim.filter(r => {
        const vx = r[5] - 0.62 * state.body.v[0], vz = r[7] - 0.62 * state.body.v[2];
        const a = Math.abs(vx * along[0] + vz * along[1]), s = Math.abs(-vx * along[1] + vz * along[0]);
        return s > a;
      }).length;
      for (const r of rim) firstSlots.add(r[0]);
      const openEnds = rim.filter(r => {
        tagView.setFloat32(0, r[8]);
        return ((tagView.getUint32(0) >>> 16) & 0xfff) === r[0];
      }).length;
      const lowSide = rim.filter(r => (r[1] - state.body.p[0]) * rollDegrees < 0).length;
      crown = { points: rim.length, sideways, openEnds, lowSide, extended: false };
    } else if (crown && t <= impact + 5 && rim.some(r => !firstSlots.has(r[0]))) {
      crown.extended = true;
    }
    const seen = new Set();
    for (const r of state.records) {
      if (!isUnderwater(r[8])) continue;
      seen.add(r[0]);
      const near = Math.hypot(r[1] - state.body.p[0], r[3] - state.body.p[2]) < 60;
      if (!births.has(r[0]) && r[4] > 1.15 && near) births.set(r[0], { t0: t, end: null });
    }
    for (const [slot, birth] of births) if (birth.end === null && !seen.has(slot)) birth.end = t;
    if (t === 130) {
      // About two seconds after release, the board floats at rest.
      const up = rotate(state.body.q, [0, 1, 0]);
      rest = {
        aboveLevel: state.body.p[1] - state.level,
        tiltDegrees: Math.acos(Math.min(1, Math.abs(up[1]))) * 180 / Math.PI,
        speed: Math.hypot(...state.body.v),
      };
    }
  }
  await page.close();
  const list = [...births.values()];
  const under = list.map(b => ((b.end ?? 131) - b.t0) / 60);
  const at150 = list.filter(b => b.t0 <= impact + 9 && (b.end === null || b.end > impact + 9)).length;
  return { seed, rollDegrees, impact, crown, emitted: list.length, under150ms: at150, underSeconds: under, rest, finite };
}

async function tapBubbles() {
  const page = await openAquarium(1);
  await page.evaluate(async () => {
    const sim = window.smokeSim;
    sim.tap.on = false;
    await window.__ink3D.reset(1);
    await window.__ink3D.advance(90);
    sim.tap.on = true;
  });
  const floating = [], underwater = { n: 0, out: 0 };
  let finite = true;
  for (let t = 1; t <= 210; t++) {
    if (t === 151) await page.evaluate(() => { window.smokeSim.tap.on = false; });
    const state = await page.evaluate(ticks => window.smokeStep(ticks), 1);
    finite &&= state.finite;
    if (t < 90 || t % 10) continue;
    const snapshot = await page.evaluate(async () => {
      const sim = window.smokeSim, n = sim.N;
      const pos = sim.device.createBuffer({ size: n * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const alive = sim.device.createBuffer({ size: n * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
      const encoder = sim.device.createCommandEncoder();
      encoder.copyBufferToBuffer(sim.pvBuf, 0, pos, 0, n * 16);
      encoder.copyBufferToBuffer(sim.aliveBuf, 0, alive, 0, n * 4);
      sim.device.queue.submit([encoder.finish()]);
      await Promise.all([pos.mapAsync(GPUMapMode.READ), alive.mapAsync(GPUMapMode.READ)]);
      const p = new Float32Array(pos.getMappedRange()), a = new Uint32Array(alive.getMappedRange()), out = [];
      for (let i = 0; i < n; i++) if (a[i]) out.push(p[4 * i], p[4 * i + 1], p[4 * i + 2], 0);
      pos.destroy(); alive.destroy();
      return out;
    });
    // Water surface directly above a point: highest particle within 12 units
    // horizontally, plus half a spacing (as for the measured level).
    const surface = (x, z) => {
      let top = -Infinity;
      for (let i = 0; i < snapshot.length; i += 4) {
        if ((snapshot[i] - x) ** 2 + (snapshot[i + 2] - z) ** 2 < 144) top = Math.max(top, snapshot[i + 1]);
      }
      return top + 8;
    };
    for (const r of state.records) {
      const [, x, y, z, , , , , type] = r;
      if (isFloating(type)) floating.push(y - surface(x, z));
      else if (isUnderwater(type)) {
        const water = surface(x, z);
        if (!Number.isFinite(water)) continue;
        const radius = 0.5 + 5.5 * Math.min(1, Math.max(0, (type - 3) / 0.44));
        underwater.n++;
        if (y + radius > water + 4) underwater.out++;
      }
    }
  }
  await page.close();
  return {
    floating: floating.length,
    median: quantile(floating, 0.5),
    p90Abs: quantile(floating.map(Math.abs), 0.9),
    poking: underwater.n ? underwater.out / underwater.n : 0,
    underwater: underwater.n,
    finite,
  };
}

try {
  const drops = [];
  for (const rollDegrees of [25, -25]) for (const seed of [1, 2, 3]) drops.push(await boardDrop(seed, rollDegrees));
  const tap = await tapBubbles();
  for (const d of drops) {
    console.log(`roll ${d.rollDegrees} seed ${d.seed}: crown ${d.crown?.points} (${d.crown?.sideways} sideways, ${d.crown?.openEnds} ends, ${d.crown?.lowSide} low side, extended ${d.crown?.extended}), `
      + `rail bubbles ${d.emitted}, under water at 150 ms ${d.under150ms}, median under ${quantile(d.underSeconds, 0.5).toFixed(3)} s, `
      + `rest ${d.rest.aboveLevel.toFixed(1)} above level, tilt ${d.rest.tiltDegrees.toFixed(1)}°, speed ${d.rest.speed.toFixed(1)}`);
  }
  console.log(`tap: ${tap.floating} floating samples, median ${tap.median.toFixed(2)} from the water above, `
    + `|p90| ${tap.p90Abs.toFixed(2)}, poking ${(100 * tap.poking).toFixed(2)}% of ${tap.underwater}`);
  if (errors.length) console.log('errors', errors.slice(0, 5));
  if (!measureOnly) {
    assert.deepEqual(errors, []);
    // Thresholds from the 1 December GPU measurements on a GTX 1070, chosen
    // knowing them; see docs/reviews/2026-12-01-planche-bulles/README.md.
    // Measured: crown 28-30/32 sideways; 18-43 rail bubbles per plunge (means
    // 22 at +25° and 36 at -25°), 11-35 still under water at 150 ms, median
    // 0.15-0.20 s under; at rest 3.5-4.8 above the level, tilt 1.6-3.6°,
    // drift 12-16 units/s; under the tap, floating bubbles -0.63 from the
    // water above (|p90| 3.0) and 0.07% of underwater bubbles poking out.
    // Before the 1 December corrections: 5-9 rail bubbles, 0-4 under water at
    // 150 ms, median 0.10-0.15 s; floating bubbles +9.4 (|p90| 13.5), 4.4%.
    for (const d of drops) {
      assert(d.finite, 'non-finite whitewater record');
      assert(d.crown?.openEnds >= 2, 'the first sheet must have open ends');
      assert(d.crown.extended, 'the wetting front must emit further sections during entry');
      assert(d.crown.lowSide > d.crown.points / 2, 'first sheet must start on the plunging rail');
      assert(d.crown.sideways >= 0.75 * d.crown.points, 'the sheet must spread sideways');
      assert(d.emitted >= 12 && d.emitted <= 60, `rail bubbles: ${d.emitted}`);
      assert(d.under150ms >= 5, `rail bubbles still under water at 150 ms: ${d.under150ms}`);
      assert(quantile(d.underSeconds, 0.5) >= 0.12, 'rail bubbles surface too fast');
      assert(d.rest.aboveLevel >= 0 && d.rest.aboveLevel <= 9, `board height at rest: ${d.rest.aboveLevel}`);
      assert(d.rest.tiltDegrees <= 10, `board tilt at rest: ${d.rest.tiltDegrees}`);
      assert(d.rest.speed <= 40, `board speed at rest: ${d.rest.speed}`);
    }
    const mean = roll => drops.filter(d => d.rollDegrees === roll).reduce((s, d) => s + d.emitted, 0) / 3;
    assert(mean(25) >= 15 && mean(25) <= 45, `mean rail bubbles at +25°: ${mean(25)}`);
    assert(mean(-25) >= 15 && mean(-25) <= 45, `mean rail bubbles at -25°: ${mean(-25)}`);
    assert(tap.finite, 'non-finite whitewater record under the tap');
    assert(tap.floating > 1000, 'too few floating bubbles under the tap');
    assert(Math.abs(tap.median) <= 2, `floating bubbles from the water above: ${tap.median}`);
    assert(tap.p90Abs <= 5, `floating bubbles |p90|: ${tap.p90Abs}`);
    assert(tap.poking <= 0.01, `underwater bubbles poking out: ${tap.poking}`);
    console.log('board drop smoke passed');
  }
} finally {
  await browser.close();
}
