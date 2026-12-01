import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { LiquidRuntime } from '../liquid/runtime';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy } from './copy';
import { Icon } from './primitives';
import { CLIP_SECONDS, encodeShare, fileStem, pickClipType, shareUrl, type SharedSettings } from './share';
import { notify, say } from './state';

const text = (copy: I18n) => say(copy.fr, copy.en);
const c = liquidWorkshopCopy;

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export interface ShareMenuProps {
  readonly runtime: LiquidRuntime | null;
  readonly canvas: { readonly current: HTMLCanvasElement | null };
  readonly experienceId: string;
  readonly ready: boolean;
  /** Touch devices hand the photo to the system share sheet when it takes files. */
  readonly mobile: boolean;
  /** What the link reopens: read when the link is made, never before. */
  readonly settings: () => SharedSettings;
}

/**
 * P14 « Partager »: a photo (the renderer's own PNG, no screen grab), a clip of the canvas (MediaRecorder, no
 * dependency, ten seconds at most) and a link that reopens the experience with its settings.
 */
export function ShareMenu({ runtime, canvas, experienceId, ready, mobile, settings }: ShareMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const recording = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    timer: number;
    stop: number;
  } | null>(null);
  const stem = () => fileStem(experienceId, runtime?.status().simSeconds ?? 0);
  const close = () => menu.current?.removeAttribute('open');

  const photo = async () => {
    if (!runtime || busy) return;
    setBusy(true);
    try {
      const result = await runtime.captureImage();
      if (!result.ok) {
        notify(text(c.shareFailed));
        return;
      }
      const name = `${stem()}.png`,
        file = new File([result.value], name, { type: 'image/png' });
      if (mobile && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Water2D' });
          close();
          return;
        } catch {
          /* dismissed: fall back to a download */
        }
      }
      download(result.value, name);
      notify(text(c.photoSaved));
      close();
    } finally {
      setBusy(false);
    }
  };

  const stopClip = () => {
    const active = recording.current;
    if (!active) return;
    window.clearInterval(active.timer);
    window.clearTimeout(active.stop);
    if (active.recorder.state !== 'inactive') active.recorder.stop();
  };
  const startClip = () => {
    const element = canvas.current;
    if (!element || recording.current) return;
    const type =
      typeof MediaRecorder === 'undefined'
        ? null
        : pickClipType((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!type || typeof element.captureStream !== 'function') {
      notify(text(c.clipUnsupported));
      return;
    }
    const stream = element.captureStream(30),
      chunks: Blob[] = [],
      name = `${stem()}.${type.extension}`;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type.mimeType, videoBitsPerSecond: 8_000_000 });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      notify(text(c.clipUnsupported));
      return;
    }
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      recording.current = null;
      setElapsed(null);
      if (chunks.length) {
        download(new Blob(chunks, { type: type.mimeType.split(';')[0] }), name);
        notify(text(c.clipSaved));
      } else notify(text(c.shareFailed));
    };
    const started = performance.now();
    recorder.start(1000);
    recording.current = {
      recorder,
      stream,
      timer: window.setInterval(
        () => setElapsed(Math.min(CLIP_SECONDS, Math.floor((performance.now() - started) / 1000))),
        250,
      ),
      stop: window.setTimeout(stopClip, CLIP_SECONDS * 1000),
    };
    setElapsed(0);
    close();
  };
  // Leaving the experience ends a clip in progress (it is still saved).
  useEffect(() => () => stopClip(), []);

  const copyLink = async () => {
    const url = shareUrl(location.href, encodeShare(settings()));
    setLink(url);
    try {
      await navigator.clipboard.writeText(url);
      notify(text(c.linkCopied));
    } catch {
      notify(text(c.linkSelect));
    }
  };

  return h(
    'details',
    { ref: menu, class: 'liquid-menu liquid-share-menu' },
    h(
      'summary',
      { class: 'liquid-menu-trigger', 'aria-label': text(c.share), title: text(c.shareHint) },
      h(Icon, { name: elapsed === null ? 'share' : 'record' }),
      h(
        'span',
        { class: 'ui-tool-label' },
        elapsed === null ? text(c.share) : `${text(c.clipRecording)} ${CLIP_SECONDS - elapsed} s`,
      ),
    ),
    h(
      'div',
      { class: 'liquid-menu-options liquid-share-panel', role: 'menu', 'aria-label': text(c.share) },
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          disabled: !ready || busy,
          onClick: () => {
            void photo();
          },
        },
        h(Icon, { name: 'camera' }),
        text(c.photo),
      ),
      elapsed === null
        ? h(
            'button',
            { type: 'button', role: 'menuitem', disabled: !ready, onClick: startClip },
            h(Icon, { name: 'video' }),
            text(c.clip),
          )
        : h(
            'button',
            { type: 'button', role: 'menuitem', onClick: stopClip },
            h(Icon, { name: 'record' }),
            `${text(c.clipStop)} (${elapsed} s)`,
          ),
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          disabled: !ready,
          onClick: () => {
            void copyLink();
          },
        },
        h(Icon, { name: 'link' }),
        text(c.copyLink),
      ),
      link &&
        h('input', {
          class: 'liquid-share-link',
          type: 'text',
          readOnly: true,
          value: link,
          'aria-label': text(c.linkLabel),
          onFocus: (event: FocusEvent) => (event.currentTarget as HTMLInputElement).select(),
        }),
    ),
  );
}
