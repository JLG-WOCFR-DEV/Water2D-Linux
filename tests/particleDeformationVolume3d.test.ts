import { describe, expect, it } from 'vitest';
import { particleDeformationVolume3d } from './oracles/particleDeformationVolume3d';
import { particleLagrangianVolume3d } from './oracles/particleLagrangianVolume3d';

const patch = (f: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1]) => {
  const determinant = f[0] * (f[4] * f[8] - f[5] * f[7])
    - f[1] * (f[3] * f[8] - f[5] * f[6])
    + f[2] * (f[3] * f[7] - f[4] * f[6]);
  return Array.from({ length: 125 }, (_, index) => {
    const x = index % 5, y = Math.floor(index / 5) % 5, z = Math.floor(index / 25);
    const relative = [x - 2, y - 2, z - 2].map(value => value * 0.1);
    return { position: [0, 1, 2].map(row => 1.2 + f[row * 3] * relative[0]
        + f[row * 3 + 1] * relative[1] + f[row * 3 + 2] * relative[2]),
      deformation: [...f], J: determinant, restVolume: 0.001 };
  });
};

describe('RF-31 material ellipsoid surface diagnostic', () => {
  it('keeps a sheared 3D patch near its rest coverage and material volume', () => {
    const initial = patch(), shear = patch([1, 1.2, 0, 0, 1, 0, 0, 0, 1]);
    const rest = particleDeformationVolume3d(initial, 0.01);
    const changed = particleDeformationVolume3d(shear, 0.01);
    expect(changed.targetDeformationVolume).toBeCloseTo(rest.targetDeformationVolume, 12);
    expect(changed.volume / rest.volume).toBeCloseTo(1, 1);
    const restMaterial = particleLagrangianVolume3d(initial, [5, 5, 5]);
    const changedMaterial = particleLagrangianVolume3d(shear, [5, 5, 5]);
    expect(restMaterial.signedVolume).toBeCloseTo(0.4 ** 3, 12);
    expect(changedMaterial.signedVolume).toBeCloseTo(restMaterial.signedVolume, 12);
    expect(changedMaterial.invertedTetrahedra).toBe(0);
  });

  it('follows coherent compression and preserves a detached droplet outside the patch', () => {
    const regular = patch(), compressed = patch([0.85, 0, 0, 0, 1, 0, 0, 0, 1]);
    const rest = particleDeformationVolume3d(regular, 0.01);
    const squeezed = particleDeformationVolume3d(compressed, 0.01);
    expect(squeezed.targetJVolume / rest.targetJVolume).toBeCloseTo(0.85, 12);
    expect(squeezed.volume / rest.volume).toBeCloseTo(0.85, 1);
    const drop = { ...regular[0], position: [2.2, 1.2, 1.2] };
    const withDrop = particleDeformationVolume3d([...regular, drop].reverse(), 0.01);
    expect(Math.abs((withDrop.volume - rest.volume) / drop.restVolume - 1)).toBeLessThan(0.08);
    expect(particleLagrangianVolume3d(compressed, [5, 5, 5]).signedVolume
      / particleLagrangianVolume3d(regular, [5, 5, 5]).signedVolume).toBeCloseTo(0.85, 12);
  });

  it('rejects inverted F, exposes F/J disagreement and enforces a voxel budget', () => {
    const inconsistent = patch(); inconsistent[0].J = 1.2;
    expect(particleDeformationVolume3d(inconsistent, 0.02).maximumDeformationJMismatch)
      .toBeCloseTo(Math.abs(1 / 1.2 - 1), 12);
    const inverted = patch(); inverted[0].deformation[0] = -1;
    expect(() => particleDeformationVolume3d(inverted, 0.02)).toThrow(/inverted/);
    expect(() => particleDeformationVolume3d(patch(), 0.001)).toThrow(/exceeds budget/);
    expect(particleLagrangianVolume3d(patch([-1, 0, 0, 0, 1, 0, 0, 0, 1]), [5, 5, 5])
      .invertedTetrahedra).toBeGreaterThan(0);
  });
});
