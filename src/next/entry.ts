import { h, render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Styleguide } from './ui/Styleguide';
import { Shell } from './ui/Shell';
import { Toast } from './ui/overlays';
import { initializeUi, say, ui } from './ui/state';
import './ui/tokens.css';
import './ui/components.css';
import './ui/pages.css';
import './ui/workshop.css';

function App() {
  const [route, setRoute] = useState(location.hash);
  const locale = ui.params.locale.value;
  useEffect(() => { const change = () => setRoute(location.hash); window.addEventListener('hashchange', change); return () => window.removeEventListener('hashchange', change); }, []);
  useEffect(() => { document.title = route === '#/styleguide' ? say('Water2D · Composants', 'Water2D · Components') : say('Water2D · Atelier', 'Water2D · Workshop'); }, [route, locale]);
  return h('div', null, h('a', { href: '#main', class: 'ui-skip', onClick: (event: Event) => {
    event.preventDefault(); document.getElementById('main')?.focus();
  } }, say('Aller au contenu', 'Skip to content')),
    route === '#/styleguide' ? h(Styleguide, null) : h(Shell, null), h(Toast, null));
}
initializeUi();
const root = document.createElement('div'); root.id = 'next-root'; document.body.replaceChildren(root);
render(h(App, null), root);
if (import.meta.env.DEV && new URLSearchParams(location.search).has('audit')) void import('./dev/uiAudit').then(module => module.attachAudit());
