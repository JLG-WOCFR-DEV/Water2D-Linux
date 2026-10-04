import { expect, it } from 'vitest';
import { GpuExclusive3D } from '../src/gpuExclusive3d';
import { retainFrameForReadback } from '../scripts/baselineLease.mjs';

it('blocks a redraw while frame timestamps remain mapped and admits it after readback', async () => {
  const gate = new GpuExclusive3D();
  const readback = retainFrameForReadback(gate, () => true);
  const frame = await gate.acquire('frame');
  gate.release(frame);
  expect(gate.tryAcquire('redraw')).toBeNull();
  gate.check(frame);
  let nextAdmitted = false;
  const next = gate.acquire('redraw').then(lease => { nextAdmitted = true; return lease; });
  await Promise.resolve();
  expect(nextAdmitted).toBe(false);
  readback.finish();
  const redraw = await next;
  expect(nextAdmitted).toBe(true);
  gate.release(redraw);
  readback.restore();
  expect(gate.idle).toBe(true);
});

it('restores the original release and frees a retained frame after a readback failure', async () => {
  const gate = new GpuExclusive3D();
  const release = gate.release;
  const readback = retainFrameForReadback(gate, () => true);
  const frame = await gate.acquire('frame');
  gate.release(frame);
  try { throw new Error('map failed'); } catch { readback.restore(); }
  expect(gate.release).toBe(release);
  expect(gate.idle).toBe(true);
});

it('leaves ordinary playback and non-frame reservations unchanged', async () => {
  const gate = new GpuExclusive3D();
  const readback = retainFrameForReadback(gate, () => false);
  gate.release(await gate.acquire('frame'));
  expect(gate.idle).toBe(true);
  gate.release(await gate.acquire('capture'));
  expect(gate.idle).toBe(true);
  readback.restore();
});

it('does not retain a previous redraw while the measured frame waits for its lease', async () => {
  const gate = new GpuExclusive3D();
  let measuring = false;
  const readback = retainFrameForReadback(gate, () => measuring);
  const previous = await gate.acquire('frame');
  measuring = true;
  const pending = gate.acquire('frame');
  gate.release(previous);
  const measured = await pending;
  expect(readback.active()).toBe(true);
  gate.release(measured);
  gate.check(measured);
  readback.finish();
  expect(gate.idle).toBe(true);
  readback.restore();
});
