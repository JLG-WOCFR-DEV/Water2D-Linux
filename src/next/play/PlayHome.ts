import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { playCopy } from '../ui/copy';
import { navigationIndex } from '../ui/navigation';
import { say } from '../ui/state';
import { PREVIEW_CAPABILITIES } from '../liquid/capabilities';
import type { ExperienceDef, ExperienceTool } from '../content/schema';
import { byTranche, experienceState, loadExperiences, orderedSections } from './model';
import { GUIDED_JOURNEYS, journeyStepHref } from './journeys';
import { thumbnailFor } from './thumbnails';
import './play.css';

const toolCopy: Record<ExperienceTool, keyof typeof playCopy> = {
  stir: 'toolStir',
  grab: 'toolGrab',
  orbit: 'toolOrbit',
  ball: 'toolBall',
  waves: 'toolWaves',
  gravity: 'toolGravity',
  light: 'toolLight',
  dive: 'toolDive',
  time: 'toolTime',
  shake: 'toolShake',
  spin: 'toolSpin',
  pour: 'toolPour',
  matter: 'toolMatter',
  layers: 'toolLayers',
  sound: 'toolSound',
  forces: 'toolForces',
};

const text = (copy: { readonly fr: string; readonly en: string }) => say(copy.fr, copy.en);

function ExperienceCard({ definition, focusOnMount }: { definition: ExperienceDef; focusOnMount: boolean }) {
  const state = experienceState(definition, PREVIEW_CAPABILITIES);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusOnMount) card.current?.focus();
  }, [focusOnMount]);
  const thumbnail = state === 'playable' ? thumbnailFor(definition.id) : null;
  const goToExperience = () => {
    if (state === 'playable') location.hash = `#/play/${definition.id}`;
  };
  return h(
    'article',
    {
      ref: card,
      class: `play-card play-card-${state}`,
      tabIndex: 0,
      id: `experience-${definition.id}`,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'Enter' && state === 'playable' && event.target === event.currentTarget) {
          event.preventDefault();
          goToExperience();
        }
      },
    },
    thumbnail &&
      h('img', {
        class: 'play-card-thumbnail',
        src: thumbnail,
        alt: '',
        width: 320,
        height: 200,
        loading: 'lazy',
        decoding: 'async',
      }),
    // A2: the title is the link (on a phone it covers the whole row, the « Jouer » button is hidden there).
    h(
      'div',
      { class: 'play-card-heading' },
      h(
        'h3',
        null,
        state === 'playable'
          ? h('a', { class: 'play-card-link', href: `#/play/${definition.id}` }, text(definition.title))
          : text(definition.title),
      ),
      state === 'soon' && h('span', { class: 'play-badge' }, text(playCopy.soonBadge)),
    ),
    h('p', { class: 'play-summary' }, text(definition.summary)),
    h(
      'p',
      { class: 'play-tools' },
      h('strong', null, text(playCopy.toolsLabel)),
      ' ',
      definition.tools.map((tool, index) =>
        h('span', { key: tool }, `${index ? ', ' : ''}${text(playCopy[toolCopy[tool]])}`),
      ),
    ),
    state === 'playable'
      ? h(
          'a',
          { class: 'ui-button ui-primary play-action', href: `#/play/${definition.id}` },
          text(playCopy.playAction),
        )
      : h('p', { class: 'play-soon-explanation' }, text(playCopy.soonExplanation)),
    definition.science &&
      h(
        'details',
        { class: 'play-science' },
        h('summary', null, text(playCopy.scienceToggle)),
        h('p', null, text(definition.science.text)),
        h('h4', null, text(playCopy.sourcesLabel)),
        h(
          'ul',
          null,
          definition.science.sources.map((source) =>
            h(
              'li',
              { key: source.url },
              h(
                'a',
                {
                  href: source.url,
                  target: '_blank',
                  rel: 'noopener',
                },
                `${source.title} (${source.publisher}, ${source.year})`,
              ),
            ),
          ),
        ),
      ),
  );
}

function ExperienceGrid({
  definitions,
  focusId,
}: {
  definitions: readonly ExperienceDef[];
  focusId: string | null;
}) {
  return h(
    'div',
    {
      class: 'play-grid',
      onKeyDown: (event: KeyboardEvent) => {
        const cards = Array.from(
          (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(':scope > .play-card'),
        );
        const current = cards.indexOf(event.target as HTMLElement);
        const next = navigationIndex(event.key, current, cards.length);
        if (next === null || current < 0) return;
        event.preventDefault();
        cards[next].focus();
      },
    },
    definitions.map((definition) =>
      h(ExperienceCard, { key: definition.id, definition, focusOnMount: definition.id === focusId }),
    ),
  );
}

/** Catalogue intent-first: playable experiments lead, planned work stays legible without false affordances. */
export function PlayHome({ focusId = null }: { readonly focusId?: string | null }) {
  const [experiences] = useState(() => loadExperiences());
  const [sections] = useState(() => orderedSections(experiences, PREVIEW_CAPABILITIES));
  const titleById = new Map(experiences.map((item) => [item.id, item.title]));
  return h(
    'main',
    { id: 'main', tabIndex: -1, class: 'play-home' },
    h(
      'header',
      { class: 'play-header' },
      h('h1', null, text(playCopy.homeTitle)),
      h('p', null, text(playCopy.homeSubtitle)),
    ),
    GUIDED_JOURNEYS.length > 0 &&
      h(
        'section',
        { class: 'play-section play-journeys', 'aria-labelledby': 'play-journeys' },
        h('h2', { id: 'play-journeys' }, text(playCopy.journeySection)),
        GUIDED_JOURNEYS.map((journey) =>
          h(
            'article',
            { key: journey.id, class: 'play-journey-card' },
            h(
              'div',
              { class: 'play-journey-copy' },
              h('h3', null, text(journey.title)),
              h('p', { class: 'play-summary' }, text(journey.summary)),
              h(
                'ol',
                { class: 'play-journey-steps' },
                journey.steps.map((step, index) => {
                  const stepTitle = titleById.get(step.experienceId);
                  return h(
                    'li',
                    { key: step.experienceId },
                    h(
                      'a',
                      { class: 'play-journey-step-link', href: journeyStepHref(journey.id, index) },
                      h('span', { class: 'play-journey-step-num' }, String(index + 1)),
                      h('span', null, stepTitle ? text(stepTitle) : step.experienceId),
                    ),
                  );
                }),
              ),
            ),
            h(
              'a',
              {
                class: 'ui-button ui-primary play-action',
                href: journeyStepHref(journey.id, 0),
              },
              text(playCopy.journeyStart),
            ),
          ),
        ),
      ),
    // A2: one section per tranche, so that 33 experiences read as six short families.
    byTranche(sections.playable).map((group) =>
      h(
        'section',
        { key: group.tranche, class: 'play-section', 'aria-labelledby': `play-${group.tranche}` },
        h('h2', { id: `play-${group.tranche}` }, text(playCopy[`tranche${group.tranche}`])),
        h(ExperienceGrid, { definitions: group.definitions, focusId }),
      ),
    ),
    sections.soon.length > 0 &&
      h(
        'section',
        { class: 'play-section', 'aria-labelledby': 'play-soon' },
        h('h2', { id: 'play-soon' }, text(playCopy.sectionSoon)),
        h(ExperienceGrid, { definitions: sections.soon, focusId }),
      ),
  );
}
