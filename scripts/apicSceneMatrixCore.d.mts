export const APIC_SCENE_IDS: readonly ['rest', 'dam-break', 'rotation', 'impact'];
export const APIC_SCENE_CONTRACTS: Readonly<Record<string, Readonly<{
  id: string;
  scenario: string;
  particleCount: number;
  maximumEscapedOpenTopRatio: number;
}>>>;
export function isQualifiedApicScene(scene: Record<string, any>): boolean;
export function createApicSceneCase(sceneId?: string): {
  scene: Record<string, any>;
  state: { positions: Float32Array; velocities: Float32Array; particleCount: number };
};
