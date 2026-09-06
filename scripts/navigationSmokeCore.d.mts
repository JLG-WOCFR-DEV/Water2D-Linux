export interface NavigationHealth {
  ready: boolean;
  frameCount: number;
  cameraEye: number[];
  cameraFwd: number[];
  simulationElapsedTime: number;
  queuePending?: boolean;
  fatalGpuError?: string | null;
  rendererError?: string | null;
  simulationError?: string | null;
}
export function assertNavigationHealth<T extends NavigationHealth>(health: T, options?: { minFrames?: number; idle?: boolean }): T;
export function assertProductionResources(resources: Array<{ url: string; status: number; bytes: number; sha256: string }>, bundle?: 'main' | 'main3d'): void;
