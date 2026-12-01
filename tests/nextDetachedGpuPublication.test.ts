import { describe, expect, it, vi } from 'vitest';
import { refusal, success, type Result } from '../src/next/contracts/common';
import { GpuSubmissionOwner } from '../src/next/runtime/GpuSubmissionOwner';
import { DetachedGpuPublication } from '../src/next/scene-v2/detachedGpuPublication';

const take = <T>(result: Result<T>): T => {
  if (!result.ok) throw Error(result.detail);
  return result.value;
};
const buffer = (id: string) => ({ id }) as unknown as GPUBuffer;
const encoder = () => ({ finish: () => ({}) }) as GPUCommandEncoder;

function fixture() {
  let lose!: (info: GPUDeviceLostInfo) => void;
  const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
    lose = resolve;
  });
  const fences: Array<() => void> = [];
  const device = {
    lost,
    queue: {
      submit: vi.fn(),
      onSubmittedWorkDone: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            fences.push(resolve);
          }),
      ),
    },
  } as unknown as GPUDevice;
  const submissions = take(GpuSubmissionOwner.create(device, 1));
  const source = buffer('source'),
    candidate = buffer('candidate');
  const revision = {
    ownerId: 'rf23-detached',
    deviceGeneration: 1,
    epoch: 0,
    revision: 0,
    allocationGeneration: 0,
  };
  const owner = new DetachedGpuPublication(
    revision,
    { buffer: source, value: { tick: 0, debtSeconds: 0.01 } },
    submissions,
  );
  return {
    owner,
    revision,
    source,
    candidate,
    submissions,
    fences,
    lose: () => lose({ reason: 'destroyed', message: 'test loss' } as GPUDeviceLostInfo),
  };
}

