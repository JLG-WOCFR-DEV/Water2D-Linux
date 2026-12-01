import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SceneAsset3D } from '../src/tapAsset3d';

afterEach(() => vi.restoreAllMocks());

function stubAsset(device: GPUDevice) {
  const destroyed = { nodes: 0, triangles: 0, params: 0, pbr: 0, albedo: 0 };
  const asset = Object.create(SceneAsset3D.prototype) as SceneAsset3D & { destroyed: typeof destroyed };
  Object.assign(asset, {
    device,
    refs: 0,
    alive: true,
    nodes: { destroy: () => { destroyed.nodes += 1; } },
    triangles: { destroy: () => { destroyed.triangles += 1; } },
    params: { destroy: () => { destroyed.params += 1; } },
    bodyAlbedo: { destroy: () => { destroyed.albedo += 1; } },
    pbr: { destroy: () => { destroyed.pbr += 1; } },
    destroyed,
  });
  return asset;
}

describe('atlas GPU de scène partagé', () => {
  it('un device, un create, switch sans nouvelle copie', async () => {
    const device = {} as GPUDevice;
    const created: ReturnType<typeof stubAsset>[] = [];
    vi.spyOn(SceneAsset3D, 'create').mockImplementation(async (d) => {
      const asset = stubAsset(d);
      created.push(asset);
      return asset;
    });
    const first = await SceneAsset3D.acquire(device);
    const second = await SceneAsset3D.acquire(device);
    expect(created).toHaveLength(1);
    expect(second).toBe(first);
    first.release();
    expect(created[0].destroyed.pbr).toBe(0);
    expect(created[0].destroyed.albedo).toBe(0);
    second.release();
    expect(created[0].destroyed.pbr).toBe(1);
    expect(created[0].destroyed.albedo).toBe(1);
    await SceneAsset3D.acquire(device);
    expect(created).toHaveLength(2);
  });

  it('deux devices restent distincts', async () => {
    const a = {} as GPUDevice;
    const b = {} as GPUDevice;
    let creates = 0;
    vi.spyOn(SceneAsset3D, 'create').mockImplementation(async (d) => {
      creates += 1;
      return stubAsset(d);
    });
    const left = await SceneAsset3D.acquire(a);
    const right = await SceneAsset3D.acquire(b);
    expect(creates).toBe(2);
    expect(left).not.toBe(right);
    left.release();
    right.release();
  });

  it('SSFR et heightfield acquièrent l’atlas, plus un create isolé', () => {
    const ssfr = readFileSync(new URL('../src/render3d.ts', import.meta.url), 'utf8');
    const heightfield = readFileSync(new URL('../src/heightfieldRender3d.ts', import.meta.url), 'utf8');
    expect(ssfr).toContain('SceneAsset3D.acquire');
    expect(heightfield).toContain('SceneAsset3D.acquire');
    expect(ssfr).not.toContain('SceneAsset3D.create');
    expect(heightfield).not.toContain('SceneAsset3D.create');
    expect(ssfr).toContain('this.sceneAsset?.release()');
    expect(heightfield).toContain('this.sceneAsset?.release()');
  });
});
