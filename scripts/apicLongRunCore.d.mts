export const APIC_LONG_RUN_MODES: readonly ['apic', 'pic', 'flip'];
export const APIC_LONG_RUN_OPEN_TOP_RATIOS: Readonly<Record<string, number>>;
export const APIC_LONG_RUN_SCENE_CONTRACTS: Readonly<Record<string, Record<string, any>>>;
export const APIC_LONG_RUN_THRESHOLDS: Readonly<Record<string, number>>;
export function createApicLongRunSceneCase(sceneId: string): {
  scene: Record<string, any>;
  state: { positions: Float32Array; velocities: Float32Array; particleCount: number };
};
export function createApicLongRunReport(input: Record<string, any>): Record<string, any>;
