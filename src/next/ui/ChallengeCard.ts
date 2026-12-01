import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ChallengeDef } from '../content/schema';
import type { LiquidStatus } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import { bestOf, formatValue, keepUntil, progressOf, starsFor, type Sample } from '../play/challenges';
import { liquidWorkshopCopy } from './copy';
import { Icon } from './primitives';
import { notify, say, ui } from './state';

const c = liquidWorkshopCopy;
/** The card redraws at most this often; the engine publishes faster, the best value keeps every sample. */
const DISPLAY_MS = 100;

/**
 * P13 « Défi »: the challenge of the open experience, near the water. It listens to the engine's reading
 * (`subscribeObjective`, no GPU work without it), keeps the attempt's samples by simulated tick (a rewind forgets the
 * future, the replay measures it again), fills a gauge towards the third star and says each new star once. It is
 * mounted in the banner's « Défi » mode only; the « Libre » tab takes it away.
 */
export function ChallengeCard({
  runtime,
  status,
  challenges,
  folded = false,
  onFold,
}: {
  runtime: LiquidRuntime | null;
  status: LiquidStatus | null;
  challenges: readonly ChallengeDef[];
  /** A3: on a narrow screen the card is one line (title, stars, gauge) until it is tapped open. */
  folded?: boolean;
  onFold?(folded: boolean): void;
}) {
  const [index, setIndex] = useState(0);
  const challenge = challenges[Math.min(index, challenges.length - 1)];
  const samples = useRef<Sample[]>([]),
    start = useRef<number | null>(null),
    announced = useRef(0);
  const [view, setView] = useState<{ current: number | null; best: number | null }>({
    current: null,
    best: null,
  });
  const ready = status?.phase === 'ready',
    tick = status?.tick ?? 0;
  const locale = ui.params.locale.value === 'en' ? 'en' : 'fr';

  // A new challenge, a restart (new runtime): a new attempt.
  useEffect(() => {
    samples.current = [];
    start.current = null;
    announced.current = 0;
    setView({ current: null, best: null });
  }, [runtime, challenge?.id]);
  // A rewind: the samples after the instant returned to are dropped, and so are the stars they gave.
  useEffect(() => {
    if (!challenge) return;
    const kept = keepUntil(samples.current, tick);
    if (kept.length === samples.current.length) return;
    samples.current = kept;
    announced.current = starsFor(challenge, bestOf(kept, challenge.comparison));
  }, [tick]);
  useEffect(() => {
    if (!runtime || !ready || !challenge) return;
    let latest: number | null = null;
    const detach = runtime.subscribeObjective(challenge.objective, (reading) => {
      const value = reading.value;
      latest = value;
      if (start.current === null && value !== null) start.current = value;
      samples.current = [...keepUntil(samples.current, reading.tick), { tick: reading.tick, value }];
    });
    const timer = window.setInterval(() => {
      const best = bestOf(samples.current, challenge.comparison);
      setView({ current: latest, best });
      const stars = starsFor(challenge, best);
      if (stars > announced.current) {
        announced.current = stars;
        notify(
          challenge.objective.kind === 'body-in-region'
            ? say('Défi réussi !', 'Challenge done!')
            : `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ${say('Bravo !', 'Well done!')}`,
        );
      }
    }, DISPLAY_MS);
    return () => {
      detach();
      window.clearInterval(timer);
    };
  }, [runtime, ready, challenge?.id]);

  if (!challenge) return null;
  const stars = starsFor(challenge, view.best),
    binary = challenge.objective.kind === 'body-in-region';
  const fill = progressOf(challenge, view.best, start.current);
  const text = (copy: { fr: string; en: string }) => say(copy.fr, copy.en);
  const starText = binary ? (stars ? '★' : '☆') : '★★★'.slice(0, stars) + '☆☆☆'.slice(stars);
  const starLabel = binary ? (stars ? text(c.challengeDone) : text(c.challengeNotYet)) : `${stars} / 3`;
  const gauge = h(
    'div',
    {
      class: 'liquid-challenge-gauge',
      role: 'progressbar',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': Math.round(fill * 100),
      'aria-label': text(c.challengeProgress),
    },
    h('span', { class: 'liquid-challenge-fill', style: `transform: scaleX(${fill})` }),
    !binary &&
      start.current !== null &&
      challenge.stars.map((threshold, i) =>
        h('span', {
          key: i,
          class: 'liquid-challenge-mark',
          'data-on': stars > i,
          style: `left: ${progressOf(challenge, threshold, start.current) * 100}%`,
        }),
      ),
  );
  if (folded)
    return h(
      'section',
      {
        class: 'liquid-challenge liquid-challenge-folded',
        'aria-labelledby': 'liquid-challenge-title',
        'data-stars': stars,
      },
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-challenge-unfold',
          'aria-expanded': false,
          onClick: () => onFold?.(false),
        },
        h(Icon, { name: 'challenge' }),
        h('h2', { id: 'liquid-challenge-title' }, text(challenge.title)),
        h('span', { class: 'liquid-challenge-stars', 'aria-label': starLabel }, starText),
      ),
      gauge,
    );
  return h(
    'section',
    { class: 'liquid-challenge', 'aria-labelledby': 'liquid-challenge-title', 'data-stars': stars },
    h(
      'header',
      { class: 'liquid-challenge-head' },
      h('span', { class: 'liquid-challenge-kicker' }, h(Icon, { name: 'challenge' }), text(c.challenge)),
      onFold &&
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-challenge-close liquid-challenge-fold',
            'aria-expanded': true,
            'aria-label': text(c.challengeFold),
            onClick: () => onFold(true),
          },
          h(Icon, { name: 'chevron' }),
        ),
    ),
    h('h2', { id: 'liquid-challenge-title' }, text(challenge.title)),
    h('p', { class: 'liquid-challenge-brief' }, text(challenge.brief)),
    challenges.length > 1 &&
      h(
        'div',
        { class: 'liquid-challenge-choice', role: 'radiogroup', 'aria-label': text(c.challengeChoice) },
        challenges.map((item, i) =>
          h(
            'button',
            {
              key: item.id,
              type: 'button',
              role: 'radio',
              'aria-checked': i === index,
              onClick: () => setIndex(i),
            },
            text(item.title),
          ),
        ),
      ),
    gauge,
    h(
      'p',
      { class: 'liquid-challenge-reading' },
      h('span', { class: 'liquid-challenge-stars', 'aria-label': starLabel }, starText),
      h('span', null, `${text(c.challengeBest)} ${formatValue(challenge.objective.kind, view.best, locale)}`),
      !ready && h('span', { class: 'liquid-challenge-wait' }, text(c.challengeWait)),
    ),
  );
}
