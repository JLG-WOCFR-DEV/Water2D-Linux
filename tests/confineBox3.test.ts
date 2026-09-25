import { describe, expect, it } from 'vitest';
import {
  CONFINE_MARGIN_3,
  confineParticle3,
  TAP_APERTURE_LIP_3,
} from '../src/confineBox3';
import { packSim3DModeFlags, SIM3D_MODE_IPBF_INTERIOR, SIM3D_MODE_TAP_APERTURE } from '../src/gpuParams';
import { kPredict as kPredict3 } from '../src/wgsl3d';

const TANK = {
  min: [-220, 0, -220] as const,
  max: [220, 300, 220] as const,
};

const TAP = { tapX: -216, tapZ: 182 };

describe('bac 3D fermé hors robinet', () => {
  it('plaque au plafond une particule au-dessus du robinet fermé', () => {
    const y = TANK.max[1] + 40;
    const [x, confinedY, z] = confineParticle3(
      [TAP.tapX, y, TAP.tapZ],
      TANK,
      { floorOn: true, tapAperture: false, ...TAP },
    );
    expect(x).toBeGreaterThanOrEqual(TANK.min[0]);
    expect(x).toBeLessThanOrEqual(TANK.max[0]);
    expect(z).toBeGreaterThanOrEqual(TANK.min[2]);
    expect(z).toBeLessThanOrEqual(TANK.max[2]);
    expect(confinedY).toBe(TANK.max[1] - CONFINE_MARGIN_3);
    expect(confinedY).toBeLessThanOrEqual(TANK.max[1]);
  });

  it('laisse le puits ouvert seulement pendant l’émission', () => {
    const y = TANK.max[1] - TAP_APERTURE_LIP_3 + 1;
    const open = confineParticle3(
      [TAP.tapX, y + 50, TAP.tapZ],
      TANK,
      { floorOn: true, tapAperture: true, ...TAP },
    );
    const closed = confineParticle3(
      [TAP.tapX, y + 50, TAP.tapZ],
      TANK,
      { floorOn: true, tapAperture: false, ...TAP },
    );
    expect(open[1]).toBeGreaterThan(TANK.max[1]);
    expect(closed[1]).toBe(TANK.max[1] - CONFINE_MARGIN_3);
  });

  it('embarque le bit d’ouverture dans P.mode sans toucher IPBF', () => {
    expect(packSim3DModeFlags({ ipbfInteriorTension: true })).toBe(SIM3D_MODE_IPBF_INTERIOR);
    expect(packSim3DModeFlags({ tapAperture: true })).toBe(SIM3D_MODE_TAP_APERTURE);
    expect(packSim3DModeFlags({ ipbfInteriorTension: true, tapAperture: true }))
      .toBe(SIM3D_MODE_IPBF_INTERIOR | SIM3D_MODE_TAP_APERTURE);
    expect(kPredict3).toContain('(P.mode & MODE_TAP_APERTURE) != 0u');
    expect(kPredict3).toContain('const MODE_TAP_APERTURE : u32 = 2u');
  });
});
