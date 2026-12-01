import { refusal, success, type Result } from '../contracts/common';
import type { I18n } from '../params/types';
import { LIQUID_CAPABILITIES, isLiquidCapability, type LiquidCapability } from '../liquid/api';
import { checkObjective, type ObjectiveSpec } from '../liquid/objectives/model';

/**
 * Content schemas (plan V2, V2-01). Grok writes JSON under `src/next/content/**`; these validators
 * are the acceptance gate. Unknown keys are refused so that invented fields never pass silently.
 */
export const CONTENT_SCHEMA_VERSION = 2 as const;

export interface SourceRef {
  readonly title: string;
  readonly publisher: string;
  readonly year: number;
  readonly url: string;
}
export interface Sourced<T> {
  readonly value: T;
  readonly source: SourceRef;
}

export const EXPERIENCE_TOOLS = [
  'stir',
  'grab',
  'orbit',
  'ball',
  'waves',
  'gravity',
  'light',
  'dive',
  'time',
  'shake',
  'spin',
  'pour',
  'matter',
  'layers',
  'sound',
  'forces',
] as const;
export type ExperienceTool = (typeof EXPERIENCE_TOOLS)[number];
/** T5: Forces (phase 11); T6: Flows (phase 17). */
export const TRANCHES = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'] as const;
export type Tranche = (typeof TRANCHES)[number];

export interface ExperienceDef {
  readonly id: string;
  readonly tranche: Tranche;
  readonly title: I18n;
  readonly summary: I18n;
  /** Scene id under `content/scenes/<id>.json`, or null while the scene does not exist yet. */
  readonly scene: string | null;
  readonly tools: readonly ExperienceTool[];
  readonly requires: readonly LiquidCapability[];
  readonly science: null | { readonly text: I18n; readonly sources: readonly SourceRef[] };
}

export interface LiquidDef {
  readonly id: string;
  readonly name: I18n;
  readonly referenceTemperatureCelsius: number;
  readonly densityKgPerM3: Sourced<number>;
  readonly viscosityPaSeconds: Sourced<number>;
  readonly surfaceTensionNewtonsPerMetre: Sourced<number>;
  readonly refractiveIndex: Sourced<number>;
  readonly miscibleWithWater: boolean;
  /** Indicative display colour, not an optical coefficient. */
  readonly colorSrgb: string;
}

/** Painted pattern of a solid (render/core/bodies/looks.ts). */
export const SOLID_PATTERNS = ['plain', 'pine', 'oak', 'balsa', 'cork', 'granite', 'ice'] as const;
export type SolidPattern = (typeof SOLID_PATTERNS)[number];
/**
 * How a solid looks (M1). `colorSrgb` is its albedo, or its reflectance at normal incidence (F0) for a metal, or the
 * tint of 3 cm of it for a transparent one. Roughness and porosity (how much water darkens it) are visual choices;
 * `source` covers F0 and IOR when they are measured values, null when IOR is the common dielectric 1.5.
 */
export interface SolidAppearance {
  readonly roughness: number;
  readonly metallic: number;
  readonly ior: number;
  readonly transmission: number;
  readonly pattern: SolidPattern;
  readonly porosity: number;
  readonly source: SourceRef | null;
}
export interface SolidDef {
  readonly id: string;
  readonly name: I18n;
  readonly densityKgPerM3: Sourced<number>;
  readonly colorSrgb: string;
  readonly appearance: SolidAppearance;
}

/** Frozen by the API6 publication of M23. */
export const OBJECTIVE_KINDS = ['volume-in-region', 'body-in-region', 'max-spill', 'max-height'] as const;
export interface ChallengeDef {
  readonly id: string;
  readonly title: I18n;
  readonly brief: I18n;
  readonly scene: string;
  readonly objective: ObjectiveSpec;
  readonly comparison: 'at-least' | 'at-most';
  /** One/two/three stars: strictly increasing for at-least, decreasing for at-most, in the reading's unit. */
  readonly stars: readonly [number, number, number];
}

export const TEXT_LIMITS = { title: 60, summary: 90, scienceWords: 120 } as const;

