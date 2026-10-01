import { describe, expect, it } from 'vitest';
import { HUD_SCENE_CALM, HUD_SCENE_FLOW, HUD_STIR, HUD_SWIM, contextHud3D, interactHudForScene, selectionHud, tapHud, toolHudMessage } from '../src/hudCopy';

describe('aide contextuelle', () => {
  it('reste courte et sans jargon de solveur', () => {
    expect(HUD_STIR).toBe("Glissez sur l'eau pour l'agiter.");
    expect(HUD_SCENE_CALM).toMatch(/robinet est fermé/);
    expect(HUD_SCENE_FLOW).toMatch(/glissez/i);
    expect(HUD_SCENE_CALM).not.toMatch(/PBF|SSFR|GI/);
    expect(HUD_SCENE_FLOW).not.toMatch(/PBF|SSFR|GI/);
    expect(HUD_SWIM.startsWith('Nager')).toBe(true);
    expect(HUD_SWIM).toContain('Q/E : monter/descendre');
    expect(toolHudMessage('interact')).toBe(HUD_STIR);
    expect(interactHudForScene('calm')).toBe(HUD_SCENE_CALM);
    expect(interactHudForScene('flow')).toBe(HUD_SCENE_FLOW);
    expect(interactHudForScene(null)).toBe(HUD_STIR);
    expect(toolHudMessage('ball')).toContain('balle');
    expect(toolHudMessage('light')).toContain('bassin');
    expect(selectionHud('Balle')).toContain('Balle sélectionné');
    expect(selectionHud('Balle')).not.toMatch(/ouvrez l’inspecteur/i);
    expect(tapHud()).not.toMatch(/ouvrez l’inspecteur/i);
    expect(selectionHud('Canard')).toMatch(/dans le bac/);
    expect(HUD_STIR).not.toMatch(/PBF|SSFR|Yu/);
    expect(toolHudMessage('select')).not.toMatch(/PBF|SSFR/);
  });

  it('en nage, l’outil lumière garde sa ligne, l’agitation cède', () => {
    expect(contextHud3D({ swim: true, tool: 'interact' })).toBe(HUD_SWIM);
    expect(contextHud3D({ swim: true, tool: 'light' })).toBe(toolHudMessage('light'));
    expect(contextHud3D({ swim: true, tool: 'light' })).toMatch(/lumière/i);
    expect(contextHud3D({ swim: false, tool: 'light' })).toBe(toolHudMessage('light'));
    expect(contextHud3D({ swim: false, tool: 'interact' })).toBe(HUD_STIR);
    expect(contextHud3D({ swim: true, tool: 'duck' })).toBe(toolHudMessage('duck'));
  });
});
