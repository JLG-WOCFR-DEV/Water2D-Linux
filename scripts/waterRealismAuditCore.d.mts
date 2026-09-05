export interface WaterRegionMetrics {
  pixelCount: number;
  meanLuma: number;
  lumaStddev: number;
  lumaP05: number;
  lumaP95: number;
  chromaMean: number;
  chromaStddev: number;
  neighborContrastMean: number;
  neighborContrastP95: number;
  nearBlackRatio: number;
  nearWhiteRatio: number;
  clippedChannelRatio: number;
}
export function waterRuntimeFailures(
  result: { ok?: boolean; error?: string | null } | null,
  health: {
    ready?: boolean;
    frameCount?: number;
    fatalGpuError?: string | null;
    rendererError?: string | null;
    simulationError?: string | null;
  } | null,
): string[];
export function analyzeWaterRegion(
  pixels: Uint8Array,
  width: number,
  height: number,
  region?: { x0?: number; x1?: number; y0?: number; y1?: number },
): WaterRegionMetrics;
export function analyzeWaterFrame(
  pixels: Uint8Array,
  width: number,
  height: number,
  cameraAngle?: string,
): {
  overall: WaterRegionMetrics;
  center: WaterRegionMetrics;
  verticalLumaSpan: number;
  centerUniformityRisk: boolean;
};
export interface WaterlineMaskMetrics {
  pixelCount: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  horizontalSpan: number;
  activeColumnCount: number;
  projectedContourCoverage: number;
  largestComponentRatio: number;
  passed: boolean;
}
export function analyzeWaterlineMask(
  pixels: Uint8Array,
  width: number,
  height: number,
  threshold?: number,
): WaterlineMaskMetrics;
