export type TimestampInterval = { name: string; beginNs: string; endNs: string };
export function timestampIntervals(names: string[], timestamps: BigUint64Array): TimestampInterval[];
export function intervalEnvelope(intervals: TimestampInterval[]): { samples: number; beginNs: string; endNs: string; spanMs: number; unionMs: number; sumMs: number; overlapMs: number } | null;
export function readProfileIntervals(profile: { pendingNames: string[]; readBuffer?: { getMappedRange(...args: number[]): ArrayBuffer }; read(): Promise<{ name: string; ms: number }[] | null> }): Promise<{ timings: { name: string; ms: number }[] | null; intervals: TimestampInterval[] | null }>;
