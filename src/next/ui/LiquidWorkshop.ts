import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ExperienceTool, SolidDef } from '../content/schema';
import solidsDocument from '../content/solids.json';
import type { ToolPointerEvent } from '../contracts/tools';
import { LIQUID_LIMITS, type LiquidCapability, type LiquidStatus, type LiquidTool, type PlaybackRate, type TimeControl } from '../liquid/api';
import { LiquidRuntime } from '../liquid/runtime';
import type { I18n } from '../params/types';
import type { SceneDoc4 } from '../scene-v2/types';
import { BodyInspector } from './BodyInspector';
export { selectionView } from './BodyInspector';
import { Loading } from './Loading';
import { inspectorCopy, liquidWorkshopCopy } from './copy';
import { Dialog, Inspector } from './overlays';
import { Icon } from './primitives';
import { notify, say } from './state';
import './liquidWorkshop.css';

export const GRAVITY_PRESETS = [
  { id: 'earth', gravity: [0, -9.81, 0] as const, copy: 'earth' },
  { id: 'moon', gravity: [0, -1.62, 0] as const, copy: 'moon' },
  { id: 'weightless', gravity: [0, 0, 0] as const, copy: 'weightless' },
  { id: 'inverted', gravity: [0, 9.81, 0] as const, copy: 'inverted' },
] as const;
export type GravityPresetId = typeof GRAVITY_PRESETS[number]['id'];

export type LiquidWorkshopTool = 'stir' | 'grab' | 'orbit' | 'ball' | 'waves' | 'gravity' | 'pause' | 'rate';
type PointerTool = LiquidTool;
const RATES: readonly PlaybackRate[] = [1, 0.5, 0.25, 0.1];
const solids = solidsDocument.solids as readonly SolidDef[];
const pin = solids.find(material => material.id === 'pin');
const TOOL_HINTS = { stir: 'stirHint', grab: 'grabHint', orbit: 'orbitHint', ball: 'ballHint', waves: 'waveHint',
  gravity: 'gravityHint', pause: 'pauseHint', rate: 'speedHint' } as const satisfies Record<LiquidWorkshopTool, keyof typeof liquidWorkshopCopy>;

export function workshopHint(tool: LiquidWorkshopTool): I18n { return liquidWorkshopCopy[TOOL_HINTS[tool]]; }

export function nextRate(rate: PlaybackRate): PlaybackRate {
  return RATES[(RATES.indexOf(rate) + 1) % RATES.length];
}

export function visibleTools(capabilities: readonly LiquidCapability[], tools: readonly ExperienceTool[]): readonly LiquidWorkshopTool[] {
  const visible: LiquidWorkshopTool[] = [];
  if (tools.includes('stir')) visible.push('stir');
  if (tools.includes('grab') && capabilities.includes('bodies')) visible.push('grab');
  visible.push('orbit');
  if (tools.includes('ball') && capabilities.includes('bodies')) visible.push('ball');
  if (tools.includes('waves') && capabilities.includes('waves')) visible.push('waves');
  if (tools.includes('gravity') && capabilities.includes('gravity-vector')) visible.push('gravity');
  visible.push('pause', 'rate');
  return visible;
}

export function pointerToolFor(button: number, tool: PointerTool, hasBodyUnderPointer: boolean): PointerTool | null {
  if (button === 2) return 'orbit';
  if (tool === 'grab') return hasBodyUnderPointer ? 'grab' : null;
  return tool;
}

export interface PointerEventLike {
  readonly clientX: number; readonly clientY: number; readonly pointerId: number; readonly pointerType: string;
  readonly pressure: number; readonly tiltX: number; readonly tiltY: number; readonly buttons: number; readonly timeStamp: number;
}
export interface CanvasRectLike { readonly left: number; readonly top: number }

export function toPointerEvent(
  event: PointerEventLike,
  canvasRect: CanvasRectLike,
  phase: ToolPointerEvent['phase'],
): ToolPointerEvent {
  const device = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
  return {
    device, pointerId: event.pointerId, phase,
    canvasCssPixels: [event.clientX - canvasRect.left, event.clientY - canvasRect.top],
    worldMetres: null, pressure: Math.min(1, Math.max(0, event.pressure)),
    tiltRadians: [event.tiltX * Math.PI / 180, event.tiltY * Math.PI / 180],
    buttons: event.buttons, timestampSeconds: event.timeStamp / 1000,
  };
}

