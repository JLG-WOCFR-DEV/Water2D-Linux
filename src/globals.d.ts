export {};

declare global {
  interface Window {
    __result?: Record<string, unknown>;
    __done?: boolean;
    __shot?: string;
    __getLog?: () => string;
    __simRef?: () => unknown;
    __simIsGpu?: boolean;
    __bisectDone?: boolean;
    __prof?: { dt: number[]; tSim: number; tRen: number; n: number };
    __gpuAdapter?: GPUAdapter;
    __wgslVer?: string;
  }
}
