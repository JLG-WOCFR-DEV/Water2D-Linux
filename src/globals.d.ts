export {};

declare global {
  interface Window {
    __bootState?: { mode: '2d' | 'pbf' | 'flex'; phase: 'loading' | 'running' | 'error'; startedAt: number; error: string | null };
    __result?: Record<string, unknown>;
    __done?: boolean;
    __shot?: string;
    __presentRuntimeFailure?: (raw: string) => void;
    __getLog?: () => string;
    __simRef?: () => unknown;
    __sceneDocument?: () => unknown;
    __editHistory?: () => { undo: number; redo: number; selectedId: string | null };
    __guidedExperience?: () => {
      id: string;
      title: string;
      objective: string;
      actions: string[];
      holeW: number;
      tapOn: boolean;
      persist: boolean;
    };
    __workshopAudio?: () => {
      enabled: boolean;
      volume: number;
      context: boolean;
      nodes: number;
      state: string;
    };
    __sceneLibrary?: () => {
      open: boolean;
      count: number;
      titles: string[];
      selected: string | null;
      trash: boolean;
      mode: '2d' | '3d' | 'flex';
    };
    __lastPngCapture?: {
      width: number;
      height: number;
      bytes: number;
      png: boolean;
      withUi: boolean;
      dataUrl?: string;
    };
    __lastCaptureError?: string;
    __scene2d?: () => {
      id: string | null;
      look: {
        skyDay: number;
        skyWarmth: number;
        sun: number;
        spec: number;
        scatter: number;
        depthAbs: number;
        glitter: number;
        lightAz: number;
        lightEl: number;
      } | null;
      persist: boolean;
    };
    __objectScreen?: (id: string) => { x: number; y: number } | null;
    __pickAudit?: () => {
      paused: boolean;
      simulationElapsedTime: number;
      physicsTicks: number;
      heightfieldElapsed: number | null;
      selectedId: string | null;
      selection: { kind: string; index: number } | null;
      insp: string;
      bodies: Array<{ id: string; index: number; type: number; x: number; y: number; z: number; r: number }>;
    };
    __placePickPair?: () => {
      frontId: string;
      backId: string;
      frontIndex: number;
      backIndex: number;
      frontScreen: { x: number; y: number } | null;
      backScreen: { x: number; y: number } | null;
    } | null;
    __visualFrame?: number;
    __visualFrameAck?: number;
    __visualSequenceFrames?: number;
    __renderSsfrDiagnostic?: (view: string) => Promise<{ view: string; id: number; previous: number }>;
    __readWaterContactProbe?: (fullField?: boolean) => Promise<unknown>;
    __renderPlaneContactAudit?: () => Promise<unknown>;
    __advanceWaterAudit?: (frames: number) => Promise<{ frames: number; checkpoints: unknown[] }>;
    __clockAudit?: { prepare(kind: 'rest' | 'impact' | 'duck'): Promise<void>; advance(times: number[]): Promise<unknown>; snapshot(): Promise<unknown>; guideReference(): Promise<unknown> };
    __stirAudit?: {
      play(events: unknown[], right: readonly number[], up: readonly number[]): Promise<unknown>;
      snapshot(): Promise<unknown>;
      linear(durationS: number, pixels: number, eventHz: number): unknown[];
    };
    __simIsGpu?: boolean;
    __inkAppearance2D?: {
      state(): import('./renderer').Renderer['inkAppearance'];
      enable(options?: Parameters<import('./renderer').Renderer['enablePassiveInkRender']>[1]): Promise<import('./renderer').Renderer['inkAppearance']>;
      disable(): Promise<void>;
      inject(command: import('./fluidMaterial').InkCommand): Promise<import('./fluidMaterial').MaterialResult>;
      setDiagnostic(mode: 0 | 1 | 2 | 3 | 4): Promise<void>;
      setView(view: { zoom: number; cx: number; cy: number; panX: number; panY: number }): Promise<void>;
      capture(): Promise<import('./frameCapture').FramePixels>;
    };
    __inkDiffusion2D?: {
      state(): Readonly<import('./inkDiffusion2d').InkDiffusionStatus> & {
        refusal: Extract<import('./inkDiffusion2d').InkDiffusionPreflight, { ok: false }> | null;
      };
      preflight(steps: number, dt: number): import('./inkDiffusion2d').InkDiffusionPreflight;
      retry(): import('./inkDiffusion2d').InkDiffusionPreflight;
      configure(D: number): Promise<import('./fluidMaterial').MaterialResult>;
      diagnostics(): Promise<Readonly<import('./inkDiffusion2d').InkDiffusionStatus>>;
      advance(dt: number, steps: number): Promise<Readonly<import('./inkDiffusion2d').InkDiffusionStatus>>;
      stepTicks(ticks: number): Promise<Readonly<import('./inkDiffusion2d').InkDiffusionStatus>>;
    };
    __ink3D?: {
      state(): import('./sim3d').Sim3D['materialState'] & { refusal: import('./fluidMaterial').MaterialReason | null };
      enable(profile?: import('./fluidMaterial').InkProfile): Promise<import('./fluidMaterial').MaterialResult>;
      inject(command: import('./fluidMaterial').InkCommand): Promise<import('./fluidMaterial').MaterialResult>;
      setEmitter(c: number): Promise<import('./fluidMaterial').MaterialResult>;
      flush(): Promise<import('./fluidMaterial').MaterialResult>;
      snapshot(): Promise<import('./fluidMaterialSnapshot').MaterialSnapshot3DV1>;
      reset(frac?: number): Promise<void>;
      grow(requested: number): Promise<import('./sim3d').CapacityResizeResult3D>;
      advance(frames: number): Promise<{ frames: number; state: import('./sim3d').Sim3D['materialState'] }>;
      capture(): Promise<import('./frameCapture').FramePixels>;
      switchRenderer(kind: import('./fluidRenderer3d').FluidRendererKind3D): Promise<void>;
    };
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
    __quality?: () => import('./visualQuality').QualitySnapshot;
    __frameMetrics?: (after?: number) => ReturnType<import('./frameMetrics').FrameMetrics['read']>;
    __prepareQualityAudit?: () => Promise<unknown>;
    __gpuAdapter?: GPUAdapter;
    __gpuHealth?: () => {
      ready: boolean;
      mode: '2d' | '3d-pbf' | '3d-flex';
      elapsedMs: number;
      frameCount: number;
      completedFrameCount: number;
      rendererFrameCount?: number;
      firstFrameMs: number | null;
      rendererKind: string;
      rendererSwitchError?: string | null;
      rendererTransition?: Record<string, unknown> | null;
      lastFrameAt: number | null;
      particleCount: number;
      capacity: number;
      paused: boolean;
      hidden: boolean;
      queuePending: boolean;
      fatalGpuError: string | null;
      rendererError: string | null;
      simulationError: string | null;
      cameraYaw?: number;
      cameraPitch?: number;
      cameraMode?: 'orbit' | 'swim';
      cameraEye?: [number, number, number];
      cameraFwd?: [number, number, number];
      simulationElapsedTime: number;
      guideElapsedTime?: number | null;
      physicsTicks?: number;
      clock?: ReturnType<import('./fixedStepClock').FixedStepClock['snapshot']>;
      stirImpulse?: [number, number];
      stirPath?: number;
    };
    __wgslVer?: string;
  }
}
