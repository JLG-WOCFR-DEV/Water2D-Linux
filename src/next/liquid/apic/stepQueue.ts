/**
 * The solver's own command queue. A batch of quanta can be handed over in several pieces, submitted over successive
 * pictures so that a heavy one never holds the card for longer than a frame (liquid/smoothView.ts). Everything else the
 * solver does keeps the order it was asked in: a value written while pieces wait (a gesture, a setting) is applied after
 * the last one, exactly as if the batch had been submitted whole; a submission first sends the pieces that wait.
 */
export interface StepPiece {
  readonly commands: GPUCommandBuffer;
  /** What the piece holds, always the same name for the same work: its cost is learnt under it. */
  readonly kind: string;
}

type Write = readonly [buffer: GPUBuffer, offset: number, data: GPUAllowSharedBufferSource];

export class StepQueue {
  private pieces: StepPiece[] = [];
  private writes: Write[] = [];

  constructor(private readonly queue: GPUQueue) {}

  /** The pieces not submitted yet, in order. */
  get waiting(): readonly StepPiece[] {
    return this.pieces;
  }

  /** Takes a batch encoded in pieces; those of an earlier one go first. */
  hold(pieces: readonly StepPiece[]): void {
    this.finish();
    this.pieces = [...pieces];
  }
  /** Submits the next `count` pieces, then, after the last one, the values written meanwhile. */
  advance(count: number): void {
    const next = this.pieces.splice(0, Math.max(0, Math.floor(count)));
    if (next.length) this.queue.submit(next.map((piece) => piece.commands));
    if (this.pieces.length) return;
    for (const [buffer, offset, data] of this.writes.splice(0)) this.queue.writeBuffer(buffer, offset, data);
  }
  finish(): void {
    if (this.pieces.length) this.advance(this.pieces.length);
  }
  /** Forgets what waits: the solver is disposed and its buffers with it. */
  drop(): void {
    this.pieces = [];
    this.writes = [];
  }

  writeBuffer(
    buffer: GPUBuffer,
    offset: number,
    data: GPUAllowSharedBufferSource,
    dataOffset?: number,
    size?: number,
  ): void {
    if (this.pieces.length) this.writes.push([buffer, offset, copyOf(data, dataOffset, size)]);
    else this.queue.writeBuffer(buffer, offset, data, dataOffset, size);
  }
  submit(commands: Iterable<GPUCommandBuffer>): void {
    this.finish();
    this.queue.submit(commands);
  }
  /** Of what was sent; pieces still waiting are not. */
  onSubmittedWorkDone(): Promise<undefined> {
    return this.queue.onSubmittedWorkDone();
  }
  writeTexture(...args: Parameters<GPUQueue['writeTexture']>): void {
    this.finish();
    this.queue.writeTexture(...args);
  }
}

/** The bytes a write names, kept apart from the caller's array: offset and size count its elements, as in WebGPU. */
function copyOf(data: GPUAllowSharedBufferSource, dataOffset = 0, size?: number): Uint8Array<ArrayBuffer> {
  const view = ArrayBuffer.isView(data),
    unit = view && 'BYTES_PER_ELEMENT' in data ? (data.BYTES_PER_ELEMENT as number) : 1,
    base = view ? data.byteOffset : 0,
    from = dataOffset * unit,
    bytes = size === undefined ? data.byteLength - from : size * unit;
  return new Uint8Array(new Uint8Array(view ? data.buffer : data, base + from, bytes));
}

/** `device` with `queue` in place of its own: the solver and its parts go through it without knowing. */
export function deviceThrough(device: GPUDevice, queue: StepQueue): GPUDevice {
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(device, {
    get(target, key) {
      if (key === 'queue') return queue;
      const known = bound.get(key);
      if (known) return known;
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      const method: unknown = value.bind(target);
      bound.set(key, method);
      return method;
    },
  });
}
