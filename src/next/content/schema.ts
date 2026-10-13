import { refusal, success, type Result } from '../contracts/common';
import type { I18n } from '../params/types';
import { LIQUID_CAPABILITIES, isLiquidCapability, type LiquidCapability } from '../liquid/api';

/**
 * Content schemas (plan V2, V2-01). Grok writes JSON under `src/next/content/**`; these validators
 * are the acceptance gate. Unknown keys are refused so that invented fields never pass silently.
 */
export const CONTENT_SCHEMA_VERSION = 1 as const;

export interface SourceRef {
  readonly title: string;
  readonly publisher: string;
  readonly year: number;
  readonly url: string;
}
export interface Sourced<T> { readonly value: T; readonly source: SourceRef }

export const EXPERIENCE_TOOLS = ['stir', 'grab', 'orbit', 'ball', 'waves', 'gravity', 'light', 'time', 'shake', 'pour', 'matter'] as const;
export type ExperienceTool = typeof EXPERIENCE_TOOLS[number];
export const TRANCHES = ['T1', 'T2', 'T3', 'T4'] as const;
export type Tranche = typeof TRANCHES[number];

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

export interface SolidDef {
  readonly id: string;
  readonly name: I18n;
  readonly densityKgPerM3: Sourced<number>;
  readonly colorSrgb: string;
}

/** Provisional until V2-41 freezes measurable objectives; a version bump will follow. */
export const OBJECTIVE_KINDS = ['volume-in-region', 'body-in-region', 'max-spill', 'max-height'] as const;
export interface ChallengeDef {
  readonly id: string;
  readonly title: I18n;
  readonly brief: I18n;
  readonly scene: string;
  readonly objective: { readonly kind: typeof OBJECTIVE_KINDS[number]; readonly parameters: Readonly<Record<string, number>> };
  /** Ascending thresholds for one, two and three stars, in the objective's unit. */
  readonly stars: readonly [number, number, number];
}

export const TEXT_LIMITS = { title: 60, summary: 90, scienceWords: 120 } as const;

type Obj = Readonly<Record<string, unknown>>;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COLOR = /^#[0-9a-f]{6}$/;

class Invalid extends Error {}
const fail = (path: string, message: string): never => { throw new Invalid(`${path}: ${message}`); };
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
function words(value: string): number { return value.split(/\s+/).filter(Boolean).length; }
function id(value: unknown, path: string): string {
  const string = text(value, path, 64);
  if (!ID.test(string)) fail(path, 'expected a kebab-case identifier');
  return string;
}
function finite(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(path, `expected a number within ${min}–${max}`);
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
  try { parsed = new URL(url); } catch { /* reported below */ }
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
  return { value: finite(record.value, `${path}.value`, min, max), source: parseSource(record.source, `${path}.source`) };
}
function member<T extends string>(allowed: readonly T[], value: unknown, path: string): T {
  if (!(allowed as readonly unknown[]).includes(value)) fail(path, `expected one of ${allowed.join(', ')}`);
  return value as T;
}

function parseExperience(value: unknown, path: string): ExperienceDef {
  const record = object(value, path, ['id', 'tranche', 'title', 'summary', 'scene', 'tools', 'requires', 'science']);
  const tools = list(record.tools, `${path}.tools`, (item, itemPath) => member(EXPERIENCE_TOOLS, item, itemPath), 1);
  unique(tools, `${path}.tools`);
  const requires = list(record.requires, `${path}.requires`, (item, itemPath) => {
    if (!isLiquidCapability(item)) fail(itemPath, `unknown capability; allowed: ${LIQUID_CAPABILITIES.join(', ')}`);
    return item as LiquidCapability;
  });
  unique(requires, `${path}.requires`);
  let science: ExperienceDef['science'] = null;
  if (record.science !== null) {
    const scienceRecord = object(record.science, `${path}.science`, ['text', 'sources']);
    const scienceText = i18n(scienceRecord.text, `${path}.science.text`, 2000);
    for (const locale of ['fr', 'en'] as const) if (words(scienceText[locale]) > TEXT_LIMITS.scienceWords) fail(`${path}.science.text.${locale}`, `more than ${TEXT_LIMITS.scienceWords} words`);
    science = { text: scienceText, sources: list(scienceRecord.sources, `${path}.science.sources`, parseSource, 1) };
  }
  return {
    id: id(record.id, `${path}.id`),
    tranche: member(TRANCHES, record.tranche, `${path}.tranche`),
    title: i18n(record.title, `${path}.title`, TEXT_LIMITS.title),
    summary: i18n(record.summary, `${path}.summary`, TEXT_LIMITS.summary),
    scene: record.scene === null ? null : id(record.scene, `${path}.scene`),
    tools, requires, science,
  };
}

