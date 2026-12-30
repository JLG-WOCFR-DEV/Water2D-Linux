/**
 * WebGPU extended-range (HDR/EDR) canvas negotiation and highlight extension helpers.
 * Mirrors the proven `rgba16float` + `toneMapping: { mode: 'extended' }` pattern:
 * SDR midtones stay identical up to `HDR_KNEE`, while bright highlights (sun glints,
 * caustics, speculars) extend smoothly up to display `headroom`.
 */

export type HdrPreference = 'auto' | 'hdr' | 'sdr';

/**
 * Scene-linear luminance where HDR output leaves the SDR tone-mapped curve.
 * The default tank measures 0.75 at its 99th percentile, 0.96 at 99.9 and 1.24 on its glints.
 */
export const HDR_KNEE = 0.7;
/** Scene-linear luminance mapped to full HDR headroom. */
export const HDR_WHITE = 1.4;
/**
 * Default headroom assumed on the web (where WebGPU does not expose live screen nits):
 * conservative ×2 avoids clipping on MacBook XDR / desktop HDR monitors at high brightness.
 */
export const HDR_WEB_HEADROOM = 2.0;
export const HDR_MIN_HEADROOM = 1.0;
export const HDR_MAX_HEADROOM = 8.0;
export const HDR_OUTPUT_FORMAT: GPUTextureFormat = 'rgba16float';

export interface HdrOutputState {
  readonly range: 'hdr' | 'sdr';
  readonly preference: HdrPreference;
  readonly format: GPUTextureFormat;
  readonly colorSpace: PredefinedColorSpace;
  readonly toneMapping: GPUCanvasToneMappingMode;
  readonly headroom: number;
  readonly knee: number;
  readonly white: number;
  readonly dynamicRange: 'high' | 'standard';
  readonly cause: string;
}

export interface ConfigureCanvasOutputOptions {
  readonly context: GPUCanvasContext;
  readonly device: GPUDevice;
  readonly preferredFormat: GPUTextureFormat;
  readonly preference: HdrPreference;
  readonly headroom?: number;
  readonly alphaMode?: GPUCanvasAlphaMode;
  readonly usage?: GPUTextureUsageFlags;
  readonly displayHighDynamicRange?: boolean;
}

export function clampHdrHeadroom(value: number): number {
  if (!Number.isFinite(value)) return HDR_WEB_HEADROOM;
  return Math.min(HDR_MAX_HEADROOM, Math.max(HDR_MIN_HEADROOM, value));
}

export function parseHdrPreference(raw: string | null | undefined): HdrPreference {
  if (raw == null) return 'auto';
  const normalized = raw.trim().toLowerCase();
  if (
    normalized === '1' ||
    normalized === 'on' ||
    normalized === 'true' ||
    normalized === 'hdr' ||
    normalized === 'extended'
  ) {
    return 'hdr';
  }
  if (
    normalized === '0' ||
    normalized === 'off' ||
    normalized === 'false' ||
    normalized === 'sdr' ||
    normalized === 'standard'
  ) {
    return 'sdr';
  }
  return 'auto';
}

export function parseHdrHeadroom(raw: string | null | undefined, fallback = HDR_WEB_HEADROOM): number {
  if (raw == null || raw.trim() === '') return clampHdrHeadroom(fallback);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? clampHdrHeadroom(parsed) : clampHdrHeadroom(fallback);
}

export function detectDisplayHdr(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches;
}

/**
 * Configures a WebGPU canvas for HDR (`rgba16float` + `toneMapping: { mode: 'extended' }`)
 * when requested or auto-detected on an HDR display, falling back cleanly to SDR otherwise.
 */
