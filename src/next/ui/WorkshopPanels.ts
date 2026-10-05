import { h } from 'preact';
import { useState } from 'preact/hooks';
import type { ParamDef } from '../params/types';
import { params } from '../params';
import { createParamSearch } from '../params/search';
import { WORKSHOP_PARAMETER_IDS, type MockScene, type ObjectKind, type ObjectMaterial } from '../workshop/scene';
import type { WorkshopModel } from '../workshop/model';
import type { SavedComposition } from '../workshop/library';
import { Button, Select } from './primitives';
import { NumberControl } from './NumberControl';
import { toolItems, type ToolId } from './composites';
import { say, ui } from './state';
import { actions, actionLabel, actionKeywords, objectLabel, materialName, type ActionId } from './workshopCopy';

export function ObjectTray({ add }: { add(kind: ObjectKind): void }) {
  return h('div', { class: 'ui-stack' }, h('p', { class: 'ui-help' }, say('Choisissez un objet à poser dans le bassin.', 'Choose an object to place in the tank.')),
    h('ul', { class: 'ui-object-list' }, (['duck', 'box', 'ball'] as const).map(kind => h('li', { key: kind },
      h(Button, { onClick: () => add(kind) }, `${say('Ajouter', 'Add')} ${say({ duck: 'un canard', box: 'un cube', ball: 'une balle' }[kind], { duck: 'a duck', box: 'a cube', ball: 'a ball' }[kind])}`)))));
}
export function ParameterControl({ id, model }: { id: string; model: WorkshopModel }) {
  const def = params.get(id), locale = ui.params.locale.value;
  if (def.kind === 'number') return h(NumberControl, { def, store: model.store });
  if (def.kind === 'enum') return h(Select, { label: def.label[locale], value: model.scene.value.parameters[id] as string,
    options: def.options.map(option => ({ value: option.value, label: option.label[locale] })), onChange: value => model.updateParameters({ [id]: value }) });
  return null;
}
export function ToolProperties({ model, parameter, changed }: { model: WorkshopModel; parameter: string | null; changed(): void }) {
  const tool = model.tool.value, scene = model.scene.value, selected = scene.objects.find(object => object.id === model.selected.value);
  return h('div', { class: 'ui-stack' },
    parameter ? h(ParameterControl, { id: parameter, model }) : tool === 'stir' || tool === 'pour' ? h('div', { class: 'ui-stack' },
      h(ParameterControl, { id: 'prototype.brushRadius', model }), h(ParameterControl, { id: 'prototype.impulse', model }),
      h(Button, { onClick: () => { if (tool === 'pour') { model.pour([2, 0.8, 0]); changed(); } else model.impulse([2, 0.8, 0]); } }, say('Appliquer au centre', 'Apply at center')))
      : h('p', { class: 'ui-help' }, say('Choisissez un objet dans le bassin ou dans la liste.', 'Choose an object in the tank or in the list.')),
    tool === 'material' && h(Select, { label: say('Matière du pinceau', 'Brush material'), value: model.brushMaterial.value,
      options: (['wood', 'steel', 'rubber'] as const).map(value => ({ value, label: materialName(value) })), onChange: value => { model.brushMaterial.value = value as ObjectMaterial; } }),
    h(Select, { label: say('Objet sélectionné', 'Selected object'), value: model.selected.value ?? '',
      options: [{ value: '', label: say('Aucun', 'None') }, ...scene.objects.map((object, index) => ({ value: object.id, label: objectLabel(object, index) }))],
      onChange: value => { model.selected.value = value || null; } }),
    selected && h('div', { class: 'ui-stack' }, h(Select, { label: say('Matière de l’objet', 'Object material'), value: selected.material,
      options: (['wood', 'steel', 'rubber'] as const).map(value => ({ value, label: materialName(value) })),
      onChange: value => { model.material(selected.id, value as ObjectMaterial); changed(); } }),
      h('div', { class: 'ui-row' }, h(Button, { onClick: () => { model.move(selected.id, [selected.positionMetres[0] - 0.2, selected.positionMetres[1], 0]); changed(); } }, say('Déplacer à gauche', 'Move left')),
        h(Button, { onClick: () => { model.move(selected.id, [selected.positionMetres[0] + 0.2, selected.positionMetres[1], 0]); changed(); } }, say('Déplacer à droite', 'Move right'))),
      h(Button, { onClick: () => { model.remove(selected.id); changed(); } }, say('Retirer l’objet', 'Remove object'))),
    h(ParameterControl, { id: 'tank.water', model }), h(ParameterControl, { id: 'quality.preset', model }));
}
export function SavePanel({ scene, save, error }: { scene: MockScene; save(title: string): void; error: string | null }) {
  const [title, setTitle] = useState(scene.title), [invalid, setInvalid] = useState(false);
  return h('form', { class: 'ui-stack', noValidate: true, onSubmit: (event: Event) => { event.preventDefault(); if (!title.trim() || title.trim().length > 64) { setInvalid(true); document.getElementById('composition-title')?.focus(); return; } save(title.trim()); } },
    h('label', { for: 'composition-title' }, say('Nom de la composition', 'Composition name')),
    h('input', { id: 'composition-title', name: 'title', 'data-initial-focus': true, value: title, maxLength: 64, required: true,
      'aria-invalid': invalid, 'aria-describedby': invalid ? 'composition-title-error composition-save-help' : 'composition-save-help',
      onInput: (event: Event) => { setTitle((event.currentTarget as HTMLInputElement).value); setInvalid(false); } }),
    h('p', { id: 'composition-save-help', class: 'ui-help' }, say('Objets et réglages conservés sur cet appareil. Le mouvement de l’eau n’est pas enregistré.', 'Objects and settings are kept on this device. Water motion is not saved.')),
    invalid && h('p', { id: 'composition-title-error', class: 'ui-error', role: 'alert' }, say('Donnez un nom de 1 à 64 caractères.', 'Use a name of 1 to 64 characters.')),
    error && h('p', { class: 'ui-error', role: 'alert' }, error),
    h(Button, { type: 'submit', variant: 'primary' }, say('Enregistrer la composition', 'Save composition')));
}
export function LibraryPanel({ entries, open, fresh, error }: { entries: readonly SavedComposition[]; open(scene: MockScene): void; fresh(): void; error: string | null }) {
  return h('div', { class: 'ui-stack' }, error ? h('p', { class: 'ui-error', role: 'alert' }, error)
    : !entries.length && h('p', null, say('Aucune composition enregistrée. Enregistrez votre bassin pour le retrouver ici.', 'No saved compositions. Save your tank to find it here.')),
    h('ul', { class: 'ui-composition-list' }, entries.map(entry => h('li', { key: entry.scene.id },
      h('button', { class: 'ui-composition-entry', type: 'button', onClick: () => open(entry.scene) }, h('strong', null, entry.scene.title),
        h('span', null, `${entry.scene.objects.length} ${say('objet(s)', 'object(s)')}`))))),
    h(Button, { onClick: fresh }, actionLabel('fresh')));
}
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
export function CommandPanel({ run, tool, parameter, canUndo, canRedo }: {
  run(id: ActionId): void; tool(id: ToolId): void; parameter(id: string): void; canUndo: boolean; canRedo: boolean;
}) {
  const [query, setQuery] = useState(''), locale = ui.params.locale.value;
  const commands = (Object.keys(actions) as ActionId[]).filter(id => id !== 'palette' && (id !== 'undo' || canUndo) && (id !== 'redo' || canRedo))
    .map(id => ({ id, label: actionLabel(id), keywords: actionKeywords[id], act: () => run(id) }));
  const tools = toolItems.map(item => ({ id: `tool-${item.id}`, label: say(item.fr, item.en), keywords: `${item.fr} ${item.en}`, act: () => tool(item.id) }));
  const definitions: readonly ParamDef[] = createParamSearch(params, locale)(query).filter(def => (WORKSHOP_PARAMETER_IDS as readonly string[]).includes(def.id));
  const items: { id: string; label: string; act(): void }[] = [...commands, ...tools].filter(item => fold(`${item.label} ${item.keywords}`).includes(fold(query)))
    .concat(definitions.map(def => ({ id: def.id, label: def.label[locale], keywords: '', act: () => parameter(def.id) })));
  return h('div', { class: 'ui-stack' }, h('label', { for: 'command-query', class: 'ui-sr-only' }, say('Rechercher une commande', 'Search commands')),
    h('input', { id: 'command-query', type: 'search', 'data-initial-focus': true, autoComplete: 'off', value: query, 'aria-controls': 'command-results',
      onInput: (event: Event) => setQuery((event.currentTarget as HTMLInputElement).value), onKeyDown: (event: KeyboardEvent) => {
        if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); document.querySelector<HTMLButtonElement>('#command-results button')?.focus(); }
        if (event.key === 'Enter' && items.length) { event.preventDefault(); items[0].act(); }
      } }),
    h('ul', { id: 'command-results', class: 'ui-command-results', onKeyDown: (event: KeyboardEvent) => {
      const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button')), index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length; buttons[next].focus();
    } }, items.map(item => h('li', { key: item.id }, h(Button, { onClick: item.act }, item.label)))),
    !items.length && h('p', { role: 'status' }, say('Aucune commande trouvée.', 'No matching commands.')));
}
