import { h } from 'preact';
import {
  freeExperienceHref,
  journeyStepHref,
  type JourneyRoute,
} from '../play/journeys';
import { playCopy } from './copy';
import { Icon } from './primitives';
import { chooseMode, say, ui } from './state';

const text = (copy: { readonly fr: string; readonly en: string }) => say(copy.fr, copy.en);

/**
 * Fiche 6: compact step guide inside the workshop when exploring via a guided journey.
 * Each step frames a short prediction, the gesture to try, and what to observe, with next/previous links and a direct
 * return to free play on the same experience.
 */
export function JourneyCard({
  route,
  folded = false,
  onFold,
  hasChallenge = false,
}: {
  readonly route: JourneyRoute;
  readonly folded?: boolean;
  readonly onFold?: (folded: boolean) => void;
  readonly hasChallenge?: boolean;
}) {
  const { journey, stepIndex } = route;
  const step = journey.steps[stepIndex];
  const total = journey.steps.length;
  const kicker = text(playCopy.journeyStepOf)
    .replace('{step}', String(stepIndex + 1))
    .replace('{total}', String(total));
  const freeHref = freeExperienceHref(step.experienceId);
  const prevHref = stepIndex > 0 ? journeyStepHref(journey.id, stepIndex - 1) : null;
  const nextHref = stepIndex + 1 < total ? journeyStepHref(journey.id, stepIndex + 1) : null;
  const showChallengePrompt = !!step.suggestChallenge && hasChallenge && ui.mode.value !== 'challenge';

  if (folded) {
    return h(
      'aside',
      { class: 'liquid-journey liquid-journey-folded', 'aria-labelledby': 'liquid-journey-title' },
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-journey-unfold',
          'aria-expanded': false,
          onClick: () => onFold?.(false),
        },
        h('span', { class: 'liquid-journey-badge' }, kicker),
        h('h2', { id: 'liquid-journey-title' }, text(journey.title)),
        h(Icon, { name: 'chevron' }),
      ),
    );
  }

  return h(
    'aside',
    { class: 'liquid-journey', 'aria-labelledby': 'liquid-journey-title' },
    h(
      'header',
      { class: 'liquid-journey-head' },
      h('span', { class: 'liquid-journey-kicker' }, kicker),
      onFold &&
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-journey-fold',
            'aria-expanded': true,
            'aria-label': text(playCopy.journeyFold),
            onClick: () => onFold(true),
          },
          h(Icon, { name: 'chevron' }),
        ),
    ),
    h('h2', { id: 'liquid-journey-title' }, text(journey.title)),
    h(
      'dl',
      { class: 'liquid-journey-prompts' },
      h('dt', null, text(playCopy.journeyPredict)),
      h('dd', null, text(step.prediction)),
      h('dt', null, text(playCopy.journeyTry)),
      h('dd', null, text(step.gesture)),
      h('dt', null, text(playCopy.journeyObserve)),
      h('dd', null, text(step.observe)),
    ),
    showChallengePrompt &&
      h(
        'button',
        {
          type: 'button',
          class: 'ui-button ui-secondary liquid-journey-measure',
          onClick: () => chooseMode('challenge'),
        },
        h(Icon, { name: 'challenge' }),
        text(playCopy.journeyMeasure),
      ),
    h(
      'nav',
      { class: 'liquid-journey-nav', 'aria-label': text(playCopy.journeyNav) },
      prevHref &&
        h('a', { class: 'ui-button ui-secondary', href: prevHref }, text(playCopy.journeyPrev)),
      nextHref
        ? h('a', { class: 'ui-button ui-primary', href: nextHref }, text(playCopy.journeyNext))
        : h('a', { class: 'ui-button ui-primary', href: freeHref }, text(playCopy.journeyFinish)),
      nextHref &&
        h('a', { class: 'ui-button ui-quiet', href: freeHref }, text(playCopy.journeyExitFree)),
    ),
  );
}
