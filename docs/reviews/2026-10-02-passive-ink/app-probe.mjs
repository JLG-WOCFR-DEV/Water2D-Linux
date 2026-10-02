import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = fileURLToPath(new URL('.', import.meta.url));
const output = root + 'output/playwright/passive-ink/';
const base = (process.argv[2] || 'http://127.0.0.1:4186').replace(/\/$/, '');
async function sourceFiles(folder) {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = folder + '/' + entry.name;
    if (entry.isDirectory()) files.push(...(await sourceFiles(path)));
    else if (/\.(ts|wgsl)$/.test(entry.name)) files.push(path);
  }
  return files.sort();
}
const files = [
  ...(await sourceFiles(root + 'src')),
  fileURLToPath(import.meta.url),
  root + 'docs/contracts/fluid-material-ink-2026-10-02.md',
];
async function hashes() {
  return Object.fromEntries(
    await Promise.all(
      files.map(async (path) => [
        path.replace(root, ''),
        createHash('sha256')
          .update(await readFile(path))
          .digest('hex'),
      ]),
    ),
  );
}
const before = await hashes();
await mkdir(output, { recursive: true });
const report = {
  ok: false,
  base,
  startedAt: new Date().toISOString(),
  cases: [],
  pageErrors: [],
  gpuErrors: [],
  imageFiles: [],
  scope:
    'Actual 2D app, CPU/GPU 3200 and 12000; data transport only. No ink appearance or performance qualification.',
  instrumentation:
    'HMR disabled; uncaptured GPU error listeners. GPU concurrent-snapshot case delays one real staging map after it completed, then restores createBuffer.',
};
const check = (value, message) => {
  if (!value) throw Error(message);
};

function browserRuntimeState() {
  const sim = window.__simRef?.(),
    canvas = document.getElementById('c');
  const rect = canvas?.getBoundingClientRect();
  return {
    health: window.__gpuHealth?.(),
    boot: window.__bootState,
    sim: sim
      ? {
          W: sim.W,
          H: sim.H,
          N: sim.N,
          maxN: sim.maxN,
          gpu: Boolean(sim.gpu),
          materialEnabled: sim.materialEnabled,
          materialBusy: sim.materialBusy,
          materialNeedsFlush: sim.materialNeedsFlush,
        }
      : null,
    viewport: { width: innerWidth, height: innerHeight, devicePixelRatio },
    canvas: canvas
      ? {
          width: canvas.width,
          height: canvas.height,
          rect: rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
        }
      : null,
    modeControls: ['modebarMore', 'modebarSecondary', 'mode2d', 'mode3d'].map((id) => {
      const element = document.getElementById(id),
        bounds = element?.getBoundingClientRect();
      const style = element ? getComputedStyle(element) : null;
      return {
        id,
        exists: Boolean(element),
        hidden: element?.hidden,
        disabled: element?.disabled,
        expanded: element?.getAttribute('aria-expanded'),
        pressed: element?.getAttribute('aria-pressed'),
        display: style?.display,
        visibility: style?.visibility,
        rect: bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null,
      };
    }),
  };
}

function browserResizeSettled(size) {
  const sim = window.__simRef?.();
  return (
    sim &&
    innerWidth === size.width &&
    innerHeight === size.height &&
    Math.abs(sim.W - size.width) <= 8 * Number.EPSILON * Math.max(1, Math.abs(size.width)) &&
    Math.abs(sim.H - size.height) <= 8 * Number.EPSILON * Math.max(1, Math.abs(size.height)) &&
    !sim.materialBusy &&
    !window.__gpuHealth?.().queuePending
  );
}