export function configureCanvasOutput(options: ConfigureCanvasOutputOptions): HdrOutputState {
  const { context, device, preferredFormat, preference, alphaMode = 'opaque', usage } = options;
  const requestedHeadroom = clampHdrHeadroom(options.headroom ?? HDR_WEB_HEADROOM);
  const displayHdr = options.displayHighDynamicRange ?? detectDisplayHdr();
  const dynamicRange = displayHdr ? 'high' : 'standard';

  const sdrConfig: GPUCanvasConfiguration = {
    device,
    format: preferredFormat,
    alphaMode,
    ...(usage !== undefined ? { usage } : {}),
  };

  const makeSdrState = (cause: string): HdrOutputState => {
    context.configure(sdrConfig);
    const got = context.getConfiguration?.();
    return {
      range: 'sdr',
      preference,
      format: got?.format ?? preferredFormat,
      colorSpace: got?.colorSpace ?? 'srgb',
      toneMapping: got?.toneMapping?.mode ?? 'standard',
      headroom: 1,
      knee: HDR_KNEE,
      white: HDR_WHITE,
      dynamicRange,
      cause,
    };
  };

  if (preference === 'sdr') {
    return makeSdrState('disabled by preference');
  }
  if (preference === 'auto' && !displayHdr) {
    return makeSdrState('display reports dynamic-range: standard');
  }
  if (requestedHeadroom <= 1) {
    return makeSdrState('headroom <= 1');
  }

  const hdrConfig: GPUCanvasConfiguration = {
    device,
    format: HDR_OUTPUT_FORMAT,
    colorSpace: 'srgb',
    toneMapping: { mode: 'extended' },
    alphaMode,
    ...(usage !== undefined ? { usage } : {}),
  };

  try {
    context.configure(hdrConfig);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return makeSdrState(`extended canvas rejected (${message})`);
  }

  const got = context.getConfiguration?.();
  if (got && (got.toneMapping?.mode !== 'extended' || got.format !== HDR_OUTPUT_FORMAT)) {
    return makeSdrState('browser did not activate extended rgba16float canvas');
  }

  return {
    range: 'hdr',
    preference,
    format: got?.format ?? HDR_OUTPUT_FORMAT,
    colorSpace: got?.colorSpace ?? 'srgb',
    toneMapping: got?.toneMapping?.mode ?? 'extended',
    headroom: requestedHeadroom,
    knee: HDR_KNEE,
    white: HDR_WHITE,
    dynamicRange,
    cause: preference === 'hdr' && !displayHdr ? 'forced by preference' : '',
  };
}

/** Unclamped IEC 61966-2-2 sRGB EOTF (sign-preserving for extended range). */
export function srgbToLinearExtended(c: number): number {
  const a = Math.abs(c);
  const lin = a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4;
  return c < 0 ? -lin : lin;
}

/** Unclamped IEC 61966-2-2 sRGB OETF (extends smoothly above 1.0). */
export function linearToSrgbExtended(l: number): number {
  const a = Math.abs(l);
  const enc = a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055;
  return l < 0 ? -enc : enc;
}

/**
 * CPU reference of `post.wgsl`'s `hdrExtend`: preserves the SDR tone-mapped color below `knee`,
 * and smoothly boosts linear luminance above `knee` up to `headroom` at `white`.
 */
export function extendHdrColor(
  sceneLinearRgb: readonly [number, number, number],
  sdrMappedRgb: readonly [number, number, number],
  headroom: number,
  knee = HDR_KNEE,
  white = HDR_WHITE,
  whiteSdrLuma = 0.99,
): [number, number, number] {
  const luma =
    0.2126 * Math.max(0, sceneLinearRgb[0]) +
    0.7152 * Math.max(0, sceneLinearRgb[1]) +
    0.0722 * Math.max(0, sceneLinearRgb[2]);
  if (headroom <= 1 || luma <= knee) {
    return [sdrMappedRgb[0], sdrMappedRgb[1], sdrMappedRgb[2]];
  }
  const safeKnee = Math.max(knee, 1e-4);
  const safeWhite = Math.max(white, safeKnee * 1.01);
  const u = Math.min(1, Math.max(0, Math.log2(luma / safeKnee) / Math.log2(safeWhite / safeKnee)));
  const smooth = u * u * (3 - 2 * u);
  const ref = Math.max(whiteSdrLuma, 0.5);
  const gain = 1 + (headroom / ref - 1) * smooth;
  return [
    linearToSrgbExtended(Math.min(srgbToLinearExtended(sdrMappedRgb[0]) * gain, headroom)),
    linearToSrgbExtended(Math.min(srgbToLinearExtended(sdrMappedRgb[1]) * gain, headroom)),
    linearToSrgbExtended(Math.min(srgbToLinearExtended(sdrMappedRgb[2]) * gain, headroom)),
  ];
}
