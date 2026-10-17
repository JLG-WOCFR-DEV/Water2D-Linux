import { h, type VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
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
  readonly runtime: Pick<LiquidRuntimeHandle, 'status' | 'subscribe' | 'setBody' | 'removeBody' | 'addBody' | 'liftBody'>;
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
  readonly pending?: boolean;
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

export function bodyListLabel(body: BodyInfo, index: number, liquidDensity: number, locale: Locale, definitions: readonly SolidDef[]): string {
  const material = definitions.find(definition => definition.densityKgPerM3.value === body.densityKgPerM3);
  const density = new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 3 }).format(body.densityKgPerM3);
  const names = { ball: inspectorCopy.ballNumber, duck: inspectorCopy.duckNumber, cube: inspectorCopy.cubeNumber, pebble: inspectorCopy.pebbleNumber } as const;
  const name = localized(names[body.kind ?? 'ball'], locale).replace('{number}', String(index + 1));
  const custom = body.kind === 'duck' ? localized(inspectorCopy.hollowRubber, locale) : localized(inspectorCopy.custom, locale);
  const matter = material?.name[locale] ?? `${custom} (${density} kg/m³)`;
  const prediction = localized(inspectorCopy[floatPrediction(body.densityKgPerM3, liquidDensity)], locale);
  return `${name} · ${matter} · ${prediction}`;
}

