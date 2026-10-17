import { h } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { PREVIEW_CAPABILITIES } from '../liquid/capabilities';
import { loadExperiences, orderedSections } from '../play/model';
import { liquidWorkshopCopy } from './copy';
import { Dialog } from './overlays';
import { Icon } from './primitives';
import { say } from './state';

const text = (copy: { readonly fr: string; readonly en: string }) => say(copy.fr, copy.en);

/** Top banner of every workshop (phase 3): the experiments are a drawer over the water, not a page in front of it. */
export function WorkshopBanner({ title, currentId }: { readonly title: { readonly fr: string; readonly en: string }; readonly currentId: string | null }) {
  const [open, setOpen] = useState(false);
  const playable = useMemo(() => orderedSections(loadExperiences(), PREVIEW_CAPABILITIES).playable, []);
  const go = (hash: string) => { setOpen(false); location.hash = hash; };
  return h('div', { class: 'play-experience-banner' },
    h('button', { type: 'button', class: 'ui-button ui-quiet play-drawer-trigger', 'aria-haspopup': 'dialog', onClick: () => setOpen(true) },
      h(Icon, { name: 'experiences' }), text(liquidWorkshopCopy.experiences)),
    h('strong', null, text(title)),
    h(Dialog, { open, onClose: () => setOpen(false), title: text(liquidWorkshopCopy.experiences), sheet: true },
      h('ul', { class: 'play-drawer-list' },
        h('li', { key: 'atelier' }, h('button', { type: 'button', 'aria-current': currentId === null ? 'page' : undefined, onClick: () => go('#/atelier') },
          h('strong', null, text(liquidWorkshopCopy.workshopTitle)))),
        playable.map(experience => h('li', { key: experience.id }, h('button', { type: 'button',
          'aria-current': currentId === experience.id ? 'page' : undefined, onClick: () => go(`#/play/${experience.id}`) },
        h('strong', null, text(experience.title)), h('span', null, text(experience.summary)))))),
      h('a', { class: 'play-drawer-all', href: '#/play', onClick: () => setOpen(false) }, text(liquidWorkshopCopy.allExperiences))));
}
