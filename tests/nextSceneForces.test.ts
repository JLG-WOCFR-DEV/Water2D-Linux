import { describe, expect, it } from 'vitest';
import { checkPour, checkWaveMaker, type JetDescriptor } from '../src/next/liquid/api';
import { sceneById, T5_SCENES } from '../src/next/content/scenes';
import { COVE_ID, COVE_SPACED_WAVES } from '../src/next/content/scenes/coveScene';
import catalog from '../src/next/content/experiences.json';
import { productBaseScene } from '../src/next/liquid/productTank';
import {
  NO_FORCES,
  OFFBEAT_HZ,
  gravityCommands,
  initialForces,
  jetPour,
  nozzleOfJet,
  rateOfJet,
  pistonOnly,
  sceneForces,
  sceneRhythms,
  waveMachinePiston,
} from '../src/next/ui/forces';

const jetFrom = (
  id: string,
  emitter: {
    bounds: { min: readonly number[]; max: readonly number[] };
    velocityMPerSecond: readonly number[];
    massKgPerSecond: number;
  },
  density: number,
): JetDescriptor => {
  const speed = Math.hypot(...emitter.velocityMPerSecond),
    rate = emitter.massKgPerSecond / density;
  return {
    id,
    active: true,
    positionMetres: emitter.bounds.min.map((v, a) => (v + emitter.bounds.max[a]) / 2) as never,
    direction: emitter.velocityMPerSecond.map((v) => v / speed) as never,
    velocityMPerSecond: [...emitter.velocityMPerSecond] as never,
    radiusMetres: Math.sqrt(rate / (Math.PI * speed)),
  };
};

describe('P11 forces a scene sets itself', () => {
  it('leaves the free workshop on no forces', () => {
    const scene = productBaseScene();
    expect(sceneForces(scene)).toEqual({ centre: null, waveMaker: null });
    expect(initialForces(scene, [], scene.tank.bounds)).toEqual(NO_FORCES);
  });
  it('keeps the Satellite attractor (its own strength and centre), not the workshop 9.81 m/s²', () => {
    const scene = T5_SCENES.satellite,
      authored = sceneForces(scene);
    expect(authored.centre).not.toBeNull();
    expect(authored.centre!.strengthMPerSecond2).toBe(scene.gravityFields[0].maxAccelerationMPerSecond2);
    expect(initialForces(scene, [], scene.tank.bounds).gravity).toEqual({ strength: 'centre', angleDeg: 0 });
    const commands = gravityCommands(
      { strength: 'centre', angleDeg: 0 },
      scene.tank.bounds,
      [1, 0, 0],
      authored.centre,
    );
    expect(commands.gravity).toEqual([0, 0, 0]);
    expect(commands.fields).toEqual([authored.centre]);
  });
  it('starts Résonance on its own rhythm and compares the same stroke at 0.2 Hz', () => {
    const scene = T5_SCENES['resonance-bac'],
      authored = sceneForces(scene).waveMaker!,
      tank = scene.tank.bounds;
    expect(initialForces(scene, [], tank).waves).toEqual({ rhythm: 'resonance', height: 'medium' });
    const on = waveMachinePiston(
      { rhythm: 'resonance', height: 'medium' },
      tank.max[0] - tank.min[0],
      0.05,
      authored,
    );
    const off = waveMachinePiston(
      { rhythm: 'offbeat', height: 'medium' },
      tank.max[0] - tank.min[0],
      0.05,
      authored,
    );
    expect(on).toEqual(authored);
    expect(off).toEqual({ amplitudeMetres: authored.amplitudeMetres, frequencyHz: OFFBEAT_HZ });
    expect(checkWaveMaker(off).ok).toBe(true);
  });
  it('offers La crique its own waves or higher, spaced ones, and leaves the piston room for them', () => {
    const scene = sceneById(COVE_ID)!,
      tank = scene.tank.bounds,
      authored = sceneForces(scene).waveMaker!,
      piston = (rhythm: 'regular' | 'spaced') =>
        waveMachinePiston({ rhythm, height: 'medium' }, tank.max[0] - tank.min[0], 0.13, authored);
    expect(initialForces(scene, [], tank).waves).toEqual({ rhythm: 'regular', height: 'medium' });
    expect(sceneRhythms(COVE_ID)).toEqual(['regular', 'spaced']);
    expect(sceneRhythms('resonance-bac')).toEqual(['resonance', 'offbeat']);
    expect(piston('regular')).toEqual(authored);
    expect(piston('spaced')).toEqual(COVE_SPACED_WAVES);
    expect(checkWaveMaker(piston('spaced')).ok).toBe(true);
    // The choice is in the Forces menu: the experience must show it.
    expect(catalog.experiences.find((item) => item.id === COVE_ID)!.tools).toContain('forces');
    expect(pistonOnly(COVE_ID)).toBe(true);
  });
  it('takes the four Fontaines nozzles from the solver without restarting them, each on its own wall', () => {
    const scene = T5_SCENES['fontaines-croisees'],
      tank = scene.tank.bounds,
      density = scene.fluidMaterials[0].densityKgPerM3;
    const jets = scene.emitters.map((emitter, i) => jetFrom(`pour-${i + 1}`, emitter, density));
    const state = initialForces(scene, jets, tank);
    expect(state.jets.map((jet) => jet.emitterId)).toEqual(['pour-1', 'pour-2', 'pour-3', 'pour-4']);
    expect(new Set(state.jets.map((jet) => jet.nozzle.wallNormal.join())).size).toBe(4);
    for (const jet of state.jets) {
      expect(jet.rate).toBe('medium');
      expect(checkPour(jetPour(jet.nozzle, jet.rate, 'eau')).ok).toBe(true);
    }
  });
  it('maps a jet to its nearest wall and flow step, and ignores a tap pouring straight down', () => {
    const tank = { min: [-0.1, 0, -0.1], max: [0.1, 0.2, 0.1] } as const;
    const jet: JetDescriptor = {
      id: 'a',
      active: true,
      positionMetres: [0.095, 0.1, 0],
      direction: [-1, 0, 0],
      velocityMPerSecond: [-1, 0, 0],
      radiusMetres: Math.sqrt(0.0001 / Math.PI),
    };
    // The jet leaves 5 mm from the glass: the tube is cut short there (its shortest, flange and 4 mm), not drawn 35 mm long.
    const nozzle = nozzleOfJet(tank, jet);
    expect(nozzle).toMatchObject({
      baseMetres: [0.1, 0.1, 0],
      wallNormal: [-1, 0, 0],
      direction: [-1, 0, 0],
    });
    expect(nozzle.lengthMetres).toBeCloseTo(0.008, 12);
    expect(nozzleOfJet(tank, { ...jet, positionMetres: [0.08, 0.1, 0] }).lengthMetres).toBeCloseTo(0.02, 12);
    expect(nozzleOfJet(tank, { ...jet, positionMetres: [0.0, 0.1, 0] }).lengthMetres).toBe(0.035);
    expect(rateOfJet(jet)).toBe('strong');
    const tap: JetDescriptor = {
      ...jet,
      id: 'tap',
      direction: [0, -1, 0],
      velocityMPerSecond: [0, -0.44, 0],
    };
    expect(initialForces({ ...productBaseScene() }, [tap], tank).jets).toEqual([]);
  });
});
