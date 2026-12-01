import { describe, expect, it } from 'vitest';
import {
  boxDistance,
  encodeFixedBoxes,
  fixedFluidVolume,
  fixedFractions,
  fixedGeometry,
  sphericalCapVolume,
} from '../src/next/liquid/apic/fixedObstacles';
import { apicLayout, TIERS } from '../src/next/liquid/apic/layout';
import { bocalScene } from '../src/next/content/scenes/bocalScene';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';
import { TILT_MAX_DEG, tiltFromDrag, tiltRelaxed } from '../src/next/ui/forces';
import { sloshPeriod } from '../src/next/dev/bowlCheck';
import fixedShader from '../src/next/liquid/apic/fixedObstacles.wgsl?raw';
import apicShader from '../src/next/liquid/apic/apic3d.wgsl?raw';
import type { SceneDoc4 } from '../src/next/scene-v2/types';

const R = 0.09;
const layoutOf = (scene: SceneDoc4, volume?: number) => {
  const layout = apicLayout(scene, TIERS.default, volume);
  if (!layout.ok) throw new Error(layout.detail);
  return layout.value;
};
const geometryOf = (scene: SceneDoc4) => {
  const geometry = fixedGeometry(scene, layoutOf(scene), false);
  if (!geometry.ok) throw new Error(geometry.detail);
  return geometry.value;
};