export function cycleSelection(ids: readonly string[], currentId: string | null, direction: -1 | 1): string | null {
  if (!ids.length) return null;
  const index = ids.indexOf(currentId ?? '');
  if (index === -1) return direction === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(index + direction + ids.length) % ids.length];
}

export interface PendingSelection { readonly id: string; readonly expiresAt: number }
export function pendingSelectionActive(pending: PendingSelection | null, selectedId: string | null, now: number): boolean {
  return pending !== null && pending.id === selectedId && now < pending.expiresAt;
}

export type WorkshopShortcut = 'toggle-pause' | 'step' | 'wave' | 'add-ball' | 'previous-body' | 'next-body' | 'inspect-body' | 'remove-body' | 'deselect';
export interface ShortcutModifiers { readonly metaKey?: boolean; readonly ctrlKey?: boolean; readonly altKey?: boolean; readonly altGraph?: boolean }
export function shortcutFor(key: string, focusInField: boolean, modifiers: boolean | ShortcutModifiers = false): WorkshopShortcut | null {
  // Option/AltGr may produce the bracket character itself, notably on French layouts.
  const layoutBracket = typeof modifiers !== 'boolean' && (key === '[' || key === ']')
    && !modifiers.metaKey && (!modifiers.ctrlKey || modifiers.altGraph);
  const modified = typeof modifiers === 'boolean' ? modifiers : !!(modifiers.metaKey || modifiers.ctrlKey || modifiers.altKey) && !layoutBracket;
  if (focusInField || modified) return null;
  if (key === ' ' || key === 'Spacebar') return 'toggle-pause';
  if (key === '.') return 'step';
  if (key.toLowerCase() === 'w') return 'wave';
  if (key.toLowerCase() === 'b') return 'add-ball';
  if (key === '[') return 'previous-body';
  if (key === ']') return 'next-body';
  if (key.toLowerCase() === 'o') return 'inspect-body';
  if (key === 'Delete' || key === 'Backspace') return 'remove-body';
  return key === 'Escape' ? 'deselect' : null;
}

export interface LiquidWorkshopProps {
  readonly scene: SceneDoc4;
  readonly title: I18n;
  readonly tools: readonly ExperienceTool[];
}

const initialTime: TimeControl = { paused: false, rate: 1, rewindAvailableSeconds: 0 };
const text = (copy: I18n) => say(copy.fr, copy.en);
const sameGravity = (left: readonly number[], right: readonly number[]) => left.every((value, index) => value === right[index]);
const presetFor = (gravity: readonly number[]): GravityPresetId => GRAVITY_PRESETS.find(preset => sameGravity(preset.gravity, gravity))?.id ?? 'earth';
const focusInField = (target: EventTarget | null) => target instanceof Element && !!target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])');

