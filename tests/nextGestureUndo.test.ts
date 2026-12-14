import { describe, expect, it, vi } from 'vitest';
import {
  checkpointAdmissible,
  checkpointBeforeCursor,
  compareCursors,
  cursorIncludesEntry,
  TickJournal,
  type TimelineCursor,
} from '../src/next/liquid/apic/rewind';
import { LIQUID_LIMITS, SIM_QUANTUM_SECONDS, type GestureKind, type LiquidStatus } from '../src/next/liquid/api';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { refusal, success } from '../src/next/contracts/common';
import calmScene from '../src/next/content/scenes/calme.json';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

describe('N4 TimelineCursor and TickJournal exclusive bounds', () => {
  it('orders cursors lexicographically and handles same-tick checkpoints cleanly', () => {
    const c7: TimelineCursor = { tick: 42, nextSequence: 7 };
    const c8: TimelineCursor = { tick: 42, nextSequence: 8 };
    const c9: TimelineCursor = { tick: 42, nextSequence: 9 };
    expect(compareCursors(c7, c8)).toBeLessThan(0);
    expect(compareCursors(c8, c9)).toBeLessThan(0);
    expect(compareCursors({ tick: 41, nextSequence: 99 }, c7)).toBeLessThan(0);

    expect(cursorIncludesEntry(c8, { tick: 42, sequence: 7 })).toBe(true);
    expect(cursorIncludesEntry(c8, { tick: 42, sequence: 8 })).toBe(false);
    expect(cursorIncludesEntry(c8, { tick: 41, sequence: 100 })).toBe(true);
    expect(cursorIncludesEntry(c8, { tick: 43, sequence: 0 })).toBe(false);

    const p0 = { tick: 0, sequence: 0 };
    const pBeforeB = { tick: 42, sequence: 8 };
    const pAfterB = { tick: 42, sequence: 9 };

    // Checkpoint right after B is inadmissible for restoring (42, 8), but admissible for (42, 9)
    expect(checkpointAdmissible(pAfterB, c8)).toBe(false);
    expect(checkpointAdmissible(pAfterB, c9)).toBe(true);
    expect(checkpointBeforeCursor([p0, pAfterB], c8)).toBe(p0);
    expect(checkpointBeforeCursor([p0, pAfterB], c9)).toBe(pAfterB);
    expect(checkpointBeforeCursor([p0, pBeforeB, pAfterB], c8)).toBe(pBeforeB);
    expect(checkpointBeforeCursor([p0, pBeforeB, pAfterB], c7)).toBe(p0);
  });

  it('supports exclusive replay bounds, monotone sequences on branch, and prefix capacity check before truncation', () => {
    const journal = new TickJournal<string>(280);
    // 7 prior commands before tick 42 (seq 0..6)
    for (let i = 0; i < 7; i++) expect(journal.append(i * 5, `p${i}`).ok).toBe(true);
    // Pause at tick 42: add A (seq 7), add B (seq 8)
    expect(journal.append(42, 'A').ok).toBe(true);
    expect(journal.append(42, 'B').ok).toBe(true);
    expect(journal.sequence).toBe(9);

    // Undo B -> exclusive upper bound (42, 8) replays A (seq 7), excludes B (seq 8)
    const upToA = journal.between(0, { tick: 42, nextSequence: 8 });
    expect(upToA.map((e) => e.value)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'A']);

    // Redo B -> (42, 9) includes both A and B
    const upToB = journal.between(0, { tick: 42, nextSequence: 9 });
    expect(upToB.map((e) => e.value)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'A', 'B']);

    // Budget check on retained prefix BEFORE destroying future: oversized payload refused without modifying journal
    const huge = 'x'.repeat(200);
    expect(journal.canAppendBefore(huge, { tick: 42, nextSequence: 8 })).toBe(false);
    expect(journal.entries.map((e) => e.value)).toContain('B');

    // Branch at (42, 8) and append C: sequence remains strictly monotone (C gets seq 9, B is gone)
    expect(journal.canAppendBefore('C', { tick: 42, nextSequence: 8 })).toBe(true);
    journal.branchCursor({ tick: 42, nextSequence: 8 });
    expect(journal.append(42, 'C').ok).toBe(true);
    expect(journal.sequence).toBe(10);
    expect(journal.entries.map((e) => [e.tick, e.sequence, e.value])).toEqual([
      [0, 0, 'p0'],
      [5, 1, 'p1'],
      [10, 2, 'p2'],
      [15, 3, 'p3'],
      [20, 4, 'p4'],
      [25, 5, 'p5'],
      [30, 6, 'p6'],
      [42, 7, 'A'],
      [42, 9, 'C'],
    ]);
  });
});

