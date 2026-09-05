export {};

declare global {
  interface Window {
    __result?: Record<string, unknown>;
    __done?: boolean;
    __shot?: string;
    __getLog?: () => string;
    __simRef?: () => unknown;
    __visualFrame?: number;
    __visualFrameAck?: number;
    __visualSequenceFrames?: number;
    __renderSsfrDiagnostic?: (view: string) => Promise<{ view: string; id: number; previous: number }>;
    __readWaterContactProbe?: () => Promise<unknown>;
    __renderPlaneContactAudit?: () => Promise<unknown>;
    __advanceWaterAudit?: (frames: number) => Promise<{ frames: number; checkpoints: unknown[] }>;
    __simIsGpu?: boolean;
    __benchmark2D?: {
      setPaused(value: boolean): void;
      solveExact(dt: number, steps: number): Promise<{
        dt: number;
        steps: number;
        simulatedSeconds: number;
        wallMs: number;
        gpuTimestampSupported: boolean;
        gpuPassTimings: Array<{ name: string; ms: number }>;
      }>;
      renderCurrent(): Promise<void>;
    };
    __bisectDone?: boolean;
    __prof?: { dt: number[]; tSim: number; tRen: number; n: number };
    __gpuAdapter?: GPUAdapter;
    __gpuHealth?: () => {
      ready: boolean;
      mode: '3d-pbf' | '3d-flex';
      elapsedMs: number;
      frameCount: number;
      lastFrameAt: number | null;
      particleCount: number;
      capacity: number;
      paused: boolean;
      hidden: boolean;
      queuePending: boolean;
      fatalGpuError: string | null;
      rendererError: string | null;
      simulationError: string | null;
      cameraYaw: number;
      cameraPitch: number;
      cameraMode: 'orbit' | 'swim';
      cameraEye: [number, number, number];
      cameraFwd: [number, number, number];
      simulationElapsedTime: number;
    };
    __wgslVer?: string;
  }
}
