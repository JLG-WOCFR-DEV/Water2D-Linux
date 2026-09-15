import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAMP_CAPABILITY_3D, lampCapabilityMessage, paintLampCapability } from '../src/lampCapability';

afterEach(() => vi.unstubAllGlobals());

describe('lamp renderer capabilities', () => {
  it('requires an implemented light evaluator and explains the fallback', () => {
    expect(LAMP_CAPABILITY_3D).toEqual({ hybrid: true, ssfr: true, heightfield: true, billboard: false });
    for (const kind of ['hybrid', 'ssfr', 'heightfield', '2d'] as const) expect(lampCapabilityMessage(kind)).toBeNull();
    for (const kind of ['billboard'] as const) {
      expect(lampCapabilityMessage(kind)).toContain('restent enregistrées');
      expect(lampCapabilityMessage(kind)).toContain('Hybride');
    }
  });

  it('keeps stored field values and restores all controls on a compatible renderer or 2D', () => {
    const copy = { textContent: '' };
    const notice = { hidden: true, querySelector: () => copy };
    const field = { disabled: false, value: '2.35' };
    const attributes = new Map<string, string>();
    const add = { disabled: false, title: '',
      setAttribute: (key: string, value: string) => attributes.set(key, value),
      removeAttribute: (key: string) => attributes.delete(key),
    };
    vi.stubGlobal('document', {
      querySelectorAll: (selector: string) => selector === '[data-lamp-capability]' ? [notice] : [field],
      querySelector: () => add,
    });
    paintLampCapability('billboard');
    expect([notice.hidden, field.disabled, add.disabled]).toEqual([false, true, true]);
    expect(attributes.get('aria-describedby')).toBe('addLampCapability');
    expect(copy.textContent).toContain('Particules');
    expect(field.value).toBe('2.35');
    paintLampCapability('heightfield');
    expect([notice.hidden, field.disabled, add.disabled]).toEqual([true, false, false]);
    expect(attributes.has('aria-describedby')).toBe(false);
    paintLampCapability('billboard');
    paintLampCapability('2d');
    expect([notice.hidden, field.disabled, add.disabled]).toEqual([true, false, false]);
    expect(field.value).toBe('2.35');
  });
});
