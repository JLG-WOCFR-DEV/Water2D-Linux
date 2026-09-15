import { describe, expect, it } from 'vitest';
import {
  bakeIblIrr, bakeIblSpec, bakeIblSpecMipChain, dirFromEquirect, encodeRgba16Float, encodeRgba16FloatRows, envColor, equirectFromDir,
  ATMOSPHERE_TURBIDITY, float32ToFloat16Bits, IBL_IRR_H, IBL_IRR_W, IBL_SPEC_H, IBL_SPEC_MIP_COUNT, IBL_SPEC_W, sunDirFromDeg
} from '../src/ibl';
import { lightingAmbiance3D } from '../src/lightingAmbiance3d';

describe('IBL latlong procédural', () => {
  it('sunDir suit azimut / élévation', () => {
    const s = sunDirFromDeg(0, 90);
    expect(s[1]).toBeCloseTo(1, 5);
    const e = sunDirFromDeg(90, 0);
    expect(e[0]).toBeCloseTo(0, 5);
    expect(e[2]).toBeCloseTo(1, 5);
  });

  it('equirect est inversible sur l équateur', () => {
    const d = dirFromEquirect(0.25, 0.5);
    const uv = equirectFromDir(d);
    expect(uv[0]).toBeCloseTo(0.25, 4);
    expect(uv[1]).toBeCloseTo(0.5, 4);
  });

  it('le soleil produit plus de lumière que le nadir et reste HDR', () => {
    const sun = sunDirFromDeg(129, 59);
    const hi = envColor(sun, sun, 1, 0.42);
    const lo = envColor([0, -1, 0], sun, 1, 0.42);
    const lum = (c: number[]) => 0.21 * c[0] + 0.72 * c[1] + 0.07 * c[2];
    expect(lum(hi)).toBeGreaterThan(lum(lo));
    const spec = bakeIblSpec(129, 59, 1, 0.42);
    let peak = 0;
    for (let i = 0; i < spec.length; i += 4) peak = Math.max(peak, spec[i], spec[i + 1], spec[i + 2]);
    expect(peak).toBeGreaterThan(1);
  });

  it('produit un ciel atmosphérique continu sans bruit directionnel', () => {
    expect(ATMOSPHERE_TURBIDITY).toBeGreaterThan(2);
    const sun = sunDirFromDeg(129, 59);
    const a = envColor([1, 0.30, 0], sun, 1, 0.42);
    const b = envColor([1, 0.301, 0.001], sun, 1, 0.42);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.01);
    expect(envColor(sun, sun, 1, 0.42)[0]).toBeGreaterThan(4);
  });

  it('la nuit assombrit ciel et sol sans casser le HDR de midi', () => {
    const midi = lightingAmbiance3D('midi');
    const nuit = lightingAmbiance3D('nuit');
    const midiSun = sunDirFromDeg(midi.sunAz, midi.sunEl);
    const nuitSun = sunDirFromDeg(nuit.sunAz, nuit.sunEl);
    const lum = (c: readonly number[]) => 0.21 * c[0] + 0.72 * c[1] + 0.07 * c[2];
    const midiZenith = envColor([0, 1, 0], midiSun, midi.keyI, midi.fillI);
    const nuitZenith = envColor([0, 1, 0], nuitSun, nuit.keyI, nuit.fillI);
    const midiGround = envColor([0, -1, 0], midiSun, midi.keyI, midi.fillI);
    const nuitGround = envColor([0, -1, 0], nuitSun, nuit.keyI, nuit.fillI);
    const midiHorizon = envColor([1, 0.02, 0], midiSun, midi.keyI, midi.fillI);
    const nuitHorizon = envColor([1, 0.02, 0], nuitSun, nuit.keyI, nuit.fillI);
    expect(lum(nuitZenith)).toBeLessThan(lum(midiZenith) * 0.12);
    expect(lum(nuitGround)).toBeLessThan(lum(midiGround) * 0.12);
    expect(lum(nuitHorizon)).toBeLessThan(lum(midiHorizon) * 0.25);
    expect(lum(nuitZenith)).toBeGreaterThan(0.002);
    expect(envColor(midiSun, midiSun, midi.keyI, midi.fillI)[0]).toBeGreaterThan(4);
    expect(lum(envColor(nuitSun, nuitSun, nuit.keyI, nuit.fillI))).toBeGreaterThan(lum(nuitZenith));
  });

  it('bake spec + irr : latlong HDR float, encodage f16', () => {
    expect(IBL_SPEC_W).toBe(256);
    expect(IBL_SPEC_H).toBe(128);
    const spec = bakeIblSpec(129, 59, 1, 0.42);
    expect(spec).toHaveLength(IBL_SPEC_W * IBL_SPEC_H * 4);
    expect(spec[3]).toBe(1);
    const irr = bakeIblIrr(spec, IBL_SPEC_W, IBL_SPEC_H);
    expect(irr).toHaveLength(IBL_IRR_W * IBL_IRR_H * 4);
    expect(irr[3]).toBe(1);
    const packed = encodeRgba16Float(spec);
    expect(packed).toHaveLength(spec.length);
    expect(float32ToFloat16Bits(1)).toBe(0x3c00);
  });

  it('préfiltre cinq niveaux GGX et élargit le pic HDR avec la rugosité', () => {
    expect(IBL_SPEC_MIP_COUNT).toBe(5);
    const base = bakeIblSpec(129, 59, 1, 0.42, 32, 16);
    const mips = bakeIblSpecMipChain(base, 32, 16, 5, 12);
    expect(mips.map(m => [m.width, m.height])).toEqual([
      [32, 16], [16, 8], [8, 4], [4, 2], [2, 1],
    ]);
    expect(mips.map(m => m.roughness)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    const peak = (data: Float32Array) => {
      let value = 0;
      for (let i = 0; i < data.length; i += 4) value = Math.max(value, data[i], data[i + 1], data[i + 2]);
      return value;
    };
    expect(peak(mips[4].data)).toBeLessThan(peak(mips[0].data));
    expect(mips[4].data.every(Number.isFinite)).toBe(true);
  });

  it('aligne les petits mips rgba16float sur des lignes de 256 octets', () => {
    const src = new Float32Array(new ArrayBuffer(16 * 8 * 16));
    src.fill(1);
    const encoded = encodeRgba16FloatRows(src, 16, 8);
    expect(encoded.bytesPerRow).toBe(256);
    expect(encoded.data).toHaveLength(128 * 8);
    expect(encoded.data[0]).toBe(0x3c00);
    expect(encoded.data[63]).toBe(0x3c00);
    expect(encoded.data[64]).toBe(0);
    expect(encoded.data[128]).toBe(0x3c00);
  });
});
