import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { debordementScene } from '../src/next/content/scenes/debordementScene';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';
import { minimumTierFor } from '../src/next/play/quality';
import { SIM_PASSES, STACK_STEPS, STACK_TAGS } from '../src/next/ui/StackInfo';

const DX = 0.0072;
const scene = debordementScene;

describe('the overflowing aquarium on the desk', () => {
  it('is registered as a T6 experience that keeps the 65 k grid', () => {
    expect(sceneById('debordement')?.colliders).toHaveLength(8);
    const experience = loadExperiences().find((item) => item.id === 'debordement');
    expect(experience?.tranche).toBe('T6');
    expect(minimumTierFor('debordement')).toBe('default');
  });

  it('draws the desk as its floor and its four aquarium walls as glass', () => {
    expect(scene.world.surface).toBe('desk');
    expect(scene.world.glassColliderIds).toEqual([
      'verre-gauche',
      'verre-droit',
      'verre-arriere',
      'verre-avant',
    ]);
    expect(scene.drains).toHaveLength(0); // the tap draws on the reserve: the spill ends when it is empty
  });

  it('sets the 7.2 mm cell from its water volume and lays every inner box face 0.2 mm past a grid plane', () => {
    const water = scene.initialFluidRegions![0].bounds;
    const volume =
      (water.max[0] - water.min[0]) * (water.max[1] - water.min[1]) * (water.max[2] - water.min[2]);
    expect(Math.cbrt((volume * 8) / 65_536)).toBeCloseTo(DX, 9);
    const min = scene.world.bounds.min,
      max = scene.world.bounds.max;
    for (const collider of scene.colliders) {
      if (collider.shape.kind !== 'box') throw new Error('box colliders only');
      for (let a = 0; a < 3; a++) {
        for (const face of [-1, 1]) {
          const value = collider.transform.position[a] + face * collider.shape.halfExtentMetres[a];
          if (Math.abs(value - min[a]) < 1e-6 || Math.abs(value - max[a]) < 1e-6) continue; // on the world's walls
          const cells = (value - min[a]) / DX;
          const offCell = Math.abs(cells - Math.round(cells)) * DX;
          expect(offCell).toBeCloseTo(0.0002, 6);
        }
      }
    }
  });

  it('keeps the water 9 mm under the rim, so the tap overflows it within seconds', () => {
    const water = scene.initialFluidRegions![0].bounds;
    const wall = scene.colliders.find((c) => c.id === 'verre-gauche')!;
    if (wall.shape.kind !== 'box') throw new Error('box');
    const rim = wall.transform.position[1] + wall.shape.halfExtentMetres[1];
    expect(rim - water.max[1]).toBeGreaterThan(0.008);
    expect(rim - water.max[1]).toBeLessThan(0.0102);
    expect(scene.emitters[0].massKgPerSecond).toBe(0.2);
  });

  it('marks desk and glass in the shader and the renderer', () => {
    const bodies = readFileSync('src/next/render/core/water/04-bodies.wgsl', 'utf8');
    const shading = readFileSync('src/next/render/core/water/06-shading.wgsl', 'utf8');
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    expect(bodies).toContain('fn deskFloor() -> bool { return USES_OPEN && F.obstacleCount.y > 0.5; }');
    expect(bodies).toContain(
      'fn obstacleGlass(i: u32) -> bool { return USES_BOXES && i < MAX_OBSTACLES && abs(F.obstacles[3u * i].w - 1.0) < 0.25; }',
    );
    expect(shading.match(/throughGlassObstacle\(u32\(glass\)/g)).toHaveLength(2);
    expect(shading.match(/if \(deskFloor\(\)\) \{ leave\(/g)).toHaveLength(2);
    expect(renderer.replace(/\s+/g, ' ')).toContain(
      'Math.min(this.obstacles.length, MAX_OBSTACLES), this.deskFloor ? 1 : 0, this.glassMap?.wallMetres ?? 0,',
    );
    expect(renderer).toContain('OBSTACLE_MAT_CODE[this.obstacleMaterial]');
  });
});

describe('the stack in the experiments drawer', () => {
  it('explains the five steps in both languages and frosts the drawer', () => {
    expect(STACK_STEPS.map((step) => step.id)).toEqual(['particles', 'grid', 'matter', 'image', 'platform']);
    for (const step of STACK_STEPS) {
      expect(step.body.fr.length).toBeGreaterThan(40);
      expect(step.body.en.length).toBeGreaterThan(40);
    }
    expect(STACK_TAGS).toContain('WebGPU');
    // the technical part follows the solver's dispatch order (ApicSim3d: p2g, levelSet, faces, pressure, densityShift, g2p)
    expect(SIM_PASSES.map((pass) => pass.id)).toEqual([
      'p2g',
      'surface',
      'forces',
      'pressure',
      'density',
      'g2p',
    ]);
    const stack = readFileSync('src/next/ui/StackInfo.ts', 'utf8');
    expect(stack).toContain('h(SimLoopDiagram, null)');
    const drawer = readFileSync('src/next/ui/ExperiencesDrawer.ts', 'utf8');
    const css = readFileSync('src/next/play/play.css', 'utf8');
    expect(drawer).toContain("className: 'play-drawer-glass'");
    expect(drawer).toContain('h(StackInfo, null)');
    expect(css).toContain('backdrop-filter: var(--ui-glass-filter);');
  });
});
