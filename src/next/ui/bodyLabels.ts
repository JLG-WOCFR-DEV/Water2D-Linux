import type { SolidDef } from '../content/schema';
import { floatPrediction, type BodyInfo } from '../liquid/api';
import type { Locale } from '../params/types';
import { inspectorCopy } from './copy';

/** Names and one-line labels of the objects in the tank (the inspector, the workshop's object list). */
export const localeTag = (locale: Locale) => (locale === 'fr' ? 'fr-FR' : 'en-US');
export const localized = <T extends Readonly<Record<Locale, string>>>(copy: T, locale: Locale): string =>
  copy[locale];

export function selectionView(
  selectedId: string | null,
  bodies: readonly Pick<BodyInfo, 'id'>[],
  pending: boolean,
): 'body' | 'pending' | 'empty' {
  if (bodies.some((body) => body.id === selectedId)) return 'body';
  return selectedId !== null && pending ? 'pending' : 'empty';
}

/** « Canard 1 », « Cube 2 »… : the kind (or custom tray label) and the position in the tank's list. */
export function bodyName(body: Pick<BodyInfo, 'kind' | 'label'>, index: number, locale: Locale): string {
  if (body.label) return `${localized(body.label, locale)} ${index + 1}`;
  const names = {
    ball: inspectorCopy.ballNumber,
    duck: inspectorCopy.duckNumber,
    cube: inspectorCopy.cubeNumber,
    pebble: inspectorCopy.pebbleNumber,
    cylinder: inspectorCopy.cylinderNumber,
    prism: inspectorCopy.prismNumber,
    buoy: inspectorCopy.buoyNumber,
    wheel: inspectorCopy.wheelNumber,
  } as const;
  return localized(names[body.kind ?? 'ball'], locale).replace('{number}', String(index + 1));
}

export function bodyListLabel(
  body: BodyInfo,
  index: number,
  liquidDensity: number,
  locale: Locale,
  definitions: readonly SolidDef[],
): string {
  // Exact density here: a density changed by hand reads as custom (B5: aluminium stays aluminium, not granite).
  const recognized = recognizedMaterial(body, definitions, 0),
    material = definitions.find((definition) => definition.id === recognized);
  const density = new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 3 }).format(
    body.densityKgPerM3,
  );
  const name = bodyName(body, index, locale);
  const custom =
    body.kind === 'duck'
      ? localized(inspectorCopy.hollowRubber, locale)
      : body.kind === 'buoy'
        ? localized(inspectorCopy.ballastedHull, locale)
        : localized(inspectorCopy.custom, locale);
  const matter = material?.name[locale] ?? `${custom} (${density} kg/m³)`;
  if (body.kind === 'wheel') return `${name} · ${matter} · ${localized(inspectorCopy.pinnedAxle, locale)}`;
  const prediction = localized(inspectorCopy[floatPrediction(body.densityKgPerM3, liquidDensity)], locale);
  return `${name} · ${matter} · ${prediction}`;
}

// The body's own material while its density still is that material's (granite and aluminium share 2 700 kg/m³),
// else the first catalogue material of its density, within `tolerance` (relative).
export function recognizedMaterial(
  body: BodyInfo,
  definitions: readonly SolidDef[],
  tolerance = 0.005,
): string | null {
  const matches = (definition: SolidDef) => {
    const reference = definition.densityKgPerM3.value;
    return Math.abs(body.densityKgPerM3 - reference) / reference <= tolerance;
  };
  const own = definitions.find((definition) => definition.id === body.materialId);
  if (own && matches(own)) return own.id;
  return definitions.find(matches)?.id ?? null;
}