type Obj = Readonly<Record<string, unknown>>;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLOR = /^#[0-9a-f]{6}$/;

class Invalid extends Error {}
const fail = (path: string, message: string): never => {
  throw new Invalid(`${path}: ${message}`);
};
function object(value: unknown, path: string, keys: readonly string[]): Obj {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'expected an object');
  const record = value as Obj;
  for (const key of Object.keys(record)) if (!keys.includes(key)) fail(`${path}.${key}`, 'unknown key');
  for (const key of keys) if (!(key in record)) fail(`${path}.${key}`, 'missing key');
  return record;
}
function text(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string' || !value.trim()) fail(path, 'expected a non-empty string');
  const string = value as string;
  if (string !== string.trim()) fail(path, 'leading or trailing whitespace');
  if ([...string].length > max) fail(path, `longer than ${max} characters`);
  return string;
}
function i18n(value: unknown, path: string, max: number): I18n {
  const record = object(value, path, ['fr', 'en']);
  return { fr: text(record.fr, `${path}.fr`, max), en: text(record.en, `${path}.en`, max) };
}
function words(value: string): number {
  return value.split(/\s+/).filter(Boolean).length;
}
function id(value: unknown, path: string): string {
  const string = text(value, path, 64);
  if (!ID.test(string)) fail(path, 'expected a kebab-case identifier');
  return string;
}
function finite(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    fail(path, `expected a number within ${min}–${max}`);
  return value as number;
}
function list<T>(value: unknown, path: string, each: (item: unknown, path: string) => T, minLength = 0): T[] {
  if (!Array.isArray(value)) fail(path, 'expected an array');
  const items = value as unknown[];
  if (items.length < minLength) fail(path, `expected at least ${minLength} item(s)`);
  return items.map((item, index) => each(item, `${path}[${index}]`));
}
function unique(values: readonly string[], path: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) fail(path, `duplicate "${value}"`);
    seen.add(value);
  }
}
function color(value: unknown, path: string): string {
  const string = text(value, path, 7);
  if (!COLOR.test(string)) fail(path, 'expected lowercase #rrggbb');
  return string;
}

export function parseSource(value: unknown, path = 'source'): SourceRef {
  const record = object(value, path, ['title', 'publisher', 'year', 'url']);
  const url = text(record.url, `${path}.url`, 300);
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    /* reported below */
  }
  if (!parsed || parsed.protocol !== 'https:') fail(`${path}.url`, 'expected an https URL');
  return {
    title: text(record.title, `${path}.title`, 200),
    publisher: text(record.publisher, `${path}.publisher`, 120),
    year: finite(record.year, `${path}.year`, 1600, 2100),
    url,
  };
}
function sourced(value: unknown, path: string, min: number, max: number): Sourced<number> {
  const record = object(value, path, ['value', 'source']);
  return {
    value: finite(record.value, `${path}.value`, min, max),
    source: parseSource(record.source, `${path}.source`),
  };
}
function member<T extends string>(allowed: readonly T[], value: unknown, path: string): T {
  if (!(allowed as readonly unknown[]).includes(value)) fail(path, `expected one of ${allowed.join(', ')}`);
  return value as T;
}

function parseExperience(value: unknown, path: string): ExperienceDef {
  const record = object(value, path, [
    'id',
    'tranche',
    'title',
    'summary',
    'scene',
    'tools',
    'requires',
    'science',
  ]);
  const tools = list(
    record.tools,
    `${path}.tools`,
    (item, itemPath) => member(EXPERIENCE_TOOLS, item, itemPath),
    1,
  );
  unique(tools, `${path}.tools`);
  const requires = list(record.requires, `${path}.requires`, (item, itemPath) => {
    if (!isLiquidCapability(item))
      fail(itemPath, `unknown capability; allowed: ${LIQUID_CAPABILITIES.join(', ')}`);
    return item as LiquidCapability;
  });
  unique(requires, `${path}.requires`);
  let science: ExperienceDef['science'] = null;
  if (record.science !== null) {
    const scienceRecord = object(record.science, `${path}.science`, ['text', 'sources']);
    const scienceText = i18n(scienceRecord.text, `${path}.science.text`, 2000);
    for (const locale of ['fr', 'en'] as const)
      if (words(scienceText[locale]) > TEXT_LIMITS.scienceWords)
        fail(`${path}.science.text.${locale}`, `more than ${TEXT_LIMITS.scienceWords} words`);
    science = {
      text: scienceText,
      sources: list(scienceRecord.sources, `${path}.science.sources`, parseSource, 1),
    };
  }
  return {
    id: id(record.id, `${path}.id`),
    tranche: member(TRANCHES, record.tranche, `${path}.tranche`),
    title: i18n(record.title, `${path}.title`, TEXT_LIMITS.title),
    summary: i18n(record.summary, `${path}.summary`, TEXT_LIMITS.summary),
    scene: record.scene === null ? null : id(record.scene, `${path}.scene`),
    tools,
    requires,
    science,
  };
}

