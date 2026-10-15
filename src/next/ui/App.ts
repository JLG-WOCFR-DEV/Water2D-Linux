import { h, render } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Styleguide } from './Styleguide';
import { Shell } from './Shell';
import { Toast } from './overlays';
import { initializeUi, say, ui } from './state';
import { PlayHome } from '../play/PlayHome';
import { experienceRuntime, experienceScene, experienceState, loadExperiences, routeOf } from '../play/model';
import { playCopy } from './copy';
import './tokens.css';
import './components.css';
import './pages.css';
import './workshop.css';
import './water.css';

function WaterRoute() {
  const [Workshop, setWorkshop] = useState<typeof import('./WaterWorkshop').WaterWorkshop | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let mounted = true;
    void import('./WaterWorkshop').then(module => { if (mounted) setWorkshop(() => module.WaterWorkshop); })
      .catch(() => { if (mounted) setError(true); });
    return () => { mounted = false; };
  }, []);
  return Workshop ? h(Workshop, null) : h('main', { id: 'main', tabIndex: -1, class: 'ui-workshop' },
    h('div', { class: 'ui-water-state', role: error ? 'alert' : 'status' },
      h('h1', null, error ? say('Le bassin n’a pas pu s’ouvrir', 'The tank could not open') : say('Préparation du bassin', 'Preparing the tank')),
      error && h('a', { class: 'ui-button', href: '/?engine=next#/prototype' }, say('Ouvrir l’atelier CPU', 'Open CPU workshop'))));
}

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
  return h('div', null, h('div', { class: 'play-experience-banner' },
    h('a', { href: '#/play' }, say(playCopy.backToExperiences.fr, playCopy.backToExperiences.en)),
    h('strong', null, say(definition.title.fr, definition.title.en))), runtime === 'apic' && scene && LiquidWorkshop
      ? h(LiquidWorkshop, { scene, title: definition.title, tools: definition.tools })
      : runtime === 'apic'
        ? h('main', { id: 'main', tabIndex: -1, class: 'ui-workshop' }, h('div', { class: 'ui-water-state', role: 'status' },
          h('h1', null, say('Préparation du bassin', 'Preparing the tank'))))
        : h(WaterRoute, null));
}

function App() {
  const [route, setRoute] = useState(location.hash);
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const locale = ui.params.locale.value;
  useEffect(() => { const change = () => setRoute(location.hash); window.addEventListener('hashchange', change); return () => window.removeEventListener('hashchange', change); }, []);
  const playRoute = routeOf(route);
  useEffect(() => { if (playRoute.kind === 'experience') setReturnFocusId(playRoute.id); }, [route]);
  useEffect(() => { document.title = route === '#/styleguide' ? say('Water2D · Composants', 'Water2D · Components')
    : playRoute.kind === 'home' || playRoute.kind === 'experience' ? say('Water2D · Expériences', 'Water2D · Experiences') : say('Water2D · Atelier', 'Water2D · Workshop'); }, [route, locale, playRoute.kind]);
  return h('div', null, h('a', { href: '#main', class: 'ui-skip', onClick: (event: Event) => {
    event.preventDefault(); document.getElementById('main')?.focus();
  } }, say('Aller au contenu', 'Skip to content')),
    route === '#/styleguide' ? h(Styleguide, null) : route === '#/water' ? h(WaterRoute, null)
      : playRoute.kind === 'home' ? h(PlayHome, { focusId: returnFocusId }) : playRoute.kind === 'experience' ? h(PlayExperienceRoute, { id: playRoute.id }) : h(Shell, null), h(Toast, null));
}
/** Importing a shared chunk must not initialize a UI on the historical route. */
export function mountNextApp(): void {
  initializeUi();
  const root = document.createElement('div'); root.id = 'next-root'; document.body.replaceChildren(root);
  render(h(App, null), root);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('audit')) void import('../dev/uiAudit').then(module => module.attachAudit());
}
