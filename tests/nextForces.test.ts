import { describe, expect, it } from 'vitest';
import { checkFields, checkPour, checkShake, type PourRequest } from '../src/next/liquid/api';
import { PRODUCT_TANK, productBaseScene } from '../src/next/liquid/productTank';
import {
  BALL_PRESET_DEPTH_METRES, JET_RATES, JET_SPEED_M_PER_S, NOZZLE, WAVE_HEIGHTS, WAVE_RHYTHMS, aimNozzle, centreField, defaultNozzle,
  dialAngle, dialAngleOf, dialDirection, gravityCommands, gravityFromDial, jetPour, latestPerFrame, liftMakesSense, nozzleTip,
  placeNozzle, presetForces, rayPlane, sloshFrequencyHz, snapAngle, timelineAt, timelineSet, turnNozzle, waveFrequencyHz,
  waveMachineShake, wallHit, withWaterDepth, type Nozzle,
} from '../src/next/ui/forces';
import type { Vec3 } from '../src/next/contracts/common';

const tank = PRODUCT_TANK.bounds;
const front: Vec3 = [1, 0, 0];
const close = (actual: readonly number[], expected: readonly number[], digits = 9) => actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], digits));

/** The solver's own admission of a directed nozzle (PourClock.start, materials.ts): the emission disk inside the tank. */
function diskInside(request: PourRequest): boolean {
  const v = request.velocityMPerSecond!, speed = Math.hypot(...v), radius = Math.sqrt(request.rateLitresPerSecond / (1000 * Math.PI * speed));
  const extent = v.map(c => radius * Math.sqrt(Math.max(0, 1 - (c / speed) ** 2)));
  return request.positionMetres.every((p, a) => p > tank.min[a] && p < tank.max[a])
    && extent.every((r, a) => request.positionMetres[a] - r > tank.min[a] && request.positionMetres[a] + r < tank.max[a]);
}

describe('P10 gravity dial', () => {
  it('reads the knob offset as an angle from straight down, clockwise on screen', () => {
    expect(dialAngle(0, 30)).toBeCloseTo(0);
    expect(dialAngle(30, 0)).toBeCloseTo(90);
    expect(dialAngle(-30, 0)).toBeCloseTo(-90);
    expect(dialAngle(0, -30)).toBe(180);
    expect(dialAngle(20, 20)).toBeCloseTo(45);
    expect(dialAngle(0.2, 0.3)).toBeNull();
  });
  it('snaps near the 15° marks and keeps whole degrees elsewhere', () => {
    expect(snapAngle(47.6)).toBe(45);
    expect(snapAngle(52.4)).toBe(52);
    expect(snapAngle(-178)).toBe(180);
  });
  it('turns an angle into a gravity vector of the chosen strength in the plane facing the viewer', () => {
    close(gravityFromDial(0, 9.81, front), [0, -9.81, 0]);
    close(gravityFromDial(90, 9.81, front), [9.81, 0, 0]);
    close(gravityFromDial(180, 1.62, front), [0, 1.62, 0]);
    // Seen from the default camera, the screen's right is not the tank's +x: the dial follows the viewer.
    const right: Vec3 = [0.8, 0.1, -0.6], g = gravityFromDial(90, 9.81, right);
    close(g, [9.81 * 0.8, 0, -9.81 * 0.6]);
    expect(Math.hypot(...gravityFromDial(33, 9.81, right))).toBeCloseTo(9.81, 9);
  });
  it('shows a vector back as the same angle and words', () => {
    for (const angle of [-135, -90, -30, 0, 45, 90, 180]) expect(dialAngleOf(gravityFromDial(angle, 9.81, [0.8, 0, -0.6]), [0.8, 0, -0.6])).toBeCloseTo(angle, 9);
    expect(dialDirection(0)).toBe('down');
    expect(dialDirection(80)).toBe('right');
    expect(dialDirection(-140)).toBe('upLeft');
    expect(dialDirection(179)).toBe('up');
  });
  it('maps the four strengths to setGravity and setFields, « au centre » to an attractor', () => {
    close(gravityCommands(null, tank, front).gravity, [0, -9.81, 0]);
    expect(gravityCommands(null, tank, front).fields).toEqual([]);
    close(gravityCommands({ strength: 'moon', angleDeg: 0 }, tank, front).gravity, [0, -1.62, 0]);
    expect(gravityCommands({ strength: 'zero', angleDeg: 70 }, tank, front)).toEqual({ gravity: [0, 0, 0], fields: [] });
    const centre = gravityCommands({ strength: 'centre', angleDeg: 0 }, tank, front);
    expect(centre.gravity).toEqual([0, 0, 0]);
    expect(centre.fields).toEqual([centreField(tank)]);
    expect(centreField(tank)).toEqual({ id: 'centre', kind: 'attractor', centerMetres: [0, 0.2, 0], rangeMetres: 0.3, strengthMPerSecond2: 9.81 });
    expect(checkFields(centre.fields).ok).toBe(true);
  });
  it('lifts objects only under a downward uniform gravity', () => {
    expect(liftMakesSense(null)).toBe(true);
    expect(liftMakesSense({ strength: 'moon', angleDeg: 0 })).toBe(true);
    expect(liftMakesSense({ strength: 'earth', angleDeg: 30 })).toBe(false);
    expect(liftMakesSense({ strength: 'centre', angleDeg: 0 })).toBe(false);
  });
});