function parseLiquid(value: unknown, path: string): LiquidDef {
  const record = object(value, path, [
    'id',
    'name',
    'referenceTemperatureCelsius',
    'densityKgPerM3',
    'viscosityPaSeconds',
    'surfaceTensionNewtonsPerMetre',
    'refractiveIndex',
    'miscibleWithWater',
    'colorSrgb',
  ]);
  if (typeof record.miscibleWithWater !== 'boolean') fail(`${path}.miscibleWithWater`, 'expected a boolean');
  return {
    id: id(record.id, `${path}.id`),
    name: i18n(record.name, `${path}.name`, TEXT_LIMITS.title),
    referenceTemperatureCelsius: finite(
      record.referenceTemperatureCelsius,
      `${path}.referenceTemperatureCelsius`,
      -50,
      150,
    ),
    densityKgPerM3: sourced(record.densityKgPerM3, `${path}.densityKgPerM3`, 500, 3000),
    viscosityPaSeconds: sourced(record.viscosityPaSeconds, `${path}.viscosityPaSeconds`, 1e-5, 1e4),
    surfaceTensionNewtonsPerMetre: sourced(
      record.surfaceTensionNewtonsPerMetre,
      `${path}.surfaceTensionNewtonsPerMetre`,
      0.001,
      0.5,
    ),
    refractiveIndex: sourced(record.refractiveIndex, `${path}.refractiveIndex`, 1, 2),
    miscibleWithWater: record.miscibleWithWater as boolean,
    colorSrgb: color(record.colorSrgb, `${path}.colorSrgb`),
  };
}

function parseSolid(value: unknown, path: string): SolidDef {
  const record = object(value, path, ['id', 'name', 'densityKgPerM3', 'colorSrgb', 'appearance']);
  return {
    id: id(record.id, `${path}.id`),
    name: i18n(record.name, `${path}.name`, TEXT_LIMITS.title),
    densityKgPerM3: sourced(record.densityKgPerM3, `${path}.densityKgPerM3`, 50, 20000),
    colorSrgb: color(record.colorSrgb, `${path}.colorSrgb`),
    appearance: parseAppearance(record.appearance, `${path}.appearance`),
  };
}
function parseAppearance(value: unknown, path: string): SolidAppearance {
  const record = object(value, path, [
    'roughness',
    'metallic',
    'ior',
    'transmission',
    'pattern',
    'porosity',
    'source',
  ]);
  return {
    roughness: finite(record.roughness, `${path}.roughness`, 0, 1),
    metallic: finite(record.metallic, `${path}.metallic`, 0, 1),
    ior: finite(record.ior, `${path}.ior`, 1, 3),
    transmission: finite(record.transmission, `${path}.transmission`, 0, 1),
    pattern: member(SOLID_PATTERNS, record.pattern, `${path}.pattern`),
    porosity: finite(record.porosity, `${path}.porosity`, 0, 1),
    source: record.source === null ? null : parseSource(record.source, `${path}.source`),
  };
}

