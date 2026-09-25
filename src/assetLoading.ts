import catalog from './sceneAssets.json' with { type: 'json' };

export type SceneAsset = typeof catalog[number];
export function sceneAsset(id: string): SceneAsset {
  const asset = catalog.find(asset => asset.id === id);
  if (!asset) throw new Error(`Asset inconnu : ${id}`);
  return asset;
}

export class AssetLoadError extends Error {
  constructor(readonly asset: SceneAsset, detail: string, cause?: unknown) {
    super(`Chargement de « ${asset.label} » impossible : ${detail}`, { cause });
    this.name = 'AssetLoadError';
  }
}

/** Cache only completed CPU data. An abandoned request cannot poison a retry. */
export function cacheCompleted<T>(loader: (signal?: AbortSignal) => Promise<T>) {
  let cached: T | undefined;
  return async (signal?: AbortSignal): Promise<T> => {
    signal?.throwIfAborted();
    if (cached !== undefined) return cached;
    const value = await loader(signal);
    signal?.throwIfAborted();
    cached = value;
    return value;
  };
}

export async function loadAsset<T>(
  asset: SceneAsset,
  decode: (bytes: ArrayBuffer) => T | Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  try {
    signal?.throwIfAborted();
    const response = await fetch(`${import.meta.env.BASE_URL}${asset.path}`, { signal });
    if (!response.ok) throw new AssetLoadError(asset, `HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    signal?.throwIfAborted();
    if (bytes.byteLength !== asset.bytes || hash !== asset.sha256) throw new AssetLoadError(asset, 'fichier incomplet ou corrompu');
    const value = await decode(bytes);
    signal?.throwIfAborted();
    return value;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof AssetLoadError) throw error;
    throw new AssetLoadError(asset, 'fichier illisible ou téléchargement interrompu', error);
  }
}
