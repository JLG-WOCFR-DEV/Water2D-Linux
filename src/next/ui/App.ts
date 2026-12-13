import { h, render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Styleguide } from './Styleguide';
import { Toast } from './overlays';
import { initializeUi, notify, say, ui } from './state';
import { PlayHome } from '../play/PlayHome';
import {
  experienceRuntime,
  experienceScene,
  experienceState,
  loadExperiences,
  pageTitle,
  routeOf,
} from '../play/model';
import { journeyRouteOf, type JourneyRoute } from '../play/journeys';
import { liquidWorkshopCopy } from './copy';
import { WorkshopBanner } from './ExperiencesDrawer';
import { productBaseScene } from '../liquid/productTank';
import { loadRuntime } from '../liquid/loadRuntime';
import type { ExperienceTool } from '../content/schema';
import { BALL_PRESET_DEPTH_METRES, WORKSHOP_PRESETS, withWaterDepth, type WorkshopPreset } from './forces';
import './tokens.css';
import './components.css';
import './pages.css';

/** O3: the engine's chunk is fetched at the same time as the workshop's, not once the workshop has mounted. */
const preloadEngine = () => void loadRuntime().catch(() => {});

function PlayExperienceRoute({
  id,
  journey = null,
}: {
  readonly id: string;
  readonly journey?: JourneyRoute | null;
}) {
  const definition = useMemo(() => loadExperiences().find((experience) => experience.id === id), [id]);
  const scene = useMemo(() => (definition ? experienceScene(definition) : null), [definition]);
  const runtime = definition ? experienceRuntime(definition) : null;
  const soon = !definition || experienceState(definition) === 'soon';
  const [LiquidWorkshop, setLiquidWorkshop] = useState<
    typeof import('./LiquidWorkshop').LiquidWorkshop | null
  >(null);
  useEffect(() => {
    if (runtime !== 'apic') return;
    let mounted = true;
    preloadEngine();
    void import('./LiquidWorkshop').then((module) => {
      if (mounted) setLiquidWorkshop(() => module.LiquidWorkshop);
    });
    return () => {
      mounted = false;
    };
  }, [runtime]);
  useEffect(() => {
    if (!definition)
      notify(
        say(
          'Expérience introuvable — retour au catalogue.',
          'Experience not found — back to the catalogue.',
        ),
      );
    if (soon) location.hash = '#/play';
  }, [definition, soon]);
  if (soon) {
    return h(PlayHome, { focusId: id });
  }
  return h(
    'div',
    null,
    h(WorkshopBanner, {
      title: definition.title,
      currentId: definition.id,
      sceneId: runtime === 'apic' && scene ? scene.id : null,
    }),
    runtime === 'apic' && scene && LiquidWorkshop
      ? h(LiquidWorkshop, {
          key: journey ? `${definition.id}:${journey.journey.id}:${journey.stepIndex}` : definition.id,
          scene,
          title: definition.title,
          tools: definition.tools,
          openingKey: definition.id,
          journey,
        })
      : h(
          'main',
          { id: 'main', tabIndex: -1, class: 'ui-workshop' },
          h(
            'div',
            { class: 'ui-water-state', role: 'status' },
            h('h1', null, say('Préparation du bassin', 'Preparing the tank')),
          ),
        ),
  );
}

