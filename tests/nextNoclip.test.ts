import { describe, expect, it } from 'vitest';
import { OrbitCamera } from '../src/next/render/core/math';

describe('no clip camera (Vue menu)', () => {
  it('keeps the framed orbit when off: never nearer than its nearest distance, never under the table', () => {
    const camera = new OrbitCamera([0, 0.1, 0], 0.8, 0.6, 0.4);
    camera.floorY = 0;
    for (let i = 0; i < 80; i++) camera.zoom(0.9);
    expect(camera.distance).toBeCloseTo(camera.nearest, 9);
    camera.orbit(0, -3);
    expect(camera.eye[1]).toBeGreaterThanOrEqual(0 - 1e-9);
  });

  it('flies on through the glass and into the water when on, at any pitch', () => {
    const camera = new OrbitCamera([0, 0.1, 0], 0.8, 0.6, 0.4);
    camera.floorY = 0;
    camera.setNoclip(true);
    const forward = camera.target.map((t, a) => t - camera.eye[a]);
    for (let i = 0; i < 80; i++) camera.zoom(0.9);
    expect(camera.distance).toBeCloseTo(0.02, 9);
    // The eye went past the old target, along the view: the target moved forward with it.
    const moved = camera.target.map((t, a) => t - [0, 0.1, 0][a]);
    expect(moved.reduce((sum, v, a) => sum + v * forward[a], 0)).toBeGreaterThan(0);
    camera.orbit(0, -3);
    expect(camera.pitch).toBeCloseTo(-1.45, 9);
  });

  it('turning it off brings back the orbit it left', () => {
    const camera = new OrbitCamera([0, 0.1, 0], 0.8, 0.6, 0.4);
    camera.setNoclip(true);
    for (let i = 0; i < 40; i++) camera.zoom(0.9);
    camera.orbit(0, -1);
    camera.setNoclip(false);
    expect(camera.noclip).toBe(false);
    expect(camera.target).toEqual([0, 0.1, 0]);
    expect(camera.distance).toBe(0.8);
    expect(camera.pitch).toBe(0.4);
  });

  it('puts a view back on another camera, diving and no clip included', () => {
    const camera = new OrbitCamera();
    camera.orbit(0.4, 0.2);
    camera.setNoclip(true);
    camera.zoom(0.2);
    camera.dive([0, 0.05, 0], 0);
    const other = new OrbitCamera();
    other.restore(camera.save());
    expect(other.eye).toEqual(camera.eye);
    for (const each of [camera, other]) {
      each.dive(null);
      each.setNoclip(false);
    }
    expect(other.eye).toEqual(camera.eye);
    expect(other.noclip || other.underwater).toBe(false);
  });
});
