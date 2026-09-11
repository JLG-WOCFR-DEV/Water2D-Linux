import { describe, expect, it } from 'vitest';
import {
  CAPTURE_HEIGHT,
  CAPTURE_WIDTH,
  captureFilename,
  compositeCaptureUi,
  downsampleRgba,
  letterboxRgba,
  pngMagicOk,
  THUMB_HEIGHT,
  THUMB_WIDTH,
} from '../src/frameCapture';

function solid(width: number, height: number, r: number, g: number, b: number) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
  }
  return { rgba, width, height };
}

describe('capture PNG G13', () => {
  it('réduit et recadre sans toucher à la physique', () => {
    const src = solid(8, 4, 20, 80, 180);
    const thumb = downsampleRgba(src, THUMB_WIDTH, THUMB_HEIGHT);
    expect(thumb.width).toBe(THUMB_WIDTH);
    expect(thumb.height).toBe(THUMB_HEIGHT);
    expect(thumb.rgba[0]).toBe(20);
    const framed = letterboxRgba(src, CAPTURE_WIDTH, CAPTURE_HEIGHT);
    expect(framed.width).toBe(CAPTURE_WIDTH);
    expect(framed.height).toBe(CAPTURE_HEIGHT);
    expect(framed.rgba.length).toBe(CAPTURE_WIDTH * CAPTURE_HEIGHT * 4);
    const ui = compositeCaptureUi(framed, 'Bac');
    expect(ui.width).toBe(CAPTURE_WIDTH);
    expect(ui.rgba[1]).not.toBe(framed.rgba[1]);
  });

  it('reconnaît un PNG et nomme le fichier', () => {
    expect(pngMagicOk(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe(true);
    expect(pngMagicOk(new Uint8Array([0, 1, 2, 3]))).toBe(false);
    expect(captureFilename('scene', 42)).toBe('water2d-42.png');
    expect(captureFilename('ui', 42)).toBe('water2d-ui-42.png');
  });
});
