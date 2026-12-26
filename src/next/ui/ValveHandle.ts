import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Vec3 } from '../contracts/common';
import type { LiquidStatus } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import { stopFor } from '../liquid/apic/valve';
import { liquidWorkshopCopy as c } from './copy';
import { rayPlane } from './forces';
import { Icon } from './primitives';
import { say } from './state';

/** A lock's two gates are told apart by their colliders. */
const valveName = (id: string): string => {
  const name = id === 'porte-amont' ? c.gateUp : id === 'porte-aval' ? c.gateDown : c.valve;
  return say(name.fr, name.en);
};
/** What the gate lets through, in centimetres: the size of the opening under it. */
export const valveText = (target: number, openings: readonly number[]): string =>
  target === 0
    ? say(c.valveShut.fr, c.valveShut.en)
    : say(c.valveOpen.fr, c.valveOpen.en).replace(
        '{cm}',
        (openings[target] * 100).toLocaleString(say('fr-FR', 'en-GB'), { maximumFractionDigits: 1 }),
      );

/**
 * K8: the handle of a sluice gate, on its top edge. Dragged up and down it sends the gate to the nearest stop; the
 * gate gets there at its own speed, in the water's time. Arrow keys: one stop; Home and End: shut and wide open.
 */
export function ValveHandle({
  runtime,
  ready,
  valve,
  gate,
  labelSide,
}: {
  runtime: LiquidRuntime | null;
  ready: boolean;
  valve: NonNullable<LiquidStatus['valves']>[number];
  /** Its place among the scene's gates. */
  gate: number;
  labelSide: 'left' | 'right';
}) {
  const openings = valve.openingsMetres,
    name = valveName(valve.id),
    handle = useRef<HTMLButtonElement>(null),
    label = useRef<HTMLDivElement>(null),
    drag = useRef<{ point: Vec3; normal: Vec3; height: number; target: number } | null>(null);
  const canvasOf = (element: Element | null) => element?.closest('main')?.querySelector('canvas') ?? null;
  useEffect(() => {
    if (!runtime || !ready) return;
    let frame = 0;
    const loop = () => {
      const canvas = canvasOf(handle.current),
        main = canvas?.closest('main'),
        top = runtime.valveTop(gate);
      if (canvas && main && handle.current && label.current && top) {
        const rect = canvas.getBoundingClientRect(),
          origin = main.getBoundingClientRect(),
          at = runtime.screenPoint(top);
        handle.current.style.visibility = label.current.style.visibility = at ? '' : 'hidden';
        if (at) {
          const x = rect.left - origin.left + at[0],
            y = rect.top - origin.top + at[1];
          handle.current.style.transform = `translate(${x}px, ${y}px)`;
          label.current.style.transform =
            labelSide === 'left'
              ? `translate(calc(${x - 26}px - 100%), ${y}px)`
              : `translate(${x + 26}px, ${y}px)`;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, ready, gate, labelSide]);

  const heightAt = (event: PointerEvent, plane: { point: Vec3; normal: Vec3 }): number | null => {
    const canvas = canvasOf(event.currentTarget as Element);
    if (!runtime || !canvas) return null;
    const rect = canvas.getBoundingClientRect(),
      ray = runtime.rayAt([event.clientX - rect.left, event.clientY - rect.top]);
    return rayPlane(ray.origin, ray.direction, plane.point, plane.normal)?.[1] ?? null;
  };
  const start = (event: PointerEvent) => {
    const point = runtime?.valveTop(gate);
    if (!runtime || !point) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    // The upright plane through the handle that faces the camera: only the height read on it counts.
    const view = runtime.rayAt(runtime.screenPoint(point) ?? [0, 0]).direction,
      level = Math.hypot(view[0], view[2]),
      plane = {
        point,
        normal: (level > 1e-6 ? [view[0] / level, 0, view[2] / level] : [0, 0, 1]) as Vec3,
      };
    drag.current = { ...plane, height: heightAt(event, plane) ?? point[1], target: valve.target };
  };
  const move = (event: PointerEvent) => {
    const held = drag.current;
    if (!held) return;
    event.preventDefault();
    const height = heightAt(event, held);
    if (height !== null)
      runtime?.setValve(stopFor(openings, openings[held.target] + height - held.height), gate);
  };
  const end = () => {
    drag.current = null;
  };
  const key = (event: KeyboardEvent) => {
    const to = {
      ArrowUp: valve.target + 1,
      ArrowRight: valve.target + 1,
      ArrowDown: valve.target - 1,
      ArrowLeft: valve.target - 1,
      Home: 0,
      End: openings.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    runtime?.setValve(to, gate);
  };
  const state = valveText(valve.target, openings);
  return [
    h(
      'div',
      { key: 'label', ref: label, class: 'liquid-probe-label', 'aria-hidden': true },
      h('strong', null, name),
      h('span', null, state),
    ),
    h(
      'button',
      {
        key: 'handle',
        ref: handle,
        type: 'button',
        class: 'liquid-probe-handle liquid-valve-handle',
        disabled: !ready,
        role: 'slider',
        'aria-orientation': 'vertical',
        'aria-label': name,
        'aria-valuemin': 0,
        'aria-valuemax': openings.length - 1,
        'aria-valuenow': valve.target,
        'aria-valuetext': state,
        title: say(c.valveHint.fr, c.valveHint.en),
        onPointerDown: start,
        onPointerMove: move,
        onPointerUp: end,
        onPointerCancel: end,
        onKeyDown: key,
      },
      h('span', { 'aria-hidden': true }, h(Icon, { name: 'updown' })),
    ),
  ];
}
