export interface LiquidSmokeOptions {
  base: string;
  routes: string[];
  seconds: number;
  out: string;
  help?: boolean;
}
export interface LiquidSmokeRun {
  route: string;
  ready: boolean;
  readyAtEnd: boolean;
  visibilityStart: string;
  visibilityEnd: string;
  hiddenDuringRun: boolean;
  deviceCount: number;
  capture: string | null;
  error?: string;
  pageErrors: readonly string[];
  consoleErrors: readonly string[];
  gpuErrors: readonly string[];
}
export function parseLiquidSmokeArgs(args: readonly string[], now?: Date): LiquidSmokeOptions;
export function liquidSmokeVerdict(
  runs: readonly LiquidSmokeRun[],
  expectedRoutes: readonly string[],
): boolean;
