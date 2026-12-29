import { h, type VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { I18n } from '../params/types';
import type { LiquidRuntimeHandle, LiquidStatus, LoadProgress } from '../liquid/api';
import { loadingCopy } from './copy';
import { ui } from './state';
import './loading.css';

/** What the loading screen reads: the runtime, or a stand-in with no status while the engine's code is on its way. */
export type LoadingSource = Pick<LiquidRuntimeHandle, 'onProgress' | 'subscribe'> & {
  status(): LiquidStatus | null;
};

export interface LoadingProps {
  readonly source: LoadingSource;
  /** false when navigator.gpu is absent: renders the GPU-unavailable state directly. */
  readonly gpuAvailable: boolean;
  readonly onRetry: () => void;
  readonly backHref: string;
  readonly posterUrl?: string | null;
  /** O3: the engine's code could not be fetched; shown as a fault, whose retry fetches it again. */
  readonly fault?: boolean;
}

/** WebGPU is there but the card, its driver or the canvas refused: another browser is not the answer, a reload may be. */
const GPU_REFUSED = new Set(['adapter-unavailable', 'device-request-failed', 'context-unavailable']);

export type LoadingView =
  | { kind: 'progress'; stageText: I18n; percent: number; announce: boolean }
  | { kind: 'fault'; starting?: true }
  | { kind: 'gpu-unavailable' }
  | { kind: 'gpu-refused' }
  | { kind: 'hidden' };

/** Without the least progress for this long, the visitor is told so. The loading goes on: a cold card may still answer. */
export const STALL_SECONDS = 30;

const stageCopy = {
  adapter: loadingCopy.stageAdapter,
  pipelines: loadingCopy.stagePipelines,
  scene: loadingCopy.stageScene,
  'first-frame': loadingCopy.stageFirstFrame,
  ready: loadingCopy.stageReady,
} as const;

function clampPercent(fraction: number): number {
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

export function loadingView(
  status: LiquidStatus | null,
  progress: LoadProgress | null,
  previous: LoadingView | null,
  gpuAvailable: boolean,
): LoadingView {
  if (!gpuAvailable) return { kind: 'gpu-unavailable' };
  if (status?.phase === 'ready') return { kind: 'hidden' };
  // P15: the runtime names its failure.
  if (status?.phase === 'fault') {
    if (status.errorCode === 'webgpu-unavailable') return { kind: 'gpu-unavailable' };
    if (status.errorCode && GPU_REFUSED.has(status.errorCode)) return { kind: 'gpu-refused' };
    return progress && progress.stage !== 'ready' ? { kind: 'fault', starting: true } : { kind: 'fault' };
  }
  const stageText = stageCopy[progress?.stage ?? 'adapter'];
  return {
    kind: 'progress',
    stageText,
    percent: clampPercent(progress?.fraction ?? 0),
    announce: previous?.kind === 'progress' && previous.stageText !== stageText,
  };
}

export function attachLoadingSource(
  source: LoadingSource,
  onChange: (status: LiquidStatus | null, progress: LoadProgress | null) => void,
): () => void {
  const detachProgress = source.onProgress((progress) => onChange(source.status(), progress));
  const detachStatus = source.subscribe((status) => onChange(status, null));
  return () => {
    detachProgress();
    detachStatus();
  };
}

function localized(copy: I18n): string {
  return copy[ui.params.locale.value];
}

export function Loading(props: LoadingProps): VNode | null {
  const [state, setState] = useState(() => ({
    status: props.source.status(),
    progress: null as LoadProgress | null,
    previous: null as LoadingView | null,
  }));
  const view: LoadingView =
    props.fault && props.gpuAvailable
      ? { kind: 'fault' }
      : loadingView(state.status, state.progress, state.previous, props.gpuAvailable);

  useEffect(
    () =>
      attachLoadingSource(props.source, (nextStatus, nextProgress) => {
        setState((current) => {
          const progress = nextProgress ?? current.progress;
          const previous = loadingView(
            current.status,
            current.progress,
            current.previous,
            props.gpuAvailable,
          );
          return { status: nextStatus, progress, previous };
        });
      }),
    [props.source, props.gpuAvailable],
  );

  // A driver that never answers raises no error: only the silence tells. Hidden, the page's compilation may be on hold.
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    setSilent(false);
    if (view.kind !== 'progress') return;
    let seconds = 0;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && ++seconds >= STALL_SECONDS) {
        clearInterval(timer);
        setSilent(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [view.kind, state.progress]);

  useEffect(() => {
    if (view.kind === 'fault') document.getElementById('loading-fault-title')?.focus();
    else if (view.kind !== 'progress') document.getElementById('loading-gpu-title')?.focus();
  }, [view.kind]);

  if (view.kind === 'hidden') return null;
  const background = props.posterUrl ? { backgroundImage: `url("${props.posterUrl}")` } : undefined;
  if (view.kind === 'gpu-unavailable' || view.kind === 'gpu-refused') {
    const refused = view.kind === 'gpu-refused';
    return h(
      'div',
      { class: 'loading-view', style: background },
      h(
        'section',
        { class: 'loading-panel', 'aria-labelledby': 'loading-gpu-title' },
        h(
          'h1',
          { id: 'loading-gpu-title', tabIndex: -1 },
          localized(refused ? loadingCopy.gpuRefusedTitle : loadingCopy.gpuUnavailableTitle),
        ),
        h('p', null, localized(refused ? loadingCopy.gpuRefusedBody : loadingCopy.gpuUnavailableBody)),
        h(
          'div',
          { class: 'loading-actions' },
          refused &&
            h(
              'button',
              { class: 'ui-button ui-primary', type: 'button', onClick: () => location.reload() },
              localized(loadingCopy.reload),
            ),
          h(
            'a',
            { class: 'ui-button ui-secondary', href: props.backHref },
            localized(loadingCopy.backToExperiences),
          ),
        ),
      ),
    ) as VNode;
  }
  if (view.kind === 'fault') {
    return h(
      'div',
      { class: 'loading-view', style: background },
      h(
        'section',
        { class: 'loading-panel', 'aria-labelledby': 'loading-fault-title' },
        h(
          'h1',
          { id: 'loading-fault-title', tabIndex: -1 },
          localized(view.starting ? loadingCopy.startFaultTitle : loadingCopy.faultTitle),
        ),
        h('p', null, localized(view.starting ? loadingCopy.startFaultBody : loadingCopy.faultBody)),
        state.status?.error &&
          h(
            'details',
            { class: 'loading-detail' },
            h('summary', null, localized(loadingCopy.faultDetail)),
            h('pre', null, state.status.error.slice(0, 600)),
          ),
        h(
          'div',
          { class: 'loading-actions' },
          h(
            'button',
            { class: 'ui-button ui-primary', type: 'button', onClick: props.onRetry },
            localized(loadingCopy.retry),
          ),
          h(
            'a',
            { class: 'ui-button ui-secondary', href: props.backHref },
            localized(loadingCopy.backToExperiences),
          ),
        ),
      ),
    ) as VNode;
  }
  return h(
    'div',
    { class: 'loading-view', style: background },
    h(
      'section',
      { class: 'loading-panel', 'aria-labelledby': 'loading-title' },
      h('h1', { id: 'loading-title' }, localized(loadingCopy.title)),
      h('p', { class: 'loading-stage' }, localized(view.stageText)),
      h(
        'div',
        {
          class: 'loading-progress',
          role: 'progressbar',
          'aria-label': localized(loadingCopy.progressLabel),
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': view.percent,
          'aria-valuetext': localized(view.stageText),
        },
        h('span', { class: 'loading-progress-fill', style: { transform: `scaleX(${view.percent / 100})` } }),
        h(
          'span',
          { class: 'ui-sr-only', 'aria-live': 'polite', 'aria-atomic': true },
          view.announce ? localized(view.stageText) : '',
        ),
      ),
      h('p', { class: 'loading-percent', 'aria-hidden': true }, `${view.percent}%`),
      h(
        'p',
        { class: 'loading-stall', role: 'status', hidden: !silent },
        silent && localized(loadingCopy.stalledBody),
      ),
      silent &&
        h(
          'div',
          { class: 'loading-actions' },
          h(
            'button',
            { class: 'ui-button ui-primary', type: 'button', onClick: () => location.reload() },
            localized(loadingCopy.reload),
          ),
          h(
            'a',
            { class: 'ui-button ui-secondary', href: props.backHref },
            localized(loadingCopy.backToExperiences),
          ),
        ),
    ),
  ) as VNode;
}
