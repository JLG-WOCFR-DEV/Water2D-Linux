import { describe, expect, it } from 'vitest';
import {
  isCameraNavIntent, isNumericPlaceIntent, isStirIntent, type AimedCommand2D,
} from '../src/aimedCommands2d';

describe('commandes C4 pour G7', () => {
  it('sépare agitation, placement et caméra', () => {
    const stir: AimedCommand2D = { kind: 'stir', x: 1, y: 2, dx: 3, dy: 0, radius: 10 };
    const place: AimedCommand2D = { kind: 'place', object: 'duck', x: 8, y: 9 };
    const camera: AimedCommand2D = { kind: 'camera', recenter: true, panX: 12 };
    expect(isStirIntent(stir)).toBe(true);
    expect(isNumericPlaceIntent(place)).toBe(true);
    expect(isCameraNavIntent(camera)).toBe(true);
    expect(isStirIntent(place)).toBe(false);
    expect(isStirIntent(camera)).toBe(false);
  });
});
