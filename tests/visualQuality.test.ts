import { expect, it } from 'vitest';
import { VISUAL_QUALITY_2D, VISUAL_QUALITY_3D } from '../src/visualQuality';

it('allows only reconstruction and pixel-density controls in visual presets', () => {
  const allowed = new Set(['o_blur', 'o_cf', 'o_res', 'o_qual', 'o_taa3']);
  for (const mode of [VISUAL_QUALITY_2D, VISUAL_QUALITY_3D]) {
    for (const preset of Object.values(mode)) {
      expect(Object.keys(preset).every((id) => allowed.has(id))).toBe(true);
      expect(Number(preset.o_res)).toBeGreaterThanOrEqual(50);
    }
  }
});
