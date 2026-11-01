import { h, type VNode } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { Result } from '../contracts/common';
import type { SolidDef } from '../content/schema';
import solidsDocument from '../content/solids.json';
import {
  LIQUID_LIMITS,
  checkDensity,
  floatPrediction,
  type BodyInfo,
  type LiquidRuntimeHandle,
  type LiquidStatus,
} from '../liquid/api';
import type { Locale } from '../params/types';
import { inspectorCopy } from './copy';
import { parseNumberDraft } from './navigation';
import { Button, Select } from './primitives';
import { notify, ui } from './state';
import './bodyInspector.css';

export interface BodyInspectorProps {
  readonly runtime: Pick<LiquidRuntimeHandle, 'status' | 'subscribe' | 'setBody' | 'removeBody' | 'liftBody'>;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly pending?: boolean;
  /** Close button in the header (the bubble); the phone sheet has its own. */
  readonly onClose?: () => void;
  readonly headingId?: string;
  /** The container already names the object (the phone sheet's title). */
  readonly untitled?: boolean;
  /** « Remonter » puts the object back on a horizontal surface: offered only when gravity pulls straight down (S6). */
  readonly canLift?: boolean;
}

export interface BodyInspectorView {
  readonly body: BodyInfo | null;
  readonly materialId: string | null;
  readonly prediction: 'floats' | 'neutral' | 'sinks' | null;
  readonly canAdd: boolean;
  readonly densityText: string;
  readonly massText: string;
  readonly sizeText: string;
}

const solids = solidsDocument.solids as readonly SolidDef[];
const extraCopy = { ...inspectorCopy, refused: inspectorCopy.refusedHint } as const;

const localeTag = (locale: Locale) => locale === 'fr' ? 'fr-FR' : 'en-US';
const localized = <T extends Readonly<Record<Locale, string>>>(copy: T, locale: Locale): string => copy[locale];

export function selectionView(selectedId: string | null, bodies: readonly Pick<BodyInfo, 'id'>[], pending: boolean): 'body' | 'pending' | 'empty' {
  if (bodies.some(body => body.id === selectedId)) return 'body';
  return selectedId !== null && pending ? 'pending' : 'empty';
}

/** « Canard 1 », « Cube 2 »… : the kind and the position in the tank's list. */
export function bodyName(body: Pick<BodyInfo, 'kind'>, index: number, locale: Locale): string {
  const names = { ball: inspectorCopy.ballNumber, duck: inspectorCopy.duckNumber, cube: inspectorCopy.cubeNumber, pebble: inspectorCopy.pebbleNumber,
    cylinder: inspectorCopy.cylinderNumber } as const;
  return localized(names[body.kind ?? 'ball'], locale).replace('{number}', String(index + 1));
}

export function bodyListLabel(body: BodyInfo, index: number, liquidDensity: number, locale: Locale, definitions: readonly SolidDef[]): string {
  // Exact density here: a density changed by hand reads as custom (B5: aluminium stays aluminium, not granite).
  const recognized = recognizedMaterial(body, definitions, 0), material = definitions.find(definition => definition.id === recognized);
  const density = new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 3 }).format(body.densityKgPerM3);
  const name = bodyName(body, index, locale);
  const custom = body.kind === 'duck' ? localized(inspectorCopy.hollowRubber, locale) : localized(inspectorCopy.custom, locale);
  const matter = material?.name[locale] ?? `${custom} (${density} kg/m³)`;
  const prediction = localized(inspectorCopy[floatPrediction(body.densityKgPerM3, liquidDensity)], locale);
  return `${name} · ${matter} · ${prediction}`;
}

// The body's own material while its density still is that material's (granite and aluminium share 2 700 kg/m³),
// else the first catalogue material of its density, within `tolerance` (relative).
function recognizedMaterial(body: BodyInfo, definitions: readonly SolidDef[], tolerance = 0.005): string | null {
  const matches = (definition: SolidDef) => {
    const reference = definition.densityKgPerM3.value;
    return Math.abs(body.densityKgPerM3 - reference) / reference <= tolerance;
  };
  const own = definitions.find(definition => definition.id === body.materialId);
  if (own && matches(own)) return own.id;
  return definitions.find(matches)?.id ?? null;
}

/** M1: glass and ice (transmissive looks) are drawn on balls only, so other shapes are not offered them; a body that
 * already wears one keeps it in the list. */