function parseChallenge(value: unknown, path: string): ChallengeDef {
  const record = object(value, path, ['id', 'title', 'brief', 'scene', 'objective', 'comparison', 'stars']);
  const checked = checkObjective(record.objective);
  if (!checked.ok) fail(`${path}.objective`, checked.detail);
  const comparison = member(['at-least', 'at-most'] as const, record.comparison, `${path}.comparison`);
  const stars = list(record.stars, `${path}.stars`, (item, itemPath) => finite(item, itemPath, -1e6, 1e6));
  if (
    stars.length !== 3 ||
    !(comparison === 'at-least'
      ? stars[0] < stars[1] && stars[1] < stars[2]
      : stars[0] > stars[1] && stars[1] > stars[2])
  ) {
    fail(`${path}.stars`, 'expected three strictly ordered thresholds matching comparison');
  }
  if (
    checked.ok &&
    checked.value.kind !== 'max-height' &&
    stars.some((value) => value < 0 || (checked.value.kind === 'body-in-region' && value > 1))
  ) {
    fail(`${path}.stars`, 'expected non-negative litres or binary presence thresholds in [0, 1]');
  }
  return {
    id: id(record.id, `${path}.id`),
    title: i18n(record.title, `${path}.title`, TEXT_LIMITS.title),
    brief: i18n(record.brief, `${path}.brief`, TEXT_LIMITS.summary),
    scene: id(record.scene, `${path}.scene`),
    objective: checked.ok ? structuredClone(checked.value) : fail(`${path}.objective`, 'invalid objective'),
    comparison,
    stars: [stars[0], stars[1], stars[2]],
  };
}

function collection<T extends { readonly id: string }>(
  value: unknown,
  schema: string,
  key: string,
  each: (item: unknown, path: string) => T,
): Result<readonly T[]> {
  try {
    const record = object(value, '$', ['schema', 'version', key]);
    if (record.schema !== schema) fail('$.schema', `expected "${schema}"`);
    // Existing v1 experience/liquid/solid catalogs have unchanged payloads; migration is performed on read.
    // Provisional challenges had no region or comparison: neither can be inferred safely.
    if (
      record.version !== CONTENT_SCHEMA_VERSION &&
      !(record.version === 1 && schema !== 'water2d.challenges')
    ) {
      fail(
        '$.version',
        `expected ${CONTENT_SCHEMA_VERSION}${schema === 'water2d.challenges' ? '; provisional v1 challenges need explicit regions and comparison' : ' or compatible v1 catalog'}`,
      );
    }
    const items = list(record[key], `$.${key}`, each, 1);
    unique(
      items.map((item) => item.id),
      `$.${key}`,
    );
    return success(items);
  } catch (error) {
    if (error instanceof Invalid) return refusal('invalid-input', error.message);
    throw error;
  }
}

/** v2 canonical document; existing v1 catalogs are migrated on read without mutating the input. */
export const validateExperiences = (value: unknown) =>
  collection(value, 'water2d.experiences', 'experiences', parseExperience);
/** v2, with compatible v1 catalogs. */
export const validateLiquids = (value: unknown) =>
  collection(value, 'water2d.liquids', 'liquids', parseLiquid);
/** v2, with compatible v1 catalogs. */
export const validateSolids = (value: unknown) => collection(value, 'water2d.solids', 'solids', parseSolid);
/** v2 only: typed regions, units and score direction replace provisional v1 challenges. */
export const validateChallenges = (value: unknown) =>
  collection(value, 'water2d.challenges', 'challenges', parseChallenge);

/** Validated canonical v2 copy for persistence/export; the shipped legacy JSON remains byte-identical. */
export function migrateContentDocument(value: unknown): Result<unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return refusal('invalid-input', 'Expected content document');
  const document = value as Obj;
  const parsers = {
    'water2d.experiences': ['experiences', validateExperiences],
    'water2d.liquids': ['liquids', validateLiquids],
    'water2d.solids': ['solids', validateSolids],
    'water2d.challenges': ['challenges', validateChallenges],
  } as const;
  if (typeof document.schema !== 'string' || !Object.hasOwn(parsers, document.schema))
    return refusal('invalid-input', 'Unknown content schema');
  const parser = parsers[document.schema as keyof typeof parsers];
  const parsed = parser[1](value);
  return parsed.ok
    ? success({ schema: document.schema, version: CONTENT_SCHEMA_VERSION, [parser[0]]: parsed.value })
    : parsed;
}