describe('P10 wave machine', () => {
  it('shakes side to side on the odd sloshing modes of the tank, at three heights', () => {
    const depth = PRODUCT_TANK.defaultWaterDepthMetres, length = tank.max[0] - tank.min[0];
    const slow = waveMachineShake({ rhythm: 'slow', height: 'medium' }, length, depth);
    expect(slow).toEqual({ axis: 'x', amplitudeMetres: 0.004, frequencyHz: sloshFrequencyHz(length, depth) });
    expect(waveMachineShake({ rhythm: 'medium', height: 'gentle' }, length, depth).frequencyHz).toBeCloseTo(waveFrequencyHz(2 * length / 3, depth), 12);
    expect(waveMachineShake({ rhythm: 'fast', height: 'strong' }, length, depth)).toMatchObject({ amplitudeMetres: 0.008 });
    const frequencies = WAVE_RHYTHMS.map(rhythm => waveMachineShake({ rhythm: rhythm.id, height: 'medium' }, length, depth).frequencyHz);
    expect(frequencies[0]).toBeCloseTo(0.979, 3);
    expect(frequencies[1]).toBeGreaterThan(frequencies[0]);
    expect(frequencies[2]).toBeGreaterThan(frequencies[1]);
    for (const rhythm of WAVE_RHYTHMS) for (const height of WAVE_HEIGHTS) {
      expect(checkShake(waveMachineShake({ rhythm: rhythm.id, height: height.id }, length, depth)).ok).toBe(true);
    }
  });
});

describe('P10 jet nozzle', () => {
  it('finds the far inner wall under the pointer, and the nearest wall for a floor hit', () => {
    const eye: Vec3 = [0.55, 0.42, 0.75];
    const towards = [0 - eye[0], 0.2 - eye[1], -0.2 - eye[2]], length = Math.hypot(...towards);
    const toBack = wallHit(tank, eye, towards.map(v => v / length) as unknown as Vec3);
    expect(toBack?.normal).toEqual([0, 0, 1]);
    expect(toBack!.point[2]).toBeCloseTo(-0.2, 9);
    const left = wallHit(tank, [0.2, 0.3, 0], [-1, 0, 0]);
    expect(left).toEqual({ point: [-0.3, 0.3, 0], normal: [1, 0, 0] });
    const floor = wallHit(tank, [0.25, 0.3, 0], [0, -1, 0]);
    expect(floor).toEqual({ point: [0.3, 0, 0], normal: [-1, 0, 0] });
    expect(wallHit(tank, [0, 0.2, 0], [0, 1, 0])).toBeNull(); // the open top
    expect(wallHit(tank, [1, 1, 1], [1, 0, 0])).toBeNull();
  });
  it('places the nozzle on the wall away from edges, rim and floor, aimed into the tank', () => {
    const nozzle = placeNozzle(tank, { point: [-0.3, 0.395, 0.199], normal: [1, 0, 0] });
    expect(nozzle.baseMetres).toEqual([-0.3, 0.4 - NOZZLE.marginMetres, 0.2 - NOZZLE.marginMetres]);
    expect(nozzle.direction).toEqual([1, 0, 0]);
    expect(defaultNozzle(tank).baseMetres).toEqual([-0.3, 0.26, 0]);
  });
  it('aims from the nozzle towards the finger, never into its own wall', () => {
    const nozzle = defaultNozzle(tank);
    close(aimNozzle(nozzle, [0, 0.26 + 0.3, 0]).direction, [Math.SQRT1_2, Math.SQRT1_2, 0]);
    const grazing = aimNozzle(nozzle, [-0.3, 0.1, 0.1]).direction;
    expect(grazing[0]).toBeCloseTo(NOZZLE.minInward, 9);
    expect(Math.hypot(...grazing)).toBeCloseTo(1, 12);
    close(aimNozzle(nozzle, [-1, 0.26, 0]).direction, [1, 0, 0]); // straight behind the wall
    const turned = turnNozzle(nozzle, 0, 30).direction;
    close(turned, [Math.cos(Math.PI / 6), 0.5, 0]);
  });
  it('turns a nozzle into a valid directed pour of the chosen rate, whose disk fits the tank', () => {
    const nozzle = aimNozzle(defaultNozzle(tank), [0.1, 0.3, 0.05]);
    for (const rate of JET_RATES) {
      const request = jetPour(nozzle, rate.id, 'eau');
      expect(checkPour(request).ok).toBe(true);
      expect(request.rateLitresPerSecond).toBe(rate.litresPerSecond);
      expect(request.positionMetres).toEqual(nozzleTip(nozzle));
      expect(Math.hypot(...request.velocityMPerSecond!)).toBeCloseTo(JET_SPEED_M_PER_S, 12);
      expect(diskInside(request)).toBe(true);
    }
    expect(JET_RATES.map(rate => rate.litresPerSecond)).toEqual([0.02, 0.05, 0.1]);
  });
  it('keeps every nozzle pour admissible on all four walls, corners and steepest aims included', () => {
    const walls: { point: Vec3; normal: Vec3 }[] = [
      { point: [-0.3, 0.01, -0.2], normal: [1, 0, 0] }, { point: [0.3, 0.4, 0.2], normal: [-1, 0, 0] },
      { point: [-0.3, 0.4, -0.2], normal: [0, 0, 1] }, { point: [0.3, 0, 0.2], normal: [0, 0, -1] }];
    for (const wall of walls) {
      const placed = placeNozzle(tank, wall);
      for (const target of [[0, 0, 0], [0, 1, 0], [0, -1, 0], [1, 0.4, 1], [-1, 0, -1]] as Vec3[]) {
        const nozzle: Nozzle = aimNozzle(placed, target.map((t, a) => placed.baseMetres[a] + t) as unknown as Vec3);
        expect(diskInside(jetPour(nozzle, 'strong', 'eau'))).toBe(true);
      }
    }
  });
  it('meets the aiming plane in front of the viewer only', () => {
    expect(rayPlane([0, 0, 1], [0, 0, -1], [0, 0, 0], [0, 0, 1])).toEqual([0, 0, 0]);
    expect(rayPlane([0, 0, 1], [0, 0, 1], [0, 0, 0], [0, 0, 1])).toBeNull();
    expect(rayPlane([0, 0, 1], [1, 0, 0], [0, 0, 0], [0, 0, 1])).toBeNull();
  });
});