export function materialChoices(body: Pick<BodyInfo, 'kind'> | null, materialId: string | null, definitions: readonly SolidDef[]): readonly SolidDef[] {
  return definitions.filter(definition => (body?.kind ?? 'ball') === 'ball' || definition.appearance.transmission === 0 || definition.id === materialId);
}

export function bodyInspectorView(
  status: LiquidStatus,
  selectedId: string | null,
  locale: Locale,
  definitions: readonly SolidDef[],
): BodyInspectorView {
  const body = status.bodies.find(candidate => candidate.id === selectedId) ?? null;
  const numberLocale = localeTag(locale);
  return {
    body,
    materialId: body ? recognizedMaterial(body, definitions) : null,
    prediction: body ? floatPrediction(body.densityKgPerM3, status.liquidDensityKgPerM3) : null,
    canAdd: status.phase === 'ready' && status.bodies.length < LIQUID_LIMITS.maxBodies,
    densityText: body ? new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 3, useGrouping: false }).format(body.densityKgPerM3) : '',
    massText: body ? new Intl.NumberFormat(numberLocale, { maximumSignificantDigits: 3 }).format(body.massKg) : '',
    sizeText: body ? new Intl.NumberFormat(numberLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(body.sizeMetres * 200) : '',
  };
}

export function densityRequest(draft: string, locale: Locale): Result<number> {
  return checkDensity(parseNumberDraft(draft, locale) ?? Number.NaN);
}

export function attachBodyInspectorSource(
  runtime: Pick<LiquidRuntimeHandle, 'status' | 'subscribe'>,
  onChange: (status: LiquidStatus) => void,
): () => void {
  onChange(runtime.status());
  return runtime.subscribe(onChange);
}

/**
 * U5: the compact settings of the selected object — name, floats or sinks against the liquid, material, lift and
 * remove; exact density, mass and size folded below. Placed next to the object by the workshop (a sheet on phones).
 */
