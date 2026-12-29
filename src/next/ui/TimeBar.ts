import { h } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { StepBack, StepForward } from 'lucide';
import {
  PLAYBACK_RATES,
  type LiquidCapability,
  type LiquidRuntimeHandle,
  type PlaybackRate,
} from '../liquid/api';
import type { Moment } from '../liquid/moments';
import {
  formatSimTime,
  markRoom,
  momentTarget,
  rateAccessibleName,
  rateLabel,
  rewindTarget,
  timeAnnouncement,
  timeControls,
  timeMarks,
  timeShortcut,
  type TimeSnapshot,
} from '../tools/time/timeModel';
import { timeCopy } from './copy';
import { Icon } from './primitives';
import { notify, ui } from './state';
import './timeBar.css';

interface DisplayTime extends TimeSnapshot {
  readonly ready: boolean;
  readonly moments: readonly Moment[];
}
const MARKS = {
  release: { label: 'markRelease', icon: 'gravity' },
  impact: { label: 'markImpact', icon: 'waves' },
  overflow: { label: 'markOverflow', icon: 'pour' },
} as const;
interface Scrub {
  readonly available: number;
  value: number;
}
const rangeKeys = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);
function StepIcon({ back = false }: { back?: boolean }) {
  return h(
    'svg',
    {
      class: 'ui-icon',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': true,
      focusable: false,
    },
    (back ? StepBack : StepForward).map(([tag, attributes], index) => h(tag, { ...attributes, key: index })),
  );
}

