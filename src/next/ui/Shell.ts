import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { ParamDef } from '../params/types';
import { params } from '../params';
import { Button } from './primitives';
import { Toolbar, toolItems, type ToolId } from './composites';
import { Dialog, Inspector, Popover } from './overlays';
import { NumberControl } from './NumberControl';
import { Preferences } from './Preferences';
import { say, ui } from './state';

export function Shell() {
  const [tool, setTool] = useState<ToolId>('stir'), [inspecting, setInspecting] = useState(false), [preferences, setPreferences] = useState(false);
  const [mobile, setMobile] = useState(matchMedia('(max-width: 760px)').matches);
  useEffect(() => { const media = matchMedia('(max-width: 760px)'), update = () => setMobile(media.matches); media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  const item = toolItems.find(item => item.id === tool)!;
  const content = h('div', { class: 'ui-stack' }, h('p', { class: 'ui-help' }, say('Les réglages testent l’interface sur une vue fixe.', 'Controls test the interface on a still view.')),
    h(NumberControl, { def: params.get(tool === 'pour' ? 'emitter.tapR' : 'tools.mR') as Extract<ParamDef, { kind: 'number' }>, store: ui.params }));
  const closeInspector = () => { setInspecting(false); document.querySelector<HTMLButtonElement>(`.ui-toolbar button[aria-pressed=true]`)?.focus(); };
  return h('main', { class: 'ui-workshop', id: 'main', tabIndex: -1 },
    h('img', { class: 'ui-scene-image', src: '/assets/boot/bassin-preview.jpg', alt: say('Vue fixe du bac de verre avec eau et canard.', 'Still view of a glass tank with water and a duck.') }),
    h('div', { class: 'ui-scene-controls' },
      h(Popover, { label: say('Scène', 'Scene') },
        h('a', { class: 'ui-button ui-quiet', href: '/?engine=next#/styleguide' }, say('Composants', 'Components')),
        h('button', { type: 'button', class: 'ui-button ui-quiet', 'data-close-popover': true, onClick: () => setPreferences(true) }, say('Préférences', 'Preferences')),
        h('a', { class: 'ui-button ui-quiet', href: '/' }, say('Atelier actuel', 'Current workshop'))),
      h('strong', null, say('Mon bassin', 'My tank')),
      h(Button, { icon: 'play', disabled: true, variant: 'quiet', label: say('Lecture indisponible : aperçu fixe', 'Playback unavailable: still preview') }),
      h(Button, { icon: 'select', variant: 'quiet', label: say('Propriétés de l’outil', 'Tool properties'), onClick: () => setInspecting(true) })),
    h('p', { class: 'ui-prototype-note' }, say('Prototype d’interface · image fixe', 'Interface prototype · still image')),
    h('div', { class: 'ui-workshop-dock' }, h(Toolbar, { value: tool, onChange: (value: ToolId) => { setTool(value); setInspecting(true); } })),
    mobile ? h(Dialog, { open: inspecting, onClose: closeInspector, title: say(item.fr, item.en), sheet: true }, content)
      : inspecting && h(Inspector, { title: say(item.fr, item.en), onClose: closeInspector }, content),
    h(Dialog, { open: preferences, onClose: () => setPreferences(false), title: say('Préférences', 'Preferences') }, h(Preferences, null)));
}