describe('Bocal rond: the spherical wall', () => {
  it('is the sphere inscribed in the tank bounds, the water inside it', () => {
    const layout = layoutOf(bocalScene),
      [wall] = geometryOf(bocalScene);
    expect(wall.cavity).toBe(true);
    expect(wall.half[0] * layout.dxMetres).toBeCloseTo(R, 9);
    const cells = (metres: readonly number[]) =>
      metres.map((v, a) => (v - layout.originMetres[a]) / layout.dxMetres);
    expect(boxDistance(wall, cells([0, R, 0])) * layout.dxMetres).toBeCloseTo(R, 9); // the centre is R from the glass
    expect(boxDistance(wall, cells([0, 0, 0]))).toBeCloseTo(0, 6); // the lowest point is on it
    expect(boxDistance(wall, cells([R, 0, R]))).toBeLessThan(0); // a corner of the bounds is in the glass
  });

  it('keeps the particle tier: the level fill is a spherical cap, exact', () => {
    expect(sphericalCapVolume(R, R)).toBeCloseTo((2 / 3) * Math.PI * R ** 3, 12); // half full: half the sphere
    expect(sphericalCapVolume(R, 2 * R)).toBeCloseTo((4 / 3) * Math.PI * R ** 3, 12);
    expect(sphericalCapVolume(R, 5 * R)).toBeCloseTo((4 / 3) * Math.PI * R ** 3, 12); // clamped to the sphere
    const first = layoutOf(bocalScene),
      volume = fixedFluidVolume(bocalScene, geometryOf(bocalScene), first);
    expect(volume).toBeCloseTo((2 / 3) * Math.PI * R ** 3, 9);
    const layout = layoutOf(bocalScene, volume);
    expect((volume / layout.dxMetres ** 3) * 8).toBeCloseTo(TIERS.default.targetParticles, -1); // eight particles per cell of water
    expect(R / layout.dxMetres).toBeGreaterThan(15); // the bowl is about 31 cells across at 65 k
  });

  it('cuts the cells along the glass: open inside, closed outside, a fraction in between', () => {
    const layout = layoutOf(bocalScene, (2 / 3) * Math.PI * R ** 3),
      geometry = fixedGeometry(bocalScene, layout);
    if (!geometry.ok) throw new Error(geometry.detail);
    const [scaled] = geometry.value;
    const fractions = fixedFractions([scaled], layout),
      d = layout.dims.map((v) => v + 1);
    const at = (x: number, y: number, z: number) => fractions[(x + d[0] * (y + d[1] * z)) * 4 + 3];
    const c = scaled.center.map(Math.floor);
    expect(at(c[0], c[1], c[2])).toBe(1); // the centre cell is all water
    expect(at(1, 1, 1)).toBe(0); // a corner of the grid is all glass
    let partial = 0,
      open = 0;
    for (let i = 0; i < fractions.length; i += 4) {
      const v = fractions[i + 3];
      if (v > 0 && v < 1) partial++;
      open += v;
    }
    expect(partial).toBeGreaterThan(1000); // the shell of cut cells
    // Open volume inside the grid: the sphere, to the accuracy of the linear cuts (the grid adds whole cells beyond it only where v = 1 by convention at its far edge).
    const sphereCells = (4 / 3) * Math.PI * (R / layout.dxMetres) ** 3;
    const interior = (() => {
      let sum = 0;
      for (let z = 0; z < d[2] - 1; z++)
        for (let y = 0; y < d[1] - 1; y++) for (let x = 0; x < d[0] - 1; x++) sum += at(x, y, z);
      return sum;
    })();
    expect(Math.abs(interior - sphereCells) / sphereCells).toBeLessThan(0.02);
    expect(open).toBeGreaterThan(0);
  });

  it('marks the wall for the solver and handles it in the shader', () => {
    const [wall] = geometryOf(bocalScene),
      f = new Float32Array(encodeFixedBoxes([wall]));
    expect(new Uint32Array(f.buffer)[0]).toBe(1);
    expect(f[4 + 7]).toBe(1); // extent.w: the outside of a sphere
    expect(f[4 + 4]).toBeCloseTo(wall.half[0], 5);
    expect(fixedShader).toContain('if(b.extent.w>0.5) { return b.extent.x-length(x-b.center.xyz); }');
    expect(fixedShader).toContain('a convex cavity cannot be tunnelled out of');
  });

  it('corrects the density right up to the glass, and reads the wall ghosts from the grid', () => {
    // Without the first the water piles up along the glass (bench scenario=bowl, criterion `uncrowded`).
    expect(apicShader).toContain('if (FIXED_CAVITY) {');
    expect(apicShader).toContain('bulk = cellPhi(c) < -2.0;');
    // One ghost per face node and substep, the same function as the per-particle path it replaces.
    expect(fixedShader).toContain('fn fixedGhostFaces(');
    expect(apicShader).toContain('let ghost=textureLoad(fixedGhost,sampleNode,0);');
    expect(apicShader.match(/fixedGhostAt\(/g)?.length).toBe(1);
    expect(fixedShader.match(/fixedGhostAt\(/g)?.length).toBe(2);
  });

  it('refuses what it cannot represent', () => {
    const flat = {
      ...bocalScene,
      tank: { ...bocalScene.tank, bounds: { min: [-R, 0, -R], max: [R, R, R] } },
    } as unknown as SceneDoc4;
    expect(fixedGeometry(flat, layoutOf(bocalScene)).ok).toBe(false); // the bounds must be a cube
    const partial = {
      ...bocalScene,
      initialFluidRegions: [
        { ...bocalScene.initialFluidRegions![0], bounds: { min: [0, 0, -R], max: [R, R, R] } },
      ],
    } as unknown as SceneDoc4;
    expect(fixedGeometry(partial, layoutOf(bocalScene)).ok).toBe(false); // the water is a level fill
    const box = {
      id: 'cale',
      shape: { kind: 'box', halfExtentMetres: [0.02, 0.02, 0.02] },
      transform: { position: [0, 0.03, 0], orientation: [0, 0, 0, 1], scale: [1, 1, 1] },
      friction: 0,
    };
    expect(
      fixedGeometry({ ...bocalScene, colliders: [box] } as unknown as SceneDoc4, layoutOf(bocalScene)).ok,
    ).toBe(false);
  });
});

describe('Bocal rond: the experience', () => {
  it('is registered, closed, half full, and offered with the forces its tilt needs', () => {
    const scene = sceneById('bocal-rond')!;
    expect(scene.world.tankShape).toBe('sphere');
    expect(scene.world.tankTopBoundary).toBe('closed');
    expect(scene.initialFluidRegions![0].bounds.max[1]).toBeCloseTo(R, 12);
    const experience = loadExperiences().find((item) => item.id === 'bocal-rond')!;
    expect(experience.scene).toBe('bocal-rond');
    expect(experience.tools).toContain('forces');
    expect(experience.tools).not.toContain('stir');
    expect(experience.science!.sources.length).toBeGreaterThan(0);
  });

  it('leans with the drag, within its limit, and comes back upright when let go', () => {
    expect(tiltFromDrag(0)).toBe(0);
    expect(tiltFromDrag(40)).toBeGreaterThan(0);
    expect(tiltFromDrag(-40)).toBe(-tiltFromDrag(40));
    expect(tiltFromDrag(10_000)).toBe(TILT_MAX_DEG);
    expect(tiltFromDrag(-10_000)).toBe(-TILT_MAX_DEG);
    expect(tiltRelaxed(30, 0)).toBe(30);
    expect(Math.abs(tiltRelaxed(30, 3000))).toBeLessThan(0.5); // upright again: the release ends there
    expect(tiltRelaxed(30, 200)).toBeLessThan(30);
    expect(tiltRelaxed(-30, 200)).toBeGreaterThan(-30);
  });

  it('reads a sloshing period from the centre of mass (bench)', () => {
    const times = Array.from({ length: 240 }, (_, i) => (i + 1) / 60),
      period = 0.48;
    const signal = times.map(
      (t) => 0.002 + 0.001 * Math.exp(-0.3 * t) * Math.sin((2 * Math.PI * t) / period + 0.4),
    );
    const read = sloshPeriod(times, signal);
    expect(read.crossings).toBeGreaterThanOrEqual(7);
    expect(read.period!).toBeCloseTo(period, 2);
    expect(
      sloshPeriod(
        times,
        times.map(() => 1),
      ).period,
    ).toBeNull();
  });
});
