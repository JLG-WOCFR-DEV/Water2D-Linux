import { describe, expect, it } from 'vitest';
import * as copy from '../src/next/ui/copy';

const JARGON = /\b(MPM|APIC|SSFR|WebGPU|shader|pipeline|particule|particle|GPU)\b/i;

describe('UI copy modules (V2-1A)', () => {
  const modules = Object.entries(copy) as [string, Record<string, { fr: string; en: string }>][];
  it('exports the four copy modules', () => {
    expect(modules.map(([name]) => name).sort()).toEqual([
      'inspectorCopy',
      'liquidWorkshopCopy',
      'loadingCopy',
      'playCopy',
      'timeCopy',
    ]);
  });
  it('fills every key in both locales, trimmed and short', () => {
    for (const [name, entries] of modules)
      for (const [key, text] of Object.entries(entries)) {
        for (const locale of ['fr', 'en'] as const) {
          const value = text[locale];
          expect(value, `${name}.${key}.${locale}`).toBeTruthy();
          expect(value, `${name}.${key}.${locale}`).toBe(value.trim());
          expect([...value].length, `${name}.${key}.${locale}`).toBeLessThanOrEqual(
            key.endsWith('Body') || key.endsWith('Explanation') || key.endsWith('Hint') ? 160 : 60,
          );
        }
      }
  });
  it('keeps technical jargon out of player-facing text, except the explicit GPU messages', () => {
    for (const [name, entries] of modules)
      for (const [key, text] of Object.entries(entries)) {
        if (key.startsWith('gpuUnavailable')) continue;
        expect(`${text.fr} ${text.en}`, `${name}.${key}`).not.toMatch(JARGON);
      }
  });
});
