import { describe, expect, it } from 'vitest';
import { HeightfieldSurface3D } from '../src/heightfieldSurface3d';

describe('contrat de surface partagée', () => {
  it('conserve le buffer et lit le niveau courant sans recréer la source', () => {
    const surface = Object.assign(Object.create(HeightfieldSurface3D.prototype) as HeightfieldSurface3D, {
      stateBuffer: {} as GPUBuffer,
      resolution: 256,
      minX: -220, maxX: 220, minZ: -220, maxZ: 220,
      waterLevel: 100,
    });
    const source = surface.renderSource();
    expect(source.stateBuffer).toBe(surface.stateBuffer);
    expect(source.waterLevel).toBe(100);
    surface.waterLevel = 84;
    expect(source.waterLevel).toBe(84);
    expect(source.resolution).toBe(256);
    surface.setDomain(-220, 100, -220, 220);
    expect([source.minX, source.maxX, source.minZ, source.maxZ]).toEqual([-220, 100, -220, 220]);
    expect(source.stateBuffer).toBe(surface.stateBuffer);
    expect(() => surface.setDomain(0, 0, -220, 220)).toThrow();
  });
});