describe('P10 forces timeline and throttle', () => {
  it('returns the setting in force at a tick and drops the future on a new setting', () => {
    let entries = timelineSet([], 10, 'a');
    entries = timelineSet(entries, 50, 'b');
    entries = timelineSet(entries, 90, 'c');
    expect(timelineAt(entries, 5, 'none')).toBe('none');
    expect(timelineAt(entries, 60, 'none')).toBe('b');
    expect(timelineAt(entries, 90, 'none')).toBe('c');
    entries = timelineSet(entries, 50, 'd'); // after a rewind to tick 50
    expect(entries.map(entry => entry.value)).toEqual(['a', 'd']);
    entries = timelineSet(entries, 5000, 'e', 1500);
    expect(entries.map(entry => entry.value)).toEqual(['d', 'e']);
  });
  it('applies at most once per frame, with the latest value', () => {
    const applied: number[] = [], frames: (() => void)[] = [];
    const throttle = latestPerFrame<number>(value => applied.push(value), callback => frames.push(callback), () => {});
    throttle.push(1); throttle.push(2); throttle.push(3);
    expect(frames.length).toBe(1);
    frames.shift()!();
    expect(applied).toEqual([3]);
    throttle.push(4); throttle.flush();
    expect(applied).toEqual([3, 4]);
    throttle.push(5); throttle.cancel();
    expect(applied).toEqual([3, 4]);
  });
});

describe('P10 workshop presets', () => {
  it('sets the ball, the wave machine and the jet with the workshop settings, without new scenes', () => {
    expect(presetForces('boule', tank).gravity).toEqual({ strength: 'centre', angleDeg: 0 });
    expect(presetForces('vagues', tank).waves).toEqual({ rhythm: 'slow', height: 'medium' });
    const jet = presetForces('jet', tank).jet!;
    expect(diskInside(jetPour(jet.nozzle, jet.rate, 'eau'))).toBe(true);
    expect(jet.nozzle.direction[1]).toBeGreaterThan(0);
  });
  it('makes a water ball that fits the tank with less water', () => {
    const scene = withWaterDepth(productBaseScene(), BALL_PRESET_DEPTH_METRES), region = scene.initialFluidRegions![0].bounds;
    expect(region.max[1] - region.min[1]).toBeCloseTo(0.08, 12);
    const volume = [0, 1, 2].reduce((v, a) => v * (region.max[a] - region.min[a]), 1), radius = Math.cbrt(3 * volume / (4 * Math.PI));
    expect(radius).toBeLessThan((tank.max[1] - tank.min[1]) / 2);
    expect(productBaseScene().initialFluidRegions![0].bounds.max[1]).toBe(PRODUCT_TANK.defaultWaterDepthMetres);
  });
});
