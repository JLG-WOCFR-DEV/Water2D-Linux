export interface ContactMesh { id: string; sha256: string; triangles: number[][][] }
export interface PlaneContactScene {
  camera: { eye: number[]; fwd: number[]; right: number[]; up: number[] };
  width: number; height: number; tanF: number; waterLevel: number;
  body: { type: 'duck' | 'ball'; radius: number; position: number[]; quaternion: number[] };
  mesh?: ContactMesh;
  occluders?: number[][][];
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
}
export interface PlaneContactSample {
  world: number[]; pixel: number[]; length: number;
  visibility: 'visible' | 'occluded' | 'unresolved'; matched?: boolean | null;
}
export interface PlaneContactOracle {
  version: string; scope: string; width: number; height: number; geometry: string; meshSha256: string | null;
  resolution: number; sampleSpacing: number; samples: PlaneContactSample[];
  visibleLength: number; occludedLength: number; unresolvedLength: number;
}
export interface PlaneContactComparison extends PlaneContactOracle {
  threshold: number; tolerancePixels: number; matchedLength: number; visibleCoverage: number;
  region: string; positivePixels: number; truePositivePixels: number; falsePositivePixels: number;
  precision: number; reasons: string[]; passed: boolean;
}
export function intersectTrianglesWithPlane(triangles: number[][][], waterLevel: number, epsilon?: number): number[][][];
export function projectContactPoint(point: number[], camera: PlaneContactScene['camera'], width: number, height: number, tanF: number): number[] | null;
export function buildPlaneContactOracle(scene: PlaneContactScene, options?: { resolution?: number; sampleSpacing?: number }): PlaneContactOracle;
export function comparePlaneContactOracle(oracle: PlaneContactOracle, pixels: Uint8Array, width: number, height: number, options?: { threshold?: number; tolerancePixels?: number }): PlaneContactComparison;
export function planeContactOverlaySvg(result: PlaneContactComparison, width: number, height: number, pngBase64: string): string;