export function BodyInspector(props: BodyInspectorProps): VNode {
  const locale = ui.params.locale.value;
  const [status, setStatus] = useState(() => props.runtime.status());
  const view = bodyInspectorView(status, props.selectedId, locale, solids);
  const selection = selectionView(props.selectedId, status.bodies, props.pending ?? false);
  const [densityDraft, setDensityDraft] = useState(view.densityText);
  const [refusal, setRefusal] = useState<{ readonly text: string; readonly density: boolean } | null>(null);

  useEffect(() => attachBodyInspectorSource(props.runtime, setStatus), [props.runtime]);
  // Commit a new selection before input can arrive; a passive reset can overwrite its first edit.
  useLayoutEffect(() => {
    setDensityDraft(view.densityText);
    setRefusal(null);
  }, [view.body?.id, view.body?.densityKgPerM3, locale]);

  const showRefusal = (result: Extract<Result<unknown>, { ok: false }>, density = false) => {
    setRefusal({ text: `${localized(extraCopy.refused, locale)} (${result.code})`, density });
  };
  const setDensity = (densityKgPerM3: number) => {
    if (!view.body) return;
    const result = props.runtime.setBody(view.body.id, { densityKgPerM3 });
    if (!result.ok) showRefusal(result, true);
    else setRefusal(null);
  };
  // M1: a catalogue material changes the object's density and its look together.
  const setMaterial = (materialId: string) => {
    if (!view.body) return;
    const result = props.runtime.setBody(view.body.id, { materialId });
    if (!result.ok) showRefusal(result);
    else setRefusal(null);
  };
  const submitDensity = (event: Event) => {
    event.preventDefault();
    const request = densityRequest(densityDraft, locale);
    if (!request.ok) showRefusal(request, true);
    else setDensity(request.value);
  };
  const remove = () => {
    if (!view.body) return;
    const result = props.runtime.removeBody(view.body.id);
    if (!result.ok) showRefusal(result);
    else {
      setRefusal(null);
      props.onSelect(null);
      notify(localized(inspectorCopy.removed, locale));
    }
  };
  const lift = () => {
    if (!view.body) return;
    const result = props.runtime.liftBody(view.body.id);
    if (!result.ok) showRefusal(result);
    else setRefusal(null);
  };

  const index = status.bodies.findIndex(body => body.id === props.selectedId);
  const number = new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 0 });
  const predictionCopy = view.prediction ? inspectorCopy[view.prediction] : null;
  const predictionIcon = view.prediction === 'floats' ? '↑' : view.prediction === 'sinks' ? '↓' : '↔';
  const customLabel = view.body?.kind === 'duck' ? localized(inspectorCopy.hollowRubber, locale) : localized(extraCopy.custom, locale);
  const materialOptions = materialChoices(view.body, view.materialId, solids).map(material => ({
    value: material.id,
    label: `${material.name[locale]} · ${number.format(material.densityKgPerM3.value)} kg/m³`,
  }));
  if (!view.materialId) materialOptions.push({ value: 'custom', label: `${customLabel} · ${view.densityText} kg/m³` });
  const ready = status.phase === 'ready';
  const headingId = props.headingId ?? 'body-inspector-title';

  return h('div', { class: 'body-inspector' },
    !props.untitled && h('header', { class: 'body-inspector-header' },
      h('h2', { id: headingId }, view.body ? bodyName(view.body, index, locale) : localized(inspectorCopy.title, locale)),
      props.onClose && h(Button, { icon: 'close', variant: 'quiet', label: localized(inspectorCopy.close, locale), onClick: props.onClose })),
    selection !== 'body' && h('p', { class: 'ui-help', role: selection === 'pending' ? 'status' : undefined },
      localized(selection === 'pending' ? inspectorCopy.adding : extraCopy.empty, locale)),
    view.body && predictionCopy && h('p', { class: `body-prediction body-prediction-${view.prediction}`, 'aria-live': 'polite', 'aria-atomic': true,
      title: localized(inspectorCopy.predictionHint, locale) },
      h('span', { class: 'body-prediction-icon', 'aria-hidden': true }, predictionIcon),
      h('strong', null, localized(predictionCopy, locale)),
      h('span', { class: 'body-prediction-detail' },
        `${number.format(view.body.densityKgPerM3)} kg/m³ · ${localized(inspectorCopy.water, locale)} ${number.format(status.liquidDensityKgPerM3)} kg/m³`)),
    view.body && h(Select, {
      label: localized(inspectorCopy.material, locale),
      value: view.materialId ?? 'custom',
      options: materialOptions,
      disabled: !ready,
      onChange: materialId => { if (solids.some(candidate => candidate.id === materialId)) setMaterial(materialId); },
    }),
    view.body && h('div', { class: `body-inspector-actions${props.canLift === false ? ' body-inspector-actions-single' : ''}` },
      props.canLift !== false && h(Button, { onClick: lift, disabled: !ready }, localized(inspectorCopy.liftShort, locale)),
      h(Button, { onClick: remove, disabled: !ready }, localized(inspectorCopy.remove, locale))),
    view.body && h('details', { class: 'body-inspector-more', open: refusal?.density ?? undefined },
      h('summary', null, localized(inspectorCopy.more, locale)),
      h('form', { class: 'body-density', noValidate: true, onSubmit: submitDensity },
        h('label', { for: `${headingId}-density` }, localized(inspectorCopy.density, locale)),
        h('div', { class: 'body-density-input' },
          h('input', {
            id: `${headingId}-density`,
            type: 'text',
            inputMode: 'decimal',
            value: densityDraft,
            disabled: !ready,
            'aria-label': localized(extraCopy.exactDensity, locale),
            'aria-invalid': refusal?.density ?? false,
            'aria-describedby': refusal?.density ? `${headingId}-unit ${headingId}-refusal` : `${headingId}-unit`,
            onInput: (event: Event) => {
              setDensityDraft((event.currentTarget as HTMLInputElement).value);
              setRefusal(null);
            },
          }),
          h('span', { id: `${headingId}-unit` }, 'kg/m³'),
          h(Button, { type: 'submit', disabled: !ready }, localized(extraCopy.apply, locale)))),
      h('dl', { class: 'ui-properties body-properties' },
        h('dt', null, localized(inspectorCopy.mass, locale)), h('dd', null, `${view.massText} kg`),
        h('dt', null, localized(inspectorCopy.size, locale)), h('dd', null, `${view.sizeText} cm`))),
    refusal && h('p', { id: `${headingId}-refusal`, class: 'ui-error', role: 'alert' }, refusal.text)) as VNode;
}
