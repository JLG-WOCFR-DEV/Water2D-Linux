import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GRAPHIC_RESET_IDS, isGraphicResetId } from '../src/panel';
import { applyVisualPreset, VISUAL_PRESETS } from '../src/presetsVisual';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('presets visuels', () => {
  it('propose les six ambiances distinctes', () => {
    expect(VISUAL_PRESETS.map(preset => preset.id)).toEqual([
      'piscine-midi', 'lagon-tropical', 'aquarium-nuit', 'studio-verre', 'mer-agitee', 'eau-cristalline',
    ]);
    expect(new Set(VISUAL_PRESETS.map(preset => JSON.stringify(preset.values))).size).toBe(6);
  });

  it.each(VISUAL_PRESETS)('$label cible exclusivement des réglages graphiques existants', preset => {
    for (const id of Object.keys(preset.values)) {
      expect(isGraphicResetId(id)).toBe(true);
      expect(GRAPHIC_RESET_IDS).toContain(id);
      expect(html).toMatch(new RegExp('<(?:input|select) id="' + id + '"'));
    }
  });

  it.each(VISUAL_PRESETS)('$label transmet la nouvelle valeur par input puis change', preset => {
    const controls = new Map<string, EventTarget & { value: string }>();
    const events: string[] = [];
    for (const id of Object.keys(preset.values)) {
      const control = Object.assign(new EventTarget(), { value: '' });
      controls.set(id, control);
      for (const type of ['input', 'change']) {
        control.addEventListener(type, event => {
          expect(event.bubbles).toBe(true);
          events.push([id, type, control.value].join(' '));
        });
      }
    }
    applyVisualPreset(preset, { getElementById: (id: string) => controls.get(id) ?? null } as unknown as Document);
    expect(events).toEqual(Object.entries(preset.values).flatMap(([id, value]) => [
      id + ' input ' + value, id + ' change ' + value,
    ]));
  });
});
