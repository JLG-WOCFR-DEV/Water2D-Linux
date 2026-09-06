import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import ts from 'typescript';

// Reuse only the strict, self-contained GLB decoder and geometry. No shader or
// candidate mask is imported. Also exposes the independent BVH for witnesses.
export async function loadContactOracleAsset() {
  const root = new URL('../', import.meta.url);
  const catalogue = JSON.parse(await readFile(new URL('src/sceneAssets.json', root), 'utf8'));
  const asset = catalogue.find(a => a.id === 'duck');
  const bytes = await readFile(new URL(`public/${asset.path}`, root));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== asset.sha256 || bytes.length !== asset.bytes) throw new Error('GLB oracle différent du catalogue épinglé');
  const js = ts.transpileModule(await readFile(new URL('src/glbMesh.ts', root), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const geometry = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const triangles = geometry.parseGlb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return { mesh: { id: asset.path, sha256, triangles: triangles.map(t => t.positions) }, triangles, geometry };
}
