import { expect, it } from 'vitest';
import { CpuMockBackend, MOCK_STEP_SECONDS } from '../src/next/workshop/backend';
import { WorkshopModel } from '../src/next/workshop/model';
import { createScene, parseScene } from '../src/next/workshop/scene';
import { LIBRARY_KEY, readLibrary, saveComposition, type StoragePort } from '../src/next/workshop/library';
import { createParamStore } from '../src/next/params/store';
import { params } from '../src/next/params';
import { type Result } from '../src/next/contracts';

function value<T>(result: Result<T>): T { if (!result.ok) throw Error(result.detail); return result.value; }
const scene = () => createScene('fixture');
const model = () => new WorkshopModel(scene(), createParamStore(params));
const impulse = { kind: 'impulse', centerMetres: [2, 0.9, 0], radiusMetres: 0.6, deltaVelocityMPerSecond: [0.8, 1, 0] } as const;
function particles(backend: CpuMockBackend) {
  const lease = value(backend.acquireCpuParticles()), view = value(lease.read());
  const copy = { positions: Array.from(view.positions), velocities: Array.from(view.velocities), tick: view.tick, completedSeconds: view.completedSeconds };
  lease.release(); return copy;
}
it('keeps the same fixed CPU evolution across display partitions and returns every unused second', () => {
  const run = (hz: number) => {
    const backend = new CpuMockBackend(scene()); let debt = 0, pending = true;
    for (let i = 0; i < hz; i++) {
      debt += 1 / hz;
      const report = value(backend.frame({ kind: 'advance', seconds: debt }, { sourceEpoch: backend.revision, commands: pending ? [impulse] : [] }));
      if (report.consumedCommands) pending = false;
      expect(report.requestedSeconds).toBe(report.encodedSeconds + report.returnedSeconds); debt = report.returnedSeconds;
    }
    const result = particles(backend); expect(result.completedSeconds + debt).toBeCloseTo(1, 12); backend.dispose(); return result;
  };
  expect(run(30)).toEqual(run(60)); expect(run(120)).toEqual(run(60));
});
it('does not consume an impulse before a full quantum, and refuses invalid/stale/unsupported input without publication', () => {
  const backend = new CpuMockBackend(scene()), before = particles(backend);
  const report = value(backend.frame({ kind: 'advance', seconds: MOCK_STEP_SECONDS / 2 }, { sourceEpoch: backend.revision, commands: [impulse] }));
  expect(report.consumedCommands).toBe(0); expect(particles(backend)).toEqual(before);
  expect(backend.frame({ kind: 'single-step' }, { sourceEpoch: { ...backend.revision, epoch: 9 }, commands: [impulse] })).toMatchObject({ ok: false, code: 'stale' });
  expect(backend.frame({ kind: 'single-step' }, { sourceEpoch: backend.revision, commands: [{ ...impulse, radiusMetres: NaN }] })).toMatchObject({ ok: false, code: 'invalid-input' });
  expect(backend.frame({ kind: 'single-step' }, { sourceEpoch: backend.revision, commands: [{ kind: 'grab', bodyId: 'x', targetMetres: [1, 1, 0], stiffnessNewtonsPerMetre: 1 }] })).toMatchObject({ ok: false, code: 'unsupported' });
  expect(particles(backend)).toEqual(before); backend.dispose();
});
it('honors borrowed CPU views, reset invalidation and terminal disposal without pretending they are GPU buffers', () => {
  const backend = new CpuMockBackend(scene()), lease = value(backend.acquireCpuParticles());
  expect(backend.frame({ kind: 'single-step' }, { sourceEpoch: backend.revision, commands: [] })).toMatchObject({ ok: false, code: 'busy' });
  expect(backend.configure(scene()).ok).toBe(true); expect(lease.read()).toMatchObject({ ok: false, code: 'stale' }); lease.release();
  const last = value(backend.acquireCpuParticles()); backend.dispose(); expect(last.read()).toMatchObject({ ok: false, code: 'disposed' }); last.release();
  expect(backend.acquireCpuParticles()).toMatchObject({ ok: false, code: 'disposed' });
});
it('validates complete composition data and refuses sparse, duplicate, out of bounds and foreign documents', () => {
  expect(parseScene(JSON.parse(JSON.stringify(scene())))).toEqual(scene());
  expect(() => parseScene({ ...scene(), schema: 'water2d.scene' })).toThrow();
  expect(() => parseScene({ ...scene(), objects: Array(1) })).toThrow();
  expect(() => parseScene({ ...scene(), objects: [scene().objects[0], scene().objects[0]] })).toThrow();
  expect(() => parseScene({ ...scene(), objects: [{ ...scene().objects[0], positionMetres: [9, 1, 0] }] })).toThrow();
  expect(() => parseScene({ ...scene(), parameters: { ...scene().parameters, 'prototype.brushRadius': 0.451 } })).toThrow();
});
it('undoes and redoes atomic composition edits, invalidates a branched redo, and leaves transient water out of composition history', () => {
  const editor = model(); editor.impulse([2, 0.9, 0]); editor.add('box'); editor.consumeTime(0.05);
  expect(particles(editor.backend).velocities.some(v => v !== 0)).toBe(true);
  const afterImpulse = particles(editor.backend); expect(editor.scene.value.objects).toHaveLength(2);
  editor.undo(); expect(editor.scene.value.objects).toHaveLength(1); expect(particles(editor.backend)).toEqual(afterImpulse);
  editor.redo(); expect(editor.scene.value.objects).toHaveLength(2); editor.undo(); editor.add('ball'); expect(editor.redo()).toBe(false); editor.dispose();
});
it('persists the actual applied values and moves the composition with its changed water level; render quality leaves physics untouched', () => {
  const editor = model(), initial = particles(editor.backend);
  const alternatives = params.get('quality.preset'); if (alternatives.kind !== 'enum') throw Error('Expected quality enum');
  editor.updateParameters({ 'quality.preset': alternatives.options.find(o => o.value !== editor.scene.value.parameters['quality.preset'])!.value });
  expect(particles(editor.backend)).toEqual(initial);
  const result = editor.updateParameters({ 'prototype.brushRadius': 99 }); expect(result[0]).toMatchObject({ applied: 1.25, adjusted: true });
  const before = editor.scene.value; expect(() => editor.updateParameters({ 'prototype.brushRadius': 0.5, 'physics.unknown': 4 })).toThrow(); expect(editor.scene.value).toBe(before);
  editor.pour([2, 0.9, 0]); expect(editor.scene.value.parameters['tank.water']).toBe(75); expect(editor.scene.value.objects[0].positionMetres[1]).toBeGreaterThan(before.objects[0].positionMetres[1]); editor.dispose();
});
it('keeps a saved title when undoing an older object edit and marks unsaved differences honestly', () => {
  const editor = model(); editor.add('box'); editor.markSaved('Bassin conservé'); expect(editor.dirty.value).toBe(false);
  editor.undo(); expect(editor.scene.value.title).toBe('Bassin conservé'); expect(editor.dirty.value).toBe(true);
  editor.redo(); expect(editor.dirty.value).toBe(false); editor.dispose();
});
it('keeps composition/library data separate from transient particles and every legacy storage key', () => {
  const data = new Map<string, string>([['water2d.scenes', 'legacy untouched']]); const touched: string[] = [];
  const storage: StoragePort = { getItem: key => data.get(key) ?? null, setItem: (key, text) => { touched.push(key); data.set(key, text); } };
  expect(readLibrary(storage)).toEqual({ ok: true, value: [] });
  const saved = saveComposition(storage, scene(), 6); expect(saved.ok).toBe(true); expect(touched).toEqual([LIBRARY_KEY]);
  expect(data.get('water2d.scenes')).toBe('legacy untouched'); expect(data.get(LIBRARY_KEY)).not.toContain('positions');
  const restored = readLibrary(storage); expect(restored.ok && restored.value[0].scene).toEqual(scene());
});
it('preserves corrupt and inaccessible library data and never turns storage failure into success', () => {
  let writes = 0; const corrupt: StoragePort = { getItem: () => '{broken', setItem: () => { writes++; } };
  expect(saveComposition(corrupt, scene(), 6).ok).toBe(false); expect(writes).toBe(0);
  const denied: StoragePort = { getItem: () => null, setItem: () => { throw Error('QuotaExceededError'); } };
  expect(saveComposition(denied, scene(), 6)).toEqual({ ok: false, reason: 'unavailable' });
  expect(saveComposition(denied, scene(), NaN)).toEqual({ ok: false, reason: 'invalid' });
});
it('refuses library overflow rather than evicting existing compositions', () => {
  let raw: string | null = null; const storage: StoragePort = { getItem: () => raw, setItem: (_key, text) => { raw = text; } };
  for (let i = 0; i < 50; i++) expect(saveComposition(storage, createScene(`s${i}`), i).ok).toBe(true);
  const before = raw; expect(saveComposition(storage, createScene('overflow'), 51)).toEqual({ ok: false, reason: 'full' }); expect(raw).toBe(before);
});
it('retains a queued gesture across a subquantum frame and restarts time when opening a composition', () => {
  const editor = model(); editor.impulse([2, 0.9, 0]);
  const debt = editor.consumeTime(MOCK_STEP_SECONDS / 2);
  expect(particles(editor.backend).tick).toBe(0);
  editor.consumeTime(debt + MOCK_STEP_SECONDS / 2);
  expect(particles(editor.backend).velocities.some(v => v !== 0)).toBe(true);
  editor.open(scene()); expect(particles(editor.backend)).toMatchObject({ tick: 0, completedSeconds: 0 });
  expect(particles(editor.backend).velocities.every(v => v === 0)).toBe(true); editor.dispose();
});
