import { describe, expect, it } from 'vitest';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import { glassRing } from '../src/next/liquid/moments';
import { rainAreaFor, rainDropsForInterval } from '../src/next/liquid/rain';
import { isUntouched } from '../src/next/ui/composition';

describe('Rain on water (rain.ts)', () => {
  it('returns empty when off, paused, or on a closed sphere', () => {
    const area = { minX: -0.2, maxX: 0.2, minZ: -0.1, maxZ: 0.1, circular: false };
    expect(rainDropsForInterval('off', 0, 1, area, 0.1, 120).drops).toHaveLength(0);
    expect(rainDropsForInterval('shower', 1, 1, area, 0.1, 120).drops).toHaveLength(0);
    expect(rainDropsForInterval('shower', 1, 0.5, area, 0.1, 120).drops).toHaveLength(0);
    expect(
      rainAreaFor(
        { world: { tankShape: 'sphere' } as never, tank: { bounds: { min: [-0.1, 0, -0.1], max: [0.1, 0.2, 0.1] }, wallThicknessMetres: 0.005 } as never },
        null,
        null,
      ),
    ).toBeNull();
  });

  it('produces deterministic, bounded drops and audio events whose rate increases with intensity', () => {
    const scene = aquariumTableScene('large');
    const ring = glassRing(scene);
    const area = rainAreaFor(scene, null, ring);
    expect(area).not.toBeNull();

    const light = rainDropsForInterval('light', 0, 1.0, area, 0.09, 120);
    const shower = rainDropsForInterval('shower', 0, 1.0, area, 0.09, 120);
    const storm = rainDropsForInterval('storm', 0, 1.0, area, 0.09, 120);
    expect(light.drops.length).toBeGreaterThan(0);
    expect(shower.drops.length).toBeGreaterThan(light.drops.length);
    expect(storm.drops.length).toBeGreaterThanOrEqual(shower.drops.length);

    // Deterministic replay over the exact same simulated interval.
    const replay = rainDropsForInterval('shower', 0, 1.0, area, 0.09, 120);
    expect(replay.drops).toEqual(shower.drops);
    expect(replay.events).toEqual(shower.events);

    // All drops land strictly inside the water area with negative dents and sound events.
    for (const drop of shower.drops) {
      expect(drop.xMetres).toBeGreaterThanOrEqual(area!.minX);
      expect(drop.xMetres).toBeLessThanOrEqual(area!.maxX);
      expect(drop.zMetres).toBeGreaterThanOrEqual(area!.minZ);
      expect(drop.zMetres).toBeLessThanOrEqual(area!.maxZ);
      expect(drop.depthMm).toBeLessThan(0);
    }
    expect(shower.events.some((e) => e.kind === 'bubble')).toBe(true);
    expect(shower.events.some((e) => e.kind === 'pour')).toBe(true);
  });

  it('keeps circular vessel drops inside the cylinder radius', () => {
    const area = { minX: -0.1, maxX: 0.1, minZ: -0.1, maxZ: 0.1, circular: true };
    const { drops } = rainDropsForInterval('storm', 0, 0.5, area, 0.08, 60);
    expect(drops.length).toBeGreaterThan(10);
    for (const drop of drops) {
      expect(Math.hypot(drop.xMetres, drop.zMetres)).toBeLessThanOrEqual(0.1 + 1e-9);
    }
  });

  it('marks composition as touched when rain is active', () => {
    const base = {
      light: null,
      forces: {},
      overflowOpen: null,
      repeat: null,
      valves: null,
      objects: [],
      edits: [],
      removed: [],
    };
    expect(isUntouched(base)).toBe(true);
    expect(isUntouched({ ...base, rain: 'shower' })).toBe(false);
  });
});
