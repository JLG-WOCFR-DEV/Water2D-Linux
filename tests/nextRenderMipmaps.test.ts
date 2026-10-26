import { describe, expect, it } from 'vitest';
import { mipLevelCount } from '../src/next/render/core/mipmaps';

describe('mip chains', () => {
  it('goes down to one texel along the longer side', () => {
    expect(mipLevelCount(2048, 2048)).toBe(12);
    expect(mipLevelCount(2048, 1024)).toBe(12);
    expect(mipLevelCount(1600, 900)).toBe(11);
    expect(mipLevelCount(1, 1)).toBe(1);
  });
});
