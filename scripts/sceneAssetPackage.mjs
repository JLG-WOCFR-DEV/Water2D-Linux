import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';

/** Fail the build before emitting a partial or silently changed asset set. */
export function collectSceneAssets(root, catalog) {
  const publicRoot = resolve(root, 'public');
  const names = new Set();
  return catalog.map(asset => {
    const path = resolve(publicRoot, asset.path);
    if (!asset.path.startsWith('assets/') || relative(publicRoot, path).startsWith('..') || names.has(asset.path)) {
      throw new Error(`Chemin d’asset invalide ou dupliqué : ${asset.path}`);
    }
    names.add(asset.path);
    const source = readFileSync(path);
    const hash = createHash('sha256').update(source).digest('hex');
    if (source.length !== asset.bytes || hash !== asset.sha256 || !asset.license || !asset.source) {
      throw new Error(`Asset incomplet, modifié ou sans provenance : ${asset.path}`);
    }
    return { fileName: asset.path, source };
  });
}
