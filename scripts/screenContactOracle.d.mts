import type {
  PlaneContactOracle,
  PlaneContactComparison,
  PlaneContactSample,
} from './waterContactOracle.mjs';

export type ScreenContactOracle = Pick<
  PlaneContactOracle,
  'version' | 'scope' | 'width' | 'height' | 'visibleLength' | 'occludedLength' | 'unresolvedLength'
> & {
  samples: Array<Omit<PlaneContactSample, 'world'>>;
  segments: number[][][];
  ambiguousCells: number;
  step: number;
};

export function traceScreenInterface(input: {
  width: number;
  height: number;
  sampleGap: (x: number, y: number) => number;
  bounds?: number[];
  step?: number;
}): ScreenContactOracle;
export function buildScreenContactOracle(
  probe: unknown,
  options?: { step?: number },
): Promise<ScreenContactOracle>;
export function compareScreenContactOracle(
  oracle: ScreenContactOracle,
  pixels: Uint8Array,
  width: number,
  height: number,
  options?: { threshold?: number; tolerancePixels?: number },
): ScreenContactOracle & Omit<PlaneContactComparison, keyof PlaneContactOracle>;