export function LiquidWorkshop({ scene, title, tools }: LiquidWorkshopProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<LiquidRuntime | null>(null);
  const activePointers = useRef(new Map<number, PointerTool>());
  const [runtime, setRuntime] = useState<LiquidRuntime | null>(null);
  const [status, setStatus] = useState<LiquidStatus | null>(null);
  const [time, setTime] = useState<TimeControl>(initialTime);
  const [retry, setRetry] = useState(0);
  const [tool, setTool] = useState<PointerTool>(() => tools.includes('stir') ? 'stir' : 'orbit');
  const [help, setHelp] = useState<LiquidWorkshopTool>(tool);
  const [gravity, setGravity] = useState<GravityPresetId>(() => presetFor(scene.gravityMPerSecond2));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [selectionAnnouncement, setSelectionAnnouncement] = useState('');
  const selectedRef = useRef(selectedId); selectedRef.current = selectedId;
  const [mobile, setMobile] = useState(false);
  const visible = visibleTools(status?.capabilities ?? [], tools);
  const ready = status?.phase === 'ready';
  const limitReached = (status?.bodies.length ?? 0) >= LIQUID_LIMITS.maxBodies;
  const showBallLimit = visible.includes('ball') && limitReached;
  const timeRef = useRef(time); timeRef.current = time;
  const visibleRef = useRef(visible); visibleRef.current = visible;
  const selectionPending = pendingSelectionActive(pending, selectedId, performance.now());

  useEffect(() => {
    if (!pending) return;
    if (pending.id !== selectedId || status?.bodies.some(body => body.id === pending.id)) {
      if (pending.id === selectedId) setSelectionAnnouncement(text(inspectorCopy.selected).replace('{number}', String(status!.bodies.findIndex(body => body.id === pending.id) + 1)));
      setPending(null); return;
    }
    const timer = window.setTimeout(() => setPending(current => current === pending ? null : current), Math.max(0, pending.expiresAt - performance.now()));
    return () => window.clearTimeout(timer);
  }, [pending, selectedId, status?.bodies]);

  useEffect(() => {
    const element = canvas.current!;
    let mounted = true;
    const instance = new LiquidRuntime({ canvas: element, scene });
    runtimeRef.current = instance;
    setRuntime(instance); setStatus(instance.status()); setTime(instance.time());
    setTool(tools.includes('stir') ? 'stir' : 'orbit');
    setHelp(tools.includes('stir') ? 'stir' : 'orbit');
    setGravity(presetFor(scene.gravityMPerSecond2));
    setSelectedId(null); setPending(null); setSelectionAnnouncement('');
    const detach = instance.subscribe(next => {
      if (!mounted) return;
      setStatus(next); setTime(instance.time());
    });
    const resize = () => {
      const rect = element.getBoundingClientRect();
      instance.resize(rect.width, rect.height, window.devicePixelRatio);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element); resize();
    void instance.start();
    return () => {
      mounted = false; observer.disconnect(); detach(); instance.dispose(); activePointers.current.clear();
      if (runtimeRef.current === instance) runtimeRef.current = null;
    };
  }, [scene, retry]);

  useEffect(() => {
    const query = matchMedia('(max-width: 760px)');
    const update = () => setMobile(query.matches);
    update(); query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const refreshTime = (instance: LiquidRuntime) => setTime(instance.time());
  const togglePause = () => {
    const instance = runtimeRef.current;
    if (!instance) return;
    const current = instance.time();
    if (instance.setTime({ paused: !current.paused }).ok) refreshTime(instance);
    setHelp('pause');
  };
  const changeRate = () => {
    const instance = runtimeRef.current;
    if (!instance) return;
    if (instance.setTime({ rate: nextRate(instance.time().rate) }).ok) refreshTime(instance);
    setHelp('rate');
  };
  const makeWave = () => { runtimeRef.current?.makeWave(0.6); setHelp('waves'); };
  const chooseGravity = (id: GravityPresetId) => {
    const preset = GRAVITY_PRESETS.find(candidate => candidate.id === id)!;
    if (runtimeRef.current?.setGravity(preset.gravity).ok) setGravity(id);
    setHelp('gravity');
  };
  const selectBody = (id: string | null) => {
    setSelectedId(id);
    const bodies = runtimeRef.current?.status().bodies ?? [], index = bodies.findIndex(body => body.id === id);
    setPending(id !== null && index === -1 ? { id, expiresAt: performance.now() + 1000 } : null);
    if (id === null || index === -1) setSelectionAnnouncement('');
    if (id !== null && id !== selectedRef.current && index !== -1) setSelectionAnnouncement(text(inspectorCopy.selected).replace('{number}', String(index + 1)));
    if (id === null) queueMicrotask(() => canvas.current?.focus());
  };
  const addBall = () => {
    const instance = runtimeRef.current;
    if (!instance || !pin) return;
    const result = instance.addBody({ shape: 'sphere', sizeMetres: 0.025, densityKgPerM3: pin.densityKgPerM3.value });
    if (result.ok) selectBody(result.value);
    else notify(text(result.code === 'budget' ? inspectorCopy.limitReached : inspectorCopy.refusedHint));
    setHelp('ball');
  };

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const contexts = [event.target, document.activeElement, ...event.composedPath()].filter((node): node is Element => node instanceof Element);
      const shortcut = shortcutFor(event.key, contexts.some(focusInField), { metaKey: event.metaKey, ctrlKey: event.ctrlKey,
        altKey: event.altKey, altGraph: event.getModifierState('AltGraph') });
      const instance = runtimeRef.current;
      if (!shortcut || !instance || instance.status().phase !== 'ready' || event.defaultPrevented || event.isComposing) return;
      const modal = contexts.map(node => node.closest('dialog[open], [role="dialog"]')).find(Boolean);
      if (modal && !modal.querySelector('.body-inspector')) return;
      const canvasShortcut = shortcut === 'toggle-pause' || shortcut === 'step' || shortcut === 'wave';
      if (canvasShortcut && (modal || contexts.some(node => node.closest('button, a, summary')))) return;
      if (shortcut === 'wave' && !visibleRef.current.includes('waves')) return;
      if (shortcut === 'step' && !timeRef.current.paused) return;
      if (shortcut === 'add-ball' && !visibleRef.current.includes('ball')) return;
      if (event.repeat && (shortcut === 'add-ball' || shortcut === 'remove-body')) { event.preventDefault(); return; }
      event.preventDefault();
      if (shortcut === 'toggle-pause') togglePause();
      else if (shortcut === 'step') instance.step();
      else if (shortcut === 'wave') makeWave();
      else if (shortcut === 'add-ball') {
        if (instance.status().bodies.length >= LIQUID_LIMITS.maxBodies) notify(text(inspectorCopy.limitReached));
        else addBall();
      } else if (shortcut === 'deselect') selectBody(null);
      else if (shortcut === 'remove-body') {
        if (!selectedRef.current) return;
        const removed = instance.removeBody(selectedRef.current);
        if (removed.ok) { selectBody(null); notify(text(inspectorCopy.removed)); }
        else notify(text(inspectorCopy.refusedHint));
      } else {
        const ids = instance.status().bodies.map(body => body.id);
        const id = shortcut === 'inspect-body' ? (ids.includes(selectedRef.current ?? '') ? selectedRef.current : ids[0] ?? null)
          : cycleSelection(ids, selectedRef.current, shortcut === 'previous-body' ? -1 : 1);
        selectBody(id);
        if (shortcut === 'inspect-body' || contexts.some(node => node.closest('.body-list'))) {
          queueMicrotask(() => canvas.current?.closest('main')?.querySelector<HTMLElement>('.body-list button[aria-pressed="true"]')?.focus());
        }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  const pointer = (event: PointerEvent, phase: ToolPointerEvent['phase']) => {
    if (!ready) return;
    event.preventDefault();
    const translated = toPointerEvent(event, canvas.current!.getBoundingClientRect(), phase);
    let pointerTool = activePointers.current.get(event.pointerId);
    if (phase === 'start') {
      let bodyId: string | null = null;
      if (event.button !== 2 && tool === 'grab') {
        bodyId = runtimeRef.current?.bodyAt(translated.canvasCssPixels) ?? null;
        selectBody(bodyId);
      }
      pointerTool = pointerToolFor(event.button, tool, bodyId !== null) ?? undefined;
      if (!pointerTool) return;
      activePointers.current.set(event.pointerId, pointerTool);
      canvas.current?.setPointerCapture(event.pointerId);
    }
    if (!pointerTool) return;
    runtimeRef.current?.pointer(translated, pointerTool);
    if (phase === 'end' || phase === 'cancel') activePointers.current.delete(event.pointerId);
  };
  const chooseTool = (next: PointerTool) => { setTool(next); setHelp(next); };
  const helpCopy = workshopHint(help);
  const gravityCopy = liquidWorkshopCopy[GRAVITY_PRESETS.find(preset => preset.id === gravity)!.copy];
  const summary = `${text(time.paused ? liquidWorkshopCopy.summaryPaused : liquidWorkshopCopy.summaryPlaying)}. ${text(liquidWorkshopCopy.summaryRate)} ×${time.rate}. ${text(liquidWorkshopCopy.summaryGravity)} : ${text(gravityCopy)}.`;

  return h('main', { class: 'ui-workshop liquid-workshop', id: 'main', tabIndex: -1 },
    h('h1', { class: 'ui-sr-only' }, text(title)),
    h('canvas', { ref: canvas, class: 'ui-water-canvas liquid-workshop-canvas', tabIndex: 0, role: 'img',
      'aria-label': text(liquidWorkshopCopy.canvasLabel), 'aria-describedby': `liquid-help liquid-summary${visible.includes('grab') || visible.includes('ball') ? ' liquid-keyboard-help' : ''}`, 'data-tool': tool,
      onPointerDown: (event: PointerEvent) => pointer(event, 'start'),
      onPointerMove: (event: PointerEvent) => pointer(event, 'move'),
      onPointerUp: (event: PointerEvent) => pointer(event, 'end'),
      onPointerCancel: (event: PointerEvent) => pointer(event, 'cancel'),
      onContextMenu: (event: MouseEvent) => event.preventDefault(),
      onWheel: (event: WheelEvent) => { if (!ready) return; event.preventDefault(); runtimeRef.current?.zoom(Math.exp(Math.max(-700, Math.min(700, event.deltaY)) * 0.001)); },
    }),
    h('p', { id: 'liquid-summary', class: 'ui-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': true }, summary),
    h('p', { id: 'liquid-selection-status', class: 'ui-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': true }, selectionAnnouncement),
    h('div', { class: 'ui-workshop-dock liquid-workshop-dock' },
      h('div', { class: 'ui-toolbar liquid-workshop-toolbar', role: 'toolbar', 'aria-label': text(liquidWorkshopCopy.dockLabel) },
        visible.includes('stir') && h('button', { type: 'button', 'aria-label': text(liquidWorkshopCopy.stir), disabled: !ready, 'aria-pressed': tool === 'stir', onClick: () => chooseTool('stir') },
          h(Icon, { name: 'waves' }), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.stir))),
        visible.includes('grab') && h('button', { type: 'button', 'aria-label': text(liquidWorkshopCopy.grab), disabled: !ready, 'aria-pressed': tool === 'grab', onClick: () => chooseTool('grab') },
          h(Icon, { name: 'hand' }), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.grab))),
        visible.includes('orbit') && h('button', { type: 'button', 'aria-label': text(liquidWorkshopCopy.orbit), disabled: !ready, 'aria-pressed': tool === 'orbit', onClick: () => chooseTool('orbit') },
          h(Icon, { name: 'select' }), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.orbit))),
        visible.includes('ball') && h('button', { type: 'button', 'aria-label': text(liquidWorkshopCopy.ball), 'aria-keyshortcuts': 'B', disabled: !ready || limitReached, onClick: addBall,
          'aria-describedby': showBallLimit ? 'liquid-ball-limit' : undefined,
          title: limitReached ? text(inspectorCopy.limitReached) : text(liquidWorkshopCopy.ballHint) },
          h(Icon, { name: 'plus' }), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.ball))),
        visible.includes('waves') && h('button', { type: 'button', 'aria-label': text(liquidWorkshopCopy.waves), disabled: !ready, onClick: makeWave },
          h(Icon, { name: 'waves' }), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.waves))),
        visible.includes('gravity') && h('details', { class: 'liquid-gravity-menu', onToggle: () => setHelp('gravity') },
          h('summary', { class: 'liquid-gravity-trigger', 'aria-label': text(liquidWorkshopCopy.gravity) }, text(liquidWorkshopCopy.gravity)),
          h('div', { class: 'liquid-gravity-options', role: 'menu' }, GRAVITY_PRESETS.map(preset => h('button', {
            key: preset.id, type: 'button', role: 'menuitemradio', 'aria-checked': preset.id === gravity, disabled: !ready,
            onClick: () => chooseGravity(preset.id),
          }, h('span', { 'aria-hidden': true }, preset.id === gravity ? '✓' : ''), text(liquidWorkshopCopy[preset.copy]))))),
        visible.includes('pause') && h('button', { type: 'button', 'aria-label': text(time.paused ? liquidWorkshopCopy.resume : liquidWorkshopCopy.pause), disabled: !ready, 'aria-pressed': time.paused, onClick: togglePause },
          h(Icon, { name: time.paused ? 'play' : 'pause' }), h('span', { class: 'ui-tool-label' }, text(time.paused ? liquidWorkshopCopy.resume : liquidWorkshopCopy.pause))),
        visible.includes('rate') && h('button', { type: 'button', disabled: !ready, onClick: changeRate, 'aria-label': `${text(liquidWorkshopCopy.speed)} ×${time.rate}` },
          h('span', { class: 'liquid-rate', 'aria-hidden': true }, `×${time.rate}`), h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.speed)))),
      h('div', { class: 'liquid-workshop-hints' },
        h('p', { id: 'liquid-help', class: 'liquid-workshop-help' }, showBallLimit
          ? h('span', { id: 'liquid-ball-limit' }, text(inspectorCopy.limitReached)) : text(helpCopy)),
        (visible.includes('grab') || visible.includes('ball')) && h('p', { id: 'liquid-keyboard-help', class: 'liquid-workshop-help liquid-keyboard-help' }, text(liquidWorkshopCopy.keyboardHint)))),
    runtime && selectedId && !mobile && h(Inspector, { title: text(inspectorCopy.title), onClose: () => selectBody(null) },
      h(BodyInspector, { runtime, selectedId, onSelect: selectBody, pending: selectionPending })),
    runtime && h(Dialog, { open: mobile && selectedId !== null, onClose: () => selectBody(null), title: text(inspectorCopy.title), sheet: true,
      returnFocus: () => canvas.current },
      mobile && selectedId && h(BodyInspector, { runtime, selectedId, onSelect: selectBody, pending: selectionPending })),
    runtime && status?.phase !== 'ready' && h(Loading, { source: runtime, gpuAvailable: !!navigator.gpu,
      onRetry: () => setRetry(value => value + 1), previousHref: '/' }));
}
