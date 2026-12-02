import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SCENE_RASTER_BYTES_PER_PIXEL, SCENE_RASTER_DEPTH_CLEAR, SCENE_RASTER_DEPTH_COMPARE, SCENE_RASTER_DEPTH_FORMAT,
  SCENE_RASTER_FORMATS, primaryRasterRequested3D, sceneRasterBytes3D, sceneRasterProgram, sceneRasterRanges,
} from '../src/sceneRaster3d';
import { shadeProgramWithTargets } from '../src/shaders/3d/shade';
import { ssfrRenderTargetBytes3D } from '../src/renderTargetAllocation3d';
import { resizableTargetBytes3D } from '../src/fluidRenderer3d';

const BVH_PRIMARY = 'let frameHit = tankAssetSurface(ro, rd, tHit);';

describe('primary-hit raster of the tank frame and the tap', () => {
  it('keeps the shade pass visibility rules for each mesh', () => {
    expect(sceneRasterProgram).toContain('fn tankShown() -> bool { return !invisibleTank() && tapParams.tankOrigin.w >= 0.5; }');
    expect(sceneRasterProgram).toContain(
      'return (!invisibleTank() || ENV.extra.z < 0.5) && (!invisibleTank() || ENV.tap.w > 0.5) && tapParams.flags.x >= 0.5;');
    // Same per-vertex data and material clamps as sceneMeshSurface.
    expect(sceneRasterProgram).toContain('o.material = vec4f(tri.colorRough.xyz, clamp(tri.colorRough.w, 0.06, 1.0));');
    expect(sceneRasterProgram).toContain('world = tapParams.originScale.xyz + tapParams.originScale.w * vec3f(local.z, local.y, -local.x);');
    expect(sceneRasterProgram).toContain('world = tapParams.tankOrigin.xyz + local * scale;');
  });

  it('projects with the TAA jitter the shade pass removes from its rays', () => {
    expect(sceneRasterProgram).toContain('let jitter = (vec2f(R.up.w, R.fwd.w) - size) * 2.0 / size;');
    expect(sceneRasterProgram).toContain('let x = dot(v, R.right.xyz) / (R.camPos.w * R.right.w) + jitter.x * z;');
    expect(sceneRasterProgram).toContain('return vec4f(x, y, NEAR, z);');
    expect(SCENE_RASTER_DEPTH_FORMAT).toBe('depth32float');
    expect(SCENE_RASTER_DEPTH_COMPARE).toBe('greater');
    expect(SCENE_RASTER_DEPTH_CLEAR).toBe(0);
  });

  it('replaces only the primary BVH traversal in the shade pass', () => {
    const raster = shadeProgramWithTargets(true, true);
    const bvh = shadeProgramWithTargets(true, false);
    expect(bvh).toContain(BVH_PRIMARY);
    expect(bvh).not.toContain('rasterHit');
    expect(raster).not.toContain(BVH_PRIMARY);
    expect(raster).toContain('@group(0) @binding(20) var rasterHit : texture_2d<f32>;');
    expect(raster).toContain('if (raster.y > 0.5 && raster.x > 0.02 && raster.x < tHit) {');
    // Refracted and reflected rays still traverse the meshes.
    expect(raster).toContain('let refractedTap = sceneAssetSurface(world, rdir, best);');
    expect(raster).toContain('let tapHit = sceneAssetSurface(ro, rd, select(max(tmax, 1000.0), tHit, hit));');
    expect(shadeProgramWithTargets(false)).toBe(shadeProgramWithTargets(false, false));
  });

  it('is on by default and off with primaryraster=0', () => {
    expect(primaryRasterRequested3D('')).toBe(true);
    expect(primaryRasterRequested3D('?mode=3d&primaryraster=1')).toBe(true);
    expect(primaryRasterRequested3D('?mode=3d&primaryraster=0')).toBe(false);
  });

  it('counts its targets in the resizable render-target budget', () => {
    expect(SCENE_RASTER_FORMATS).toEqual(['rgba32float', 'rgba16float', 'rgba8unorm-srgb']);
    expect(SCENE_RASTER_BYTES_PER_PIXEL).toBe(16 + 8 + 4 + 4);
    expect(sceneRasterBytes3D(1280, 800)).toBe(32 * 1280 * 800);
    const without = ssfrRenderTargetBytes3D(1280, 800, 640, 400, 320, 200, false);
    expect(ssfrRenderTargetBytes3D(1280, 800, 640, 400, 320, 200, false, true)).toBe(without + 32 * 1280 * 800);
    expect(resizableTargetBytes3D('ssfr', 1280, 800, false) - resizableTargetBytes3D('billboard', 1, 1, false))
      .toBeGreaterThan(sceneRasterBytes3D(1280, 800));
  });

  it('draws the tank frame then the tap from their triangle ranges', () => {
    expect(Array.from(sceneRasterRanges([0, 18494], [18494, 4800]))).toEqual([18494, 4800, 0, 18494]);
    const render = readFileSync(new URL('../src/render3d.ts', import.meta.url), 'utf8');
    expect(render).toContain('pr.draw(tank[1] * 3, 1, 0, 0);');
    expect(render).toContain('pr.draw(tap[1] * 3, 1, 0, 1);');
    expect(render).toContain("'rasterViews', 'bgSceneRaster',");
  });
});