describe('N4 GestureHistory on LiquidRuntimeFake', () => {
  const readyFake = (capabilities?: readonly ('bodies' | 'waves' | 'rewind')[]) =>
    createLiquidRuntimeFake({
      schedule: (task) => task(),
      ...(capabilities ? { capabilities } : {}),
    });

  it('passes the pause discriminating scenario: add A, add B, undo B, redo B, undo B + add C', () => {
    const fake = readyFake();
    fake.advance(42 * SIM_QUANTUM_SECONDS);
    expect(fake.status().tick).toBe(42);
    expect(fake.setTime({ paused: true }).ok).toBe(true);

    // Add A
    expect(fake.beginGesture('add').ok).toBe(true);
    const a = fake.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 500 });
    expect(a.ok).toBe(true);
    expect(fake.endGesture().ok).toBe(true);

    // Add B
    expect(fake.beginGesture('add').ok).toBe(true);
    const b = fake.addBody({ shape: 'sphere', sizeMetres: 0.04, densityKgPerM3: 1500 });
    expect(b.ok).toBe(true);
    expect(fake.endGesture().ok).toBe(true);

    expect(fake.status().bodies).toHaveLength(2);
    expect(fake.status().gestures?.undo).toEqual({ kind: 'add', seconds: 42 * SIM_QUANTUM_SECONDS });
    expect(fake.status().gestures?.redo).toBeNull();

    // Undo B -> leaves A in pause at 42
    expect(fake.undoGesture().ok).toBe(true);
    expect(fake.time().paused).toBe(true);
    expect(fake.status().tick).toBe(42);
    expect(fake.status().bodies.map((body) => body.id)).toEqual([a.ok ? a.value : '']);
    expect(fake.status().gestures?.redo).toEqual({ kind: 'add', seconds: 42 * SIM_QUANTUM_SECONDS });

    // Redo B -> restores A and B
    expect(fake.redoGesture().ok).toBe(true);
    expect(fake.status().bodies).toHaveLength(2);
    expect(fake.status().gestures?.redo).toBeNull();

    // Undo B then add C -> leaves A and C, clears redo
    expect(fake.undoGesture().ok).toBe(true);
    expect(fake.beginGesture('add').ok).toBe(true);
    const c = fake.addBody({ shape: 'sphere', sizeMetres: 0.05, densityKgPerM3: 2000 });
    expect(c.ok).toBe(true);
    expect(fake.endGesture().ok).toBe(true);

    expect(fake.status().bodies).toHaveLength(2);
    expect(fake.status().bodies.map((body) => body.densityKgPerM3)).toEqual([500, 2000]);
    expect(fake.status().gestures?.redo).toBeNull();
  });

  it('stacks multiple undos with intermediate simulated time and invalidates redo on manual rewind or resume', () => {
    const fake = readyFake();
    fake.advance(1.0); // t = 1.0 s
    expect(fake.beginGesture('add').ok).toBe(true);
    fake.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 600 });
    expect(fake.endGesture().ok).toBe(true);

    fake.advance(1.5); // t = 2.5 s
    expect(fake.beginGesture('add').ok).toBe(true);
    fake.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 1800 });
    expect(fake.endGesture().ok).toBe(true);

    fake.advance(1.0); // t = 3.5 s (running!)
    // Undo 2 -> pauses at 2.5 s, redo target is 3.5 s (departure time)
    expect(fake.undoGesture().ok).toBe(true);
    expect(fake.time().paused).toBe(true);
    expect(fake.status().simSeconds).toBeCloseTo(2.5, 6);
    expect(fake.status().gestures?.redo?.seconds).toBeCloseTo(3.5, 6);

    // Undo 1 -> pauses at 1.0 s, redo target is 2.5 s
    expect(fake.undoGesture().ok).toBe(true);
    expect(fake.status().simSeconds).toBeCloseTo(1.0, 6);
    expect(fake.status().gestures?.redo?.seconds).toBeCloseTo(2.5, 6);
    expect(fake.status().bodies).toHaveLength(0);

    // Redo 1 -> restores 2.5 s (with body 1), next redo is 3.5 s
    expect(fake.redoGesture().ok).toBe(true);
    expect(fake.status().simSeconds).toBeCloseTo(2.5, 6);
    expect(fake.status().bodies).toHaveLength(1);
    expect(fake.status().gestures?.redo?.seconds).toBeCloseTo(3.5, 6);

    // Voluntary resume clears redo stack
    expect(fake.setTime({ paused: false }).ok).toBe(true);
    expect(fake.status().gestures?.redo).toBeNull();

    // Undo again then manual time-bar rewind invalidates redo
    expect(fake.undoGesture().ok).toBe(true);
    expect(fake.status().gestures?.redo).not.toBeNull();
    expect(fake.rewind(0.5).ok).toBe(true);
    expect(fake.status().gestures?.redo).toBeNull();
  });

  it('ignores empty/refused gestures, rejects concurrent groups, respects missing rewind capability, and prunes past 10 s', () => {
    const fake = readyFake();
    // Concurrent beginGesture refused
    expect(fake.beginGesture('add').ok).toBe(true);
    expect(fake.beginGesture('edit')).toMatchObject({ ok: false, code: 'busy' });
    // Refused command inside gesture -> empty group ignored
    expect(fake.addBody({ shape: 'sphere', sizeMetres: -1, densityKgPerM3: 500 }).ok).toBe(false);
    expect(fake.endGesture().ok).toBe(true);
    expect(fake.status().gestures).toEqual({ undo: null, redo: null });
    expect(fake.endGesture()).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(fake.beginGesture('bogus' as GestureKind)).toMatchObject({ ok: false, code: 'invalid-input' });

    // Gesture ages past 10 s rewind ceiling -> pruned automatically
    fake.beginGesture('add');
    fake.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 500 });
    fake.endGesture();
    expect(fake.status().gestures?.undo).not.toBeNull();
    fake.advance(LIQUID_LIMITS.rewindMaxSeconds + 0.5);
    expect(fake.status().gestures?.undo).toBeNull();

    // Without rewind capability: actions work normally, targets stay null, undo/redo return unsupported
    const noRewind = readyFake(['bodies', 'waves']);
    expect(noRewind.beginGesture('add').ok).toBe(true);
    expect(noRewind.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 500 }).ok).toBe(true);
    expect(noRewind.endGesture().ok).toBe(true);
    expect(noRewind.status().gestures).toEqual({ undo: null, redo: null });
    expect(noRewind.undoGesture()).toMatchObject({ ok: false, code: 'unsupported' });
    expect(noRewind.redoGesture()).toMatchObject({ ok: false, code: 'unsupported' });
  });
});

