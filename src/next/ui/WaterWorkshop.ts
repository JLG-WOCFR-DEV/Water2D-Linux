import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { WaterRuntime, type WaterStatus, type WaterTool } from '../water/runtime';
import { Button, Icon, Select, Switch } from './primitives';
import { Dialog, Inspector, Popover } from './overlays';
import { Preferences } from './Preferences';
import { say } from './state';
import { navigationIndex } from './navigation';
import { GravityControls } from './GravityControls';
import { Tabs } from './composites';
import type { GravityField, SceneDoc4 } from '../scene-v2';
import { validateSceneDoc4 } from '../scene-v2';
import { params } from '../params';
import { freshPreviewGravityScene, readPreviewGravityScene, writePreviewGravityScene } from '../water/previewGravityScene';

const tools = [
  { id: 'stir', icon: 'waves', fr: 'Agiter', en: 'Stir' },
  { id: 'grab', icon: 'hand', fr: 'Saisir', en: 'Grab' },
  { id: 'orbit', icon: 'select', fr: 'Vue', en: 'View' },
] as const;
const empty: WaterStatus = { phase: 'loading', count: 0, bodies: 0, seconds: 0, held: false, piston: 0 };

export function WaterWorkshop() {
  const canvas = useRef<HTMLCanvasElement>(null), runtime = useRef<WaterRuntime | null>(null);
  const [loadedScene] = useState(() => readPreviewGravityScene({ getItem: key => localStorage.getItem(key) }));
  const [scene, setScene] = useState<SceneDoc4>(() => loadedScene.ok ? loadedScene.value : freshPreviewGravityScene());
  const sceneRef = useRef(scene);
  const [saveBlocked, setSaveBlocked] = useState(!loadedScene.ok && loadedScene.code !== 'faulted');
  const [storageProblem, setStorageProblem] = useState<'unreadable' | 'unavailable' | null>(loadedScene.ok ? null
    : loadedScene.code === 'faulted' ? 'unavailable' : 'unreadable');
  const [selectedGravityId, setSelectedGravityId] = useState(scene.gravityFields[0]?.id ?? '');
  const [propertyTab, setPropertyTab] = useState(scene.gravityFields.length ? 'gravity' : 'water');
  const [status, setStatus] = useState(empty), [retry, setRetry] = useState(0), [tool, setTool] = useState<WaterTool>('stir');
  const [running, setRunning] = useState(true), [waves, setWaves] = useState(false), [amplitude, setAmplitude] = useState(12), [frequency, setFrequency] = useState(0.4);
  const [density, setDensity] = useState('0.45'), [panel, setPanel] = useState<'water' | 'preferences' | null>(null), [mobile, setMobile] = useState(false);
  useEffect(() => {
    let mounted = true; const instance = new WaterRuntime(canvas.current!, next => { if (mounted) setStatus(next); });
    runtime.current = instance; setStatus(empty); setRunning(true); setWaves(false); setTool('stir');
    setDensity('0.45'); setAmplitude(12); setFrequency(0.4);
    instance.setGravityFields(sceneRef.current.gravityFields);
    const observer = new ResizeObserver(() => instance.resize()); observer.observe(canvas.current!);
    let detachAudit: (() => void) | undefined;
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('audit'))
      void import('../dev/waterAudit').then(module => { if (mounted) detachAudit = module.attachWaterAudit(instance); });
    void instance.start();
    return () => { mounted = false; detachAudit?.(); observer.disconnect(); instance.dispose(); if (runtime.current === instance) runtime.current = null; };
  }, [retry]);
  useEffect(() => {
    const query = matchMedia('(max-width: 760px)'), update = () => setMobile(query.matches); update();
    query.addEventListener('change', update); return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => { if (status.density !== undefined) setDensity(String(status.density)); }, [status.density]);
  const ready = status.phase === 'ready';
  const choose = (next: WaterTool) => { setTool(next); runtime.current?.setTool(next); };
  const pause = () => { runtime.current?.setRunning(!running); setRunning(!running); };
  const wave = (next: boolean) => { setWaves(next); runtime.current?.setWaves(next); };
  const writeScene = (candidate: SceneDoc4) => {
    const saved = writePreviewGravityScene({ setItem: (key, value) => localStorage.setItem(key, value) }, candidate);
    setStorageProblem(saved.ok ? null : 'unavailable');
    if (saved.ok) setSaveBlocked(false);
  };
  const changeGravity = (fields: readonly GravityField[]) => {
    const accepted = validateSceneDoc4({ ...sceneRef.current, gravityFields: fields }, params);
    if (!accepted.ok) { setStorageProblem('unavailable'); return; }
    try { runtime.current?.setGravityFields(accepted.value.gravityFields); }
    catch { setStorageProblem('unavailable'); return; }
    sceneRef.current = accepted.value; setScene(accepted.value);
    if (!saveBlocked) writeScene(accepted.value);
  };
  const waterProperties = h('div', { class: 'ui-stack' },
    h('p', { class: 'ui-help' }, say('Une balle légère flotte. Une balle dense s’enfonce. Saisissez-la puis relâchez votre geste pour la lancer.', 'A light ball floats. A dense ball sinks. Grab it and release your gesture to throw it.')),
    h(Select, { label: say('Densité de la balle sélectionnée', 'Selected ball density'), value: density, disabled: !ready,
      options: [{ value: '0.45', label: say('Légère · flotte', 'Light · floats') }, { value: '1', label: say('Comme l’eau', 'Like water') }, { value: '2.8', label: say('Dense · coule', 'Dense · sinks') }],
      onChange: value => { setDensity(value); runtime.current?.setDensity(Number(value)); } }),
    h(Button, { disabled: !ready || !status.bodies, onClick: () => runtime.current?.liftBall() }, say('Remonter la balle', 'Lift the ball')),
    h(Switch, { label: say('Vagues au piston', 'Piston waves'), checked: waves, disabled: !ready, onChange: wave }),
    h('label', { class: 'ui-water-range', for: 'water-amplitude' }, h('span', null, say('Amplitude', 'Amplitude')), h('output', { for: 'water-amplitude' }, `${amplitude} %`)),
    h('input', { id: 'water-amplitude', type: 'range', min: 0, max: 20, step: 1, value: amplitude, disabled: !ready,
      onInput: (event: Event) => { const value = Number((event.currentTarget as HTMLInputElement).value); setAmplitude(value); if (runtime.current) runtime.current.amplitude = value; } }),
    h('label', { class: 'ui-water-range', for: 'water-frequency' }, h('span', null, say('Fréquence', 'Frequency')), h('output', { for: 'water-frequency' }, `${frequency.toFixed(1)} Hz`)),
    h('input', { id: 'water-frequency', type: 'range', min: 0.1, max: 1, step: 0.1, value: frequency, disabled: !ready,
      onInput: (event: Event) => { const value = Number((event.currentTarget as HTMLInputElement).value); setFrequency(value); if (runtime.current) runtime.current.frequency = value; } }),
    h(Button, { disabled: !ready, onClick: () => runtime.current?.impulse() }, say('Créer une vague', 'Make a wave')),
    h('p', { class: 'ui-help' }, say('En pause, une impulsion attend la reprise. L’amplitude règle le mouvement de la paroi, sans ajouter d’eau.', 'While paused, an impulse waits for resume. Amplitude controls wall motion without adding water.')),
    h('p', { class: 'ui-help' }, say('Le couplage entre les balles et l’eau reste approché. Débordement et mélanges sont les prochains incréments.', 'Coupling between balls and water remains approximate. Spills and mixtures are upcoming increments.')));
  const gravityProperties = h('div', { class: 'ui-stack' },
    h(GravityControls, { fields: scene.gravityFields, selectedId: selectedGravityId,
      select: setSelectedGravityId, change: changeGravity, disabled: !ready }),
    storageProblem && h('div', { class: 'ui-gravity-storage', role: 'status' },
      h('p', { class: 'ui-error' }, storageProblem === 'unreadable'
        ? say('La scène enregistrée est illisible ou incompatible. Elle est conservée ; les changements restent temporaires.',
          'The saved scene is unreadable or incompatible. It is preserved; changes are temporary.')
        : say('Enregistrement local indisponible. Les changements restent actifs pour cette session.',
          'Local saving is unavailable. Changes remain active for this session.')),
      h(Button, { onClick: () => writeScene(sceneRef.current) }, saveBlocked
        ? say('Remplacer la scène illisible', 'Replace unreadable scene')
        : say('Réessayer l’enregistrement', 'Retry saving'))));
  const properties = h(Tabs, { label: say('Propriétés du bassin', 'Tank properties'),
    items: [{ id: 'water', label: say('Balles et vagues', 'Balls and waves'), content: waterProperties },
      { id: 'gravity', label: say('Gravité', 'Gravity'), content: gravityProperties }],
    value: propertyTab, onChange: setPropertyTab });
  const closePanel = () => { setPanel(null); document.getElementById('water-properties')?.focus(); };
  return h('main', { class: 'ui-workshop ui-live-water', id: 'main', tabIndex: -1 },
    h('h1', { class: 'ui-sr-only' }, say('Eau, balles, vagues et gravité', 'Water, balls, waves and gravity')),
    h('canvas', { ref: canvas, class: 'ui-water-canvas', tabIndex: 0, role: 'img', 'aria-label': say('Bassin 3D interactif', 'Interactive 3D tank'),
      'aria-describedby': 'water-help water-summary' }, say('Utilisez les commandes et les touches fléchées pour manipuler le bassin.', 'Use the controls and arrow keys to interact with the tank.')),
    h('div', { class: 'ui-gravity-overlay', 'aria-hidden': 'true' }, status.gravityMarkers?.map(marker =>
      h('div', { key: marker.id, class: `ui-gravity-zone${marker.id === selectedGravityId ? ' is-selected' : ''}`,
        'data-kind': marker.kind,
        style: { left: `${marker.x}px`, top: `${marker.y}px`,
          width: `${marker.radius * 2}px`, height: `${marker.radius * 2}px` } }))),
    h('p', { id: 'water-summary', class: 'ui-sr-only', role: 'status', 'aria-live': 'polite' }, status.phase === 'fault' ? say('Simulation arrêtée.', 'Simulation stopped.')
      : ready ? `${status.bodies} ${status.bodies === 1 ? say('balle', 'ball') : say('balles', 'balls')}. ${status.held ? say('Balle saisie.', 'Ball held.') : say('Aucune balle saisie.', 'No ball held.')}` : say('Préparation du bassin.', 'Preparing the tank.')),
    h('p', { id: 'water-help', class: 'ui-water-help' }, tool === 'grab' ? say('Saisissez une balle et relâchez pour lancer. Au clavier : Entrée, flèches, puis Entrée.', 'Grab a ball and release to throw. Keyboard: Enter, arrows, then Enter.')
      : tool === 'orbit' ? say('Glissez pour tourner autour du bac. La molette rapproche la vue.', 'Drag to orbit the tank. Scroll to zoom.')
        : say('Glissez sur l’eau pour l’agiter, ou saisissez une balle. Clic droit : tourner la vue.', 'Drag the water to stir, or grab a ball. Right click: orbit the view.')),
    h('div', { class: 'ui-scene-controls' }, h(Popover, { label: say('Scène', 'Scene') },
      h('button', { type: 'button', class: 'ui-button ui-quiet', 'data-close-popover': true, disabled: !ready,
        onClick: () => { runtime.current?.reset(); setWaves(false); } }, say('Recommencer', 'Restart')),
      h('button', { type: 'button', class: 'ui-button ui-quiet', 'data-close-popover': true, onClick: () => setPanel('preferences') }, say('Préférences', 'Preferences')),
      h('a', { class: 'ui-button ui-quiet', href: '/?engine=next#/prototype' }, say('Compositions CPU', 'CPU compositions')),
      h('a', { class: 'ui-button ui-quiet', href: '/' }, say('Atelier actuel', 'Current workshop'))),
      h('strong', null, say('Eau et vagues', 'Water and waves')),
      h(Button, { icon: running ? 'pause' : 'play', variant: 'quiet', label: running ? say('Mettre en pause', 'Pause') : say('Reprendre', 'Resume'), disabled: !ready, onClick: pause }),
      h(Button, { id: 'water-properties', icon: 'select', variant: 'quiet', label: say('Propriétés du bassin', 'Tank properties'), onClick: () => setPanel(panel === 'water' ? null : 'water') })),
    h('div', { class: 'ui-workshop-dock' }, h('div', { class: 'ui-toolbar', role: 'toolbar', 'aria-label': say('Outils du bassin', 'Tank tools'),
      onKeyDown: (event: KeyboardEvent) => {
        const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button')).filter(button => !button.disabled);
        const current = buttons.indexOf(event.target as HTMLButtonElement), next = navigationIndex(event.key, current, buttons.length);
        if (next === null || current < 0) return; event.preventDefault(); buttons[next].focus();
        if (next < tools.length) choose(tools[next].id);
      } }, tools.map(item => h('button', { key: item.id, type: 'button', 'aria-pressed': tool === item.id, disabled: !ready,
      'aria-label': say(item.fr, item.en), onClick: () => choose(item.id) }, h(Icon, { name: item.icon }), h('span', { class: 'ui-tool-label' }, say(item.fr, item.en)))),
      h('button', { type: 'button', disabled: !ready || status.bodies >= 8, onClick: () => runtime.current?.addBall(), 'aria-label': say('Ajouter une balle', 'Add a ball') },
        h(Icon, { name: 'plus' }), h('span', { class: 'ui-tool-label' }, say('Balle', 'Ball'))),
      h('button', { type: 'button', disabled: !ready, 'aria-pressed': waves, onClick: () => wave(!waves), 'aria-label': say('Vagues au piston', 'Piston waves') },
        h(Icon, { name: 'waves' }), h('span', { class: 'ui-tool-label' }, say('Vagues', 'Waves'))))),
    status.phase !== 'ready' && h('div', { class: 'ui-water-state', role: status.phase === 'fault' ? 'alert' : 'status' },
      h('h2', null, status.phase === 'fault' ? say('Le bassin s’est arrêté', 'The tank stopped') : say('Préparation du bassin', 'Preparing the tank')),
      h('p', null, status.phase === 'fault' ? say('Le GPU n’est pas disponible ou a interrompu la simulation. Vous pouvez réessayer ou ouvrir l’atelier CPU.', 'The GPU is unavailable or stopped the simulation. Retry or open the CPU workshop.')
        : say('L’eau et ses reflets seront prêts dans un instant.', 'The water and its reflections will be ready shortly.')),
      status.phase === 'fault' && h('div', { class: 'ui-row' }, h(Button, { onClick: () => setRetry(retry + 1) }, say('Réessayer', 'Retry')),
        h('a', { class: 'ui-button ui-secondary', href: '/?engine=next#/prototype' }, say('Ouvrir l’atelier CPU', 'Open CPU workshop')))),
    !mobile && panel === 'water' && h(Inspector, { title: say('Propriétés du bassin', 'Tank properties'), onClose: closePanel }, properties),
    h(Dialog, { open: panel === 'preferences' || mobile && panel === 'water', onClose: closePanel, title: panel === 'preferences' ? say('Préférences', 'Preferences') : say('Propriétés du bassin', 'Tank properties'), sheet: mobile },
      panel === 'preferences' ? h(Preferences, null) : mobile && panel === 'water' ? properties : null));
}
