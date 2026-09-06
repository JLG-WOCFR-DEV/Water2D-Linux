import type { SceneAsset } from '../src/assetLoading';
export function collectSceneAssets(root: string, catalog: SceneAsset[]): Array<{ fileName: string; source: Buffer }>;
