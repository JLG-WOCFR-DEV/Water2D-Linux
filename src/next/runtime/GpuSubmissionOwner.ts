import { refusal, success, type Result } from '../contracts/common';
import type { SubmissionTicket } from '../contracts/simulation';

const detail = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Issues tickets only for command encoders actually submitted to this device. */
export class GpuSubmissionOwner {
  private readonly tickets = new WeakMap<GPUCommandEncoder, SubmissionTicket>();
  private readonly used = new WeakSet<GPUCommandEncoder>();
  private readonly terminal: Promise<Result<void>>;
  private lost = false;
  private closed = false;
  private nextId = 0;

  private constructor(
    readonly device: GPUDevice,
    readonly deviceGeneration: number,
  ) {
    this.terminal = device.lost.then(
      (info) => {
        this.lost = true;
        return refusal('device-lost', `GPU device lost: ${info.message}`);
      },
      (error) => {
        this.lost = true;
        return refusal('device-lost', `GPU device loss: ${detail(error)}`);
      },
    );
  }

  static create(device: GPUDevice, deviceGeneration: number): Result<GpuSubmissionOwner> {
    if (
      !device?.queue ||
      typeof device.queue.submit !== 'function' ||
      typeof device.queue.onSubmittedWorkDone !== 'function' ||
      !device.lost ||
      typeof device.lost.then !== 'function' ||
      !Number.isSafeInteger(deviceGeneration) ||
      deviceGeneration < 1
    ) {
      return refusal('invalid-input', 'A live GPU device and generation are required');
    }
    return success(new GpuSubmissionOwner(device, deviceGeneration));
  }

  submit(encoder: GPUCommandEncoder): Result<SubmissionTicket> {
    if (this.closed) return refusal('disposed', 'GPU submission owner is closed');
    if (this.lost) return refusal('device-lost', 'GPU device is lost');
    if (!encoder || typeof encoder.finish !== 'function') {
      return refusal('invalid-input', 'GPU command encoder is required');
    }
    if (this.used.has(encoder)) return refusal('stale', 'GPU encoder already submitted or consumed');
    if (!Number.isSafeInteger(this.nextId + 1)) return refusal('faulted', 'GPU ticket counter exhausted');
    this.used.add(encoder);
    try {
      this.device.queue.submit([encoder.finish()]);
    } catch (error) {
      return refusal('faulted', `GPU queue submit failed: ${detail(error)}`);
    }

    let fence: Promise<void>;
    try {
      fence = this.device.queue.onSubmittedWorkDone();
    } catch {
      fence = new Promise<void>(() => {});
    }
    // A rejected fence cannot establish that GPU work has stopped. Retain the
    // pending ticket until device loss instead of releasing submitted owners.
    const safeFence = fence.then<Result<void>, Result<void>>(
      () =>
        this.lost ? refusal('device-lost', 'GPU device was lost before completion') : success(undefined),
      () => this.terminal,
    );
    const ticket: SubmissionTicket = Object.freeze({
      deviceGeneration: this.deviceGeneration,
      id: `gpu-submission-${++this.nextId}`,
      completed: Promise.race([safeFence, this.terminal]),
    });
    this.tickets.set(encoder, ticket);
    return success(ticket);
  }

  recognizes(encoder: GPUCommandEncoder, ticket: SubmissionTicket): boolean {
    return !!encoder && this.tickets.get(encoder) === ticket;
  }

  dispose(): void {
    this.closed = true;
  }
}
