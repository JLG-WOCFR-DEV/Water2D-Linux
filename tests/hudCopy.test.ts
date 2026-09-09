import { describe, expect, it } from 'vitest';
import { HUD_STIR, HUD_SWIM, selectionHud, toolHudMessage } from '../src/hudCopy';

describe('aide contextuelle', () => {
  it('reste courte et sans jargon de solveur', () => {
    expect(HUD_STIR).toBe("Glissez sur l'eau pour l'agiter.");
    expect(HUD_SWIM.startsWith('Nager')).toBe(true);
    expect(toolHudMessage('interact')).toBe(HUD_STIR);
    expect(toolHudMessage('ball')).toContain('balle');
    expect(selectionHud('Balle')).toContain('Balle sélectionné');
    expect(HUD_STIR).not.toMatch(/PBF|SSFR|Yu/);
    expect(toolHudMessage('select')).not.toMatch(/PBF|SSFR/);
  });
});
