import { describe, expect, it } from 'vitest';
import { HUD_SCENE_CALM, HUD_SCENE_FLOW, HUD_STIR, HUD_SWIM, interactHudForScene, selectionHud, toolHudMessage } from '../src/hudCopy';

describe('aide contextuelle', () => {
  it('reste courte et sans jargon de solveur', () => {
    expect(HUD_STIR).toBe("Glissez sur l'eau pour l'agiter.");
    expect(HUD_SCENE_CALM).toMatch(/robinet est fermé/);
    expect(HUD_SCENE_FLOW).toMatch(/glissez/i);
    expect(HUD_SCENE_CALM).not.toMatch(/PBF|SSFR|GI/);
    expect(HUD_SCENE_FLOW).not.toMatch(/PBF|SSFR|GI/);
    expect(HUD_SWIM.startsWith('Nager')).toBe(true);
    expect(HUD_SWIM).toMatch(/fenêtre|nappe|ciel/i);
    expect(toolHudMessage('interact')).toBe(HUD_STIR);
    expect(interactHudForScene('calm')).toBe(HUD_SCENE_CALM);
    expect(interactHudForScene('flow')).toBe(HUD_SCENE_FLOW);
    expect(interactHudForScene(null)).toBe(HUD_STIR);
    expect(toolHudMessage('ball')).toContain('balle');
    expect(toolHudMessage('light')).toContain('bassin');
    expect(selectionHud('Balle')).toContain('Balle sélectionné');
    expect(HUD_STIR).not.toMatch(/PBF|SSFR|Yu/);
    expect(toolHudMessage('select')).not.toMatch(/PBF|SSFR/);
  });
});