describe('RF-23 detached GPU publication v2', () => {
  it('retains source, revision and time on a fenced physical rejection, then retries', async () => {
    const f = fixture();
    const tx = take(f.owner.begin(encoder(), f.candidate));
    const ticket = take(tx.issueTicket());
    const rejected = tx.settle(ticket, () => refusal('budget', 'intermediate bound tightened'));
    expect(f.owner.acquire()).toMatchObject({ ok: false, code: 'busy' });
    f.fences.shift()!();
    expect(await rejected).toMatchObject({ ok: false, code: 'budget' });
    expect(f.owner.revision).toEqual(f.revision);
    const kept = take(f.owner.acquire());
    expect(take(kept.read())).toEqual({ buffer: f.source, value: { tick: 0, debtSeconds: 0.01 } });
    kept.release();
    const retry = take(f.owner.begin(encoder(), f.candidate));
    const nextTicket = take(retry.issueTicket());
    const published = retry.settle(nextTicket, () => success({ tick: 1, debtSeconds: 0.004 }));
    f.fences.shift()!();
    expect(take(await published).revision).toBe(1);
    const next = take(f.owner.acquire());
    expect(take(next.read())).toEqual({ buffer: f.candidate, value: { tick: 1, debtSeconds: 0.004 } });
    next.release();
    f.owner.dispose();
  });

  it('requires a detached target, released lease and exact submission ticket', async () => {
    const f = fixture(),
      lease = take(f.owner.acquire());
    expect(f.owner.begin(encoder(), f.candidate)).toMatchObject({ ok: false, code: 'busy' });
    lease.release();
    expect(f.owner.begin(encoder(), f.source)).toMatchObject({ ok: false, code: 'invalid-input' });
    const tx = take(f.owner.begin(encoder(), f.candidate));
    const ticket = take(tx.issueTicket());
    expect(await tx.settle({ ...ticket }, () => success({ tick: 1, debtSeconds: 0 }))).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    let admitted = false;
    const pending = tx.settle(ticket, () => {
      admitted = true;
      return success({ tick: 1, debtSeconds: 0 });
    });
    expect(admitted).toBe(false);
    expect(f.owner.acquire()).toMatchObject({ ok: false, code: 'busy' });
    f.fences.shift()!();
    expect(take(await pending).revision).toBe(1);
    expect(admitted).toBe(true);
    expect(lease.read()).toMatchObject({ ok: false, code: 'stale' });
    f.owner.dispose();
  });

  it('preserves the source on an abort after fence and makes device loss terminal', async () => {
    const f = fixture(),
      controller = new AbortController();
    const tx = take(f.owner.begin(encoder(), f.candidate, { signal: controller.signal }));
    const ticket = take(tx.issueTicket());
    const pending = tx.settle(ticket, () => success({ tick: 1, debtSeconds: 0 }));
    controller.abort();
    f.fences.shift()!();
    expect(await pending).toMatchObject({ ok: false, code: 'aborted' });
    expect(f.owner.revision).toEqual(f.revision);
    const sourceLease = take(f.owner.acquire());
    expect(take(sourceLease.read()).buffer).toBe(f.source);
    sourceLease.release();
    const lost = take(f.owner.begin(encoder(), f.candidate));
    const lostTicket = take(lost.issueTicket());
    const settling = lost.settle(lostTicket, () => success({ tick: 1, debtSeconds: 0 }));
    f.lose();
    expect(await settling).toMatchObject({ ok: false, code: 'device-lost' });
    expect(f.owner.acquire()).toMatchObject({ ok: false, code: 'device-lost' });
    f.owner.dispose();
  });
  it('cancels before submission without consuming a revision', () => {
    const f = fixture(),
      tx = take(f.owner.begin(encoder(), f.candidate));
    expect(tx.cancel()).toMatchObject({ ok: true });
    expect(tx.issueTicket()).toMatchObject({ ok: false, code: 'stale' });
    expect(f.owner.revision).toEqual(f.revision);
    const lease = take(f.owner.acquire());
    expect(take(lease.read()).buffer).toBe(f.source);
    lease.release();
    f.owner.dispose();
  });
  it('accepts only the exact shared submission ticket after external preparation', async () => {
    const f = fixture(),
      sharedEncoder = encoder();
    const tx = take(f.owner.begin(sharedEncoder, f.candidate));
    expect(tx.prepareExternalSubmission()).toMatchObject({ ok: true });
    expect(tx.issueTicket()).toMatchObject({ ok: false, code: 'stale' });
    const wrong = take(f.submissions.submit(encoder()));
    expect(await tx.settle(wrong, () => success({ tick: 1, debtSeconds: 0 }))).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    f.fences.shift()!();
    const ticket = take(f.submissions.submit(sharedEncoder));
    let admitted = false;
    const pending = tx.settle(ticket, () => {
      admitted = true;
      return refusal('budget', 'physical admission rejected candidate');
    });
    expect(admitted).toBe(false);
    f.fences.shift()!();
    expect(await pending).toMatchObject({ ok: false, code: 'budget' });
    expect(admitted).toBe(true);
    const retained = take(f.owner.acquire());
    expect(take(retained.read())).toEqual({ buffer: f.source, value: { tick: 0, debtSeconds: 0.01 } });
    retained.release();
    f.owner.dispose();
  });

  it('makes an uncertain external submission failure terminal', () => {
    const f = fixture(),
      tx = take(f.owner.begin(encoder(), f.candidate));
    expect(tx.prepareExternalSubmission()).toMatchObject({ ok: true });
    expect(tx.failExternalSubmission('queue rejected the encoder')).toMatchObject({
      ok: false,
      code: 'faulted',
    });
    expect(tx.cancel()).toMatchObject({ ok: false, code: 'stale' });
    expect(f.owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    f.owner.dispose();
  });

  it('keeps a readback or admission exception terminal', async () => {
    const f = fixture(),
      tx = take(f.owner.begin(encoder(), f.candidate));
    const ticket = take(tx.issueTicket());
    const pending = tx.settle(ticket, () => {
      throw Error('readback failed');
    });
    f.fences.shift()!();
    expect(await pending).toMatchObject({ ok: false, code: 'faulted' });
    expect(f.owner.acquire()).toMatchObject({ ok: false, code: 'faulted' });
    f.owner.dispose();
  });
});
