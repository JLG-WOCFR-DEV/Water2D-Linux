type Lease = { kind: string; token: symbol };
export function retainFrameForReadback(gate: { acquire(kind: string, options?: { signal?: AbortSignal }): Promise<Lease>; release(lease: Lease): void; check(lease: Lease): void }, measuring: () => boolean): { finish(): void; active(): boolean; restore(): void };
