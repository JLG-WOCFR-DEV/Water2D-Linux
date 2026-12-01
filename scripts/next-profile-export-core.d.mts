export interface ExportedPassProfile {
  schemaVersion: 1;
  deviceKey: string;
  complete: boolean;
  requestedFrames: number;
  acceptedFrames: number;
  rejectedFrames: number[];
  passes: { name: string; samplesMs: number[] }[];
  source: string;
  note: string;
}
export function exportPassProfile(
  report: {
    passed?: boolean;
    device?: { vendor?: string; architecture?: string; fallback?: boolean };
    rounds?: { profile?: { status?: string; timings?: { name: string; ms: number }[] | null } }[];
    pageErrors?: string[];
    consoleErrors?: string[];
    gpuErrors?: string[];
  },
  expectedPasses: readonly string[],
): ExportedPassProfile;
