import { h } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Aabb, Vec3 } from '../contracts/common';
import type { LiquidStatus } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import { latestPerFrame, rayPlane } from './forces';
import { say } from './state';
import { clampProbe } from './probe';

const STEP_METRES = 0.01;
const pascals = (value: number) => `${Math.round(value).toLocaleString(say('fr-FR', 'en-GB'))} Pa`;

/**
 * Lot 2 « Sonde de pression »: a handle dragged in the water (in the vertical plane facing the camera), and the solver's
 * gauge pressure where it stands, next to rho g h for its depth under the local surface: equal in a still tank, the
 * difference is the dynamic part (an impact, the piston, suction behind an object). Arrow keys move it by 1 cm
 * (up and down, left and right on the screen); Page Up / Page Down move it away from or towards the camera.
 */
export function ProbeHandle({
  runtime,
  ready,
  tank,
  reading,
}: {
  runtime: LiquidRuntime | null;
  ready: boolean;
  tank: Aabb;
  reading: LiquidStatus['probe'];
}) {
  const handle = useRef<HTMLButtonElement>(null),
    label = useRef<HTMLDivElement>(null),
    drag = useRef<{ planePoint: Vec3; planeNormal: Vec3 } | null>(null);
  const move = useMemo(
    () =>
      latestPerFrame(
        (point: Vec3) => runtime?.setPressureProbe(clampProbe(point, runtime.liveTankBounds?.() ?? tank)),
        (callback) => requestAnimationFrame(callback),
        (id) => cancelAnimationFrame(id),
      ),
    [runtime, tank],
  );
  useEffect(() => () => move.cancel(), [move]);
  const canvasOf = (element: Element | null) => element?.closest('main')?.querySelector('canvas') ?? null;

  useEffect(() => {
    if (!runtime || !ready) return;
    let frame = 0;
    const loop = () => {
      const canvas = canvasOf(handle.current),
        main = canvas?.closest('main'),
        point = runtime.pressureProbe;
      if (canvas && main && handle.current && label.current && point) {
        const rect = canvas.getBoundingClientRect(),
          origin = main.getBoundingClientRect(),
          at = runtime.screenPoint(point);
        handle.current.style.visibility = at ? '' : 'hidden';
        label.current.style.visibility = at ? '' : 'hidden';
        if (at) {
          const px = rect.left - origin.left + at[0];
          const py = rect.top - origin.top + at[1];
          handle.current.style.transform = `translate(${px}px, ${py}px)`;
          const labelWidth = label.current.offsetWidth || 160;
          const flipLeft = at[0] + 26 + labelWidth + 8 > rect.width && at[0] - 26 - labelWidth >= 8;
          label.current.style.transform = flipLeft
            ? `translate(${px - 26}px, ${py}px) translateX(-100%)`
            : `translate(${px + 26}px, ${py}px)`;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, ready]);

  const pointer = (event: PointerEvent, phase: 'start' | 'move' | 'end') => {
    const canvas = canvasOf(event.currentTarget as Element),
      point = runtime?.pressureProbe;
    if (!runtime || !canvas || !point) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = canvas.getBoundingClientRect(),
      css: [number, number] = [event.clientX - rect.left, event.clientY - rect.top];
    if (phase === 'start') {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      // A vertical plane through the probe, facing the camera: dragging moves it up, down and sideways.
      const view = runtime.rayAt(runtime.screenPoint(point) ?? css).direction,
        horizontal = Math.hypot(view[0], view[2]);
      drag.current = {
        planePoint: point,
        planeNormal: (horizontal > 1e-6
          ? [view[0] / horizontal, 0, view[2] / horizontal]
          : [0, 0, 1]) as Vec3,
      };
      return;
    }
    const plane = drag.current;
    if (!plane) return;
    const ray = runtime.rayAt(css),
      hit = rayPlane(ray.origin, ray.direction, plane.planePoint, plane.planeNormal);
    if (hit) move.push(hit);
    if (phase === 'end') {
      move.flush();
      drag.current = null;
    }
  };
  const key = (event: KeyboardEvent) => {
    const point = runtime?.pressureProbe;
    if (!runtime || !point) return;
    const right = runtime.screenRight(),
      toward = [right[2], 0, -right[0]];
    const step =
      event.key === 'ArrowUp'
        ? [0, 1, 0]
        : event.key === 'ArrowDown'
          ? [0, -1, 0]
          : event.key === 'ArrowRight'
            ? right
            : event.key === 'ArrowLeft'
              ? right.map((v) => -v)
              : event.key === 'PageUp'
                ? toward
                : event.key === 'PageDown'
                  ? toward.map((v) => -v)
                  : null;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    move.push(point.map((v, a) => v + STEP_METRES * step[a]) as unknown as Vec3);
    move.flush();
  };

  const text = !reading
    ? say('Mesure…', 'Reading…')
    : !reading.inLiquid
      ? say('Dans l’air : 0 Pa', 'In air: 0 Pa')
      : pascals(reading.pressurePa);
  const eq = reading?.hydrostaticIndicative ? '≈' : '=';
  const detail =
    reading?.inLiquid && reading.depthMetres !== null && reading.hydrostaticPa !== null
      ? say(
          `${(reading.depthMetres * 100).toFixed(1).replace('.', ',')} cm sous la surface · ρgh ${eq} ${pascals(reading.hydrostaticPa)}`,
          `${(reading.depthMetres * 100).toFixed(1)} cm deep · ρgh ${eq} ${pascals(reading.hydrostaticPa)}`,
        )
      : null;
  const hint = say(
    'Glissez la sonde dans l’eau. Flèches : 1 cm ; Page haut/bas : profondeur de champ.',
    'Drag the probe through the water. Arrows: 1 cm; Page Up/Down: towards or away from you.',
  );
  const accessibleName = say(
    `Sonde de pression : ${detail ? `${text} (${detail})` : text}`,
    `Pressure probe: ${detail ? `${text} (${detail})` : text}`,
  );
  return [
    h(
      'div',
      { key: 'label', ref: label, class: 'liquid-probe-label', role: 'status', 'aria-live': 'off' },
      h('strong', null, text),
      detail && h('span', null, detail),
    ),
    h('button', {
      key: 'probe',
      ref: handle,
      type: 'button',
      class: 'liquid-probe-handle',
      disabled: !ready,
      'aria-label': accessibleName,
      'aria-describedby': 'liquid-probe-help',
      title: hint,
      onPointerDown: (event: PointerEvent) => pointer(event, 'start'),
      onPointerMove: (event: PointerEvent) => pointer(event, 'move'),
      onPointerUp: (event: PointerEvent) => pointer(event, 'end'),
      onPointerCancel: (event: PointerEvent) => pointer(event, 'end'),
      onKeyDown: key,
    }),
    h('span', { key: 'help', class: 'ui-sr-only', id: 'liquid-probe-help' }, hint),
  ];
}
