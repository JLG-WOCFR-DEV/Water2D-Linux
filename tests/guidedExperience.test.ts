import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim';
import {
  GUIDED_FLOAT_RATIO,
  GUIDED_SINK_RATIO,
  GUIDED_SEED,
  allGuidedExperiences,
  buildGuidedSceneDocument,
  guidedCopyIsHonest,
  guidedExperience,
  parseGuidedExperienceId,
  workshopUrlFromGuided,
} from '../src/guidedExperience';
import { parseSceneDocument, serializeSceneDocument } from '../src/sceneDocument';

const DT = 1 / 60;
const SETTLE = 50;
const RUN = 140;

function withSeed<T>(seed: number, run: () => T): T {
  const previous = Math.random;
  let state = seed >>> 0 || 1;
  Math.random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
  try { return run(); } finally { Math.random = previous; }
}

function closedSim(particles = 480, seed = 0xC50010) {
  return withSeed(seed, () => {
    const sim = new Sim(480, 320);
    sim.maxN = particles;
    sim.hole.w = 0;
    sim.tap.on = false;
    sim.spawn(1);
    return sim;
  });
}

function step(sim: Sim, frames: number) {
  for (let i = 0; i < frames; i++) sim.step(DT);
}

describe('expériences guidées G10', () => {
  it('expose trois parcours 2D, trois actions, une phrase d’objectif', () => {
    const all = allGuidedExperiences();
    expect(all.map(item => item.id)).toEqual(['float', 'dam', 'waves']);
    for (const item of all) {
      expect(item.mode).toBe('2d');
      expect(item.actions.length).toBeGreaterThan(0);
      expect(item.actions.length).toBeLessThanOrEqual(3);
      expect(item.objective.length).toBeGreaterThan(12);
      expect(item.objective).not.toMatch(/\n/);
      expect(item.actions.some(action => action.id === 'restart')).toBe(true);
    }
  });

  it('ne promet pas une mesure scientifique non démontrée', () => {
    const blob = allGuidedExperiences().flatMap(item => [
      item.title, item.homeBlurb, item.cta, item.objective,
      ...item.actions.map(action => action.label),
    ]).join('\n');
    expect(guidedCopyIsHonest(blob)).toBe(true);
    expect(blob).not.toMatch(/newton|archim[eè]de|scientifique|kg\/m/i);
  });

  it('lit ?experience et ignore un identifiant inconnu', () => {
    expect(parseGuidedExperienceId('?experience=float')).toBe('float');
    expect(parseGuidedExperienceId('experience=dam&mode=3d')).toBe('dam');
    expect(parseGuidedExperienceId('?experience=waves')).toBe('waves');
    expect(parseGuidedExperienceId('?mode=2d')).toBeNull();
    expect(parseGuidedExperienceId('?experience=pbf')).toBeNull();
    expect(workshopUrlFromGuided()).toBe('?mode=2d');
  });

  it('fige seed + document v1 sans snapshot d’eau', () => {
    const tank = { L: 20, R: 460, top: 80, floor: 298 };
    for (const id of ['float', 'dam', 'waves'] as const) {
      const doc = buildGuidedSceneDocument(id, tank);
      expect(doc.seed).toBe(GUIDED_SEED);
      expect(doc.mode).toBe('2d');
      expect(JSON.stringify(doc)).not.toMatch(/particles|vx|kinetic/i);
      const parsed = parseSceneDocument(serializeSceneDocument(doc), { expectedMode: '2d' });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.document.id).toBe(`guided-${id}`);
    }
  });

  it('Flotte ou coule reprend les densités C5 : le léger reste plus haut', () => {
    expect(GUIDED_FLOAT_RATIO).toBe(0.45);
    expect(GUIDED_SINK_RATIO).toBe(2.8);
    const sim = closedSim();
    step(sim, SETTLE);
    const doc = buildGuidedSceneDocument('float', sim.tank);
    for (const object of doc.objects) {
      if (object.kind !== 'duck' && object.kind !== 'ball') continue;
      const body = sim.dropBody(
        object.kind === 'duck' ? 1 : 0,
        object.position[0],
        object.position[1],
        object.radius,
      );
      body.ratio = object.ratio;
      body.id = object.id;
    }
    step(sim, RUN);
    const light = sim.bodies.find(body => body.id === 'body-light');
    const heavy = sim.bodies.find(body => body.id === 'body-heavy');
    expect(light).toBeTruthy();
    expect(heavy).toBeTruthy();
    if (!light || !heavy) return;
    expect(light.ratio).toBe(GUIDED_FLOAT_RATIO);
    expect(heavy.ratio).toBe(GUIDED_SINK_RATIO);
    expect(light.y + light.r).toBeLessThan(sim.tank.floor - 4);
    expect(heavy.y).toBeGreaterThan(light.y + 18);
  });

  it('Barrage pose des rochers, Vagues un obstacle', () => {
    const tank = { L: 14, R: 450, top: 70, floor: 300 };
    const dam = buildGuidedSceneDocument('dam', tank);
    expect(dam.objects.filter(object => object.kind === 'rock')).toHaveLength(3);
    expect(dam.simulation?.waterFill).toBe(0.68);
    expect(guidedExperience('dam').runtime.holeW).toBe(0);
    expect(guidedExperience('dam').runtime.tapOn).toBe(false);
    const waves = buildGuidedSceneDocument('waves', tank);
    expect(waves.objects.some(object => object.kind === 'rock')).toBe(true);
  });
});

describe('accueil G10', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  it('ajoute les trois cartes guidées sans retirer l’atelier', () => {
    expect(html).toContain('id="boot3d"');
    expect(html).toContain('id="bootFloat"');
    expect(html).toContain('id="bootDam"');
    expect(html).toContain('id="bootWaves"');
    expect(html).toContain('id="guidedCoach"');
    expect(html).toContain('id="guidedExit"');
    expect(html).toContain('Atelier libre');
    expect(html).toContain('Trois expériences courtes');
  });
});
