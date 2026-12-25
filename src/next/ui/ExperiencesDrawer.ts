import { Fragment, h } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { PREVIEW_CAPABILITIES } from '../liquid/capabilities';
import { byTranche, loadExperiences, orderedSections } from '../play/model';
import { GUIDED_JOURNEYS, journeyStepHref } from '../play/journeys';
import { experienceWords, searchEntries, type SearchEntry } from '../play/search';
import { thumbnailFor } from '../play/thumbnails';
import type { Tranche } from '../content/schema';
import { liquidWorkshopCopy, playCopy } from './copy';
import { Dialog } from './overlays';
import { Icon } from './primitives';
import { StackInfo } from './StackInfo';
import { chooseTheme, say, ui } from './state';

const text = (copy: { readonly fr: string; readonly en: string }) => say(copy.fr, copy.en);
/** Decorative: the title next to it names the experience. */
const thumbnail = (id: string) => {
  const src = thumbnailFor(id);
  return src
    ? h('img', {
        class: 'play-thumbnail',
        src,
        alt: '',
        width: 320,
        height: 200,
        loading: 'lazy',
        decoding: 'async',
      })
    : h('span', { class: 'play-thumbnail play-thumbnail-empty', 'aria-hidden': true });
};

const WORKSHOP_VIGNETTES = [
  { id: 'boule', title: liquidWorkshopCopy.presetBall, summary: liquidWorkshopCopy.presetBallSummary },
  { id: 'vagues', title: liquidWorkshopCopy.presetWaves, summary: liquidWorkshopCopy.presetWavesSummary },
  { id: 'jet', title: liquidWorkshopCopy.presetJet, summary: liquidWorkshopCopy.presetJetSummary },
] as const;

