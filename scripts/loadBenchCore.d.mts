export interface LoadBenchOptions {
  dist: string;
  routes: string[];
  caches: ('cold' | 'warm')[];
  repeat: number;
  gpuIdle: boolean;
  capture: boolean;
  prefix: string;
  server: 'vite' | 'static';
  out: string;
  help?: boolean;
}
export interface TimingEntry {
  name: string;
  entryType: string;
  transferSize: number;
  decodedBodySize: number;
  responseEnd: number;
}
export interface ByteTotal {
  transfer: number;
  decoded: number;
  count: number;
}
export interface BytesBefore {
  total: ByteTotal;
  byKind: Record<string, ByteTotal>;
  late: ByteTotal & { urls: string[] };
}
export interface Transition {
  at: number;
  stage: string;
  percent: number;
}
export interface StageDurations {
  beforeLoading: number;
  stages: { stage: string; startMs: number; durationMs: number }[];
}
export interface LoadBenchRun {
  route: string;
  cache: string;
  readyAt: number;
  pipelines: { created: number };
  bytes: BytesBefore;
}
export function parseLoadBenchArgs(args: readonly string[], now?: Date): LoadBenchOptions;
export function routeHash(route: string): string;
export function resourceKind(url: string): string;
export function bytesBefore(entries: readonly TimingEntry[], readyAt: number): BytesBefore;
export function stageDurations(transitions: readonly Transition[], readyAt: number): StageDurations;
export function barSteps(transitions: readonly Transition[]): Record<string, number>;
export function markdownTable(runs: readonly LoadBenchRun[], options: { qualified: boolean }): string;
