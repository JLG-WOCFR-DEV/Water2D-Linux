import { h, type RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { BRUSH_RADIUS_METRES, type BrushShape, type BrushTool } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy as c } from './copy';
import { MenuCloseButton } from './menuClose';
import { Icon, type IconId } from './primitives';
import { say } from './state';

const text = (copy: I18n) => say(copy.fr, copy.en);

/** K3: the four gestures of a drag in the water, in the menu's order. */
export const BRUSHES: readonly {
  readonly shape: BrushShape;
  readonly icon: IconId;
  readonly label: I18n;
  readonly hint: I18n;
}[] = [
  { shape: 'push', icon: 'push', label: c.brushPush, hint: c.brushPushHint },
  { shape: 'spout', icon: 'spout', label: c.brushSpout, hint: c.brushSpoutHint },
  { shape: 'swirl', icon: 'swirl', label: c.brushSwirl, hint: c.brushSwirlHint },
  { shape: 'attract', icon: 'attract', label: c.brushAttract, hint: c.brushAttractHint },
];

export function BrushMenu({
  brush,
  disabled,
  repeat,
  onChange,
  onRepeat,
}: {
  readonly brush: BrushTool;
  readonly disabled: boolean;
  readonly repeat?: { readonly available: boolean; readonly on: boolean };
  readonly onChange: (next: BrushTool) => void;
  readonly onRepeat: (on: boolean) => void;
}) {
  const current = BRUSHES.find((item) => item.shape === brush.shape) ?? BRUSHES[0],
    centimetres = `${(brush.radiusMetres * 200).toLocaleString(say('fr-FR', 'en-GB'))} cm`;
  return h(
    'details',
    {
      class: 'liquid-menu liquid-brush-menu',
      'data-active': brush.shape === 'push' && !repeat?.on ? undefined : 'true',
    },
    h(
      'summary',
      { class: 'liquid-menu-trigger', 'aria-label': `${text(c.brush)} : ${text(current.label)}` },
      h(Icon, { name: current.icon }),
      h('span', { class: 'ui-tool-label' }, text(c.brush)),
    ),
    h(
      'div',
      { class: 'liquid-menu-options liquid-view-panel', role: 'group', 'aria-label': text(c.brush) },
      h(
        'div',
        { class: 'liquid-brush-choices', role: 'radiogroup', 'aria-label': text(c.brush) },
        BRUSHES.map((item) =>
          h(
            'button',
            {
              key: item.shape,
              type: 'button',
              role: 'radio',
              'aria-checked': item.shape === brush.shape,
              disabled,
              onClick: () => onChange({ ...brush, shape: item.shape }),
            },
            h(Icon, { name: item.icon }),
            text(item.label),
          ),
        ),
      ),
      h('p', { class: 'liquid-brush-hint', 'aria-live': 'polite' }, text(current.hint)),
      h(
        'label',
        { class: 'liquid-box-slider' },
        h('span', null, text(c.brushSize), h('strong', null, centimetres)),
        h('input', {
          type: 'range',
          min: BRUSH_RADIUS_METRES.min * 200,
          max: BRUSH_RADIUS_METRES.max * 200,
          step: 1,
          value: brush.radiusMetres * 200,
          disabled,
          'aria-label': text(c.brushSize),
          'aria-valuetext': centimetres,
          onInput: (event: Event) =>
            onChange({
              ...brush,
              radiusMetres: Number((event.currentTarget as HTMLInputElement).value) / 200,
            }),
        }),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-brush-repeat',
          'aria-pressed': repeat?.on ?? false,
          disabled: disabled || !(repeat?.available || repeat?.on),
          onClick: () => onRepeat(!repeat?.on),
        },
        h(Icon, { name: 'repeat' }),
        text(c.brushRepeat),
      ),
      h(
        'p',
        { class: 'liquid-brush-hint' },
        text(repeat?.available ? c.brushRepeatHint : c.brushRepeatFirst),
      ),
      h(MenuCloseButton, null),
    ),
  );
}

/** The ring a chosen gesture (other than « Pousser ») shows on the water under the pointer, before and during the press. */
export function BrushRing({
  canvas,
  runtime,
  brush,
}: {
  readonly canvas: RefObject<HTMLCanvasElement | null>;
  readonly runtime: LiquidRuntime | null;
  readonly brush: BrushTool;
}) {
  const ring = useRef<SVGPolygonElement>(null),
    shown = brush.shape !== 'push';
  useEffect(() => {
    const element = canvas.current;
    if (!element || !runtime || !shown) return;
    let frame = 0,
      at: [number, number] | null = null;
    const draw = () => {
      frame = 0;
      const points = at && runtime.brushRing?.(at);
      ring.current?.setAttribute(
        'points',
        points ? points.map((p) => p.map(Math.round).join()).join(' ') : '',
      );
    };
    const ask = () => (frame ||= requestAnimationFrame(draw));
    const move = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      at = [event.clientX - rect.left, event.clientY - rect.top];
      ask();
    };
    const leave = (event: PointerEvent) => {
      if (event.type !== 'pointerleave' && event.pointerType === 'mouse') return; // a mouse still hovers once let go
      at = null;
      ask();
    };
    const gone = ['pointerleave', 'pointerup', 'pointercancel'] as const;
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerdown', move);
    for (const name of gone) element.addEventListener(name, leave);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerdown', move);
      for (const name of gone) element.removeEventListener(name, leave);
    };
  }, [runtime, shown]);
  return shown
    ? h('svg', { class: 'liquid-brush-ring', 'aria-hidden': true }, h('polygon', { ref: ring, points: '' }))
    : null;
}