function parseLiquid(value: unknown, path: string): LiquidDef {
  const record = object(value, path, ['id', 'name', 'referenceTemperatureCelsius', 'densityKgPerM3', 'viscosityPaSeconds',
    'surfaceTensionNewtonsPerMetre', 'refractiveIndex', 'miscibleWithWater', 'colorSrgb']);
  if (typeof record.miscibleWithWater !== 'boolean') fail(`${path}.miscibleWithWater`, 'expected a boolean');
  return {
    id: id(record.id, `${path}.id`),
    name: i18n(record.name, `${path}.name`, TEXT_LIMITS.title),
    referenceTemperatureCelsius: finite(record.referenceTemperatureCelsius, `${path}.referenceTemperatureCelsius`, -50, 150),
    densityKgPerM3: sourced(record.densityKgPerM3, `${path}.densityKgPerM3`, 500, 3000),
    viscosityPaSeconds: sourced(record.viscosityPaSeconds, `${path}.viscosityPaSeconds`, 1e-5, 1e4),
    surfaceTensionNewtonsPerMetre: sourced(record.surfaceTensionNewtonsPerMetre, `${path}.surfaceTensionNewtonsPerMetre`, 0.001, 0.5),
    refractiveIndex: sourced(record.refractiveIndex, `${path}.refractiveIndex`, 1, 2),
    miscibleWithWater: record.miscibleWithWater as boolean,
    colorSrgb: color(record.colorSrgb, `${path}.colorSrgb`),
  };
}

function parseSolid(value: unknown, path: string): SolidDef {
  const record = object(value, path, ['id', 'name', 'densityKgPerM3', 'colorSrgb']);
  return {
    id: id(record.id, `${path}.id`),
    name: i18n(record.name, `${path}.name`, TEXT_LIMITS.title),
    densityKgPerM3: sourced(record.densityKgPerM3, `${path}.densityKgPerM3`, 50, 20000),
    colorSrgb: color(record.colorSrgb, `${path}.colorSrgb`),
  };
}

function parseChallenge(value: unknown, path: string): ChallengeDef {
  const record = object(value, path, ['id', 'title', 'brief', 'scene', 'objective', 'stars']);
  const objective = object(record.objective, `${path}.objective`, ['kind', 'parameters']);
  const parameters = objective.parameters;
  if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) fail(`${path}.objective.parameters`, 'expected an object');
  const checkedParameters: Record<string, number> = {};
  for (const [key, number] of Object.entries(parameters as Obj)) checkedParameters[key] = finite(number, `${path}.objective.parameters.${key}`, -1e6, 1e6);
  const stars = list(record.stars, `${path}.stars`, (item, itemPath) => finite(item, itemPath, -1e6, 1e6));
  if (stars.length !== 3 || !(stars[0] < stars[1] && stars[1] < stars[2])) fail(`${path}.stars`, 'expected three strictly ascending thresholds');
  return {
    id: id(record.id, `${path}.id`),
    title: i18n(record.title, `${path}.title`, TEXT_LIMITS.title),
    brief: i18n(record.brief, `${path}.brief`, TEXT_LIMITS.summary),
    scene: id(record.scene, `${path}.scene`),
    objective: { kind: member(OBJECTIVE_KINDS, objective.kind, `${path}.objective.kind`), parameters: checkedParameters },
    stars: [stars[0], stars[1], stars[2]],
  };
}

function collection<T extends { readonly id: string }>(value: unknown, schema: string, key: string, each: (item: unknown, path: string) => T): Result<readonly T[]> {
  try {
    const record = object(value, '$', ['schema', 'version', key]);
    if (record.schema !== schema) fail('$.schema', `expected "${schema}"`);
    if (record.version !== CONTENT_SCHEMA_VERSION) fail('$.version', `expected ${CONTENT_SCHEMA_VERSION}`);
    const items = list(record[key], `$.${key}`, each, 1);
    unique(items.map(item => item.id), `$.${key}`);
    return success(items);
  } catch (error) {
    if (error instanceof Invalid) return refusal('invalid-input', error.message);
    throw error;
  }
}

/** `{ "schema": "water2d.experiences", "version": 1, "experiences": [...] }` */
export const validateExperiences = (value: unknown) => collection(value, 'water2d.experiences', 'experiences', parseExperience);
/** `{ "schema": "water2d.liquids", "version": 1, "liquids": [...] }` */
export const validateLiquids = (value: unknown) => collection(value, 'water2d.liquids', 'liquids', parseLiquid);
/** `{ "schema": "water2d.solids", "version": 1, "solids": [...] }` */
export const validateSolids = (value: unknown) => collection(value, 'water2d.solids', 'solids', parseSolid);
/** `{ "schema": "water2d.challenges", "version": 1, "challenges": [...] }` */
export const validateChallenges = (value: unknown) => collection(value, 'water2d.challenges', 'challenges', parseChallenge);
