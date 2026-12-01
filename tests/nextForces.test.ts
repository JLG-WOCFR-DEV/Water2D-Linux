import { describe, expect, it } from 'vitest';
import { checkFields, checkPour, checkShake, type PourRequest } from '../src/next/liquid/api';
import { PRODUCT_TANK, productBaseScene } from '../src/next/liquid/productTank';
import {
  ATTRACTOR_MARGIN_METRES,
  BALL_PRESET_DEPTH_METRES,
  CENTRE_FIELD_ID,
  JET_RATES,
  MAX_NOZZLES,
  addJet,
  attractorCentred,
  attractorUnder,
  insideTank,
  jetFlowing,
  nextDefaultNozzle,
  removeJet,
  reserveFullest,
  reservePercent,
  reserveRanDry,
  tankCentre,
  updateJet,
  type JetSetting,
  JET_SPEED_M_PER_S,
  NOZZLE,
  WAVE_HEIGHTS,
  WAVE_RHYTHMS,
  aimNozzle,
  centreField,
  defaultNozzle,
  dialAngle,
  dialAngleOf,
  dialDirection,
  gravityCommands,
  gravityFromDial,
  jetPour,
  latestPerFrame,
  liftMakesSense,
  nozzleTip,
  placeNozzle,
  presetForces,
  rayPlane,
  sloshFrequencyHz,
  snapAngle,
  timelineAt,
  timelineSet,
  turnNozzle,
  waveFrequencyHz,
  waveMachineShake,
  wallHit,
  withWaterDepth,
  type Nozzle,
} from '../src/next/ui/forces';
import type { Vec3 } from '../src/next/contracts/common';

const tank = PRODUCT_TANK.bounds;
const front: Vec3 = [1, 0, 0];
const close = (actual: readonly number[], expected: readonly number[], digits = 9) =>
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], digits));

/** The solver's own admission of a directed nozzle (PourClock.start, materials.ts): the emission disk inside the tank. */
function diskInside(request: PourRequest): boolean {
  const v = request.velocityMPerSecond!,
    speed = Math.hypot(...v),
    radius = Math.sqrt(request.rateLitresPerSecond / (1000 * Math.PI * speed));
  const extent = v.map((c) => radius * Math.sqrt(Math.max(0, 1 - (c / speed) ** 2)));
  return (
    request.positionMetres.every((p, a) => p > tank.min[a] && p < tank.max[a]) &&
    extent.every(
      (r, a) => request.positionMetres[a] - r > tank.min[a] && request.positionMetres[a] + r < tank.max[a],
    )
  );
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
    const right: Vec3 = [0.8, 0.1, -0.6],
      g = gravityFromDial(90, 9.81, right);
    close(g, [9.81 * 0.8, 0, -9.81 * 0.6]);
    expect(Math.hypot(...gravityFromDial(33, 9.81, right))).toBeCloseTo(9.81, 9);
  });
  it('shows a vector back as the same angle and words', () => {
    for (const angle of [-135, -90, -30, 0, 45, 90, 180])
      expect(dialAngleOf(gravityFromDial(angle, 9.81, [0.8, 0, -0.6]), [0.8, 0, -0.6])).toBeCloseTo(angle, 9);
    expect(dialDirection(0)).toBe('down');
    expect(dialDirection(80)).toBe('right');
    expect(dialDirection(-140)).toBe('upLeft');
    expect(dialDirection(179)).toBe('up');
  });
  it('maps the four strengths to setGravity and setFields, « au centre » to an attractor', () => {
    close(gravityCommands(null, tank, front).gravity, [0, -9.81, 0]);
    expect(gravityCommands(null, tank, front).fields).toEqual([]);
    close(gravityCommands({ strength: 'moon', angleDeg: 0 }, tank, front).gravity, [0, -1.62, 0]);
    expect(gravityCommands({ strength: 'zero', angleDeg: 70 }, tank, front)).toEqual({
      gravity: [0, 0, 0],
      fields: [],
    });
    const centre = gravityCommands({ strength: 'centre', angleDeg: 0 }, tank, front);
    expect(centre.gravity).toEqual([0, 0, 0]);
    expect(centre.fields).toEqual([centreField(tank)]);
    expect(centreField(tank)).toEqual({
      id: 'centre',
      kind: 'attractor',
      centerMetres: [0, 0.2, 0],
      rangeMetres: 0.3,
      strengthMPerSecond2: 9.81,
    });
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
    const depth = PRODUCT_TANK.defaultWaterDepthMetres,
      length = tank.max[0] - tank.min[0];
    const slow = waveMachineShake({ rhythm: 'slow', height: 'medium' }, length, depth);
    expect(slow).toEqual({ axis: 'x', amplitudeMetres: 0.008, frequencyHz: sloshFrequencyHz(length, depth) });
    expect(waveMachineShake({ rhythm: 'medium', height: 'gentle' }, length, depth).frequencyHz).toBeCloseTo(
      waveFrequencyHz((2 * length) / 3, depth),
      12,
    );
    expect(waveMachineShake({ rhythm: 'fast', height: 'strong' }, length, depth)).toMatchObject({
      amplitudeMetres: 0.016,
    });
    const frequencies = WAVE_RHYTHMS.map(
      (rhythm) => waveMachineShake({ rhythm: rhythm.id, height: 'medium' }, length, depth).frequencyHz,
    );
    expect(frequencies[0]).toBeCloseTo(0.979, 3);
    expect(frequencies[1]).toBeGreaterThan(frequencies[0]);
    expect(frequencies[2]).toBeGreaterThan(frequencies[1]);
    for (const rhythm of WAVE_RHYTHMS)
      for (const height of WAVE_HEIGHTS) {
        expect(checkShake(waveMachineShake({ rhythm: rhythm.id, height: height.id }, length, depth)).ok).toBe(
          true,
        );
      }
  });
});

