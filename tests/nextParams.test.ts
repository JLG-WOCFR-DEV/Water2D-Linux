import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { params, uniformParams } from '../src/next/params';
import type { ParamDef } from '../src/next/params/types';
import { createParamRegistry } from '../src/next/params/registry';
import { normalizeValue } from '../src/next/params/validation';
import { createParamStore } from '../src/next/params/store';
import { createParamSearch } from '../src/next/params/search';
import { deserializeParams, serializeParams, readParamUrl, writeParamUrl, loadParams, saveParams, PARAM_STORAGE_KEY } from '../src/next/params/codec';
import { extractLegacyControls } from '../src/next/params/migrations/extractLegacy';
import { legacyControls, legacyMigration } from '../src/next/params/migrations/legacy-controls';
import { legacyFlagDecisions } from '../src/next/params/migrations/legacy-flags';
import { uniformLayout } from '../src/next/params/uniformLayout';

const number: ParamDef = { id: 'test.amount', label: { fr: 'Quantité', en: 'Amount' }, help: { fr: 'Aide', en: 'Help' },
  group: 'test', owner: 'test', tier: 'lab', unit: '', kind: 'number', min: 0, max: 1, step: 0.1, default: 0.3, urlFlag: 'p.test.amount' };
const fixtures: ParamDef[] = [number,
  { ...number, id: 'test.vector', urlFlag: 'p.test.vector', kind: 'vec', components: 3, default: [0, 0.1, 0.2] },
  { ...number, id: 'test.color', urlFlag: 'p.test.color', kind: 'color', default: '#aabbcc' },
  { ...number, id: 'test.bool', urlFlag: 'p.test.bool', kind: 'bool', default: false },
  { ...number, id: 'test.enum', urlFlag: 'p.test.enum', kind: 'enum', default: 'a', options: [{ value: 'a', label: { fr: 'A', en: 'A' } }] },
];
const testRegistry = () => createParamRegistry(fixtures);