/** Top banner of every workshop (phase 3): the experiments are a drawer over the water, not a page in front of it. */
export function WorkshopBanner({
  title,
  currentId,
}: {
  readonly title: { readonly fr: string; readonly en: string };
  readonly currentId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const experiences = useMemo(() => loadExperiences(), []);
  const titleById = useMemo(() => new Map(experiences.map((item) => [item.id, item.title])), [experiences]);
  const groups = useMemo(
    () => byTranche(orderedSections(experiences, PREVIEW_CAPABILITIES).playable),
    [experiences],
  );
  const [question, setQuestion] = useState('');
  const [group, setGroup] = useState<Tranche | null>(null);
  const close = () => {
    setOpen(false);
    setQuestion('');
    setGroup(null);
  };
  const go = (hash: string) => {
    close();
    location.hash = hash;
  };
  // Lot 3: everything the drawer opens, searched together; `picture` is its thumbnail's, `page` what it is here.
  const entries = useMemo((): (SearchEntry & { readonly picture: string; readonly page?: string })[] => {
    const stepsOf = (journey: (typeof GUIDED_JOURNEYS)[number], locale: 'fr' | 'en') =>
      journey.steps
        .map((step) => titleById.get(step.experienceId)?.[locale] ?? step.experienceId)
        .join(' → ');
    return [
      {
        id: 'atelier',
        href: '#/atelier',
        title: liquidWorkshopCopy.workshopTitle,
        summary: liquidWorkshopCopy.workshopSummary,
        picture: 'atelier',
      },
      ...groups
        .flatMap((item) => item.definitions)
        .map((experience) => ({
          id: experience.id,
          href: `#/play/${experience.id}`,
          title: experience.title,
          summary: experience.summary,
          words: experienceWords(experience),
          picture: experience.id,
          page: experience.id,
        })),
      ...WORKSHOP_VIGNETTES.map((vignette) => ({
        id: `atelier-${vignette.id}`,
        href: `#/atelier/${vignette.id}`,
        title: vignette.title,
        summary: vignette.summary,
        picture: `atelier-${vignette.id}`,
        page: `atelier-${vignette.id}`,
      })),
      ...GUIDED_JOURNEYS.map((journey) => ({
        id: `parcours-${journey.id}`,
        href: journeyStepHref(journey.id, 0),
        title: journey.title,
        summary: { fr: stepsOf(journey, 'fr'), en: stepsOf(journey, 'en') },
        picture: journey.steps[0].experienceId,
      })),
    ];
  }, [groups, titleById]);
  const asked = question.trim() !== '',
    found = useMemo(() => searchEntries(entries, question), [entries, question]);
  const shownGroups = group ? groups.filter((item) => item.tranche === group) : groups;
  /** Neither searched nor filtered: the drawer shows all it has. */
  const whole = !asked && !group;
  const count = asked ? found.length : shownGroups.reduce((sum, item) => sum + item.definitions.length, 0);
  // P15: the banner is the page's header landmark (axe `region`): the title and the experiments button belong to it.
  // The drawer's dialog sits beside the header, not inside it (axe `landmark-banner-is-top-level`).
  return h(
    Fragment,
    null,
    h(
      'header',
      { class: 'play-experience-banner' },
      h(
        'button',
        {
          type: 'button',
          class: 'ui-button ui-quiet play-drawer-trigger',
          'aria-haspopup': 'dialog',
          'aria-label': text(liquidWorkshopCopy.experiences),
          onClick: () => setOpen(true),
        },
        h(Icon, { name: 'experiences' }),
        h('span', { class: 'play-drawer-label' }, text(liquidWorkshopCopy.experiences)),
      ),
      h('strong', null, text(title)),
    ),
    h(
      Dialog,
      {
        open,
        onClose: close,
        title: text(liquidWorkshopCopy.experiences),
        sheet: true,
        className: 'play-drawer-glass',
      },
      h(
        'div',
        { class: 'play-drawer-search', role: 'search' },
        h(
          'label',
          { class: 'play-drawer-field' },
          h(Icon, { name: 'search' }),
          h('input', {
            type: 'search',
            value: question,
            placeholder: text(playCopy.searchHint),
            'aria-label': text(playCopy.searchLabel),
            autocomplete: 'off',
            spellcheck: false,
            enterkeyhint: 'go',
            onInput: (event: Event) => {
              setQuestion((event.currentTarget as HTMLInputElement).value);
              setGroup(null);
            },
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key === 'Enter' && !event.isComposing && found.length) {
                // Closing gives the focus back to the drawer's button: the same key press would open it again.
                event.preventDefault();
                go(found[0].href);
              }
              // Escape empties the field first; the next one closes the drawer.
              if (event.key === 'Escape' && question) {
                event.preventDefault();
                event.stopPropagation();
                setQuestion('');
              }
            },
          }),
          h(
            'span',
            { class: 'play-drawer-count', role: 'status', 'aria-live': 'polite' },
            asked || group
              ? text(count === 1 ? playCopy.searchOne : playCopy.searchCount).replace('{n}', String(count))
              : '',
          ),
        ),
        h(
          'div',
          {
            class: 'play-drawer-theme play-drawer-groups',
            role: 'group',
            'aria-label': text(playCopy.searchGroups),
          },
          groups.map(({ tranche }) =>
            h(
              'button',
              {
                key: tranche,
                type: 'button',
                'aria-pressed': group === tranche,
                onClick: () => {
                  setQuestion('');
                  setGroup(group === tranche ? null : tranche);
                },
              },
              text(playCopy[`tranche${tranche}`]),
            ),
          ),
        ),
      ),
      asked &&
        (found.length
          ? h(
              'ul',
              { class: 'play-drawer-list play-drawer-found', 'aria-label': text(playCopy.searchResults) },
              found.map((entry) =>
                h(
                  'li',
                  { key: entry.id },
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-current':
                        entry.page !== undefined && entry.page === currentId ? 'page' : undefined,
                      onClick: () => go(entry.href),
                    },
                    thumbnail(entry.picture),
                    h('strong', null, text(entry.title)),
                    h('span', null, text(entry.summary)),
                  ),
                ),
              ),
            )
          : h('p', { class: 'play-drawer-empty' }, text(playCopy.searchNone))),
      whole && h(StackInfo, null),
      whole &&
        h(
          'ul',
          { class: 'play-drawer-list' },
          h(
            'li',
            { key: 'atelier' },
            h(
              'button',
              {
                type: 'button',
                'aria-current': currentId === null ? 'page' : undefined,
                onClick: () => go('#/atelier'),
              },
              thumbnail('atelier'),
              h('strong', null, text(liquidWorkshopCopy.workshopTitle)),
              h('span', null, text(liquidWorkshopCopy.workshopSummary)),
            ),
          ),
        ),
      whole &&
        GUIDED_JOURNEYS.length > 0 &&
        h(
          Fragment,
          null,
          h('h3', { class: 'play-drawer-heading', id: 'drawer-journeys' }, text(playCopy.journeySection)),
          h(
            'ul',
            { class: 'play-drawer-list play-drawer-journeys', 'aria-labelledby': 'drawer-journeys' },
            GUIDED_JOURNEYS.map((journey) =>
              h(
                'li',
                { key: journey.id },
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => go(journeyStepHref(journey.id, 0)),
                  },
                  thumbnail(journey.steps[0].experienceId),
                  h('strong', null, text(journey.title)),
                  h(
                    'span',
                    null,
                    journey.steps
                      .map((step) => {
                        const stepTitle = titleById.get(step.experienceId);
                        return stepTitle ? text(stepTitle) : step.experienceId;
                      })
                      .join(' → '),
                  ),
                ),
              ),
            ),
          ),
        ),
      // A2: the experiments in their six groups, a heading each, instead of 33 rows in a row.
      !asked &&
        shownGroups.map((group) =>
          h(
            Fragment,
            { key: group.tranche },
            h(
              'h3',
              { class: 'play-drawer-heading', id: `drawer-${group.tranche}` },
              text(playCopy[`tranche${group.tranche}`]),
            ),
            h(
              'ul',
              { class: 'play-drawer-list', 'aria-labelledby': `drawer-${group.tranche}` },
              group.definitions.map((experience) =>
                h(
                  'li',
                  { key: experience.id },
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-current': currentId === experience.id ? 'page' : undefined,
                      onClick: () => go(`#/play/${experience.id}`),
                    },
                    thumbnail(experience.id),
                    h('strong', null, text(experience.title)),
                    h('span', null, text(experience.summary)),
                  ),
                ),
              ),
            ),
          ),
        ),
      h(
        'a',
        { class: 'play-drawer-all', href: '#/play', onClick: close },
        text(liquidWorkshopCopy.allExperiences),
      ),
      // P10: three settings of the free workshop, one per force, under the experiments.
      whole && h('h3', { class: 'play-drawer-heading' }, text(liquidWorkshopCopy.workshops)),
      whole &&
        h(
          'ul',
          { class: 'play-drawer-list play-drawer-workshops' },
          WORKSHOP_VIGNETTES.map((vignette) =>
            h(
              'li',
              { key: vignette.id },
              h(
                'button',
                {
                  type: 'button',
                  'aria-current': currentId === `atelier-${vignette.id}` ? 'page' : undefined,
                  onClick: () => go(`#/atelier/${vignette.id}`),
                },
                thumbnail(`atelier-${vignette.id}`),
                h('strong', null, text(vignette.title)),
                h('span', null, text(vignette.summary)),
              ),
            ),
          ),
        ),
      // U6: one theme choice, kept out of the water: the interface stays discreet over the image either way.
      h(
        'div',
        { class: 'play-drawer-theme', role: 'group', 'aria-label': text(liquidWorkshopCopy.theme) },
        h('span', null, text(liquidWorkshopCopy.theme)),
        (['auto', 'light', 'dark'] as const).map((choice) =>
          h(
            'button',
            {
              key: choice,
              type: 'button',
              'aria-pressed': ui.theme.value === choice,
              onClick: () => chooseTheme(choice),
            },
            text(
              liquidWorkshopCopy[
                choice === 'auto' ? 'themeAuto' : choice === 'light' ? 'themeLight' : 'themeDark'
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
