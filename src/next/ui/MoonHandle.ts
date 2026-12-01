import { h } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { Aabb, Vec3 } from '../contracts/common';
import { balancedMoonGravity } from '../content/scenes/flowScenes';
import type { LiquidRuntime } from '../liquid/runtime';
import { liquidWorkshopCopy } from './copy';
import { latestPerFrame, rayPlane } from './forces';
import { say } from './state';
import { clampMoon, moonKeyStep, MOON_FIELD_ID, type TidesFields } from './tides';

const c = liquidWorkshopCopy;

/**
 * P17 « Marées »: the moon's handle on the canvas, the planet's mark and the line between them. The handle reads the
 * solver's moon every frame (it follows a rewind and the replay); a drag or an arrow key moves the field and its
 * compensation together, one pair of commands per display frame at most. Home puts the moon back where it started.
 */
export function MoonHandle({
  runtime,
  ready,
  tides,
  world,
}: {
  runtime: LiquidRuntime | null;
  ready: boolean;
  tides: TidesFields;
  world: Aabb;
}) {
  const handle = useRef<HTMLButtonElement>(null),
    planet = useRef<HTMLDivElement>(null),
    line = useRef<HTMLDivElement>(null);
  const drag = useRef<{ planePoint: Vec3; planeNormal: Vec3 } | null>(null);
  const move = useMemo(
    () =>
      latestPerFrame(
        (centre: Vec3) => {
          if (runtime?.moveField(MOON_FIELD_ID, centre).ok) runtime.setGravity(balancedMoonGravity(centre));
        },
        (callback) => requestAnimationFrame(callback),
        (id) => cancelAnimationFrame(id),
      ),
    [runtime],
  );
  useEffect(() => () => move.cancel(), [move]);
  const moonNow = () => runtime?.fieldCentre(MOON_FIELD_ID) ?? tides.moon;
  const canvasOf = (element: Element | null) => element?.closest('main')?.querySelector('canvas') ?? null;

  useEffect(() => {
    if (!runtime || !ready) return;
    let frame = 0;
    const loop = () => {
      const canvas = canvasOf(handle.current),
        main = canvas?.closest('main');
      if (canvas && main && handle.current && planet.current && line.current) {
        const rect = canvas.getBoundingClientRect(),
          origin = main.getBoundingClientRect(),
          dx = rect.left - origin.left,
          dy = rect.top - origin.top;
        const moon = runtime.screenPoint(moonNow()),
          centre = runtime.screenPoint(runtime.fieldCentre(tides.planetId) ?? tides.planet);
        handle.current.style.visibility = moon ? '' : 'hidden';
        if (moon) handle.current.style.transform = `translate(${dx + moon[0]}px, ${dy + moon[1]}px)`;
        planet.current.style.visibility = centre ? '' : 'hidden';
        if (centre) planet.current.style.transform = `translate(${dx + centre[0]}px, ${dy + centre[1]}px)`;
        line.current.style.visibility = moon && centre ? '' : 'hidden';
        if (moon && centre) {
          const length = Math.hypot(moon[0] - centre[0], moon[1] - centre[1]),
            angle = Math.atan2(moon[1] - centre[1], moon[0] - centre[0]);
          line.current.style.width = `${length}px`;
          line.current.style.transform = `translate(${dx + centre[0]}px, ${dy + centre[1]}px) rotate(${angle}rad)`;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, ready]);

  const pointer = (event: PointerEvent, phase: 'start' | 'move' | 'end') => {
    const canvas = canvasOf(event.currentTarget as Element);
    if (!runtime || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = canvas.getBoundingClientRect(),
      css: [number, number] = [event.clientX - rect.left, event.clientY - rect.top];
    if (phase === 'start') {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      const centre = moonNow(),
        at = runtime.screenPoint(centre);
      drag.current = {
        planePoint: centre,
        planeNormal: runtime.rayAt(at ?? css).direction.map((v) => -v) as unknown as Vec3,
      };
      return;
    }
    const plane = drag.current;
    if (!plane) return;
    const ray = runtime.rayAt(css),
      hit = rayPlane(ray.origin, ray.direction, plane.planePoint, plane.planeNormal);
    if (hit) move.push(clampMoon(hit, tides.planet, world));
    if (phase === 'end') {
      move.flush();
      drag.current = null;
    }
  };
  const key = (event: KeyboardEvent) => {
    if (!runtime) return;
    const target =
      event.key === 'Home'
        ? tides.moon
        : (() => {
            const step = moonKeyStep(event.key, runtime.screenRight());
            return step && (moonNow().map((v, a) => v + step[a]) as unknown as Vec3);
          })();
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    move.push(clampMoon(target, tides.planet, world));
    move.flush();
  };

  return [
    h('div', { key: 'line', ref: line, class: 'liquid-moon-line', 'aria-hidden': true }),
    h('div', { key: 'planet', ref: planet, class: 'liquid-planet-mark', 'aria-hidden': true }),
    h('button', {
      key: 'moon',
      ref: handle,
      type: 'button',
      class: 'liquid-moon-handle',
      disabled: !ready,
      'aria-label': say(c.moonHandle.fr, c.moonHandle.en),
      title: say(c.moonHint.fr, c.moonHint.en),
      'aria-describedby': 'liquid-moon-help',
      onPointerDown: (event: PointerEvent) => pointer(event, 'start'),
      onPointerMove: (event: PointerEvent) => pointer(event, 'move'),
      onPointerUp: (event: PointerEvent) => pointer(event, 'end'),
      onPointerCancel: (event: PointerEvent) => pointer(event, 'end'),
      onKeyDown: key,
    }),
    h(
      'span',
      { key: 'help', class: 'ui-sr-only', id: 'liquid-moon-help' },
      say(c.moonHint.fr, c.moonHint.en),
    ),
  ];
}
