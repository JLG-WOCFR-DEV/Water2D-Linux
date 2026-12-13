import { Fragment, h } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { PREVIEW_CAPABILITIES } from '../liquid/capabilities';
import { byTranche, loadExperiences, orderedSections } from '../play/model';
import { GUIDED_JOURNEYS, journeyStepHref } from '../play/journeys';
import { thumbnailFor } from '../play/thumbnails';
import { loadChallenges } from '../play/challenges';
import { readTierPreference, saveTierPreference, TIER_STORAGE_KEY, type LiquidTier } from '../liquid/tier';
/** Saves the quality (or clears it for automatic) and reloads, since the tier is chosen when the water is created. */
function chooseQuality(tier: LiquidTier | null): void {
  if (readTierPreference() === tier) return;
  if (tier) saveTierPreference(tier);
  else {
    try {
      localStorage.removeItem(TIER_STORAGE_KEY);
    } catch {
      /* blocked storage: stays automatic */
    }
  }
  location.reload();
}
/** P13: experiences with a challenge get a small tag in the list. */
const hasChallenge = (id: string) => loadChallenges().some((challenge) => challenge.scene === id);
import { liquidWorkshopCopy, playCopy } from './copy';
import { Dialog } from './overlays';
import { Icon } from './primitives';
import { StackInfo } from './StackInfo';
import { chooseMode, chooseTheme, say, ui, type PlayMode } from './state';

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
const MODES: readonly PlayMode[] = ['free', 'challenge'];
/** The two modes of an experience that has a challenge, as tabs in the banner: « Libre » plays without any objective
 * (no card, no measure, no praise), « Défi » brings the challenge card. Arrow keys move between the tabs. */
function ModeTabs() {
  const current = ui.mode.value;
  const keydown = (event: KeyboardEvent) => {
    const step =
      event.key === 'ArrowRight' || event.key === 'End'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'Home'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? MODES[0]
        : event.key === 'End'
          ? MODES[MODES.length - 1]
          : MODES[(MODES.indexOf(current) + step + MODES.length) % MODES.length];
    chooseMode(next);
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-mode=${next}]`)?.focus();
  };
  return h(
    'div',
    {
      class: 'play-mode-tabs',
      role: 'tablist',
      'aria-label': text(liquidWorkshopCopy.modeLabel),
      onKeyDown: keydown,
    },
    MODES.map((mode) =>
      h(
        'button',
        {
          key: mode,
          type: 'button',
          role: 'tab',
          'data-mode': mode,
          'aria-selected': mode === current,
          tabIndex: mode === current ? 0 : -1,
          onClick: () => chooseMode(mode),
        },
        mode === 'challenge' && h(Icon, { name: 'challenge' }),
        text(mode === 'free' ? liquidWorkshopCopy.modeFree : liquidWorkshopCopy.challenge),
      ),
    ),
  );
}

export function WorkshopBanner({
  title,
  currentId,
  sceneId = null,
}: {
  readonly title: { readonly fr: string; readonly en: string };
  readonly currentId: string | null;
  /** The scene shown: its challenges, when it has some, give the banner its « Libre | Défi » tabs. */
  readonly sceneId?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const experiences = useMemo(() => loadExperiences(), []);
  const titleById = useMemo(() => new Map(experiences.map((item) => [item.id, item.title])), [experiences]);
  const groups = useMemo(
    () => byTranche(orderedSections(experiences, PREVIEW_CAPABILITIES).playable),
    [experiences],
  );
  const go = (hash: string) => {
    setOpen(false);
    location.hash = hash;
  };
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
      sceneId !== null && hasChallenge(sceneId) && h(ModeTabs, null),
    ),
    h(
      Dialog,
      {
        open,
        onClose: () => setOpen(false),
        title: text(liquidWorkshopCopy.experiences),
        sheet: true,
        className: 'play-drawer-glass',
      },
      h(StackInfo, null),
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
      groups.map((group) =>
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
                  h(
                    'strong',
                    null,
                    text(experience.title),
                    hasChallenge(experience.id) &&
                      h(
                        'span',
                        { class: 'play-drawer-tag' },
                        h(Icon, { name: 'challenge' }),
                        text(liquidWorkshopCopy.challenge),
                      ),
                  ),
                  h('span', null, text(experience.summary)),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        'a',
        { class: 'play-drawer-all', href: '#/play', onClick: () => setOpen(false) },
        text(liquidWorkshopCopy.allExperiences),
      ),
      // P10: three settings of the free workshop, one per force, under the experiments.
      h('h3', { class: 'play-drawer-heading' }, text(liquidWorkshopCopy.workshops)),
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
      // P15: quality (simulation tier): automatic, light (32 k) or normal (65 k); a change reloads the water.
      h(
        'div',
        { class: 'play-drawer-theme', role: 'group', 'aria-label': text(liquidWorkshopCopy.quality) },
        h('span', null, text(liquidWorkshopCopy.quality)),
        (
          [
            ['auto', null],
            ['light', 'low'],
            ['normal', 'default'],
          ] as const
        ).map(([choice, tier]) =>
          h(
            'button',
            {
              key: choice,
              type: 'button',
              'aria-pressed': readTierPreference() === tier,
              onClick: () => {
                chooseQuality(tier);
              },
            },
            text(
              liquidWorkshopCopy[
                choice === 'auto' ? 'qualityAuto' : choice === 'light' ? 'qualityLight' : 'qualityNormal'
              ],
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
