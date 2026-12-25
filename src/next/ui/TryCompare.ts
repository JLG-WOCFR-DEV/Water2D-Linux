import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { LiquidRuntime } from '../liquid/runtime';
import { formatSimTime } from '../tools/time/timeModel';
import { TryFilm } from '../tools/time/tryFilm';
import { liquidWorkshopCopy as c } from './copy';
import { Icon } from './primitives';
import { say, ui } from './state';

const WIDTH = 360;

/**
 * Lot 7: the previous try, played beside the present one at the same simulated instant. The film is made of the pictures
 * already on the screen, made small, in memory only: nothing is simulated twice and nothing is kept after the visit.
 */
export function TryCompare({
  runtime,
  onClose,
}: {
  readonly runtime: LiquidRuntime | null;
  onClose(): void;
}) {
  const film = useRef(new TryFilm<Blob>()),
    canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<{ place: 'none' | 'before' | 'during' | 'after'; seconds: number }>({
    place: 'none',
    seconds: 0,
  });
  useEffect(() => {
    if (!runtime) return;
    const source = runtime.canvas,
      small = document.createElement('canvas'),
      context = small.getContext('2d')!;
    let shown: Blob | null = null,
      busy = false,
      over = false;
    const draw = async (image: Blob) => {
      if (busy || image === shown) return;
      busy = true;
      try {
        const bitmap = await createImageBitmap(image),
          target = canvas.current;
        if (target && !over) {
          if (target.width !== bitmap.width || target.height !== bitmap.height) {
            target.width = bitmap.width;
            target.height = bitmap.height;
          }
          target.getContext('2d')!.drawImage(bitmap, 0, 0);
          shown = image;
        }
        bitmap.close();
      } catch {
        /* a picture the browser could not read back: the next one follows */
      } finally {
        busy = false;
      }
    };
    runtime.onPicture = () => {
      const { simSeconds } = runtime.status(),
        frame = film.current.record(simSeconds);
      if (frame && source.width && source.height) {
        const width = Math.min(WIDTH, source.width),
          height = Math.max(1, Math.round((width * source.height) / source.width));
        if (small.width !== width || small.height !== height) {
          small.width = width;
          small.height = height;
        }
        context.drawImage(source, 0, 0, width, height);
        small.toBlob((blob) => (frame.image = blob), 'image/webp', 0.8);
      }
      const past = film.current.previousAt(simSeconds);
      if (past?.frame.image) void draw(past.frame.image);
      const place = past?.place ?? 'none',
        seconds = past?.frame.seconds ?? 0;
      setState((now) =>
        now.place === place && (place === 'none' || Math.abs(now.seconds - seconds) < 0.05)
          ? now
          : { place, seconds },
      );
    };
    return () => {
      over = true;
      runtime.onPicture = null;
    };
  }, [runtime]);
  const { place, seconds } = state,
    time = formatSimTime(seconds, ui.params.locale.value);
  const line =
    place === 'none'
      ? say(c.compareStartHint.fr, c.compareStartHint.en)
      : say(
          c[place === 'before' ? 'compareBefore' : place === 'after' ? 'compareAfter' : 'compareDuring'].fr,
          c[place === 'before' ? 'compareBefore' : place === 'after' ? 'compareAfter' : 'compareDuring'].en,
        ).replace('{time}', time);
  return h(
    'section',
    { class: 'liquid-try', 'aria-label': say(c.compare.fr, c.compare.en), 'data-place': place },
    h('canvas', {
      ref: canvas,
      hidden: place === 'none',
      role: 'img',
      'aria-label': say(c.comparePrevious.fr, c.comparePrevious.en),
    }),
    h(
      'div',
      { class: 'liquid-try-foot' },
      h('p', null, line),
      h(
        'button',
        { type: 'button', 'aria-label': say(c.compareStop.fr, c.compareStop.en), onClick: onClose },
        h(Icon, { name: 'close' }),
      ),
    ),
  );
}