// Runs inside the real application, using only its diagnostic handles and
// public simulation methods. Retained state is a Playwright JSHandle, not a
// production global or a replacement simulation.
async function appOperation({ operation, state, backend, count, urlInk, size }) {
  const assert = (value, message) => {
    if (!value) throw Error(message);
  };
  const hash = async (array) =>
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          array.buffer.slice(array.byteOffset, array.byteOffset + array.byteLength),
        ),
      ),
    )
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('');
  const health = () => {
    const h = window.__gpuHealth?.();
    assert(
      h?.ready && h.mode === '2d' && !h.fatalGpuError && !h.rendererError && !h.simulationError,
      'Unhealthy 2D app',
    );
    return h;
  };
  const success = (result) => {
    assert(result.ok, 'Material operation refused: ' + result.reason);
    return result;
  };
  const equal = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
  const cBits = (snapshot) => new Uint32Array(snapshot.concentrations.buffer);
  const validate = (snapshot) => {
    assert(snapshot.version === 1 && snapshot.dimension === 2, 'Snapshot version/dimension');
    assert(snapshot.material.byteLength === snapshot.capacity * 16, 'Canonical material stride');
    assert(snapshot.physical.length === snapshot.capacity * 4, 'Physical snapshot capacity');
    assert(snapshot.liveCount === snapshot.particleIds.length, 'Authoritative snapshot live count');
    assert(new Set(snapshot.particleIds).size === snapshot.liveCount, 'Duplicate particle ID');
    const bits = cBits(snapshot);
    let Q = 0;
    for (let i = 0; i < snapshot.liveCount; i++) {
      const c = snapshot.concentrations[i];
      assert(
        snapshot.particleIds[i] !== 0 && Number.isFinite(c) && c >= 0 && c <= 1,
        'Invalid live material',
      );
      assert(
        snapshot.material[i * 4] === snapshot.particleIds[i] &&
          snapshot.material[i * 4 + 1] === 0 &&
          snapshot.material[i * 4 + 2] === bits[i] &&
          snapshot.material[i * 4 + 3] === 0 &&
          snapshot.materialIds[i] === 0,
        'Material/ID alignment',
      );
      assert(snapshot.physical.subarray(i * 4, i * 4 + 4).every(Number.isFinite), 'Nonfinite physical state');
      Q += c;
    }
    assert(
      snapshot.material.subarray(snapshot.liveCount * 4).every((v) => v === 0),
      'Nonzero material tail',
    );
    assert(Q === snapshot.QLive, 'QLive differs from independent f64 sum');
    const l = snapshot.ledger,
      budget = l.initialQ + l.injectedQ + l.emittedQ + l.removedQ;
    assert(
      Math.abs(Q - (l.initialQ + l.injectedQ + l.emittedQ - l.removedQ)) <= 1e-6 * Math.max(1, budget),
      'Material balance',
    );
  };
  const summarize = async (snapshot) => {
    validate(snapshot);
    return {
      version: snapshot.version,
      epoch: snapshot.epoch,
      revision: snapshot.revision,
      dimension: snapshot.dimension,
      units: snapshot.units,
      capacity: snapshot.capacity,
      liveCount: snapshot.liveCount,
      spacing: snapshot.spacing,
      simulatedSeconds: snapshot.simulatedSeconds,
      QLive: snapshot.QLive,
      ledger: snapshot.ledger,
      profile: snapshot.profile,
      hashes: {
        physical: await hash(snapshot.physical),
        material: await hash(snapshot.material),
        particleIds: await hash(snapshot.particleIds),
        concentration: await hash(snapshot.concentrations),
      },
    };
  };
  const samePorters = (old, next) => {
    assert(
      next.epoch === old.epoch && next.liveCount === old.liveCount,
      'Unexpected epoch/population change',
    );
    const oldBits = cBits(old),
      nextBits = cBits(next);
    const previous = new Map(Array.from(old.particleIds, (id, i) => [id, oldBits[i]]));
    for (let i = 0; i < next.liveCount; i++)
      assert(previous.get(next.particleIds[i]) === nextBits[i], 'Concentration changed for particle ID');
    assert(next.QLive === old.QLive, 'Quantity changed without a source/sink');
  };
  const noAdvance = (old, next) => {
    assert(
      old.physicsTicks === next.physicsTicks && old.simulationElapsedTime === next.simulationElapsedTime,
      'Host advanced simulation while reserved/paused',
    );
  };

  if (operation === 'enable') {
    const sim = window.__simRef(),
      h = health();
    assert(h.paused && !h.queuePending, 'Activation requires paused idle app');
    assert(Boolean(sim.gpu) === (backend === 'gpu'), 'Wrong actual backend');
    assert(Boolean(sim.materialEnabled) === urlInk, 'URL activation state');
    sim.tap.on = false;
    sim.hole.w = 0;
    sim.mouse.active = false;
    // pcount is the primary fixture. A short spawn would invalidate the CAP
    // proof; never claim a nominal request as a genuinely populated snapshot.
    assert(sim.N === count, `Requested ${count} but live app reports ${sim.N}`);
    const profile = {
      schema: 1,
      speciesId: 1,
      reference: 'artistic-dilute',
      absorptionPerUnitAtReference: [0.04, 0.02, 0.01],
      diffusionPerSecond: 0,
    };
    const admission = success(await sim.enablePassiveInk(profile));
    const snapshot = await sim.readMaterialSnapshot();
    assert(snapshot.liveCount === count && snapshot.QLive === 0, 'Activation count/pure water');
    return {
      sim,
      profile,
      admission,
      last: snapshot,
      initial: snapshot,
      saved: snapshot,
      savedHashes: (await summarize(snapshot)).hashes,
      backend,
      count,
      viewport: [sim.W, sim.H],
    };
  }
  assert(state, 'Missing retained app state');
  const sim = state.sim;
  if (operation === 'summary')
    return { admission: state.admission, health: health(), snapshot: await summarize(state.last) };

  if (operation === 'inject') {
    const old = state.last,
      h0 = health(),
      index = Math.floor(old.liveCount / 2);
    const receipt = success(
      sim.addInk({
        epoch: old.epoch,
        center: [old.physical[index * 4], old.physical[index * 4 + 1]],
        radius: old.spacing * 3,
        dose01: 0.17,
      }),
    );
    success(await sim.flushMaterialCommands());
    const snapshot = await sim.readMaterialSnapshot(),
      h1 = health();
    assert(snapshot.QLive > old.QLive && snapshot.revision >= receipt.revision, 'Dose not applied');
    assert(equal(snapshot.physical, old.physical), 'Pause injection moved physical state');
    assert(equal(snapshot.particleIds, old.particleIds), 'Pause injection changed identities');
    assert(snapshot.simulatedSeconds === old.simulatedSeconds, 'Pause injection advanced backend time');
    noAdvance(h0, h1);
    state.last = snapshot;
    state.saved = snapshot;
    state.savedHashes = (await summarize(snapshot)).hashes;
    return {
      receipt,
      before: await summarize(old),
      after: await summarize(snapshot),
      healthBefore: h0,
      healthAfter: h1,
    };
  }

  if (operation === 'concurrent') {
    const old = state.last,
      h0 = health();
    let guard = { controlledMappingDelay: false },
      reads;
    if (sim.gpu) {
      const device = sim.device,
        originalCreate = device.createBuffer;
      let release,
        entered,
        picked = false,
        timer;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const mapped = new Promise((resolve) => {
        entered = resolve;
      });
      device.createBuffer = function (descriptor) {
        const buffer = originalCreate.call(device, descriptor);
        if (!picked && descriptor.usage & GPUBufferUsage.MAP_READ) {
          picked = true;
          const originalMap = buffer.mapAsync.bind(buffer);
          buffer.mapAsync = async (...args) => {
            await originalMap(...args);
            entered();
            await gate;
          };
        }
        return buffer;
      };
      const first = sim.readMaterialSnapshot();
      let second;
      try {
        await Promise.race([
          mapped,
          first.then(() => {
            throw Error('Snapshot map gate not observed');
          }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('Snapshot map gate timeout')), 30000);
          }),
        ]);
        clearTimeout(timer);
        device.createBuffer = originalCreate;
        assert(sim.materialBusy, 'Snapshot owner was not held through mapping');
        second = sim.readMaterialSnapshot();
        const beforeGuard = health(),
          tapAccumulator = sim.tap.acc;
        let refusal;
        try {
          sim.step(1 / 120);
        } catch (error) {
          refusal = { name: error.name, reason: error.reason, message: error.message };
        }
        assert(
          refusal && (refusal.name === 'MaterialBusyError' || refusal.reason === 'busy'),
          'Direct step not rejected under snapshot owner',
        );
        window.__benchmark2D.setPaused(false);
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        const afterGuard = health();
        noAdvance(beforeGuard, afterGuard);
        assert(sim.tap.acc === tapAccumulator, 'Busy host consumed emitter accumulator');
        window.__benchmark2D.setPaused(true);
        guard = {
          controlledMappingDelay: true,
          actualMapCompletedBeforeGate: true,
          observedAnimationFrames: 3,
          refusal,
          healthBefore: beforeGuard,
          healthAfter: afterGuard,
        };
      } finally {
        clearTimeout(timer);
        window.__benchmark2D.setPaused(true);
        device.createBuffer = originalCreate;
        release();
        reads = await Promise.allSettled([first, ...(second ? [second] : [])]);
      }
      for (const result of reads) if (result.status === 'rejected') throw result.reason;
      assert(reads.length === 2, 'Second concurrent snapshot missing');
      reads = reads.map((r) => r.value);
    } else reads = await Promise.all([sim.readMaterialSnapshot(), sim.readMaterialSnapshot()]);
    const [a, b] = reads;
    assert(
      a.physical.buffer !== b.physical.buffer &&
        a.material.buffer !== b.material.buffer &&
        a.concentrations.buffer !== b.concentrations.buffer,
      'Concurrent snapshots alias',
    );
    assert(
      equal(a.physical, b.physical) && equal(a.material, b.material),
      'Concurrent snapshots differ in pause',
    );
    assert(
      a.ledger.injectedQ === b.ledger.injectedQ &&
        a.ledger.removedQ === b.ledger.removedQ &&
        a.ledger.emittedQ === b.ledger.emittedQ,
      'Concurrent journal double counting',
    );
    noAdvance(h0, health());
    const saved = await summarize(state.saved);
    assert(
      JSON.stringify(saved.hashes) === JSON.stringify(state.savedHashes),
      'Previously returned snapshot changed',
    );
    // Mutating an owned result must not alter authoritative data or later reads.
    a.physical[0] += 10000;
    a.material[0] = 0;
    a.particleIds[0] = 0;
    a.concentrations[0] = 1;
    const fresh = await sim.readMaterialSnapshot();
    assert(
      equal(fresh.physical, b.physical) &&
        equal(fresh.material, b.material) &&
        equal(fresh.concentrations, b.concentrations),
      'Snapshot mutation leaked into owner',
    );
    samePorters(old, fresh);
    state.last = fresh;
    return {
      guard,
      firstAndSecondOwned: true,
      callerMutationIsolated: true,
      snapshot: await summarize(fresh),
      health: health(),
    };
  }

  if (operation === 'resetDuringRead') {
    assert(sim.gpu, 'Mapped reset witness requires the real GPU Sim');
    const old = state.last,
      h0 = health(),
      device = sim.device,
      originalCreate = device.createBuffer;
    let release,
      entered,
      picked = false,
      timer;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const mapped = new Promise((resolve) => {
      entered = resolve;
    });
    device.createBuffer = function (descriptor) {
      const buffer = originalCreate.call(device, descriptor);
      if (!picked && descriptor.usage & GPUBufferUsage.MAP_READ) {
        picked = true;
        const originalMap = buffer.mapAsync.bind(buffer);
        buffer.mapAsync = async (...args) => {
          await originalMap(...args);
          entered();
          await gate;
        };
      }
      return buffer;
    };
    // Attach rejection handlers before requesting reset; an expected stale
    // rejection is a measured result, never an unhandled application error.
    const pendingRead = sim.readMaterialSnapshot().then(
      (snapshot) => ({ ok: true, epoch: snapshot.epoch }),
      (error) => ({ ok: false, reason: error.reason, name: error.name, message: error.message }),
    );
    let pendingReset, resetResult, oldRead;
    try {
      await Promise.race([
        mapped,
        pendingRead.then(() => {
          throw Error('Reset witness map gate not observed');
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Reset witness map gate timeout')), 30000);
        }),
      ]);
      clearTimeout(timer);
      device.createBuffer = originalCreate;
      assert(sim.materialBusy, 'Reset witness snapshot owner not held');
      // This is the actual awaitable Sim reset, including generation
      // invalidation and the physical spawn after the old lease is released.
      pendingReset = sim.resetPassiveInkWater(1).then(
        () => ({ ok: true }),
        (error) => ({ ok: false, reason: error.reason, name: error.name, message: error.message }),
      );
      release();
      oldRead = await pendingRead;
      resetResult = await pendingReset;
    } finally {
      clearTimeout(timer);
      device.createBuffer = originalCreate;
      release();
      await pendingRead;
      if (pendingReset) await pendingReset;
    }
    assert(
      !oldRead.ok && ['stale', 'aborted'].includes(oldRead.reason),
      'Old mapped read published after reset invalidation',
    );
    assert(resetResult.ok, 'Real reset failed after old snapshot lease released');
    const clean = await sim.readMaterialSnapshot();
    assert(
      clean.epoch !== old.epoch &&
        clean.liveCount === state.count &&
        clean.QLive === 0 &&
        clean.simulatedSeconds === 0,
      'Reset during read did not publish clean physical/material generation',
    );
    assert(
      clean.ledger.injectedQ === 0 &&
        clean.ledger.emittedQ === 0 &&
        clean.ledger.removedQ === 0 &&
        clean.ledger.events.length === 0,
      'Old journal entered the reset epoch',
    );
    noAdvance(h0, health());
    const saved = await summarize(state.saved);
    assert(
      JSON.stringify(saved.hashes) === JSON.stringify(state.savedHashes),
      'Owned old copy changed during reset',
    );
    const index = Math.floor(clean.liveCount / 2);
    success(
      sim.addInk({
        epoch: clean.epoch,
        center: [clean.physical[index * 4], clean.physical[index * 4 + 1]],
        radius: clean.spacing * 3,
        dose01: 0.17,
      }),
    );
    success(await sim.flushMaterialCommands());
    state.last = await sim.readMaterialSnapshot();
    assert(state.last.QLive > 0, 'Playback fixture not reinjected after mapped reset');
    return {
      actualMapCompletedBeforeGate: true,
      oldEpoch: old.epoch,
      oldRead,
      resetResult,
      clean: await summarize(clean),
      reinjected: await summarize(state.last),
      savedCopyUnchanged: true,
      health: health(),
    };
  }

  if (operation === 'advance') {
    const old = state.last,
      snapshot = await sim.readMaterialSnapshot(),
      h = health();
    samePorters(old, snapshot);
    assert(snapshot.simulatedSeconds > old.simulatedSeconds, 'Playback did not advance backend');
    const saved = await summarize(state.saved);
    assert(
      JSON.stringify(saved.hashes) === JSON.stringify(state.savedHashes),
      'Old copy changed during playback',
    );
    state.last = snapshot;
    return { snapshot: await summarize(snapshot), health: h, savedCopyUnchanged: true };
  }

  if (operation === 'reset') {
    const old = state.last,
      snapshot = await sim.readMaterialSnapshot();
    assert(
      snapshot.epoch !== old.epoch && snapshot.QLive === 0 && snapshot.simulatedSeconds === 0,
      'UI reset did not publish a clean epoch',
    );
    assert(snapshot.liveCount === state.count, 'Reset changed requested population');
    const stale = sim.addInk({ epoch: old.epoch, center: [100, 100], radius: 20, dose01: 1 });
    assert(!stale.ok && stale.reason === 'stale', 'Old epoch dose accepted after UI reset');
    const index = Math.floor(snapshot.liveCount / 2);
    success(
      sim.addInk({
        epoch: snapshot.epoch,
        center: [snapshot.physical[index * 4], snapshot.physical[index * 4 + 1]],
        radius: snapshot.spacing * 3,
        dose01: 0.27,
      }),
    );
    success(await sim.flushMaterialCommands());
    state.last = await sim.readMaterialSnapshot();
    assert(state.last.QLive > 0, 'Resize fixture needs nonzero ink');
    return {
      previousEpoch: old.epoch,
      pureWater: await summarize(snapshot),
      stale,
      reinjected: await summarize(state.last),
      health: health(),
    };
  }

  if (operation === 'resize') {
    const old = state.last,
      snapshot = await sim.readMaterialSnapshot();
    samePorters(old, snapshot);
    assert(snapshot.simulatedSeconds === old.simulatedSeconds, 'Resize advanced time');
    // Main uses CSS viewport ratios; the CPU and GPU dimensions are multiplied
    // by those ratios in f64. Bound that rounding rather than require integer
    // equality after divide/multiply (DPR only scales renderer allocations).
    const dimensionBudget = size.map((value) => 8 * Number.EPSILON * Math.max(1, Math.abs(value)));
    assert(
      Math.abs(sim.W - size[0]) <= dimensionBudget[0] && Math.abs(sim.H - size[1]) <= dimensionBudget[1],
      'Actual app resize not applied within f64 dimension bound',
    );
    const factors = [sim.W / state.viewport[0], sim.H / state.viewport[1]];
    let maxPositionError = 0,
      moved = false;
    for (let i = 0; i < snapshot.liveCount; i++)
      for (let axis = 0; axis < 4; axis++) {
        const expected = old.physical[i * 4 + axis] * factors[axis % 2],
          actual = snapshot.physical[i * 4 + axis];
        const error = Math.abs(expected - actual);
        // Bound f32 scale quantization and multiplication; no geometry/optics oracle is relaxed.
        assert(
          error <= 4 * 2 ** -23 * Math.max(1, Math.abs(expected)),
          'Resize physical transform differs from f32 scale bound',
        );
        if (axis < 2) {
          maxPositionError = Math.max(maxPositionError, error);
          moved ||= actual !== old.physical[i * 4 + axis];
        }
      }
    assert(moved, 'Resize did not transform physical positions');
    state.last = snapshot;
    state.viewport = [sim.W, sim.H];
    return {
      requestedDimensions: size,
      physicalDimensions: state.viewport,
      dimensionBudget,
      factors,
      maxPositionError,
      snapshot: await summarize(snapshot),
      health: health(),
    };
  }

  if (operation === 'teardown') {
    let refusal;
    try {
      await sim.readMaterialSnapshot();
    } catch (error) {
      refusal = { name: error.name, reason: error.reason, message: error.message };
    }
    state.teardownRefusal = refusal;
    // A read rejects its Promise; a closed GPU owner uses DOMException
    // AbortError, while the CPU material layer reports MaterialError(aborted).
    assert(
      refusal && (refusal.reason === 'aborted' || refusal.name === 'AbortError'),
      'Old mode material owner remained readable or rejected without explicit cancellation',
    );
    const activation = await sim.enablePassiveInk(state.profile);
    assert(!activation.ok && activation.reason === 'aborted', 'Old material owner resurrected');
    return {
      oldEpoch: state.last.epoch,
      refusal,
      activation,
      boot: window.__bootState,
      health: window.__gpuHealth?.(),
    };
  }
  if (operation === 'returned') {
    const next = window.__simRef(),
      h = health();
    assert(next !== sim && !next.materialEnabled, '2D return retained the old material owner');
    assert(Boolean(next.gpu) === (state.backend === 'gpu'), 'Return changed CPU/GPU backend');
    let refusal;
    try {
      await next.readMaterialSnapshot();
    } catch (error) {
      refusal = { reason: error.reason, message: error.message };
    }
    assert(refusal?.reason === 'unsupported', '2D return was not default pure water');
    return {
      oldEpoch: state.last.epoch,
      newOwnerDistinct: true,
      materialEnabled: next.materialEnabled,
      refusal,
      health: h,
    };
  }
  throw Error('Unknown probe operation: ' + operation);
}

