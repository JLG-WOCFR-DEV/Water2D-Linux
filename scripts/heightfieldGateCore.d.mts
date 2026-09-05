export interface HeightfieldGateOptions {
  capturePath?: string | null;
  capturePresent?: boolean;
  visualReport?: Record<string, any> | null;
}

export interface HeightfieldGateDecision {
  schemaVersion: number;
  passed: boolean;
  failures: string[];
  requirements: {
    schemaVersion: number;
    sceneId: string;
    resolution: number;
    minimumTimedFrames: number;
    combinedGpuP95BudgetMs: number;
    visualSceneIds: ReadonlyArray<string>;
    minimumVisualRunsPerScene: number;
  };
  evidence: {
    sourceSchemaVersion: number | null;
    environment: Record<string, unknown>;
    runs: number;
    capturePath: string | null;
    capturePresent: boolean;
    maximumCombinedGpuP95Ms: number;
    budgetHeadroomMs: number;
    visual: {
      passed: boolean;
      scenes: number;
      runs: number;
      reportRenderer: string | null;
    };
  };
}

export const HEIGHTFIELD_GATE_REQUIREMENTS: Readonly<HeightfieldGateDecision['requirements']>;
export function evaluateHeightfieldGate(
  report: Record<string, any>,
  options?: HeightfieldGateOptions,
): HeightfieldGateDecision;
