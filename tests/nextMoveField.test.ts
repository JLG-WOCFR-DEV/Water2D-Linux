import { expect, it, vi } from 'vitest';
import { fieldCenterUpdate, encodeGravityFields } from '../src/next/liquid/apic/gravityFields';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { TickJournal } from '../src/next/liquid/apic/rewind';
import type { GravityField } from '../src/next/scene-v2/types';
import type { Vec3 } from '../src/next/contracts/common';
import { ApicSim3d } from '../src/next/liquid/apic/ApicSim3d';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';

const scene = productBaseScene(),
  admitted = apicLayout(scene, DEFAULT_TIER);
if (!admitted.ok) throw new Error(admitted.detail);
const layout = admitted.value;
const field = (id: string, enabled = true): GravityField => ({
  id,
  enabled,
  kind: 'attractor',
  centerMetres: [0, 0.2, 0],
  rangeMetres: 0.3,
  softeningMetres: 0.03,
  maxAccelerationMPerSecond2: 9.81,
  profile: 'softened-quadratic-v1',
  contribution: 'external',
  affectFluid: true,
  affectBodies: true,
  affectOutsideTank: false,
});

it('writes exactly the active centre and equals a full encoding, preserving range, flags and all other records', () => {
  const fields = [field('off', false), field('one'), field('two')],
    center: Vec3 = [0.05, 0.16, -0.03];
  const original = encodeGravityFields(fields, scene, layout),
    update = fieldCenterUpdate(fields, 'two', center, scene, layout);
  if (!original.ok || !update.ok) throw new Error('Fixture refused');
  expect(update.value.byteOffset).toBe(112);
  expect(update.value.cells.byteLength).toBe(12);
  new Uint8Array(original.value).set(new Uint8Array(update.value.cells.buffer), update.value.byteOffset!);
  const full = encodeGravityFields(
    fields.map((f) => (f.id === 'two' ? { ...f, centerMetres: center } : f)),
    scene,
    layout,
  );
  expect(full.ok && new Uint8Array(full.value)).toEqual(new Uint8Array(original.value));
  expect(fieldCenterUpdate(fields, 'off', center, scene, layout)).toMatchObject({
    ok: true,
    value: { byteOffset: null },
  });
});
it('refuses an unknown id, non-finite centres and centres outside the world before writing', () => {
  const fields = [field('one')];
  expect(fieldCenterUpdate(fields, 'missing', [0, 0, 0], scene, layout).ok).toBe(false);
  for (const center of [
    [NaN, 0, 0],
    [Infinity, 0, 0],
    [scene.world.bounds.max[0] + 0.001, 0, 0],
  ] as Vec3[])
    expect(fieldCenterUpdate(fields, 'one', center, scene, layout).ok).toBe(false);
});
it('holds ten seconds of 60 Hz moves far below 4 MiB and replays their copied centres in tick order', () => {
  const journal = new TickJournal<{ kind: 'moveField'; id: string; centerMetres: Vec3 }>();
  const commands = Array.from({ length: 600 }, (_, i) => ({
    kind: 'moveField' as const,
    id: 'finger',
    centerMetres: [0.05 * Math.sin(i / 60), 0.2, 0] as Vec3,
  }));
  commands.forEach((c, i) => expect(journal.append(i * 2, c).ok).toBe(true));
  expect(journal.bytes).toBeLessThan(100000);
  expect(journal.entries).toHaveLength(600);
  commands[0].centerMetres = [1, 1, 1];
  expect(journal.entries[0].value.centerMetres).toEqual([0, 0.2, 0]);
  expect(journal.after(0, 1200).map((e) => e.tick)).toEqual(Array.from({ length: 600 }, (_, i) => i * 2));
});
it('performs one 12-byte queue write and refuses journal overflow before mutation', () => {
  const fields = [field('one')],
    encoded = encodeGravityFields(fields, scene, layout);
  if (!encoded.ok) throw new Error(encoded.detail);
  const writeBuffer = vi.fn(),
    journal = new TickJournal<unknown>();
  const state = {
    disposed: false,
    scene,
    layout,
    liveFields: fields,
    fieldState: Array.from(new Uint8Array(encoded.value)),
    gravityFieldBuffer: {},
    device: { queue: { writeBuffer } },
    ticks: 73,
    history: { points: [], journal, head: 73 },
  };
  const sim = Object.assign(Object.create(ApicSim3d.prototype) as object, state) as unknown as ApicSim3d;
  const center: [number, number, number] = [0.04, 0.16, 0];
  expect(sim.moveField('one', center).ok).toBe(true);
  center[0] = 99;
  expect(writeBuffer).toHaveBeenCalledTimes(1);
  expect(writeBuffer.mock.calls[0][1]).toBe(80);
  expect(writeBuffer.mock.calls[0][2].byteLength).toBe(12);
  expect(journal.entries[0]).toMatchObject({
    tick: 73,
    value: { kind: 'moveField', id: 'one', centerMetres: [0.04, 0.16, 0] },
  });
  const before = structuredClone(sim.gravityFields());
  Object.assign(sim, { history: { points: [], journal: new TickJournal<unknown>(1), head: 73 } });
  expect(sim.moveField('one', [0, 0.1, 0])).toMatchObject({ code: 'budget' });
  expect(sim.gravityFields()).toEqual(before);
  expect(writeBuffer).toHaveBeenCalledTimes(1);
});
it('copies movable centres in the fake and checks capability, readiness, ids and finite values', () => {
  const fake = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['gravity-fields'] });
  fake.setFields([
    {
      id: 'finger',
      kind: 'attractor',
      centerMetres: [0, 0.2, 0],
      rangeMetres: 0.3,
      strengthMPerSecond2: 9.81,
    },
  ]);
  const center: [number, number, number] = [0.1, 0.15, 0];
  expect(fake.moveField('finger', center).ok).toBe(true);
  center[0] = 8;
  expect(fake.fields[0].centerMetres).toEqual([0.1, 0.15, 0]);
  expect(fake.moveField('missing', [0, 0, 0]).ok).toBe(false);
  expect(fake.moveField('finger', [NaN, 0, 0]).ok).toBe(false);
  fake.dispose();
  expect(fake.moveField('finger', [0, 0, 0])).toMatchObject({ code: 'disposed' });
});
