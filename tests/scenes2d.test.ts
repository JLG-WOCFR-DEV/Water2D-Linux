import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GUIDED_FLOAT_RATIO, GUIDED_GAP_WIDTH } from '../src/guidedExperience';
import { parseSceneDocument, serializeSceneDocument } from '../src/sceneDocument';
import { LIGHTING_AMBIANCES_3D } from '../src/lightingAmbiance3d';
import {
  SCENE2D_BALL_RATIO,
  SCENE2D_CALM_DRAIN,
  SCENE2D_CALM_FILL,
  SCENE2D_FLOW_FILL,
  SCENE2D_FLOW_GAP,
  SCENE2D_SEED,
  buildScene2dDocument,
  inferScene2dId,
  parseScene2dId,
  resolveWorkshopScene2d,
  scene2d,
  scene2dLook,
  scene2dUrl,
} from '../src/scenes2d';

const tank = { L: 20, R: 460, top: 80, floor: 298 };

describe('scènes d’atelier 2D G11', () => {
  it('lit ?scene=calm|flow et ignore dam / midi / nuit', () => {
    expect(parseScene2dId('?scene=calm')).toBe('calm');
    expect(parseScene2dId('?mode=2d&scene=flow')).toBe('flow');
    expect(parseScene2dId('?scene=dam')).toBeNull();
    expect(parseScene2dId('?scene=midi')).toBeNull();
    expect(parseScene2dId('?ambiance=nuit')).toBeNull();
    expect(parseScene2dId('?mode=2d')).toBeNull();
    expect(scene2dUrl('calm')).toBe('?mode=2d&scene=calm');
  });

  it('laisse experience= G10 gagner sur scene=', () => {
    expect(resolveWorkshopScene2d('?experience=float&scene=flow')).toBeNull();
    expect(resolveWorkshopScene2d('?scene=flow')).toBe('flow');
    expect(resolveWorkshopScene2d('?experience=dam')).toBeNull();
  });

  it('fige seed + document v1 sans snapshot d’eau ni ambiance 3D', () => {
    for (const id of ['calm', 'flow'] as const) {
      const doc = buildScene2dDocument(id, tank);
      expect(doc.seed).toBe(SCENE2D_SEED);
      expect(doc.mode).toBe('2d');
      expect(doc.ambiance).toBeUndefined();
      expect(JSON.stringify(doc)).not.toMatch(/particles|vx|kinetic|midi|nuit/i);
      const parsed = parseSceneDocument(serializeSceneDocument(doc), { expectedMode: '2d' });
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.document.id).toBe(scene2d(id).documentId);
        expect(inferScene2dId(parsed.document)).toBe(id);
      }
    }
  });

  it('Calme : robinet + drain (pas de débordement), flotteurs C5/0,82, lumière zénithale', () => {
    const spec = scene2d('calm');
    expect(spec.runtime.tapOn).toBe(true);
    expect(spec.runtime.holeW).toBe(SCENE2D_CALM_DRAIN);
    expect(SCENE2D_CALM_DRAIN).toBeGreaterThan(0);
    expect(SCENE2D_CALM_FILL).toBeLessThan(1);
    const doc = buildScene2dDocument('calm', tank);
    const duck = doc.objects.find(object => object.kind === 'duck');
    const ball = doc.objects.find(object => object.kind === 'ball');
    const light = doc.objects.find(object => object.kind === 'light');
    expect(duck && 'ratio' in duck ? duck.ratio : null).toBe(GUIDED_FLOAT_RATIO);
    expect(ball && 'ratio' in ball ? ball.ratio : null).toBe(SCENE2D_BALL_RATIO);
    expect(SCENE2D_BALL_RATIO).toBeLessThan(1);
    expect(light && light.kind === 'light' ? light.color[2] : 0).toBeLessThan(0.9);
    expect(doc.objects.some(object => object.kind === 'rock')).toBe(false);
    expect(doc.simulation?.waterFill).toBe(SCENE2D_CALM_FILL);
  });

  it('Écoulement : passage ouvert, robinet, rochers au fond, lampe latérale', () => {
    const spec = scene2d('flow');
    expect(spec.runtime.tapOn).toBe(true);
    expect(spec.runtime.holeW).toBe(SCENE2D_FLOW_GAP);
    expect(SCENE2D_FLOW_GAP).toBe(GUIDED_GAP_WIDTH);
    const doc = buildScene2dDocument('flow', tank);
    expect(doc.objects.filter(object => object.kind === 'rock')).toHaveLength(3);
    expect(doc.simulation?.waterFill).toBe(SCENE2D_FLOW_FILL);
    const light = doc.objects.find(object => object.kind === 'light');
    expect(light && light.kind === 'light' ? light.aim[0] : 0).toBeGreaterThan(0.5);
    expect(light && light.kind === 'light' ? light.color[1] : 0).toBeGreaterThan(0.7);
  });

  it('les looks 2D se distinguent sans copier midi/nuit 3D', () => {
    const calm = scene2dLook('calm');
    const flow = scene2dLook('flow');
    expect(calm.skyDay).toBeGreaterThan(flow.skyDay);
    expect(calm.skyWarmth).toBeLessThan(0);
    expect(flow.skyWarmth).toBeGreaterThan(0);
    expect(calm.scatter).toBeLessThan(flow.scatter);
    expect('sunAz' in calm).toBe(false);
    expect('keyI' in calm).toBe(false);
    expect('fillI' in flow).toBe(false);
    expect(calm.lightEl).not.toBe(LIGHTING_AMBIANCES_3D.midi.sunEl);
    expect(flow.lightAz).not.toBe(LIGHTING_AMBIANCES_3D.nuit.sunAz);
    const src = readFileSync(new URL('../src/scenes2d.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/o_ambiance3|applyLightingAmbiance|o_sunAz3|o_keyI3|o_fillI3/);
  });
});

describe('chrome G11', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const boot = readFileSync(new URL('../src/boot.ts', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/panel.ts', import.meta.url), 'utf8');

  it('ajoute le sélecteur 2D sans retirer l’accueil C1 ni midi/nuit 3D', () => {
    expect(html).toContain('id="boot3d"');
    expect(html).toContain('id="boot2d"');
    expect(html).toContain('id="bootflex"');
    expect(html).toContain('id="scene2dSwitch"');
    expect(html).toContain('id="scene2dCalm"');
    expect(html).toContain('id="scene2dFlow"');
    expect(html).toContain('Calme');
    expect(html).toContain('Écoulement');
    expect(html).toContain('id="o_ambiance3"');
    expect(html).toContain('En 2D, Calme et Écoulement sont dans la barre.');
    expect(html).toContain('id="bootHome"');
    expect(html).toContain('id="modebarPrimary"');
    expect(html).toContain('class="help-2d"');
    expect(html).not.toMatch(/body:not\(\.mode3d\) #camRecenter/);
    expect(main).toContain('installScene2dBar');
    expect(main).toContain('recordReplace');
    expect(main).toContain('replaceScene2dUrl');
    expect(main).toContain('StirCommand2D');
    expect(main).not.toMatch(/from '\.\/lightingAmbiance3d'/);
    expect(panel).toContain('scene2dSwitch');
    expect(panel).toContain('leavingExpert');
    expect(boot).toContain("searchParams.delete('scene')");
    expect(boot).toContain("location.assign(location.pathname)");
  });
});