export function TimeBar({
  runtime,
  capabilities,
}: {
  runtime: LiquidRuntimeHandle;
  capabilities: readonly LiquidCapability[];
}) {
  const locale = ui.params.locale.value,
    hintId = useId();
  const read = (): DisplayTime => ({
    ...runtime.time(),
    simSeconds: runtime.status().simSeconds,
    ready: runtime.status().phase === 'ready',
    moments: runtime.moments?.() ?? [],
  });
  const [display, setDisplay] = useState(read);
  const [announcement, setAnnouncement] = useState({ id: 0, text: '' });
  const [preview, setPreview] = useState<number | null>(null);
  const scrub = useRef<Scrub | null>(null),
    pointerScrub = useRef(false),
    strip = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(markRoom(0));
  const controls = timeControls(capabilities, display, display.ready);
  const text = (key: keyof typeof timeCopy) => timeCopy[key][locale];

  useEffect(() => {
    let previous = read(),
      latest = previous;
    setDisplay(previous);
    setAnnouncement({ id: 0, text: '' });
    setPreview(null);
    scrub.current = null;
    const detach = runtime.subscribe(() => {
      const next = read(),
        message = timeAnnouncement(previous, next, locale);
      latest = next;
      if (message || previous.ready !== next.ready)
        setDisplay((current) => ({ ...next, simSeconds: current.simSeconds }));
      if (message) setAnnouncement((current) => ({ id: current.id + 1, text: message }));
      previous = next;
    });
    // This clock only publishes runtime readings. It never advances simulated time.
    const timer = window.setInterval(() => setDisplay(latest), 100);
    return () => {
      detach();
      window.clearInterval(timer);
      scrub.current = null;
      pointerScrub.current = false;
    };
  }, [runtime, locale]);
  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const measure = () => setRoom(markRoom(element.clientWidth)),
      sizes = new ResizeObserver(measure);
    sizes.observe(element);
    measure();
    return () => sizes.disconnect();
  }, [controls.rewindVisible]);

  const refused = () => notify(text('refusedHint'));
  const pause = () => {
    const result = runtime.setTime({ paused: !runtime.time().paused });
    if (!result.ok) refused();
  };
  const rate = (value: PlaybackRate) => {
    if (!runtime.setTime({ rate: value }).ok) refused();
  };
  const step = () => {
    if (runtime.time().paused && runtime.status().phase === 'ready' && !runtime.step().ok) refused();
  };
  const back = () => {
    const current = timeControls(capabilities, runtime.time(), runtime.status().phase === 'ready');
    if (!current.stepBackEnabled) return;
    if (!runtime.setTime({ paused: true }).ok || !runtime.rewind(current.quantum).ok) refused();
  };
  const begin = () => {
    if (scrub.current) return true;
    const current = timeControls(capabilities, runtime.time(), runtime.status().phase === 'ready');
    if (!current.scrubEnabled) return false;
    if (!runtime.setTime({ paused: true }).ok) {
      refused();
      return false;
    }
    scrub.current = { available: current.available, value: 0 };
    setPreview(0);
    return true;
  };
  const cancel = () => {
    scrub.current = null;
    pointerScrub.current = false;
    setPreview(null);
  };
  const commit = () => {
    const active = scrub.current;
    cancel();
    if (!active) return;
    const seconds = rewindTarget(
      Math.min(active.available, runtime.time().rewindAvailableSeconds),
      active.value,
      runtime.time().quantumSeconds,
    );
    if (seconds > 0 && !runtime.rewind(seconds).ok) refused();
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.repeat
      )
        return;
      const contexts = [event.target, document.activeElement, ...event.composedPath()].filter(
        (node): node is Element => node instanceof Element,
      );
      const editing = contexts.some((node) =>
        node.closest(
          'input, select, textarea, button, a, summary, [contenteditable]:not([contenteditable="false"]), dialog[open], [role="dialog"], [role="menu"]',
        ),
      );
      const action = timeShortcut(event.key, editing);
      if (!action || runtime.status().phase !== 'ready') return;
      if (action === 'step' && !runtime.time().paused) return;
      if (action === 'step-back' && !timeControls(capabilities, runtime.time()).stepBackEnabled) return;
      event.preventDefault();
      if (action === 'toggle') pause();
      else if (action === 'step') step();
      else if (action === 'step-back') back();
      else {
        const index = PLAYBACK_RATES.indexOf(runtime.time().rate);
        rate(
          PLAYBACK_RATES[
            Math.min(PLAYBACK_RATES.length - 1, Math.max(0, index + (action === 'rate-down' ? 1 : -1)))
          ],
        );
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [runtime, capabilities, locale]);

  /** Lot 7: just before a marked moment, in pause: « Reprendre » plays it again, a gesture changes it. */
  const goBack = (moment: Moment) => {
    const current = timeControls(capabilities, runtime.time(), runtime.status().phase === 'ready');
    if (!current.scrubEnabled) return;
    const seconds = momentTarget(moment, runtime.status().simSeconds, current.available, current.quantum);
    if (seconds <= 0) return;
    if (!runtime.setTime({ paused: true }).ok || !runtime.rewind(seconds).ok) refused();
  };
  // One button cycles ×1 → ×½ → ×¼ → ×⅒ (phase 3 short bar); the arrow-key shortcuts still step through the rates.
  const nextRate = () =>
    rate(PLAYBACK_RATES[(PLAYBACK_RATES.indexOf(runtime.time().rate) + 1) % PLAYBACK_RATES.length]);
  const offset =
    preview === null
      ? null
      : rewindTarget(scrub.current?.available ?? controls.available, preview, controls.quantum);
  return h(
    'section',
    { class: 'time-bar', 'aria-label': text('controls') },
    h(
      'div',
      { class: 'time-bar-main' },
      h(
        'div',
        { class: 'time-bar-actions' },
        h(
          'button',
          {
            type: 'button',
            disabled: !display.ready,
            'aria-label': text(display.paused ? 'resume' : 'pause'),
            'aria-keyshortcuts': 'Space',
            onClick: pause,
          },
          h(Icon, { name: display.paused ? 'play' : 'pause' }),
          h('span', { class: 'time-bar-label' }, text(display.paused ? 'resume' : 'pause')),
        ),
        display.paused &&
          controls.rewindVisible &&
          h(
            'button',
            {
              type: 'button',
              disabled: !controls.stepBackEnabled,
              'aria-label': text('stepBack'),
              'aria-keyshortcuts': ',',
              onClick: back,
            },
            h(StepIcon, { back: true }),
          ),
        display.paused &&
          h(
            'button',
            {
              type: 'button',
              disabled: !controls.stepEnabled,
              'aria-label': text('step'),
              'aria-keyshortcuts': '.',
              onClick: step,
            },
            h(StepIcon, { back: false }),
          ),
        h(
          'button',
          {
            type: 'button',
            class: 'time-bar-rate',
            disabled: !display.ready,
            title: text('speed'),
            'aria-label': `${rateLabel(display.rate)} — ${text('speed')} : ${rateAccessibleName(display.rate, locale)}`,
            onClick: nextRate,
          },
          h('span', { 'aria-hidden': true }, rateLabel(display.rate)),
        ),
      ),
      h(
        'output',
        { class: 'time-bar-clock', role: 'timer', 'aria-live': 'off', 'aria-label': text('elapsed') },
        formatSimTime(display.simSeconds, locale),
      ),
    ),
    controls.rewindVisible &&
      h(
        'div',
        { class: 'time-bar-rewind' },
        h('label', { class: 'ui-sr-only', for: `${hintId}-range` }, text('rewind')),
        h(
          'div',
          { class: 'time-bar-marks', ref: strip, role: 'group', 'aria-label': text('marks') },
          timeMarks(display.moments, display.simSeconds, controls.available, room).map(
            ({ moment, place }) => {
              const { label, icon } = MARKS[moment.kind],
                name = text('markBack')
                  .replace('{kind}', text(label))
                  .replace('{time}', formatSimTime(display.simSeconds - moment.seconds, locale));
              return h(
                'button',
                {
                  key: `${moment.kind}-${moment.seconds.toFixed(2)}`,
                  type: 'button',
                  class: 'time-bar-mark',
                  'data-kind': moment.kind,
                  style: `--place:${place.toFixed(4)}`,
                  disabled: !controls.scrubEnabled,
                  title: name,
                  'aria-label': name,
                  onClick: () => goBack(moment),
                },
                h(Icon, { name: icon }),
              );
            },
          ),
        ),
        h('input', {
          id: `${hintId}-range`,
          type: 'range',
          min: -controls.available,
          max: 0,
          step: controls.quantum,
          value: preview ?? 0,
          disabled: !controls.scrubEnabled,
          'aria-describedby': hintId,
          'aria-valuetext': `−${formatSimTime(offset ?? 0, locale)}`,
          onPointerDown: () => {
            pointerScrub.current = begin();
          },
          onInput: (event: Event) => {
            if (begin()) {
              const value = Number((event.currentTarget as HTMLInputElement).value);
              scrub.current!.value = value;
              setPreview(value);
            }
          },
          onPointerUp: commit,
          onChange: () => {
            if (pointerScrub.current) commit();
          },
          onPointerCancel: cancel,
          onBlur: commit,
          onKeyDown: (event: KeyboardEvent) => {
            if (rangeKeys.has(event.key)) begin();
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            }
          },
          onKeyUp: (event: KeyboardEvent) => {
            if (rangeKeys.has(event.key)) commit();
          },
        }),
        h(
          'output',
          { class: 'time-bar-offset', 'aria-hidden': true },
          `−${formatSimTime(offset ?? 0, locale)}`,
        ),
        h('p', { id: hintId, class: 'ui-sr-only' }, text('rewindHint')),
      ),
    h(
      'p',
      { class: 'ui-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': true },
      h('span', { key: announcement.id }, announcement.text),
    ),
  );
}
