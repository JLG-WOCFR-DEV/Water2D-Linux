import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../src/next/render/core/assets/glb';
import {
  meshBounds,
  neckPath,
  TAP_STREAM_RADIUS_METRES,
  TAP_VERTEX_FLOATS,
  tapParts,
  tapVelocity,
  tapVertices,
} from '../src/next/render/core/tap/Tap';
import { authoredMouths, drawnTaps, tapStand, visitorMouth } from '../src/next/liquid/taps';
import { jetDescriptor } from '../src/next/liquid/apic/materials';
import { sceneById } from '../src/next/content/scenes';
import { loadExperiences } from '../src/next/play/model';

const glb = readFileSync(new URL('../src/next/render/core/assets/robinet_chrome.glb', import.meta.url));
const triangles = parseGlb(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
const scene = (id: string) => sceneById(id)!;

describe('P7 tap asset', () => {
  it('parses the chrome tap: thousands of triangles, metres, a spout reaching about 21 cm', () => {
    expect(triangles.length).toBeGreaterThan(10000);
    const { min, max } = meshBounds(triangles);
    for (const axis of [0, 1]) {
      expect(max[axis] - min[axis]).toBeGreaterThan(0.15);
      expect(max[axis] - min[axis]).toBeLessThan(0.4);
    }
  });
  it('splits into a body and an aerator, without the model’s own neck', () => {
    const parts = tapParts(triangles);
    expect(parts.body.length).toBeGreaterThan(1000);
    expect(parts.aerator.length).toBeGreaterThan(100);
    expect(meshBounds(parts.body).max[1]).toBeLessThan(0.13);
    expect(meshBounds(parts.aerator).min[1]).toBeCloseTo(0, 3);
  });
});

describe('the drawn taps', () => {
  /** Every experience that pours straight down, or gives the visitor a tap. */
  const calme = scene('calme');
  const cases = loadExperiences()
    .flatMap((experience) => (experience.scene ? [scene(experience.scene)] : []))
    .filter((s) => s && !s.world.tankShape);
  it('lets the water out of the drawn mouth, over the back rim, in every scene with a tank', () => {
    for (const s of cases) {
      const tank = s.tank.bounds,
        level = s.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.15;
      for (const fraction of [0.22, 0.5, 0.78]) {
        const mouth = visitorMouth(s, tank, fraction, level),
          { bounds } = tapStand(s);
        const taps = drawnTaps(s, tank, [], mouth),
          own = authoredMouths(s);
        expect(taps).toHaveLength(own.length + 1);
        expect(taps.at(-1)!.mouthMetres).toEqual(mouth);
        for (const a of [0, 2]) {
          expect(mouth[a], s.id).toBeGreaterThan(bounds.min[a]);
          expect(mouth[a], s.id).toBeLessThan(bounds.max[a]);
        }
        expect(mouth[1], s.id).toBeLessThan(tank.max[1]);
        expect(taps.at(-1)!.footMetres[1]).toBe(bounds.max[1]);
        for (const tap of taps) {
          const path = neckPath(tap);
          expect(path[0][0]).toBe(0);
          expect(path.at(-1)![0]).toBeCloseTo(tap.mouthMetres[2] - tap.footMetres[2], 9);
          expect(Math.abs(path.at(-1)![1] - tap.mouthMetres[1])).toBeLessThan(0.01);
          for (const [, y] of path.slice(0, -1)) expect(y).toBeGreaterThanOrEqual(tap.footMetres[1]);
        }
      }
    }
  });
  it('gives the scenes that pour their taps: honey, the overflowing aquarium, two tubes for Torricelli', () => {
    const shapes = (id: string) => drawnTaps(scene(id), scene(id).tank.bounds, [], null);
    expect(shapes('miel')).toHaveLength(1);
    expect(shapes('debordement')).toHaveLength(1);
    expect(shapes('debordement')[0].footMetres[1]).toBeCloseTo(0.1082, 3); // on the glass, not on the domain's side
    expect(shapes('jets-torricelli').map((tap) => tap.plain)).toEqual([true, true]);
    expect(shapes('fontaine-colladon')).toHaveLength(0); // a nozzle out of the wall
    expect(shapes('calme')).toHaveLength(0);
  });
  it('follows the water that falls, and waits where the visitor put it otherwise', () => {
    const tank = calme.tank.bounds,
      waiting = visitorMouth(calme, tank, 0.78, 0.15),
      running = visitorMouth(calme, tank, 0.22, 0.15);
    const jet = jetDescriptor('pour-1', {
      materialId: 'eau',
      positionMetres: running,
      rateLitresPerSecond: 0.08,
    });
    expect(drawnTaps(calme, tank, [jet], waiting).map((tap) => tap.mouthMetres)).toEqual([running]);
    expect(drawnTaps(calme, tank, [{ ...jet, active: false }], waiting)[0].mouthMetres).toEqual(waiting);
    const nozzle = { ...jet, velocityMPerSecond: [1.5, 0, 0] as const };
    expect(drawnTaps(calme, tank, [nozzle], null)).toHaveLength(0);
  });
  it('lets a stronger flow out faster, never wider than the bore', () => {
    expect(tapVelocity(0.08)).toBeUndefined();
    for (const rateLitresPerSecond of [0.05, 0.08, 0.2, 0.4]) {
      const velocityMPerSecond = tapVelocity(rateLitresPerSecond);
      const { radiusMetres } = jetDescriptor('pour-1', {
        materialId: 'eau',
        positionMetres: [0, 0.3, 0],
        rateLitresPerSecond,
        ...(velocityMPerSecond ? { velocityMPerSecond } : {}),
      });
      expect(radiusMetres).toBeLessThan(TAP_STREAM_RADIUS_METRES * 1.01);
    }
  });
  it('builds a mesh whose lowest point under the rim is the mouth, with unit normals', () => {
    const s = scene('debordement'),
      shapes = drawnTaps(s, s.tank.bounds, [], null),
      data = tapVertices(tapParts(triangles), shapes);
    expect(data.length % (3 * TAP_VERTEX_FLOATS)).toBe(0);
    let lowest = Infinity;
    for (let i = 0; i < data.length; i += TAP_VERTEX_FLOATS) {
      expect(Math.abs(Math.hypot(data[i + 3], data[i + 4], data[i + 5]) - 1)).toBeLessThan(0.01);
      if (Math.abs(data[i + 2] - shapes[0].mouthMetres[2]) < 0.005) lowest = Math.min(lowest, data[i + 1]);
    }
    expect(Math.abs(lowest - shapes[0].mouthMetres[1])).toBeLessThan(0.004);
  });
});