describe('P10 jet nozzle', () => {
  it('finds the far inner wall under the pointer, and the nearest wall for a floor hit', () => {
    const eye: Vec3 = [0.55, 0.42, 0.75];
    const towards = [0 - eye[0], 0.2 - eye[1], -0.2 - eye[2]],
      length = Math.hypot(...towards);
    const toBack = wallHit(tank, eye, towards.map((v) => v / length) as unknown as Vec3);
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
    expect(JET_RATES.map((rate) => rate.litresPerSecond)).toEqual([0.02, 0.05, 0.1]);
  });
  it('keeps every nozzle pour admissible on all four walls, corners and steepest aims included', () => {
    const walls: { point: Vec3; normal: Vec3 }[] = [
      { point: [-0.3, 0.01, -0.2], normal: [1, 0, 0] },
      { point: [0.3, 0.4, 0.2], normal: [-1, 0, 0] },
      { point: [-0.3, 0.4, -0.2], normal: [0, 0, 1] },
      { point: [0.3, 0, 0.2], normal: [0, 0, -1] },
    ];
    for (const wall of walls) {
      const placed = placeNozzle(tank, wall);
      for (const target of [
        [0, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [1, 0.4, 1],
        [-1, 0, -1],
      ] as Vec3[]) {
        const nozzle: Nozzle = aimNozzle(
          placed,
          target.map((t, a) => placed.baseMetres[a] + t) as unknown as Vec3,
        );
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
    expect(entries.map((entry) => entry.value)).toEqual(['a', 'd']);
    entries = timelineSet(entries, 5000, 'e', 1500);
    expect(entries.map((entry) => entry.value)).toEqual(['d', 'e']);
  });
  it('applies at most once per frame, with the latest value', () => {
    const applied: number[] = [],
      frames: (() => void)[] = [];
    const throttle = latestPerFrame<number>(
      (value) => applied.push(value),
      (callback) => frames.push(callback),
      () => {},
    );
    throttle.push(1);
    throttle.push(2);
    throttle.push(3);
    expect(frames.length).toBe(1);
    frames.shift()!();
    expect(applied).toEqual([3]);
    throttle.push(4);
    throttle.flush();
    expect(applied).toEqual([3, 4]);
    throttle.push(5);
    throttle.cancel();
    expect(applied).toEqual([3, 4]);
  });
});

describe('P10 workshop presets', () => {
  it('sets the ball, the wave machine and the jet with the workshop settings, without new scenes', () => {
    expect(presetForces('boule', tank).gravity).toEqual({ strength: 'centre', angleDeg: 0 });
    expect(presetForces('vagues', tank).waves).toEqual({ rhythm: 'slow', height: 'medium' });
    const jets = presetForces('jet', tank).jets;
    expect(jets).toHaveLength(1);
    const jet = jets[0];
    expect(diskInside(jetPour(jet.nozzle, jet.rate, 'eau'))).toBe(true);
    expect(jet.nozzle.direction[1]).toBeGreaterThan(0);
  });
  it('makes a water ball that fits the tank with less water', () => {
    const scene = withWaterDepth(productBaseScene(), BALL_PRESET_DEPTH_METRES),
      region = scene.initialFluidRegions![0].bounds;
    expect(region.max[1] - region.min[1]).toBeCloseTo(0.08, 12);
    const volume = [0, 1, 2].reduce((v, a) => v * (region.max[a] - region.min[a]), 1),
      radius = Math.cbrt((3 * volume) / (4 * Math.PI));
    expect(radius).toBeLessThan((tank.max[1] - tank.min[1]) / 2);
    expect(productBaseScene().initialFluidRegions![0].bounds.max[1]).toBe(
      PRODUCT_TANK.defaultWaterDepthMetres,
    );
  });
});

describe('P10 several nozzles', () => {
  const nozzle = defaultNozzle(tank);
  const fill = (count: number) => {
    let jets: JetSetting[] = [];
    for (let i = 0; i < count; i++) jets = addJet(jets, { emitterId: `jet-${i}`, nozzle, rate: 'medium' })!;
    return jets;
  };
  it('keeps at most the solver’s four emitters, each under its own key', () => {
    expect(MAX_NOZZLES).toBe(4);
    const jets = fill(4);
    expect(jets.map((jet) => jet.key)).toEqual([1, 2, 3, 4]);
    expect(addJet(jets, { emitterId: 'jet-5', nozzle, rate: 'strong' })).toBeNull();
  });
  it('never reuses the key of a nozzle still on a wall after another is removed', () => {
    const jets = addJet(removeJet(fill(3), 2), { emitterId: 'jet-9', nozzle, rate: 'trickle' })!;
    expect(jets.map((jet) => jet.key)).toEqual([1, 3, 4]);
    expect(new Set(jets.map((jet) => jet.key)).size).toBe(jets.length);
  });
  it('changes or removes one nozzle without touching the others', () => {
    const jets = fill(3),
      changed = updateJet(jets, 2, { rate: 'strong', emitterId: 'jet-7' });
    expect(changed.map((jet) => [jet.key, jet.rate, jet.emitterId])).toEqual([
      [1, 'medium', 'jet-0'],
      [2, 'strong', 'jet-7'],
      [3, 'medium', 'jet-2'],
    ]);
    expect(removeJet(changed, 1).map((jet) => jet.key)).toEqual([2, 3]);
    expect(removeJet(changed, 42)).toEqual(changed);
  });
  it('reads a nozzle as flowing only while its emitter is in the solver’s active list', () => {
    const [jet] = fill(1);
    expect(jetFlowing(jet, [{ id: 'jet-0' }])).toBe(true);
    expect(jetFlowing(jet, [{ id: 'jet-3' }])).toBe(false);
    expect(jetFlowing(jet, undefined)).toBe(false);
    expect(jetFlowing({ ...jet, emitterId: null }, [{ id: 'jet-0' }])).toBe(false);
  });
  it('shows the shared reservoir in whole percent', () => {
    expect(reservePercent({ remainingParticles: 822, capacity: 1000 })).toBe(82);
    expect(reservePercent({ remainingParticles: 0, capacity: 1000 })).toBe(0);
    expect(reservePercent({ remainingParticles: 500, capacity: 1000, recirculating: true })).toBeNull(); // Fontaine: no reservoir to show
    expect(reservePercent({ remainingParticles: -3, capacity: 1000 })).toBe(0);
    expect(reservePercent({ remainingParticles: 5, capacity: 0 })).toBeNull();
    expect(reservePercent(null)).toBeNull();
    // The scene's own water fills two thirds of the capacity: the gauge counts what the nozzles can still pour.
    expect(reservePercent({ remainingParticles: 300, capacity: 900 }, 300)).toBe(100);
    expect(reservePercent({ remainingParticles: 150, capacity: 900 }, 300)).toBe(50);
  });
  it('says the reservoir ran dry once a pour drained it, and not before (B6)', () => {
    // Fontaines croisées, 2026-11-01 relevé (revue/2026-11-01/fontaines-reserve.json): four jets drain it by 3 s.
    const readings = [26892, 21392, 15704, 10016, 4324, 0, 0];
    let fullest = 0;
    const dry = readings.map((remainingParticles) => {
      fullest = reserveFullest(fullest, { remainingParticles });
      return reserveRanDry({ remainingParticles }, fullest);
    });
    expect(fullest).toBe(26892);
    expect(dry).toEqual([false, false, false, false, false, true, true]);
    // A rewind gives water back: the notice goes away without a restart.
    expect(reserveRanDry({ remainingParticles: 4324 }, fullest)).toBe(false);
    // A scene whose solver has no room for pouring never ran dry; nor does a runtime that has not reported yet.
    expect(reserveRanDry({ remainingParticles: 0 }, reserveFullest(0, { remainingParticles: 0 }))).toBe(
      false,
    );
    expect(reserveRanDry(undefined, 26892)).toBe(false);
    expect(reserveFullest(12, null)).toBe(12);
  });
  it('puts the button’s nozzles on four different walls, each admitted by the solver', () => {
    const placed: Nozzle[] = [];
    for (let i = 0; i < MAX_NOZZLES; i++) placed.push(nextDefaultNozzle(tank, placed));
    expect(placed.map((item) => item.wallNormal)).toEqual([
      [1, 0, 0],
      [-1, 0, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]);
    for (const item of placed) {
      const pour = jetPour(item, 'strong', 'eau');
      expect(checkPour(pour).ok).toBe(true);
      expect(diskInside(pour)).toBe(true);
      expect(item.direction[1]).toBeGreaterThan(0);
    }
    close(nextDefaultNozzle(tank, []).direction, presetForces('jet', tank).jets[0].nozzle.direction);
  });
});

describe('P10 attractor under the finger', () => {
  const centre = tankCentre(tank);
  it('starts at the tank’s centre, the field the « Au centre » force creates', () => {
    expect(centre).toEqual(centreField(tank).centerMetres);
    expect(centreField(tank).id).toBe(CENTRE_FIELD_ID);
    expect(attractorCentred(tank, null)).toBe(true);
    expect(attractorCentred(tank, centre)).toBe(true);
    expect(attractorCentred(tank, [centre[0] + 0.01, centre[1], centre[2]])).toBe(false);
  });
  it('follows the finger in the plane through the centre that faces the viewer', () => {
    // An eye in front of the tank (+z), looking along −z: the plane through the centre is z = centre.z.
    const eye: Vec3 = [0, centre[1], 1.5],
      normal: Vec3 = [0, 0, 1];
    const target: Vec3 = [0.1, centre[1] + 0.05, centre[2]],
      direction = target.map((t, a) => t - eye[a]) as unknown as Vec3;
    close(attractorUnder(tank, eye, direction, centre, normal)!, target);
  });
  it('keeps the centre inside the tank, away from walls, floor and rim, wherever the finger goes', () => {
    const eye: Vec3 = [0, centre[1], 1.5],
      normal: Vec3 = [0, 0, 1];
    for (const [x, y] of [
      [-2, -2],
      [2, 3],
      [0, -1],
      [5, 0.2],
      [-0.29, 0.39],
    ]) {
      const point = attractorUnder(tank, eye, [x - eye[0], y - eye[1], centre[2] - eye[2]], centre, normal)!;
      point.forEach((p, a) => {
        expect(p).toBeGreaterThanOrEqual(tank.min[a] + ATTRACTOR_MARGIN_METRES - 1e-12);
        expect(p).toBeLessThanOrEqual(tank.max[a] - ATTRACTOR_MARGIN_METRES + 1e-12);
      });
      expect(checkFields([{ ...centreField(tank), centerMetres: point }]).ok).toBe(true);
    }
    expect(insideTank(tank, centre)).toEqual(centre);
  });
  it('gives nothing when the ray runs along the plane or away from it', () => {
    expect(attractorUnder(tank, [0, 0.2, 1.5], [1, 0, 0], centre, [0, 0, 1])).toBeNull();
    expect(attractorUnder(tank, [0, 0.2, 1.5], [0, 0, 1], centre, [0, 0, 1])).toBeNull();
  });
});

import { addJet as addJetLabel, removeJet as removeJetLabel } from '../src/next/ui/forces';
describe('P16 stable nozzle numbers', () => {
  const nozzle = { baseMetres: [0, 0.1, 0], wallNormal: [1, 0, 0], direction: [1, 0, 0] } as never;
  it('keeps a nozzle number while it exists and gives a new one the smallest free number', () => {
    let jets = addJetLabel([], { emitterId: 'a', nozzle, rate: 'medium' })!;
    jets = addJetLabel(jets, { emitterId: 'b', nozzle, rate: 'medium' })!;
    jets = addJetLabel(jets, { emitterId: 'c', nozzle, rate: 'medium' })!;
    expect(jets.map((jet) => jet.label)).toEqual([1, 2, 3]);
    jets = removeJetLabel(jets, jets[0].key);
    expect(jets.map((jet) => jet.label)).toEqual([2, 3]); // the others keep their numbers
    jets = addJetLabel(jets, { emitterId: 'd', nozzle, rate: 'medium' })!;
    expect(jets.map((jet) => jet.label)).toEqual([2, 3, 1]); // the new one takes number 1 back
    expect(new Set(jets.map((jet) => jet.key)).size).toBe(3); // keys stay unique and are never reused
  });
});