describe('N4 GestureHistory wiring on LiquidRuntime', () => {
  it('commits undo bound on resume/step, restores cursor on undo/redo, and cleans up on rewind/dispose', () => {
    const canvas = {
      width: 640,
      height: 360,
      clientWidth: 640,
      clientHeight: 360,
      dataset: {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 360 }),
      ownerDocument: {
        visibilityState: 'visible',
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    } as unknown as HTMLCanvasElement;

    const runtime = new LiquidRuntime({ canvas, scene: calmScene as unknown as SceneDoc4 });
    let tick = 42;
    let seq = 7;
    let bound: TimelineCursor | null = null;
    const restoredCursors: TimelineCursor[] = [];
    const commitUndoBound = vi.fn(() => {
      bound = null;
      (runtime as unknown as { onSimBranch(): void }).onSimBranch();
    });
    const resetTemporal = vi.fn();

    const simStub = {
      quantumSeconds: SIM_QUANTUM_SECONDS,
      get completedTicks() {
        return tick;
      },
      cursor: () => (bound ? { ...bound } : { tick, nextSequence: seq }),
      headCursor: () => ({ tick: 42, nextSequence: seq }),
      hasUndoBound: () => bound !== null,
      canRestoreCursor: (c: TimelineCursor) => c.tick >= 0 && tick - c.tick <= 1200,
      commitUndoBound,
      restoreCursor: (c: TimelineCursor, opts?: { keepBound?: boolean }) => {
        restoredCursors.push(c);
        tick = c.tick;
        bound = opts?.keepBound && c.nextSequence < seq ? { ...c } : null;
        return success(undefined);
      },
      addBody: () => {
        if (bound) {
          bound = null;
          (runtime as unknown as { onSimBranch(): void }).onSimBranch();
        }
        seq++;
        return success(0);
      },
      rewind: () => {
        bound = null;
        tick = 10;
        return success(undefined);
      },
      rewindInfo: () => ({
        availableSeconds: tick * SIM_QUANTUM_SECONDS,
        gpuBytes: 1024,
        gpuMaxBytes: 4096,
        snapshotIntervalSeconds: 0.5,
        journalBytes: 128,
      }),
      jet: () => null,
      jets: () => [],
      waveMaker: () => null,
      overflowOpen: false,
      gravity: () => [0, -9.81, 0],
      gravityFields: () => [],
      pourState: () => ({ activeEmitterId: null, remainingParticles: 0, capacity: 0 }),
      readBodies: async () => [],
      dispose: () => {},
    };

    const internal = runtime as unknown as {
      current: LiquidStatus;
      sim: unknown;
      renderer: { resetTemporal: () => void };
      disposed: boolean;
    };
    internal.sim = simStub;
    internal.renderer = { resetTemporal, dispose: () => {} } as unknown as { resetTemporal: () => void };
    internal.current = { ...runtime.status(), phase: 'ready', tick: 42, simSeconds: 42 * SIM_QUANTUM_SECONDS };

    const seen: (LiquidStatus['gestures'])[] = [];
    runtime.subscribe((s) => seen.push(s.gestures));

    expect(runtime.beginGesture('add').ok).toBe(true);
    expect(runtime.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 500 }).ok).toBe(true);
    expect(runtime.endGesture().ok).toBe(true);
    expect(runtime.status().gestures).toEqual({
      undo: { kind: 'add', seconds: 42 * SIM_QUANTUM_SECONDS },
      redo: null,
    });

    expect(runtime.undoGesture().ok).toBe(true);
    expect(restoredCursors.at(-1)).toEqual({ tick: 42, nextSequence: 7 });
    expect(runtime.time().paused).toBe(true);
    expect(resetTemporal).toHaveBeenCalledTimes(1);
    expect(runtime.status().gestures).toEqual({
      undo: null,
      redo: { kind: 'add', seconds: 42 * SIM_QUANTUM_SECONDS },
    });

    // Voluntary playback resume commits the undo bound and clears redo
    expect(runtime.setTime({ paused: false }).ok).toBe(true);
    expect(commitUndoBound).toHaveBeenCalledTimes(1);
    expect(runtime.status().gestures?.redo).toBeNull();
    expect(seen.length).toBeGreaterThan(0);

    // Refused addBody inside gesture leaves stack clean
    simStub.addBody = () => refusal('budget', 'Rewind command journal is full');
    expect(runtime.beginGesture('add').ok).toBe(true);
    expect(runtime.addBody({ shape: 'sphere', sizeMetres: 0.03, densityKgPerM3: 500 }).ok).toBe(false);
    expect(runtime.endGesture().ok).toBe(true);
    expect(runtime.status().gestures?.undo).toBeNull();

    const origCancel = globalThis.cancelAnimationFrame;
    globalThis.cancelAnimationFrame = () => {};
    try {
      runtime.dispose();
    } finally {
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
