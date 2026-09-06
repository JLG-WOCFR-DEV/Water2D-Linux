import type { ContactMesh, PlaneContactScene, PlaneContactOracle } from './waterContactOracle.mjs';
export function contactFixtureScenes(mesh: ContactMesh): (PlaneContactScene & { name: string })[];
export function renderContactWitness(scene: PlaneContactScene, raycastMesh: (origin: number[], ray: number[]) => number): { pixels: Uint8Array; crossings: number; method: string };
export function contactNegativeMasks(positive: Uint8Array, oracle: PlaneContactOracle, width: number, height: number): Record<string, Uint8Array>;
