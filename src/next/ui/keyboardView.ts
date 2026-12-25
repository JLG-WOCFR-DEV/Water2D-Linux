import { h, type RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Aabb, Vec2, Vec3 } from '../contracts/common';
import type { LiquidRuntime } from '../liquid/runtime';

/** U5: how far a held key goes in one second: radians round the tank and up, natural logarithm of the distance. */
export const KEY_SPEED = { yaw: 1.4, pitch: 0.9, zoom: 1.1 } as const;
/** The keyboard's finger crosses the longer side of the tank in this many seconds, and stops this far from the glass. */
const STIR_CROSSING_SECONDS = 0.7;
const STIR_REACH = 0.8;

export type ViewKey = 'left' | 'right' | 'up' | 'down' | 'in' | 'out';
/** The key's meaning over the water, or null. Not « + » and « − »: they set the pace of time (`TimeBar.ts`). */
export function viewKeyFor(key: string): ViewKey | null {
  switch (key) {
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'z':
    case 'PageUp':
      return 'in';
    case 'Z':
    case 'PageDown':
      return 'out';
    default:
      return null;
  }
}

const axis = (held: ReadonlySet<ViewKey>, more: ViewKey, less: ViewKey) =>
  Number(held.has(more)) - Number(held.has(less));
/** What the held keys do to the view in `seconds`: the eye goes the way of the arrow. */
export function viewStep(held: ReadonlySet<ViewKey>, seconds: number, turning = true) {
  return {
    yaw: turning ? axis(held, 'right', 'left') * KEY_SPEED.yaw * seconds : 0,
    pitch: turning ? axis(held, 'up', 'down') * KEY_SPEED.pitch * seconds : 0,
    zoom: Math.exp(axis(held, 'out', 'in') * KEY_SPEED.zoom * seconds),
  };
}

/** The keyboard's finger after `seconds`, in metres from the tank's middle: along the screen, and never at the glass. */
export function fingerStep(
  finger: Vec2,
  held: ReadonlySet<ViewKey>,
  seconds: number,
  screenRight: Vec3,
  tank: Aabb,
): Vec2 {
  const half: Vec2 = [(tank.max[0] - tank.min[0]) / 2, (tank.max[2] - tank.min[2]) / 2],
    length = Math.hypot(screenRight[0], screenRight[2]) || 1,
    right: Vec2 = [screenRight[0] / length, screenRight[2] / length],
    across = axis(held, 'right', 'left'),
    away = axis(held, 'up', 'down'),
    step = ((2 * Math.max(...half)) / STIR_CROSSING_SECONDS) * seconds;
  // Away from the eye, on the water: the screen's right turned a quarter to the left, seen from above.
  const reach = (value: number, side: number) =>
    Math.min(STIR_REACH * side, Math.max(-STIR_REACH * side, value));
  return [
    reach(finger[0] + (across * right[0] + away * right[1]) * step, half[0]),
    reach(finger[1] + (across * right[1] - away * right[0]) * step, half[1]),
  ];
}

/**
 * U5: the water without a pointer. Arrows turn the view, Z comes closer and Shift-Z goes back, Shift and an arrow move a finger in the water.
 * The finger goes through the same gesture as a pointer's (`runtime.pointer`), so the rewind and the chosen brush know
 * it. Keys act when the focus is on the water or nowhere in particular, never from a button, a field or a dialog.
 */
export function KeyboardView({
  canvas,
  runtime,
  tank,
  onStir,
}: {
  readonly canvas: RefObject<HTMLCanvasElement | null>;
  readonly runtime: LiquidRuntime;
  readonly tank: Aabb;
  /** A stroke starts (true) or ends. */
  onStir(stirring: boolean): void;
}) {
  const mark = useRef<HTMLSpanElement>(null),
    stir = useRef(onStir);
  stir.current = onStir;
  useEffect(() => {
    // By physical key: with Shift let go first, the character of the key going up is another one.
    const held = new Map<string, ViewKey>();
    let finger: Vec2 = [0, 0],
      stirring = false,
      shift = false,
      frame = 0,
      last = 0;
    const touch = (phase: 'start' | 'move' | 'end') => {
      const at = runtime.waterPoint(finger);
      if (!at) return false;
      runtime.pointer(
        {
          device: 'mouse',
          pointerId: -2,
          phase,
          canvasCssPixels: at,
          worldMetres: null,
          pressure: 0.5,
          tiltRadians: [0, 0],
          buttons: 1,
          timestampSeconds: performance.now() / 1000,
        },
        'stir',
      );
      if (mark.current) mark.current.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
      return true;
    };
    const lift = () => {
      if (!stirring) return;
      stirring = false;
      touch('end');
      mark.current?.removeAttribute('data-on');
      stir.current(false);
    };
    const tick = (now: number) => {
      const seconds = Math.min(0.05, (now - last) / 1000),
        keys = new Set(held.values());
      last = now;
      const arrows = ['left', 'right', 'up', 'down'].some((key) => keys.has(key as ViewKey));
      if (shift && arrows) {
        if (!stirring && touch('start')) {
          stirring = true;
          mark.current?.setAttribute('data-on', '');
          stir.current(true);
        } else if (stirring) {
          const next = fingerStep(finger, keys, seconds, runtime.screenRight(), tank);
          // At the glass a held gesture goes on where it is; a push has nothing left to push.
          if (next[0] !== finger[0] || next[1] !== finger[1]) {
            finger = next;
            touch('move');
          }
        }
      } else lift();
      const step = viewStep(keys, seconds, !shift);
      if (step.yaw || step.pitch) runtime.turn(step.yaw, step.pitch);
      if (step.zoom !== 1) runtime.zoom(step.zoom);
      frame = held.size ? requestAnimationFrame(tick) : 0;
    };
    const drop = () => {
      held.clear();
      lift();
    };
    const overWater = (target: EventTarget | null) =>
      target === canvas.current ||
      target === document.body ||
      (target instanceof Element && target.matches('main, .liquid-bare-exit'));
    const down = (event: KeyboardEvent) => {
      shift = event.shiftKey;
      const key = viewKeyFor(event.key);
      if (
        !key ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !overWater(event.target) ||
        document.querySelector('dialog[open]')
      )
        return;
      event.preventDefault();
      held.set(event.code || event.key, key);
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    const up = (event: KeyboardEvent) => {
      shift = event.shiftKey;
      held.delete(event.code || event.key);
      // macOS says nothing of the keys that go up while Command is down.
      if (event.key === 'Meta') held.clear();
    };
    const hidden = () => document.hidden && drop();
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    addEventListener('blur', drop);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      cancelAnimationFrame(frame);
      drop();
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', drop);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [runtime, tank]);
  return h('span', { ref: mark, class: 'liquid-key-finger', 'aria-hidden': true });
}