function recognizedMaterial(body: BodyInfo, definitions: readonly SolidDef[]): string | null {
  const match = definitions.find(definition => {
    const reference = definition.densityKgPerM3.value;
    return Math.abs(body.densityKgPerM3 - reference) / reference <= 0.005;
  });
  return match?.id ?? null;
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

export function BodyInspector(props: BodyInspectorProps): VNode {
  const locale = ui.params.locale.value;
  const [status, setStatus] = useState(() => props.runtime.status());
  const view = bodyInspectorView(status, props.selectedId, locale, solids);
  const selection = selectionView(props.selectedId, status.bodies, props.pending ?? false);
  const [densityDraft, setDensityDraft] = useState(view.densityText);
  const [refusal, setRefusal] = useState<{ readonly text: string; readonly density: boolean } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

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
  const submitDensity = (event: Event) => {
    event.preventDefault();
    const request = densityRequest(densityDraft, locale);
    if (!request.ok) showRefusal(request, true);
    else setDensity(request.value);
  };
  const add = () => {
    const pin = solids.find(material => material.id === 'pin');
    if (!pin) return;
    const result = props.runtime.addBody({ shape: 'sphere', sizeMetres: 0.02, densityKgPerM3: pin.densityKgPerM3.value });
    if (!result.ok) showRefusal(result);
    else {
      setRefusal(null);
      props.onSelect(result.value);
    }
  };
  const remove = () => {
    if (!view.body) return;
    const result = props.runtime.removeBody(view.body.id);
    if (!result.ok) showRefusal(result);
    else {
      setRefusal(null);
      props.onSelect(null);
      notify(localized(inspectorCopy.removed, locale));
      queueMicrotask(() => addButton.current?.focus());
    }
  };
  const lift = () => {
    if (!view.body) return;
    const result = props.runtime.liftBody(view.body.id);
    if (!result.ok) showRefusal(result);
    else setRefusal(null);
  };

  const predictionCopy = view.prediction ? inspectorCopy[view.prediction] : null;
  const predictionIcon = view.prediction === 'floats' ? '↑' : view.prediction === 'sinks' ? '↓' : '↔';
  const materialOptions = solids.map(material => ({
    value: material.id,
    label: `${material.name[locale]} · ${new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 1 }).format(material.densityKgPerM3.value)} kg/m³`,
  }));
  if (!view.materialId) materialOptions.push({ value: 'custom', label: localized(extraCopy.custom, locale) });

  return h('aside', { class: 'ui-inspector body-inspector', 'aria-labelledby': 'body-inspector-title' },
    h('div', { class: 'ui-panel-heading' },
      h('h2', { id: 'body-inspector-title' }, localized(inspectorCopy.title, locale))),
    h('div', { class: 'ui-panel-content body-inspector-content' },
      status.bodies.length > 0 && h('section', { class: 'body-list', 'aria-labelledby': 'body-list-title' },
        h('h3', { id: 'body-list-title' }, localized(inspectorCopy.objectsTitle, locale)),
        h('ul', null, status.bodies.map((body, index) => h('li', { key: body.id },
          h('button', { type: 'button', 'aria-pressed': props.selectedId === body.id,
            onClick: () => props.onSelect(body.id) }, bodyListLabel(body, index, status.liquidDensityKgPerM3, locale, solids)))))),
      selection !== 'body' && h('p', { class: 'ui-help', role: selection === 'pending' ? 'status' : undefined },
        localized(selection === 'pending' ? inspectorCopy.adding : extraCopy.empty, locale)),
      view.body && h('div', { class: 'body-inspector-fields' },
        h(Select, {
          label: localized(inspectorCopy.material, locale),
          value: view.materialId ?? 'custom',
          options: materialOptions,
          disabled: status.phase !== 'ready',
          onChange: materialId => {
            const material = solids.find(candidate => candidate.id === materialId);
            if (material) setDensity(material.densityKgPerM3.value);
          },
        }),
        h('form', { class: 'body-density', noValidate: true, onSubmit: submitDensity },
          h('label', { for: 'body-density-input' }, localized(inspectorCopy.density, locale)),
          h('div', { class: 'body-density-input' },
            h('input', {
              id: 'body-density-input',
              type: 'text',
              inputMode: 'decimal',
              value: densityDraft,
              disabled: status.phase !== 'ready',
              'aria-label': localized(extraCopy.exactDensity, locale),
              'aria-invalid': refusal?.density ?? false,
              'aria-describedby': refusal?.density ? 'body-density-unit body-inspector-refusal' : 'body-density-unit',
              onInput: (event: Event) => {
                setDensityDraft((event.currentTarget as HTMLInputElement).value);
                setRefusal(null);
              },
            }),
            h('span', { id: 'body-density-unit' }, 'kg/m³')),
          h(Button, { type: 'submit', disabled: status.phase !== 'ready' }, localized(extraCopy.apply, locale)),
          h('p', { class: 'ui-applied' }, `${localized(extraCopy.applied, locale)} : ${view.densityText} kg/m³`)),
        h('dl', { class: 'ui-properties body-properties' },
          h('dt', null, localized(inspectorCopy.mass, locale)), h('dd', null, `${view.massText} kg`),
          h('dt', null, localized(inspectorCopy.size, locale)), h('dd', null, `${view.sizeText} cm`)),
        predictionCopy && h('div', { class: `body-prediction body-prediction-${view.prediction}`, 'aria-live': 'polite', 'aria-atomic': true },
          h('p', { class: 'body-prediction-result' }, h('span', { 'aria-hidden': true }, predictionIcon), localized(predictionCopy, locale)),
          h('p', { class: 'ui-help' }, localized(inspectorCopy.predictionHint, locale))),
        h('div', { class: 'body-inspector-actions' },
          h(Button, { onClick: lift, disabled: status.phase !== 'ready' }, localized(inspectorCopy.lift, locale)),
          h(Button, { onClick: remove, disabled: status.phase !== 'ready' }, localized(inspectorCopy.remove, locale)))),
      h('button', { ref: addButton, type: 'button', class: 'ui-button ui-primary', disabled: !view.canAdd, onClick: add },
        localized(inspectorCopy.add, locale)),
      status.bodies.length >= LIQUID_LIMITS.maxBodies && h('p', { class: 'ui-help body-limit' }, localized(inspectorCopy.limitReached, locale)),
      refusal && h('p', { id: 'body-inspector-refusal', class: 'ui-error', role: 'alert' }, refusal.text))) as VNode;
}
