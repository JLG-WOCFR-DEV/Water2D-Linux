import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { collectSceneAssets } from '../scripts/sceneAssetPackage.mjs';
import catalog from '../src/sceneAssets.json' with { type: 'json' };

describe('production asset package', () => {
  it('ships the eleven pinned assets, excluding Blender sources and unused textures', () => {
    const files = collectSceneAssets(process.cwd(), catalog);
    expect(files).toHaveLength(11);
    expect(files.every(f => !/marble|\.blend/.test(f.fileName))).toBe(true);
  });
  it('fails on missing, corrupted, duplicate and out-of-package files', () => {
    const root = mkdtempSync(join(tmpdir(), 'water2d-assets-'));
    const asset = { ...catalog[0], path: 'assets/test.glb', bytes: 4, sha256: createHash('sha256').update('test').digest('hex') };
    try {
      mkdirSync(join(root, 'public/assets'), { recursive: true });
      expect(() => collectSceneAssets(root, [asset])).toThrow();
      writeFileSync(join(root, 'public/assets/test.glb'), 'test');
      expect(collectSceneAssets(root, [asset])).toHaveLength(1);
      expect(() => collectSceneAssets(root, [asset, asset])).toThrow(/dupliqué/);
      expect(() => collectSceneAssets(root, [{ ...asset, path: 'assets/../../secret' }])).toThrow(/invalide/);
      writeFileSync(join(root, 'public/assets/test.glb'), 'oops');
      expect(() => collectSceneAssets(root, [asset])).toThrow(/modifié/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('déclare l’attribut JSON Vite, sans masquer l’avertissement', () => {
    const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    const loading = readFileSync(new URL('../src/assetLoading.ts', import.meta.url), 'utf8');
    const scene = readFileSync(new URL('../src/sceneDocument.ts', import.meta.url), 'utf8');
    expect(vite).toContain("from './src/sceneAssets.json' with { type: 'json' }");
    expect(loading).toContain("from './sceneAssets.json' with { type: 'json' }");
    expect(scene).toContain("from './sceneAssets.json' with { type: 'json' }");
    expect(vite).not.toContain('VITE_CONFIG_NATIVE_IGNORE_WARNING');
  });
});
