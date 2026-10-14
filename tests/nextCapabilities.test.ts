import { expect, it } from 'vitest';
import { PREVIEW_CAPABILITIES, runtimeFor } from '../src/next/liquid/capabilities';

it('routes experiences to the APIC runtime when it can play them, else to the legacy preview', () => {
  expect(runtimeFor([])).toBe('apic');
  expect(runtimeFor(['waves'])).toBe('apic');
  expect(runtimeFor(['gravity-vector'])).toBe('apic');
  expect(runtimeFor(['bodies'])).toBe('apic');
  expect(runtimeFor(['bodies', 'gravity-vector'])).toBe('apic');
  expect(runtimeFor(['gravity-fields', 'bodies'])).toBe('legacy');
  expect(runtimeFor(['dye'])).toBeNull();
  expect(PREVIEW_CAPABILITIES).toEqual(expect.arrayContaining(['bodies', 'waves', 'gravity-fields', 'gravity-vector']));
});
