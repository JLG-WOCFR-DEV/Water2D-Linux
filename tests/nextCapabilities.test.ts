import { expect, it } from 'vitest';
import { PREVIEW_CAPABILITIES, runtimeFor } from '../src/next/liquid/capabilities';

it('routes experiences to the APIC runtime when it can play them, else marks them upcoming', () => {
  expect(runtimeFor([])).toBe('apic');
  expect(runtimeFor(['waves'])).toBe('apic');
  expect(runtimeFor(['gravity-vector'])).toBe('apic');
  expect(runtimeFor(['bodies'])).toBe('apic');
  expect(runtimeFor(['bodies', 'gravity-vector'])).toBe('apic');
  expect(runtimeFor(['gravity-fields', 'bodies'])).toBe('apic');
  expect(runtimeFor(['dye'])).toBe('apic');
  expect(runtimeFor(['salinity'])).toBe('apic');
  expect(runtimeFor(['viscosity', 'oil', 'overflow'])).toBe('apic');
  expect(PREVIEW_CAPABILITIES).toEqual(expect.arrayContaining(['bodies', 'waves', 'gravity-vector']));
  expect(PREVIEW_CAPABILITIES).toContain('gravity-fields');
});
