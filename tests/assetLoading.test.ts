import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { AssetLoadError, cacheCompleted, loadAsset, sceneAsset } from '../src/assetLoading';
import { parseGlb } from '../src/glbMesh';

afterEach(() => vi.unstubAllGlobals());
const bytes = new Uint8Array([1, 2, 3, 4]);
const asset = { ...sceneAsset('duck'), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
describe('asset loading and cancellation', () => {
  it('identifies a missing asset without invoking its decoder', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    const decode = vi.fn();
    await expect(loadAsset(asset, decode)).rejects.toThrow(/canard.*HTTP 404/);
    expect(decode).not.toHaveBeenCalled();
  });
  it('rejects HTTP 200 corruption before decoding', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([4, 3, 2, 1]))));
    const decode = vi.fn();
    await expect(loadAsset(asset, decode)).rejects.toThrow(/corrompu/);
    expect(decode).not.toHaveBeenCalled();
  });
  it('reports decoding failure with its asset and original cause', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(bytes)));
    const error = await loadAsset(asset, parseGlb).catch(e => e);
    expect(error).toBeInstanceOf(AssetLoadError);
    expect(error.asset.id).toBe('duck');
    expect(error.cause.message).toMatch(/GLB/);
  });
  it('does not keep failed attempts in the CPU cache', async () => {
    const loader = vi.fn().mockRejectedValueOnce(new Error('404')).mockResolvedValue('loaded');
    const load = cacheCompleted(loader);
    await expect(load()).rejects.toThrow('404');
    expect(await load()).toBe('loaded');
    expect(await load()).toBe('loaded');
    expect(loader).toHaveBeenCalledTimes(2);
  });
  it('prevents a late cancelled result from replacing a successful retry', async () => {
    let finish!: (value: string) => void;
    const loader = vi.fn().mockImplementationOnce(() => new Promise<string>(r => { finish = r; })).mockResolvedValue('new');
    const load = cacheCompleted(loader), ac = new AbortController();
    const old = load(ac.signal).catch(e => e);
    ac.abort();
    expect(await load()).toBe('new');
    finish('obsolete');
    expect(await old).toMatchObject({ name: 'AbortError' });
    expect(await load()).toBe('new');
  });
  it('preserves cancellation instead of presenting an asset error', async () => {
    const ac = new AbortController(); ac.abort();
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    await expect(loadAsset(asset, () => 1, ac.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
