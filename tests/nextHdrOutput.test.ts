import { describe, expect, it, vi } from 'vitest';
import {
  HDR_KNEE,
  HDR_OUTPUT_FORMAT,
  HDR_WEB_HEADROOM,
  HDR_WHITE,
  clampHdrHeadroom,
  configureCanvasOutput,
  extendHdrColor,
  linearToSrgbExtended,
  parseHdrHeadroom,
  parseHdrPreference,
  srgbToLinearExtended,
} from '../src/next/render/core/hdrOutput';

function makeMockContext(opts?: { rejectExtended?: boolean; downgradeToneMapping?: boolean }) {
  let activeConfig: GPUCanvasConfiguration | null = null;
  const configure = vi.fn((config: GPUCanvasConfiguration) => {
    if (opts?.rejectExtended && config.toneMapping?.mode === 'extended') {
      throw new TypeError('extended toneMapping unsupported');
    }
    activeConfig = opts?.downgradeToneMapping
      ? { ...config, toneMapping: { mode: 'standard' } }
      : { ...config };
  });
  const getConfiguration = vi.fn(() => activeConfig);
  return {
    context: { configure, getConfiguration } as unknown as GPUCanvasContext,
    configure,
    getConfiguration,
  };
}

const dummyDevice = {} as GPUDevice;

describe('Water2D HDR output negotiation and highlight extension', () => {
  it('parses ?hdr= preference values with clean auto default', () => {
    expect(parseHdrPreference(null)).toBe('auto');
    expect(parseHdrPreference('auto')).toBe('auto');
    expect(parseHdrPreference('1')).toBe('hdr');
    expect(parseHdrPreference('extended')).toBe('hdr');
    expect(parseHdrPreference('0')).toBe('sdr');
    expect(parseHdrPreference('off')).toBe('sdr');
  });

  it('parses and clamps ?hdrHeadroom= safely', () => {
    expect(parseHdrHeadroom(null)).toBe(HDR_WEB_HEADROOM);
    expect(parseHdrHeadroom('3.5')).toBe(3.5);
    expect(parseHdrHeadroom('0.2')).toBe(1);
    expect(parseHdrHeadroom('99')).toBe(8);
    expect(clampHdrHeadroom(Number.NaN)).toBe(HDR_WEB_HEADROOM);
  });

  it('configures rgba16float extended canvas on HDR displays in auto mode', () => {
    const { context, configure } = makeMockContext();
    const state = configureCanvasOutput({
      context,
      device: dummyDevice,
      preferredFormat: 'bgra8unorm',
      preference: 'auto',
      displayHighDynamicRange: true,
    });
    expect(state.range).toBe('hdr');
    expect(state.format).toBe(HDR_OUTPUT_FORMAT);
    expect(state.toneMapping).toBe('extended');
    expect(state.headroom).toBe(HDR_WEB_HEADROOM);
    expect(configure).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'rgba16float',
        colorSpace: 'srgb',
        toneMapping: { mode: 'extended' },
      }),
    );
  });

  it('stays in SDR on standard dynamic range displays in auto mode', () => {
    const { context } = makeMockContext();
    const state = configureCanvasOutput({
      context,
      device: dummyDevice,
      preferredFormat: 'bgra8unorm',
      preference: 'auto',
      displayHighDynamicRange: false,
    });
    expect(state.range).toBe('sdr');
    expect(state.format).toBe('bgra8unorm');
    expect(state.headroom).toBe(1);
  });

  it('falls back cleanly to SDR when extended configure throws or browser ignores extended mode', () => {
    const rejecting = makeMockContext({ rejectExtended: true });
    const rejectedState = configureCanvasOutput({
      context: rejecting.context,
      device: dummyDevice,
      preferredFormat: 'bgra8unorm',
      preference: 'hdr',
      displayHighDynamicRange: true,
    });
    expect(rejectedState.range).toBe('sdr');
    expect(rejectedState.format).toBe('bgra8unorm');
    expect(rejectedState.headroom).toBe(1);

    const downgrading = makeMockContext({ downgradeToneMapping: true });
    const downgradedState = configureCanvasOutput({
      context: downgrading.context,
      device: dummyDevice,
      preferredFormat: 'bgra8unorm',
      preference: 'hdr',
      displayHighDynamicRange: true,
    });
    expect(downgradedState.range).toBe('sdr');
    expect(downgradedState.format).toBe('bgra8unorm');
    expect(downgradedState.headroom).toBe(1);
  });

  it('preserves SDR colors below knee and extends highlights past 1.0 up to headroom above knee', () => {
    const belowKnee = extendHdrColor([0.5, 0.4, 0.3], [0.62, 0.55, 0.48], 2.0, HDR_KNEE, HDR_WHITE);
    expect(belowKnee).toEqual([0.62, 0.55, 0.48]);

    const sdrMode = extendHdrColor([8, 8, 8], [0.95, 0.95, 0.95], 1.0, HDR_KNEE, HDR_WHITE);
    expect(sdrMode).toEqual([0.95, 0.95, 0.95]);

    const highlight = extendHdrColor([12, 12, 12], [0.98, 0.98, 0.98], 2.5, HDR_KNEE, HDR_WHITE);
    expect(highlight[0]).toBeGreaterThan(1.0);
    expect(srgbToLinearExtended(highlight[0])).toBeLessThanOrEqual(2.5 + 1e-5);
    expect(linearToSrgbExtended(srgbToLinearExtended(1.35))).toBeCloseTo(1.35, 6);
  });

  it('lifts the glints of the default tank above SDR white, not its body', () => {
    const lift = (luma: number, mapped: number) =>
      extendHdrColor(
        [luma, luma, luma],
        [mapped, mapped, mapped],
        HDR_WEB_HEADROOM,
        undefined,
        undefined,
        0.85,
      )[0];
    expect(lift(0.69, 0.71)).toBe(0.71); // body of the water, untouched
    expect(lift(0.75, 0.72)).toBeLessThan(0.76); // no visible step at the knee
    expect(lift(1.24, 0.8)).toBeGreaterThan(1); // measured peak
  });
});
