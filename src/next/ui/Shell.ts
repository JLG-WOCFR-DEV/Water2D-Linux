import { h, type ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { WorkshopModel } from '../workshop/model';
import { createScene, freezeScene, type MockScene, type ObjectKind } from '../workshop/scene';
import { readLibrary, saveComposition, type SavedComposition, type StoragePort } from '../workshop/library';
import { Button } from './primitives';
import { Toolbar, toolItems, type ToolId } from './composites';
import { Dialog, Inspector, Popover } from './overlays';
import { Preferences } from './Preferences';
import { WorkshopCanvas } from './WorkshopCanvas';
import { CommandPanel, LibraryPanel, ObjectTray, SavePanel, ToolProperties } from './WorkshopPanels';
import { actionLabel, objectLabel, type ActionId } from './workshopCopy';
import { notify, say, ui } from './state';

type Modal = 'tray' | 'inspector' | 'save' | 'library' | 'palette' | 'preferences' | 'discard' | null;
const storage: StoragePort = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) };
const freshScene = () => createScene(`scene-${crypto.randomUUID()}`, say('Mon bassin', 'My tank'));
export function Shell() {
  const [model] = useState(() => new WorkshopModel(freshScene(), ui.params));
  const [modal, setModal] = useState<Modal>(null), [inspecting, setInspecting] = useState(false), [tray, setTray] = useState(false);
  const [parameter, setParameter] = useState<string | null>(null), [entries, setEntries] = useState<readonly SavedComposition[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null), [fault, setFault] = useState(false), [pending, setPending] = useState<MockScene | null>(null);
  const [mobile, setMobile] = useState(matchMedia('(max-width: 760px), (max-height: 480px)').matches);
  const scene = model.scene.value, tool = model.tool.value, selected = model.selected.value, locale = ui.params.locale.value;
  const selectedObject = scene.objects.find(object => object.id === selected), toolItem = toolItems.find(item => item.id === tool)!;
  useEffect(() => { const media = matchMedia('(max-width: 760px), (max-height: 480px)'), update = () => setMobile(media.matches);
    media.addEventListener('change', update); return () => media.removeEventListener('change', update); }, []);
  useEffect(() => () => model.dispose(), [model]);
  useLayoutEffect(() => { if (modal) {
    const dialog = document.querySelector<HTMLDialogElement>('dialog[open]');
    (dialog?.querySelector<HTMLElement>('[data-initial-focus]') ?? dialog?.querySelector<HTMLElement>('button, input, select'))?.focus();
  } }, [modal]);
  useLayoutEffect(() => { if (tray && !mobile) document.querySelector<HTMLButtonElement>('.ui-object-tray .ui-object-list button')?.focus(); }, [tray, mobile]);
  const changed = () => notify(say('Composition modifiée.', 'Composition changed.'));
  const closeModal = () => { setModal(null); setPending(null); };
  const properties = () => { setTray(false); setParameter(null); if (mobile) setModal('inspector'); else setInspecting(true); };
  const openScene = (next: MockScene) => {
    if (model.dirty.peek()) { setPending(next); setModal('discard'); }
    else { model.open(next); setModal(null); setInspecting(false); setTray(false); notify(say('Composition ouverte.', 'Composition opened.')); }
  };
  const library = () => { const result = readLibrary(storage); setEntries(result.ok ? result.value : []);
    setStorageError(result.ok ? null : say('Bibliothèque inaccessible. Les données existantes sont conservées.', 'Library unavailable. Existing data is preserved.')); setModal('library'); };
  const run = (id: ActionId) => {
    if (id === 'library') library(); else if (id === 'fresh') openScene(freshScene());
    else if (id === 'save') { setStorageError(null); setModal('save'); }
    else if (id === 'undo' || id === 'redo') { if (model[id]()) notify(say(id === 'undo' ? 'Modification annulée.' : 'Modification rétablie.', id === 'undo' ? 'Edit undone.' : 'Edit redone.')); setModal(null); }
    else setModal(id);
  };
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.key.toLowerCase() === 'k') { event.preventDefault(); setModal('palette'); return; }
      if ((event.target as HTMLElement).closest('input, textarea, select, [contenteditable=true]')) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); run('save'); }
      else if (event.key.toLowerCase() === 'z') { event.preventDefault(); run(event.shiftKey ? 'redo' : 'undo'); }
      else if (event.key.toLowerCase() === 'y') { event.preventDefault(); run('redo'); }
    };
    const unloading = (event: BeforeUnloadEvent) => { if (model.dirty.peek()) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('keydown', keyboard); window.addEventListener('beforeunload', unloading);
    return () => { window.removeEventListener('keydown', keyboard); window.removeEventListener('beforeunload', unloading); };
  }, [model, locale]);
  const add = (kind: ObjectKind) => { if (model.add(kind)) { setModal(null); setTray(false); if (!mobile) document.querySelector<HTMLButtonElement>('.ui-toolbar button[aria-pressed=true]')?.focus(); changed(); }
    else notify(say('Le prototype accepte jusqu’à 32 objets.', 'The prototype supports up to 32 objects.')); };
  const chooseTool = (value: ToolId) => { model.tool.value = value; setParameter(null); };
  const activateTool = (value: ToolId) => { if (value === 'add') { setInspecting(false); if (mobile) setModal('tray'); else setTray(true); } };
  const propertyContent = h(ToolProperties, { model, parameter, changed });
  let content: ComponentChildren = null, title = '';
  if (modal === 'tray') { title = say('Ajouter un objet', 'Add an object'); content = h(ObjectTray, { add }); }
  if (modal === 'inspector') { title = say(toolItem.fr, toolItem.en); content = propertyContent; }
  if (modal === 'preferences') { title = actionLabel('preferences'); content = h(Preferences, null); }
  if (modal === 'library') { title = say('Compositions enregistrées', 'Saved compositions'); content = h(LibraryPanel, { entries, error: storageError, open: openScene, fresh: () => openScene(freshScene()) }); }
  if (modal === 'save') { title = say('Enregistrer la composition', 'Save composition'); content = h(SavePanel, { scene, error: storageError, save: name => {
    const candidate = freezeScene({ ...model.scene.peek(), title: name }), result = saveComposition(storage, candidate, Date.now());
    if (result.ok) { model.markSaved(name); setEntries(result.value); setModal(null); notify(say('Composition enregistrée sur cet appareil.', 'Composition saved on this device.')); }
    else setStorageError(say('Enregistrement impossible. La composition reste ouverte et les données précédentes sont conservées.', 'Unable to save. The composition stays open and previous data is preserved.'));
  } }); }
  if (modal === 'palette') { title = actionLabel('palette'); content = h(CommandPanel, { run, canUndo: model.canUndo.value, canRedo: model.canRedo.value,
    tool: id => { chooseTool(id); setModal(null); activateTool(id); }, parameter: id => { setParameter(id); if (mobile) setModal('inspector'); else { setModal(null); setInspecting(true); } } }); }
  if (modal === 'discard') { title = say('Ouvrir une autre composition ?', 'Open another composition?'); content = h('div', { class: 'ui-stack' },
    h('p', null, say('Les modifications non enregistrées de ce bassin seront abandonnées.', 'Unsaved changes in this tank will be discarded.')),
    h(Button, { variant: 'primary', onClick: () => { if (pending) model.open(pending); closeModal(); setTray(false); setInspecting(false); } }, say('Abandonner et ouvrir', 'Discard and open')),
    h(Button, { onClick: closeModal }, say('Garder ce bassin', 'Keep this tank'))); }
  return h('main', { class: 'ui-workshop', id: 'main', tabIndex: -1 }, h('h1', { class: 'ui-sr-only' }, scene.title),
    h(WorkshopCanvas, { model, onSelect: properties, onEdit: changed, onFault: () => { model.running.value = false; setFault(true); } }),
    h('p', { id: 'workshop-keyboard', class: 'ui-sr-only' }, say('Dans le bassin : flèches pour déplacer le geste, Entrée ou Espace pour appliquer l’outil. Tab pour sortir.', 'In the tank: arrows move the gesture, Enter or Space applies the tool. Tab leaves the tank.')),
    h('p', { id: 'workshop-summary', class: 'ui-sr-only' }, `${scene.title}. ${scene.objects.length} ${say('objet(s)', 'object(s)')}. ${selectedObject ? objectLabel(selectedObject, scene.objects.indexOf(selectedObject)) : say('Aucune sélection.', 'No selection.')}`),
    h('div', { class: 'ui-scene-controls', 'data-chrome': true }, h(Popover, { label: say('Scène', 'Scene') },
      (['save', 'library', 'fresh', 'undo', 'redo', 'preferences'] as const).map(id => h('button', { key: id, type: 'button', class: 'ui-button ui-quiet', 'data-close-popover': true,
        disabled: id === 'undo' && !model.canUndo.value || id === 'redo' && !model.canRedo.value, onClick: () => run(id) }, actionLabel(id))),
      h('a', { class: 'ui-button ui-quiet', href: '/?engine=next#/water' }, say('Eau, balles et vagues · GPU', 'Water, balls and waves · GPU')),
      h('a', { class: 'ui-button ui-quiet', href: '/?engine=next#/styleguide' }, say('Composants', 'Components')), h('a', { class: 'ui-button ui-quiet', href: '/' }, say('Atelier actuel', 'Current workshop'))),
      h('div', { class: 'ui-scene-title' }, h('strong', { title: scene.title }, scene.title, model.dirty.value && h('span', { 'aria-label': say('Modifications non enregistrées', 'Unsaved changes') }, ' *')),
        h('p', { class: 'ui-mock-note', 'data-chrome': true }, say('Prototype interactif · CPU', 'Interactive prototype · CPU'))),
      h(Button, { icon: model.running.value ? 'pause' : 'play', variant: 'quiet', label: model.running.value ? say('Mettre en pause', 'Pause') : say('Reprendre', 'Resume'), disabled: fault,
        onClick: () => { model.running.value = !model.running.peek(); } }),
      h(Button, { icon: 'select', variant: 'quiet', label: say('Propriétés', 'Properties'), onClick: properties }),
      h(Button, { icon: 'search', variant: 'quiet', label: say('Commandes (⌘K ou Ctrl+K)', 'Commands (⌘K or Ctrl+K)'), onClick: () => setModal('palette') })),
    h('div', { class: 'ui-workshop-dock', 'data-chrome': true }, h(Toolbar, { value: tool, onChange: chooseTool, onActivate: activateTool })),
    !mobile && tray && h('aside', { class: 'ui-object-tray', 'aria-label': say('Ajouter un objet', 'Add an object') },
      h('header', { class: 'ui-panel-heading' }, h('h2', null, say('Ajouter un objet', 'Add an object')), h(Button, { icon: 'close', variant: 'quiet', label: say('Fermer les objets', 'Close objects'), onClick: () => { setTray(false); document.querySelector<HTMLButtonElement>('.ui-toolbar button[aria-pressed=true]')?.focus(); } })),
      h('div', { class: 'ui-panel-content' }, h(ObjectTray, { add }))),
    !mobile && inspecting && h(Inspector, { title: say(toolItem.fr, toolItem.en), onClose: () => { setInspecting(false); document.querySelector<HTMLButtonElement>('.ui-toolbar button[aria-pressed=true]')?.focus(); } }, propertyContent),
    fault && h('div', { class: 'ui-workshop-error', role: 'alert' }, h('p', null, say('La démonstration s’est arrêtée. Votre composition reste disponible pour enregistrement.', 'The demonstration stopped. Your composition remains available to save.')), h(Button, { onClick: () => run('save') }, actionLabel('save'))),
    h(Dialog, { open: modal !== null, onClose: closeModal, title, sheet: mobile && (modal === 'tray' || modal === 'inspector'),
      returnFocus: !mobile && inspecting && parameter ? () => document.querySelector<HTMLElement>('.ui-inspector input, .ui-inspector select') : undefined }, content));
}