/** Phase 3: the app opens on the water. A free workshop with every playable action; experiments are in the drawer. */
const FREE_TOOLS: readonly ExperienceTool[] = ['stir', 'grab', 'orbit', 'ball', 'waves', 'light', 'forces'];
/** P10: workshop vignettes of the drawer are settings of the free workshop (`#/atelier/boule`…), not scenes. */
const PRESET_TITLES = {
  boule: liquidWorkshopCopy.presetBall,
  vagues: liquidWorkshopCopy.presetWaves,
  jet: liquidWorkshopCopy.presetJet,
} as const;
function FreeWorkshopRoute({ preset }: { readonly preset: WorkshopPreset | null }) {
  const scene = useMemo(
    () =>
      preset === 'boule' ? withWaterDepth(productBaseScene(), BALL_PRESET_DEPTH_METRES) : productBaseScene(),
    [preset],
  );
  const title = preset ? PRESET_TITLES[preset] : liquidWorkshopCopy.workshopTitle;
  const [LiquidWorkshop, setLiquidWorkshop] = useState<
    typeof import('./LiquidWorkshop').LiquidWorkshop | null
  >(null);
  useEffect(() => {
    let mounted = true;
    preloadEngine();
    void import('./LiquidWorkshop').then((module) => {
      if (mounted) setLiquidWorkshop(() => module.LiquidWorkshop);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return h(
    'div',
    null,
    h(WorkshopBanner, { title, currentId: preset ? `atelier-${preset}` : null, sceneId: scene.id }),
    LiquidWorkshop
      ? h(LiquidWorkshop, {
          key: preset ?? 'free',
          scene,
          title,
          tools: FREE_TOOLS,
          preset,
          tour: preset === null,
          openingKey: preset ? `atelier-${preset}` : 'atelier',
        })
      : h(
          'main',
          { id: 'main', tabIndex: -1, class: 'ui-workshop' },
          h(
            'div',
            { class: 'ui-water-state', role: 'status' },
            h('h1', null, say('Préparation du bassin', 'Preparing the tank')),
          ),
        ),
  );
}
const freeRoute = (hash: string) =>
  hash === '' || hash === '#' || hash === '#/' || hash === '#/atelier' || presetRoute(hash) !== null;
const presetRoute = (hash: string): WorkshopPreset | null => {
  const id = /^#\/atelier\/([a-z]+)$/.exec(hash)?.[1];
  return (WORKSHOP_PRESETS as readonly string[]).includes(id ?? '') ? (id as WorkshopPreset) : null;
};

function App() {
  const [route, setRoute] = useState(location.hash);
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const locale = ui.params.locale.value;
  useEffect(() => {
    const change = () => setRoute(location.hash);
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const playRoute = routeOf(route);
  const journeyRoute = journeyRouteOf(route);
  useEffect(() => {
    if (playRoute.kind === 'experience') setReturnFocusId(playRoute.id);
    if (journeyRoute) setReturnFocusId(journeyRoute.journey.steps[journeyRoute.stepIndex].experienceId);
    if (
      (playRoute.kind === 'home' && route.startsWith('#/play/') && route !== '#/play/') ||
      (!journeyRoute && route.startsWith('#/parcours'))
    ) {
      notify(
        say(
          'Expérience introuvable — retour au catalogue.',
          'Experience not found — back to the catalogue.',
        ),
      );
      location.hash = '#/play';
    }
  }, [route]);
  // A2: the tab says where one is (« Vague solitaire · Water2D »), not the same word on every page.
  useEffect(() => {
    const preset = freeRoute(route) ? presetRoute(route) : null,
      lang = locale === 'en' ? 'en' : 'fr';
    document.title = pageTitle(
      route,
      lang,
      (preset ? PRESET_TITLES[preset] : liquidWorkshopCopy.workshopTitle)[lang],
    );
  }, [route, locale]);
  return h(
    'div',
    null,
    h(
      'a',
      {
        href: '#main',
        class: 'ui-skip',
        onClick: (event: Event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        },
      },
      say('Aller au contenu', 'Skip to content'),
    ),
    route === '#/styleguide'
      ? h(Styleguide, null)
      : freeRoute(route)
        ? h(FreeWorkshopRoute, { preset: presetRoute(route) })
        : journeyRoute
          ? h(PlayExperienceRoute, {
              id: journeyRoute.journey.steps[journeyRoute.stepIndex].experienceId,
              journey: journeyRoute,
            })
          : playRoute.kind === 'experience'
            ? h(PlayExperienceRoute, { id: playRoute.id })
            : h(PlayHome, { focusId: returnFocusId }),
    h(Toast, null),
  );
}
export function mountNextApp(): void {
  initializeUi();
  const root = document.createElement('div');
  root.id = 'next-root';
  document.body.replaceChildren(root);
  render(h(App, null), root);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('audit'))
    void import('../dev/uiAudit').then((module) => module.attachAudit());
}
