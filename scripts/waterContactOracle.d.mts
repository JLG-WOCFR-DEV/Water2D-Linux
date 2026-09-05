export interface PlaneContactScene {
  camera: { eye: number[]; fwd: number[]; right: number[]; up: number[] };
  width: number; height: number; tanF: number; waterLevel: number;
  body: { type: 'duck' | 'ball'; radius: number; position: number[]; quaternion: number[] };
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
}
export interface PlaneContactSample {
  world: number[]; pixel: number[]; length: number;
  visibility: 'visible' | 'occluded' | 'unresolved';
  matched?: boolean | null;
}
export interface PlaneContactOracle {
  version: string; scope: string; resolution: number; sampleSpacing: number;
  samples: PlaneContactSample[];
  visibleLength: number; occludedLength: number; unresolvedLength: number;
}
export interface PlaneContactComparison extends PlaneContactOracle {
  threshold: number; tolerancePixels: number; matchedLength: number; visibleCoverage: number; passed: boolean;
}
export function projectContactPoint(point: number[], camera: PlaneContactScene['camera'], width: number, height: number, tanF: number): number[] | null;
export function buildPlaneContactOracle(scene: PlaneContactScene, options?: { resolution?: number; sampleSpacing?: number }): PlaneContactOracle;
export function comparePlaneContactOracle(oracle: PlaneContactOracle, pixels: Uint8Array, width: number, height: number, options?: { threshold?: number; tolerancePixels?: number }): PlaneContactComparison;
export function planeContactOverlaySvg(result: PlaneContactComparison, width: number, height: number, pngBase64: string): string;