let browser, currentPage;
try {
  browser = await chromium.launch({ headless: false, args: ['--enable-unsafe-webgpu'] });
  report.browserVersion = browser.version();
  for (const backend of ['cpu', 'gpu'])
    for (const count of [3200, 12000]) {
      const name = `${backend}-${count}`,
        urlInk = count === 12000;
      const viewport = count === 12000 ? { width: 1800, height: 1600 } : { width: 1280, height: 900 };
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      let state;
      try {
        await context.exposeBinding('passiveInkProofGpuError', (_, message) =>
          report.gpuErrors.push({ case: name, message }),
        );
        await context.addInitScript(() => {
          const original = GPUAdapter.prototype.requestDevice;
          GPUAdapter.prototype.requestDevice = async function (...args) {
            const device = await original.apply(this, args);
            device.addEventListener('uncapturederror', (event) => {
              void window.passiveInkProofGpuError(event.error.message);
            });
            return device;
          };
        });
        const page = (currentPage = await context.newPage());
        page.on('pageerror', (error) =>
          report.pageErrors.push({ case: name, message: error.stack || error.message }),
        );
        page.on('console', (message) => {
          if (message.type() === 'error') report.pageErrors.push({ case: name, console: message.text() });
        });
        await page.route('**/@vite/client', (route) =>
          route.fulfill({ contentType: 'application/javascript', body: '' }),
        );
        const query = new URLSearchParams({ mode: '2d', pcount: String(count) });
        if (backend === 'cpu') query.set('cpu', '1');
        if (urlInk) query.set('passiveInk', '1');
        const entry = {
          name,
          backend,
          countRequested: count,
          viewport,
          urlInk,
          url: `${base}/?${query}`,
          steps: {},
        };
        report.cases.push(entry);
        process.stdout.write(`M1 app ${name}: boot\n`);
        await page.goto(entry.url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
          () => {
            const h = window.__gpuHealth?.();
            return (
              h?.fatalGpuError ||
              h?.rendererError ||
              h?.simulationError ||
              (h?.ready && window.__benchmark2D && window.__simRef)
            );
          },
          null,
          { timeout: 120000 },
        );
        await page.evaluate(() => window.__benchmark2D.setPaused(true));
        const idle = () =>
          page.waitForFunction(
            () => {
              const h = window.__gpuHealth?.(),
                sim = window.__simRef?.();
              return h?.paused && !h.queuePending && !sim?.materialBusy;
            },
            null,
            { timeout: 60000 },
          );
        await idle();
        entry.steps.fullWaterFixture = await page.evaluate(() => {
          const control = document.getElementById('o_water');
          if (!(control instanceof HTMLInputElement)) throw Error('Missing real water-fill control');
          const before = { liveCount: window.__simRef().N, health: window.__gpuHealth() };
          control.value = '100';
          control.dispatchEvent(new Event('input', { bubbles: true }));
          return { before, requestedPercent: Number(control.value) };
        });
        await idle();
        entry.steps.fullWaterFixture.after = await page.evaluate(() => ({
          liveCount: window.__simRef().N,
          health: window.__gpuHealth(),
        }));
        check(
          entry.steps.fullWaterFixture.after.liveCount === count,
          'Full-water UI reset did not populate the requested count',
        );
        check(
          entry.steps.fullWaterFixture.after.health.physicsTicks ===
            entry.steps.fullWaterFixture.before.health.physicsTicks &&
            entry.steps.fullWaterFixture.after.health.simulationElapsedTime ===
              entry.steps.fullWaterFixture.before.health.simulationElapsedTime,
          'Full-water fixture reset advanced paused host time',
        );
        state = await page.evaluateHandle(appOperation, { operation: 'enable', backend, count, urlInk });
        entry.steps.activation = await page.evaluate(appOperation, { operation: 'summary', state });
        entry.steps.pauseInjection = await page.evaluate(appOperation, { operation: 'inject', state });
        const pauseImage = output + `${name}-pause-injection.png`;
        await page.screenshot({ path: pauseImage });
        report.imageFiles.push(pauseImage);
        entry.steps.concurrent = await page.evaluate(appOperation, { operation: 'concurrent', state });
        await idle();
        if (backend === 'gpu') {
          entry.steps.resetDuringRead = await page.evaluate(appOperation, {
            operation: 'resetDuringRead',
            state,
          });
          await idle();
        }
        const stepBefore = await page.evaluate(() => window.__gpuHealth());
        await page.locator('#o_step').click();
        await page.waitForFunction(
          (ticks) => window.__gpuHealth?.().physicsTicks > ticks && !window.__gpuHealth().queuePending,
          stepBefore.physicsTicks,
          { timeout: 60000 },
        );
        await idle();
        entry.steps.singleStep = await page.evaluate(appOperation, { operation: 'advance', state });
        check(
          entry.steps.singleStep.health.physicsTicks === stepBefore.physicsTicks + 1,
          'UI Pas advanced more than one host tick',
        );
        const playBefore = entry.steps.singleStep.health;
        await page.locator('#o_pause').click();
        await page.waitForFunction(
          (ticks) => window.__gpuHealth?.().physicsTicks >= ticks + 3,
          playBefore.physicsTicks,
          { timeout: 60000 },
        );
        await page.locator('#o_pause').click();
        await idle();
        entry.steps.playback = await page.evaluate(appOperation, { operation: 'advance', state });
        process.stdout.write(`M1 app ${name}: playback checked, reset/resize\n`);
        const resetBefore = entry.steps.playback.health;
        await page.locator('#o_resetWater').click();
        await idle();
        entry.steps.reset = await page.evaluate(appOperation, { operation: 'reset', state });
        check(
          entry.steps.reset.health.physicsTicks === resetBefore.physicsTicks &&
            entry.steps.reset.health.simulationElapsedTime === resetBefore.simulationElapsedTime,
          'UI reset advanced paused host time',
        );
        const resized = { width: viewport.width + 100, height: viewport.height + 80 };
        entry.steps.resizeRequest = { target: resized, before: await page.evaluate(browserRuntimeState) };
        await page.setViewportSize(resized);
        try {
          await page.waitForFunction(browserResizeSettled, resized, { timeout: 60000 });
        } catch (error) {
          entry.steps.resizeWaitTimeout = await page.evaluate(browserRuntimeState);
          throw error;
        }
        await idle();
        entry.steps.resize = await page.evaluate(appOperation, {
          operation: 'resize',
          state,
          size: [resized.width, resized.height],
        });
        const resizeImage = output + `${name}-resized-data-only.png`;
        await page.screenshot({ path: resizeImage });
        report.imageFiles.push(resizeImage);
        // Keep the 3D teardown fixture bounded and clear URL opt-in so the return
        // explicitly tests the default new 2D owner, rather than reactivation.
        await page.evaluate(() => {
          const url = new URL(location.href);
          url.searchParams.set('pcount', '512');
          url.searchParams.delete('passiveInk');
          history.replaceState(null, '', url);
        });
        const teardownViewport = { width: 960, height: 720 };
        await page.setViewportSize(teardownViewport);
        try {
          await page.waitForFunction(browserResizeSettled, teardownViewport, { timeout: 60000 });
        } catch (error) {
          entry.teardownResizeWaitTimeout = await page.evaluate(browserRuntimeState);
          throw error;
        }
        await idle();
        entry.teardownFixture = {
          viewport: teardownViewport,
          requested3DParticles: 512,
          passiveInkUrlCleared: true,
        };
        const switchModeUi = async (id, label) => {
          const proof = { target: id, before: await page.evaluate(browserRuntimeState), openedMore: false };
          entry.steps[label] = proof;
          const target = page.locator('#' + id);
          if (!(await target.isVisible())) {
            // At 960 CSS px the real responsive chrome puts these controls
            // behind Modes, scène et réglages. Open its visible menu button.
            const more = page.locator('#modebarMore');
            check(await more.isVisible(), 'Mode control hidden without a visible menu trigger');
            check(
              (await more.getAttribute('aria-expanded')) !== 'true',
              'Expanded mode menu still hides target',
            );
            await more.click();
            proof.openedMore = true;
          }
          await target.waitFor({ state: 'visible' });
          check(await target.isEnabled(), 'Visible mode control disabled');
          proof.visibleControl = await page.evaluate(browserRuntimeState);
          const path = output + `${name}-${label}-visible-control.png`;
          await page.screenshot({ path });
          report.imageFiles.push(path);
          await target.click();
        };
        await switchModeUi('mode3d', 'to3DUI');
        await page.waitForFunction(
          () => {
            const h = window.__gpuHealth?.();
            return (
              h?.ready &&
              h.mode === '3d-pbf' &&
              !h.queuePending &&
              window.__bootState?.mode === 'pbf' &&
              window.__bootState.phase === 'running'
            );
          },
          null,
          { timeout: 120000 },
        );
        check(
          await page.evaluate(() => window.__benchmark2D === undefined),
          '2D benchmark survived mode teardown',
        );
        entry.steps.teardown = await page.evaluate(appOperation, { operation: 'teardown', state });
        await switchModeUi('mode2d', 'return2DUI');
        await page.waitForFunction(
          () => {
            const h = window.__gpuHealth?.();
            return h?.ready && h.mode === '2d' && Boolean(window.__benchmark2D);
          },
          null,
          { timeout: 120000 },
        );
        await page.evaluate(() => window.__benchmark2D.setPaused(true));
        await idle();
        entry.steps.returned = await page.evaluate(appOperation, { operation: 'returned', state });
        entry.ok = true;
        process.stdout.write(`M1 app ${name}: complete\n`);
      } catch (error) {
        if (currentPage)
          try {
            const failed = report.cases.find((candidate) => candidate.name === name);
            if (failed) {
              failed.failureRuntime = await currentPage.evaluate(browserRuntimeState);
              if (state)
                failed.retainedLifecycleRefusal = await state.evaluate((value) => value.teardownRefusal);
            }
            const path = output + `${name}-failure.png`;
            await currentPage.screenshot({ path });
            report.imageFiles.push(path);
          } catch {}
        throw error;
      } finally {
        await state?.dispose();
        await context.close();
        currentPage = null;
      }
    }
  check(report.cases.length === 4 && report.cases.every((entry) => entry.ok), 'Missing completed app case');
  check(report.pageErrors.length === 0 && report.gpuErrors.length === 0, 'App/GPU errors occurred');
  report.ok = true;
} catch (error) {
  report.failure = error.stack || error.message;
  if (currentPage)
    try {
      const path = output + 'failure.png';
      await currentPage.screenshot({ path });
      report.imageFiles.push(path);
    } catch {}
} finally {
  await browser?.close();
}
const after = await hashes();
report.sourceHashesBefore = before;
report.sourceHashesAfter = after;
report.sourcesUnchanged = JSON.stringify(before) === JSON.stringify(after);
report.ok &&= report.sourcesUnchanged && report.pageErrors.length === 0 && report.gpuErrors.length === 0;
if (!report.sourcesUnchanged) report.failure ??= 'Source files changed during the app proof';
report.finishedAt = new Date().toISOString();
const previousFiles = await readdir(directory);
if (previousFiles.includes('app-result.json')) {
  let index = 1;
  while (previousFiles.includes(`app-result-history-${index}.json`)) index++;
  const archive = `app-result-history-${index}.json`;
  // Preserve the previous report byte-for-byte; an archive failure must stop
  // this write instead of silently overwriting the historical proof.
  await writeFile(directory + archive, await readFile(directory + 'app-result.json'), { flag: 'wx' });
  report.previousReportArchive = archive;
}
await writeFile(directory + 'app-result.json', JSON.stringify(report, null, 2));
process.stdout.write(
  JSON.stringify({
    ok: report.ok,
    failure: report.failure,
    sourcesUnchanged: report.sourcesUnchanged,
    cases: report.cases.map((c) => ({ name: c.name, ok: c.ok })),
    pageErrors: report.pageErrors,
    gpuErrors: report.gpuErrors,
  }) + '\n',
);
process.exitCode = report.ok ? 0 : 1;
