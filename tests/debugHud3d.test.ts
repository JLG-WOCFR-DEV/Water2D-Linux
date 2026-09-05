import { describe, expect, it } from 'vitest';
import { cycleSsfrViewValue, formatDebugHud3D, formatGpuErrorOverlay, ssfrViewLabel } from '../src/debugHud3d';
import { SSFR_VIEW, SSFR_VIEW_OPTIONS } from '../src/ssfr';

describe('HUD debug 3D', () => {
  it('cycle les 21+ vues SSFR y compris nappe et SSR', () => {
    expect(cycleSsfrViewValue('final', 1)).toBe(SSFR_VIEW_OPTIONS[1].value);
    expect(cycleSsfrViewValue(SSFR_VIEW_OPTIONS[SSFR_VIEW_OPTIONS.length - 1].value, 1)).toBe('final');
    expect(ssfrViewLabel(SSFR_VIEW.wallSheet)).toContain('nappe');
    expect(ssfrViewLabel(SSFR_VIEW.ssr)).toMatch(/SSR|reflet/i);
    expect(ssfrViewLabel(SSFR_VIEW.hybridMask)).toMatch(/hybride/i);
  });

  it('affiche renderer, vue, erreur GPU et timings', () => {
    const text = formatDebugHud3D({
      renderer: 'ssfr',
      view: SSFR_VIEW.wallSheet,
      hybrid: true,
      wallAdhesion: 0.45,
      particleLod: 'surface 900/1200',
      gpuError: 'shade 199:21 invalid vector swizzle',
      lastPass: 'ssfr.shade',
      gpuTimings: [
        { name: 'shade', ms: 4.2 },
        { name: 'depth', ms: 1.1 },
      ],
    });
    expect(text).toContain('masque hybride');
    expect(text).toContain('nappe');
    expect(text).toContain('ssfr.shade');
    expect(text).toContain('4.20ms');
    expect(formatGpuErrorOverlay('ssfr.shade', 'boom')).toContain('ssfr.shade');
  });
});
