import { h, render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Styleguide } from './Styleguide';
import { Toast } from './overlays';
import { initializeUi, say, ui } from './state';
import { PlayHome } from '../play/PlayHome';
import { experienceRuntime, experienceScene, experienceState, loadExperiences, routeOf } from '../play/model';
import { liquidWorkshopCopy } from './copy';
import { WorkshopBanner } from './ExperiencesDrawer';
import { productBaseScene } from '../liquid/productTank';
import type { ExperienceTool } from '../content/schema';
import './tokens.css';
import './components.css';
import './pages.css';

function PlayExperienceRoute({ id }: { readonly id: string }) {
  const definition = useMemo(() => loadExperiences().find(experience => experience.id === id), [id]);
  const scene = useMemo(() => definition ? experienceScene(definition) : null, [definition]);
  const runtime = definition ? experienceRuntime(definition) : null;
  const soon = !definition || experienceState(definition) === 'soon';
  const [LiquidWorkshop, setLiquidWorkshop] = useState<typeof import('./LiquidWorkshop').LiquidWorkshop | null>(null);
  useEffect(() => {
    if (runtime !== 'apic') return;
    let mounted = true;
    void import('./LiquidWorkshop').then(module => { if (mounted) setLiquidWorkshop(() => module.LiquidWorkshop); });
    return () => { mounted = false; };
  }, [runtime]);
  useEffect(() => { if (soon) location.hash = '#/play'; }, [soon]);
  if (soon) {
    return h(PlayHome, { focusId: id });
  }
  return h('div', null, h(WorkshopBanner, { title: definition.title, currentId: definition.id }), runtime === 'apic' && scene && LiquidWorkshop
      ? h(LiquidWorkshop, { scene, title: definition.title, tools: definition.tools })
      : h('main', { id: 'main', tabIndex: -1, class: 'ui-workshop' }, h('div', { class: 'ui-water-state', role: 'status' },
        h('h1', null, say('Préparation du bassin', 'Preparing the tank')))));
}

/** Phase 3: the app opens on the water. A free workshop with every playable action; experiments are in the drawer. */
const FREE_TOOLS: readonly ExperienceTool[] = ['stir', 'grab', 'orbit', 'ball', 'waves', 'gravity'];
function FreeWorkshopRoute() {
  const scene = useMemo(() => productBaseScene(), []);
  const [LiquidWorkshop, setLiquidWorkshop] = useState<typeof import('./LiquidWorkshop').LiquidWorkshop | null>(null);
  useEffect(() => {
    let mounted = true;
    void import('./LiquidWorkshop').then(module => { if (mounted) setLiquidWorkshop(() => module.LiquidWorkshop); });
    return () => { mounted = false; };
  }, []);
  return h('div', null, h(WorkshopBanner, { title: liquidWorkshopCopy.workshopTitle, currentId: null }), LiquidWorkshop
    ? h(LiquidWorkshop, { scene, title: liquidWorkshopCopy.workshopTitle, tools: FREE_TOOLS })
    : h('main', { id: 'main', tabIndex: -1, class: 'ui-workshop' }, h('div', { class: 'ui-water-state', role: 'status' },
      h('h1', null, say('Préparation du bassin', 'Preparing the tank')))));
}
const freeRoute = (hash: string) => hash === '' || hash === '#' || hash === '#/' || hash === '#/atelier';

function App() {
  const [route, setRoute] = useState(location.hash);
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const locale = ui.params.locale.value;
  useEffect(() => { const change = () => setRoute(location.hash); window.addEventListener('hashchange', change); return () => window.removeEventListener('hashchange', change); }, []);
  const playRoute = routeOf(route);
  useEffect(() => { if (playRoute.kind === 'experience') setReturnFocusId(playRoute.id); }, [route]);
  useEffect(() => { document.title = route === '#/styleguide' ? say('Water2D · Composants', 'Water2D · Components')
    : say('Water2D · Expériences', 'Water2D · Experiences'); }, [route, locale]);
  return h('div', null, h('a', { href: '#main', class: 'ui-skip', onClick: (event: Event) => {
    event.preventDefault(); document.getElementById('main')?.focus();
  } }, say('Aller au contenu', 'Skip to content')),
    route === '#/styleguide' ? h(Styleguide, null) : freeRoute(route) ? h(FreeWorkshopRoute, null)
      : playRoute.kind === 'experience' ? h(PlayExperienceRoute, { id: playRoute.id }) : h(PlayHome, { focusId: returnFocusId }), h(Toast, null));
}
export function mountNextApp(): void {
  initializeUi();
  const root = document.createElement('div'); root.id = 'next-root'; document.body.replaceChildren(root);
  render(h(App, null), root);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('audit')) void import('../dev/uiAudit').then(module => module.attachAudit());
}
