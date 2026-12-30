import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { Vec3 } from '../contracts/common';
import type { LiquidStatus } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import { liquidWorkshopCopy as c } from './copy';
import { say } from './state';

const CURVE = { width: 168, height: 40 },
  /** The scale never falls under this, so that still water draws a flat line. */
  LEAST_NEWTONS = 2;
const text = (copy: { readonly fr: string; readonly en: string }) => say(copy.fr, copy.en);
const newtons = (value: number) =>
  `${(Math.abs(value) < 0.05 ? 0 : value).toLocaleString(say('fr-FR', 'en-GB'), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} N`;

/** The curve of a trace: its line, and the height of zero. The newest value is at the right edge. */
export function pushCurve(
  trace: readonly number[],
  { width, height } = CURVE,
  span = trace.length,
): { readonly line: string; readonly zero: number } {
  const top = Math.max(LEAST_NEWTONS, ...trace),
    bottom = Math.min(-LEAST_NEWTONS / 4, ...trace),
    y = (value: number) => ((top - value) / (top - bottom)) * (height - 2) + 1,
    step = width / Math.max(1, span - 1);
  return {
    line: trace
      .map((value, i) => `${(width - (trace.length - 1 - i) * step).toFixed(1)},${y(value).toFixed(1)}`)
      .join(' '),
    zero: y(0),
  };
}

/** Le canal d'essai: the push of the water on the bar, now, at the wave's peak and over the last four seconds. */
export function PushGauge({
  runtime,
  over,
  reading,
}: {
  runtime: LiquidRuntime | null;
  /** The label stands over this point of the scene. */
  over: Vec3;
  reading: LiquidStatus['push'];
}) {
  const label = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!runtime) return;
    let frame = 0;
    const loop = () => {
      const element = label.current,
        main = element?.closest('main'),
        canvas = main?.querySelector('canvas');
      if (element && main && canvas) {
        const at = runtime.screenPoint(over);
        element.style.visibility = at ? '' : 'hidden';
        if (at) {
          const rect = canvas.getBoundingClientRect(),
            origin = main.getBoundingClientRect(),
            half = element.offsetWidth / 2,
            x = Math.min(rect.width - half - 8, Math.max(half + 8, at[0])),
            y = Math.max(8, at[1] - element.offsetHeight - 10);
          element.style.transform = `translate(${rect.left - origin.left + x - half}px, ${rect.top - origin.top + y}px)`;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, over]);
  const trace = reading?.trace ?? [],
    { line, zero } = pushCurve(trace, CURVE, reading ? Math.round(4 / reading.quantumSeconds) : 1),
    peak = reading?.peakNewtons ?? null;
  return h(
    'div',
    { ref: label, class: 'liquid-probe-label liquid-push-gauge', role: 'status', 'aria-live': 'off' },
    h('span', null, text(c.pushTitle)),
    h('strong', null, newtons(reading?.newtons ?? 0)),
    h(
      'svg',
      {
        viewBox: `0 0 ${CURVE.width} ${CURVE.height}`,
        width: CURVE.width,
        height: CURVE.height,
        'aria-hidden': true,
      },
      h('line', { x1: 0, x2: CURVE.width, y1: zero, y2: zero }),
      trace.length > 1 && h('polyline', { points: line }),
    ),
    h('span', null, peak === null ? text(c.pushWaiting) : `${text(c.pushPeak)}${say(' :', ':')} ${newtons(peak)}`),
  );
}
