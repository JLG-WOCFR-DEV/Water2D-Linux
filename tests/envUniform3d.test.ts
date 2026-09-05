import { describe, expect, it } from 'vitest';
import {
  ENV3_BYTES,
  ENV3_FLOATS,
  ENV3_SLOT,
  ENV3_USED_FLOATS,
  ENV3_WGSL,
  createEnv3,
  env3WgslFieldOrder,
  writeEnv3,
  writeRenderSceneCounts,
} from '../src/envUniform3d';
import { shade3Program } from '../src/wgsl3d';
import { envStructFields } from '../src/wgslAudit';

describe('Env3 typé', () => {
  it('aligne 32 floats / 128 octets sur le struct WGSL', () => {
    expect(ENV3_FLOATS).toBe(32);
    expect(ENV3_BYTES).toBe(128);
    expect(ENV3_USED_FLOATS).toBe(28);
    expect(ENV3_SLOT.sunAz).toBe(12);
    expect(ENV3_SLOT.keyI).toBe(16);
    expect(ENV3_SLOT.bodies).toBe(20);
    expect(ENV3_SLOT.hfRes).toBe(24);
    expect(env3WgslFieldOrder()).toEqual(envStructFields(ENV3_WGSL));
    expect(envStructFields(shade3Program)).toEqual(env3WgslFieldOrder());
  });

  it('écrit les slots nommés sans env[12] magique', () => {
    const env = createEnv3();
    writeEnv3(env, {
      tap: [10, 20, 30],
      tapOn: 1,
      bmin: [-1, -2, -3],
      floorOn: 1,
      bmax: [4, 5, 6],
      time: 1.5,
      sunAz: 129,
      sunEl: 59,
      cutawayOff: 1,
      sel: 0,
      keyI: 0.8,
      fillI: 0.2,
      solidPts: 0,
      bloom: 0.6,
      bodies: 3.9,
      rocks: 999,
      lights: Number.NaN,
      solids: -4,
    });
    expect(env[ENV3_SLOT.tapX]).toBe(10);
    expect(env[ENV3_SLOT.sunAz]).toBe(129);
    expect(env[ENV3_SLOT.sunEl]).toBe(59);
    expect(env[ENV3_SLOT.keyI]).toBeCloseTo(0.8);
    expect(Array.from(env.slice(ENV3_SLOT.bodies, ENV3_SLOT.bodies + 4))).toEqual([3, 24, 0, 0]);
  });

  it('borne les compteurs de scène', () => {
    const env = new Float32Array(32);
    writeRenderSceneCounts(env, 3.9, 999, Number.NaN, -4);
    expect(Array.from(env.slice(20, 24))).toEqual([3, 24, 0, 0]);
  });
});