it('covers all 96 actual controls without modifying legacy HTML, including hidden controls and command decisions', () => {
  const html = readFileSync('index.html', 'utf8');
  const actualIds = [...html.matchAll(/id="(o_[^"]+)"/g)].map(match => match[1]);
  expect(legacyControls).toEqual(extractLegacyControls(html));
  expect(legacyMigration.map(entry => entry.legacyId)).toEqual(actualIds);
  expect(actualIds).toHaveLength(96);
  expect(legacyMigration.filter(entry => entry.decision === 'parameter')).toHaveLength(80);
  expect(legacyMigration.filter(entry => entry.decision === 'command')).toHaveLength(16);
  for (const entry of legacyMigration) {
    if (entry.decision === 'parameter') expect(params.get(entry.paramId).label.en).toBeTruthy();
    else expect(entry.reason).toContain('RF-');
  }
});
it('refuses unsupported markup, missing range metadata, duplicated IDs and missing labels', () => {
  for (const html of ['<input id="o_x" type="text" aria-label="X">', '<input id="o_x" type="range" aria-label="X">',
    '<button id="o_x">A</button><button id="o_x">B</button>', '<input id="o_x" type="checkbox">']) expect(() => extractLegacyControls(html)).toThrow();
});
it('lists every literal flag parsed by the audited legacy entry points with an explicit disposition', () => {
  const files = ['src/boot.ts', 'src/main.ts', 'src/main3d.ts', 'src/flags3d.ts', 'src/lightingAmbiance3d.ts'];
  const declared = new Set(legacyFlagDecisions.map(entry => entry.flag));
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    const flags = [...text.matchAll(/qs\.(?:get|has)\('([^']+)'\)|(?:intParam|floatParam)\(qs, '([^']+)'/g)].map(match => match[1] ?? match[2]);
    for (const flag of flags) expect(declared.has(flag), `${file}: ${flag}`).toBe(true);
  }
  expect(declared.size).toBe(legacyFlagDecisions.length);
});
it('clamps then snaps from min with decimal stability and a last admissible step below an off-step maximum', () => {
  expect(normalizeValue(number, -100)).toBe(0);
  expect(normalizeValue(number, 100)).toBe(1);
  expect(normalizeValue(number, 0.30000000000000004)).toBe(0.3);
  expect(normalizeValue(number, 0.349)).toBe(0.3);
  expect(normalizeValue(number, 0.351)).toBe(0.4);
  expect(normalizeValue({ ...number, min: 0.05, max: 0.38, step: 0.1 }, 1)).toBe(0.35);
});
it('reports the three inherited off-step defaults rather than silently treating them as valid', () => {
  expect(params.adjustedDefaults).toEqual([
    { id: 'lighting.sunAz3', requested: 129, applied: 130 },
    { id: 'lighting.fillI3', requested: 0.42, applied: 0.4 },
    { id: 'tools.mR', requested: 62, applied: 60 },
  ]);
});
it('refuses nonfinite/string numbers, invalid bools/enums/colors/vector dimensions', () => {
  const registry = testRegistry();
  for (const value of [NaN, Infinity, -Infinity, '0.5', null, undefined]) expect(() => normalizeValue(number, value)).toThrow();
  expect(() => normalizeValue(registry.get('test.bool'), 'false')).toThrow();
  expect(() => normalizeValue(registry.get('test.enum'), 'unknown')).toThrow();
  expect(() => normalizeValue(registry.get('test.color'), '#abc')).toThrow();
  expect(() => normalizeValue(registry.get('test.vector'), [0, 1])).toThrow();
  expect(() => normalizeValue(registry.get('test.vector'), [0, 1, NaN])).toThrow();
  expect(() => normalizeValue(registry.get('test.vector'), Array<number>(3))).toThrow();
  expect(normalizeValue(registry.get('test.color'), '#ABCDEF')).toBe('#abcdef');
});
it('rejects collisions in IDs, URL flags and uniform fields, bad defaults, empty translations and invalid steps', () => {
  expect(() => createParamRegistry([number, number])).toThrow('duplicate');
  expect(() => createParamRegistry([number, { ...number, id: 'test.other' }])).toThrow('URL');
  const uniform = { struct: 'Params', field: 'value', type: 'f32' as const };
  expect(() => createParamRegistry([{ ...number, uniform }, { ...number, id: 'test.other', urlFlag: 'p.test.other', uniform }])).toThrow('uniform');
  for (const step of [0, -1, NaN]) expect(() => createParamRegistry([{ ...number, step }])).toThrow();
  expect(() => createParamRegistry([{ ...number, default: NaN }])).toThrow();
  expect(() => createParamRegistry([{ ...number, label: { fr: '', en: 'Test' } }])).toThrow();
  expect(() => createParamRegistry([{ ...number, id: '__proto__' }])).toThrow();
});
it('rejects incompatible uniform types/dimensions and integer bounds before pipeline construction', () => {
  expect(() => createParamRegistry([{ ...number, uniform: { struct: 'Params', field: 'x', type: 'vec4f' } }])).toThrow('uniform');
  expect(() => createParamRegistry([{ ...number, uniform: { struct: 'Params', field: 'x', type: 'u32' } }])).toThrow('integer');
});
it('keeps RF-10 GPU declarations byte-identical while deriving them from full metadata', () => {
  expect(uniformParams).toHaveLength(8);
  expect(uniformLayout('GridScanParams', uniformParams).wgsl).toBe('struct GridScanParams {\n  @align(16) count: u32,\n};');
  expect(uniformLayout('LayoutProbe', uniformParams).wgsl).toBe('struct LayoutProbe {\n  @align(16) scalar: f32,\n  pair: vec2f,\n  triple: vec3f,\n  integer: i32,\n  color: vec4f,\n  matrix: mat4x4f,\n  count: u32,\n};');
  expect(uniformLayout('LayoutProbe', uniformParams).fields.map(field => field.offset)).toEqual([0, 8, 16, 28, 32, 48, 112]);
});
it('publishes applied values reactively in FR/EN and refuses an entire invalid patch without partial changes', () => {
  const store = createParamStore(params), before = store.values.value;
  expect(() => store.apply({ 'render.ssfrIor': 1.999, bad: 1 })).toThrow();
  expect(store.values.value).toBe(before);
  const result = store.apply({ 'render.ssfrIor': 1.999 });
  expect(result[0]).toMatchObject({ requested: 1.999, applied: 1.8, adjusted: true });
  expect(store.notice.value).toContain('valeur appliquée 1,8 (ajustée)');
  store.locale.value = 'en';
  expect(store.notice.value).toContain('applied value 1.8 (adjusted)');
});
it('protects registry metadata and vectors from external mutation after publication', () => {
  const label = { fr: 'Quantité', en: 'Amount' };
  const source = [{ ...number, label }, ...fixtures.slice(1)], registry = createParamRegistry(source), store = createParamStore(registry);
  label.fr = 'Changed';
  expect(registry.get('test.amount').label.fr).toBe('Quantité');
  const vector = [0.3, 0.4, 0.5]; store.apply({ 'test.vector': vector }); vector[0] = 0.9;
  expect(store.values.value['test.vector']).toEqual([0.3, 0.4, 0.5]);
  expect(Object.isFrozen(store.values.value['test.vector'])).toBe(true);
  expect(Object.isFrozen(registry.defs[0].label)).toBe(true);
});
it('refuses missing capabilities but permits unchanged defaults to restore an ordinary saved packet', () => {
  const store = createParamStore(params);
  expect(() => store.apply({ 'quality.auto': true })).toThrow('capability');
  expect(() => store.apply(deserializeParams(params, serializeParams(params, params.defaults)))).not.toThrow();
  expect(createParamStore(params, new Set(['legacy-quality-adaptation'])).apply({ 'quality.auto': true })[0].applied).toBe(true);
});
it('migrates v0 IDs, exposes requested values for feedback and refuses future/corrupt/oversized/internal packets', () => {
  const patch = deserializeParams(params, JSON.stringify({ version: 0, values: { o_ssfrIor: 1.999, o_sunAz3: 129 } }));
  const store = createParamStore(params); store.apply(patch);
  expect(store.values.value['render.ssfrIor']).toBe(1.8);
  expect(store.values.value['lighting.sunAz3']).toBe(130);
  for (const packet of [{ version: 2, values: {} }, { version: 0, values: { o_pause: true } },
    { version: 1, values: { 'probe.scalar': 1 } }, { version: 1, values: { 'render.ssfrIor': NaN } }, { version: 1, values: [] }]) {
    expect(() => deserializeParams(params, JSON.stringify(packet))).toThrow();
  }
  expect(() => deserializeParams(params, ' '.repeat(65537))).toThrow('64 KiB');
  expect(() => deserializeParams(params, '{')).toThrow();
});
it('round-trips all persisted parameter kinds and keeps pipeline counters out of persistence', () => {
  const registry = testRegistry(), store = createParamStore(registry);
  store.apply({ 'test.vector': [-2, 0.29, 5], 'test.color': '#FFaaEE', 'test.bool': true });
  expect(deserializeParams(registry, serializeParams(registry, store.values.value))).toEqual(store.values.value);
  const text = serializeParams(params, params.defaults);
  expect(text).not.toContain('probe.'); expect(text).not.toContain('scan.');
});
it('reports unavailable storage/quota without altering state or touching legacy keys', () => {
  const store = createParamStore(params), before = store.values.value;
  expect(saveParams(params, before, { setItem() { throw new Error('QuotaExceeded'); } })).toEqual({ ok: false, error: 'QuotaExceeded' });
  expect(loadParams(params, { getItem() { throw new Error('Denied'); } })).toEqual({ ok: false, error: 'Denied' });
  const writes: string[] = [];
  expect(saveParams(params, before, { setItem(key) { writes.push(key); } })).toEqual({ ok: true });
  expect(writes).toEqual([PARAM_STORAGE_KEY]); expect(store.values.value).toBe(before);
  expect(loadParams(params, { getItem() { return null; } })).toEqual({ ok: true, patch: {} });
});
it('round-trips canonical URLs while preserving engine/mode/scene and removing migrated aliases', () => {
  const qs = writeParamUrl(params, params.defaults, '?engine=next&mode=3d&scene=abc&renderer=ssfr&debug');
  expect(qs.get('engine')).toBe('next'); expect(qs.get('mode')).toBe('3d'); expect(qs.get('scene')).toBe('abc'); expect(qs.has('debug')).toBe(true);
  expect(qs.has('renderer')).toBe(false);
  const store = createParamStore(params); store.apply(readParamUrl(params, qs));
  expect(store.values.value).toEqual(params.defaults);
  const registry = testRegistry();
  expect(readParamUrl(registry, writeParamUrl(registry, registry.defaults))).toEqual(registry.defaults);
});
it('migrates supported legacy flags and refuses malformed numbers, unknown owned flags and duplicate aliases', () => {
  expect(readParamUrl(params, '?pcount=6200&tap&renderer=compose&ambiance=night&cutaway=open')).toEqual({
    'simulation.pcount': 6200, 'emitter.tapOn': true, 'render.renderer3d': 'hybrid', 'lighting.ambiance3': 'nuit', 'tank.cutaway': false,
  });
  for (const query of ['?pcount=1junk', '?pcount=', '?p.render.ssfrIor=Infinity', '?p.emitter.tapOn=false', '?p.bad=1',
    '?pcount=6000&pcount=7000', '?pcount=6000&p.simulation.pcount=6200', '?renderer=unknown']) expect(() => readParamUrl(params, query)).toThrow();
  expect(readParamUrl(params, '?mode=3d&iterations=5&prof')).toEqual({});
});
it('derives accent-insensitive localized palette search from labels, with internal probes excluded', () => {
  expect(createParamSearch(params, 'fr')('refraction').map(def => def.id)).toContain('render.ssfrIor');
  expect(createParamSearch(params, 'en')('index refraction').map(def => def.id)).toEqual(['render.ssfrIor']);
  expect(createParamSearch(params, 'en')('probe')).toEqual([]);
});
