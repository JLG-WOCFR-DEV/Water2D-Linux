import { DEFAULT_BALL_DISPLACEMENT_RATIO_3D } from './buoyancy';

/** Plage d’édition UI, distincte du contrat de fichier (ratio fini quelconque). */
export type RatioEditMode = '2d' | '3d';

export const RATIO_EDIT_MAX = 1.15;
export const RATIO_EDIT_STEP = 0.01;
export const RATIO_EDIT_MIN_2D = 0.35;
export const RATIO_EDIT_MIN_3D = DEFAULT_BALL_DISPLACEMENT_RATIO_3D;
export const BODY_SIZE_MIN = 10;
export const BODY_SIZE_MAX = 56;
export const RATIO_HINT_DEFAULT = 'Plus bas = plus ça flotte.';
export const RATIO_HINT_PRESERVED = 'Valeur conservée hors plage d’édition.';

export type RatioEditRange = { min: number; max: number; step: number };

export type RatioRangeElement = {
  min: string;
  max: string;
  step: string;
  value: string;
  classList: { add(name: string): void; remove(name: string): void };
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

export type BodyInspectorBody = { ratio: number; r: number };

const STEP_EPS = 1e-6;

export function ratioEditModeOf(mode: string): RatioEditMode {
  return mode === '2d' ? '2d' : '3d';
}

export function ratioEditRange(mode: RatioEditMode): RatioEditRange {
  return {
    min: mode === '3d' ? RATIO_EDIT_MIN_3D : RATIO_EDIT_MIN_2D,
    max: RATIO_EDIT_MAX,
    step: RATIO_EDIT_STEP,
  };
}

export function parseFiniteNumber(raw: string): number | null {
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
}

export function isOnRatioStep(value: number, range: RatioEditRange): boolean {
  if (!Number.isFinite(value)) return false;
  if (value < range.min - STEP_EPS || value > range.max + STEP_EPS) return false;
  const n = (value - range.min) / range.step;
  return Math.abs(n - Math.round(n)) < STEP_EPS;
}

export function ratioRepresentable(value: number, mode: RatioEditMode): boolean {
  return isOnRatioStep(value, ratioEditRange(mode));
}

export function formatRatioLabel(value: number): string {
  if (!Number.isFinite(value)) return '';
  const two = value.toFixed(2);
  if (Math.abs(value - Number(two)) < STEP_EPS) return two;
  return String(value);
}

export function nearestRatioThumb(value: number, mode: RatioEditMode): number {
  const { min, max, step } = ratioEditRange(mode);
  if (!Number.isFinite(value)) return min;
  const clamped = Math.min(max, Math.max(min, value));
  const n = Math.round((clamped - min) / step);
  const maxSteps = Math.max(0, Math.floor((max - min) / step + 1e-9));
  return Number((min + Math.min(maxSteps, Math.max(0, n)) * step).toFixed(2));
}

export function configureRatioControl(input: RatioRangeElement, mode: RatioEditMode): void {
  const range = ratioEditRange(mode);
  input.min = String(range.min);
  input.max = String(range.max);
  input.step = String(range.step);
}

export function syncRatioControl(
  input: RatioRangeElement | null | undefined,
  label: { textContent: string | null } | null | undefined,
  value: number,
  mode: RatioEditMode,
  hint?: { textContent: string | null } | null,
): boolean {
  const text = formatRatioLabel(value);
  if (label) label.textContent = text;
  if (!input) return false;
  configureRatioControl(input, mode);
  const preserved = !ratioRepresentable(value, mode);
  if (preserved) {
    input.classList.add('ratio-preserved');
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-valuetext', `${text}, ${RATIO_HINT_PRESERVED}`);
    input.value = String(nearestRatioThumb(value, mode));
  } else {
    input.classList.remove('ratio-preserved');
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-valuetext', text);
    input.value = Number.isFinite(value) ? String(value) : input.min;
  }
  if (hint) hint.textContent = preserved ? RATIO_HINT_PRESERVED : RATIO_HINT_DEFAULT;
  return preserved;
}

export function commitRatioEdit(raw: string, current: number, mode: RatioEditMode): number | null {
  const parsed = parseFiniteNumber(raw);
  if (parsed === null) return null;
  const { min, max } = ratioEditRange(mode);
  if (parsed < min || parsed > max) return null;
  return parsed === current ? current : parsed;
}

export function commitSizeEdit(raw: string, current: number): number | null {
  const parsed = parseFiniteNumber(raw);
  if (parsed === null) return null;
  const next = Math.min(BODY_SIZE_MAX, Math.max(BODY_SIZE_MIN, parsed));
  return next === current ? current : next;
}

export function applyBodyInspectorField(
  body: BodyInspectorBody,
  field: 'ratio' | 'size',
  raw: string,
  mode: RatioEditMode,
): { wrote: 'ratio' | 'size' | null } {
  if (field === 'ratio') {
    const next = commitRatioEdit(raw, body.ratio, mode);
    if (next === null || next === body.ratio) return { wrote: null };
    body.ratio = next;
    return { wrote: 'ratio' };
  }
  const next = commitSizeEdit(raw, body.r);
  if (next === null || next === body.r) return { wrote: null };
  body.r = next;
  return { wrote: 'size' };
}

export function modifyPayloadChanged(from: unknown, to: unknown): boolean {
  return JSON.stringify(from) !== JSON.stringify(to);
}

export type InspectorModifyGesture<T = unknown> = { id: string; field: string; from: T };

export type InspectorFieldHistory<T = unknown> = {
  endCoalesce(): void;
  beginCoalesce(key: string): void;
  pushModify(id: string, from: T, to: T): void;
};

/** Un geste = un champ. Taille puis densité ne partagent pas le `from`. */
export function startInspectorModify<T>(
  current: InspectorModifyGesture<T> | null,
  id: string,
  field: string,
  from: T,
): { gesture: InspectorModifyGesture<T>; restart: boolean } {
  if (current && current.id === id && current.field === field) {
    return { gesture: current, restart: false };
  }
  return { gesture: { id, field, from }, restart: true };
}

/** Fin du coalesce courant avant le premier push du nouveau champ. */
export function beginInspectorField<T>(
  current: InspectorModifyGesture<T> | null,
  id: string,
  field: string,
  from: T,
  history: Pick<InspectorFieldHistory<T>, 'endCoalesce'>,
): { gesture: InspectorModifyGesture<T>; restart: boolean } {
  const next = startInspectorModify(current, id, field, from);
  if (next.restart) history.endCoalesce();
  return next;
}

/** Push d’abord, coalesce ensuite. Inverser fusionne taille et densité. */
export function commitInspectorField<T>(
  gesture: InspectorModifyGesture<T> | null,
  after: T | null | undefined,
  restart: boolean,
  history: InspectorFieldHistory<T>,
): void {
  if (!gesture || after == null) return;
  if (!modifyPayloadChanged(gesture.from, after)) return;
  history.pushModify(gesture.id, gesture.from, after);
  if (restart) history.beginCoalesce(`modify:${gesture.id}`);
}

export function clearInspectorField(history: Pick<InspectorFieldHistory, 'endCoalesce'>): null {
  history.endCoalesce();
  return null;
}
