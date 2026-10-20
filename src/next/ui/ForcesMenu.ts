import { h } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Aabb, Vec2, Vec3 } from '../contracts/common';
import type { LiquidStatus } from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy } from './copy';
import {
  DIAL_STEP_DEG, GRAVITY_STRENGTHS, JET_RATES, NO_FORCES, WAVE_HEIGHTS, WAVE_RHYTHMS, aimNozzle, dialAngle, dialDirection, gravityCommands,
  jetPour, latestPerFrame, nozzleTip, placeNozzle, presetForces, rayPlane, snapAngle, timelineAt, timelineSet, turnNozzle, waveMachinePiston, waveMachineShake,
  wallHit, type DialDirection, type ForcesState, type GravityForce, type GravityStrength, type JetRate, type Nozzle, type TimelineEntry,
  type WaveHeight, type WaveMachine, type WaveRhythm, type WorkshopPreset,
} from './forces';
import { Icon } from './primitives';
import { notify, say } from './state';
import './forces.css';

const text = (copy: I18n) => say(copy.fr, copy.en);
const c = liquidWorkshopCopy;
const STRENGTH_COPY: Record<GravityStrength, I18n> = { earth: c.earth, moon: c.moon, zero: c.strengthZero, centre: c.strengthCentre };
const RHYTHM_COPY: Record<WaveRhythm, I18n> = { slow: c.rhythmSlow, medium: c.rhythmMedium, fast: c.rhythmFast };
const HEIGHT_COPY: Record<WaveHeight, I18n> = { gentle: c.heightGentle, medium: c.heightMedium, strong: c.heightStrong };
const FLOW_COPY: Record<JetRate, I18n> = { trickle: c.flowTrickle, medium: c.flowMedium, strong: c.flowStrong };
const DIRECTION_COPY: Record<DialDirection, I18n> = { down: c.dirDown, downRight: c.dirDownRight, right: c.dirRight, upRight: c.dirUpRight,
  up: c.dirUp, upLeft: c.dirUpLeft, left: c.dirLeft, downLeft: c.dirDownLeft };
/** Keyboard turn of the nozzle handle, degrees per arrow press. */
const NOZZLE_KEY_DEG = 10;
/** The aiming handle sits this far beyond the nozzle's tip, on the jet's line. */
const HANDLE_AHEAD_METRES = 0.05;

export interface ForcesOptions {
  readonly runtime: LiquidRuntime | null;
  readonly status: LiquidStatus | null;
  readonly tank: Aabb;
  readonly depthMetres: number;
  /** Liquid the nozzle pours (the scene's). */
  readonly materialId: string;
  readonly preset: WorkshopPreset | null;
  readonly enabled: boolean;
}

/**
 * P10 forces of the free workshop. The settings live on a timeline of simulated ticks, so that the menu follows the
 * solver through a rewind and the replay of its journal; every change goes through the existing runtime commands.
 */
export function useForces({ runtime, status, tank, depthMetres, materialId, preset, enabled }: ForcesOptions) {
  const timeline = useRef<TimelineEntry<ForcesState>[]>([]);
  const [version, setVersion] = useState(0);
  const tick = status?.tick ?? 0, ready = status?.phase === 'ready';
  const state = useMemo(() => timelineAt(timeline.current, tick, NO_FORCES), [tick, version]);
  const stateRef = useRef(state); stateRef.current = state;
  const aiming = useRef<Nozzle | null>(null);
  const handle = useRef<HTMLButtonElement>(null);
  useEffect(() => { timeline.current = []; aiming.current = null; setVersion(value => value + 1); }, [runtime]);
  const commit = (next: ForcesState) => {
    if (!runtime) return;
    timeline.current = timelineSet(timeline.current, runtime.status().tick, next);
    stateRef.current = next; setVersion(value => value + 1);
  };

  const applyGravity = (force: GravityForce | null) => {
    if (!runtime) return;
    const before = stateRef.current.gravity, commands = gravityCommands(force, tank, runtime.screenRight());
    if ((before?.strength === 'centre') !== (force?.strength === 'centre')) {
      const fields = runtime.setFields(commands.fields);
      if (!fields.ok) { notify(text(c.forcesHint)); return; }
    }
    if (runtime.setGravity(commands.gravity).ok) commit({ ...stateRef.current, gravity: force });
  };
  // The dial sends one command per display frame at most, the latest angle winning.
  const live = useMemo(() => latestPerFrame(applyGravity, callback => requestAnimationFrame(callback), handle => cancelAnimationFrame(handle)), [runtime, tank]);
  useEffect(() => () => live.cancel(), [live]);

  // The wave machine is the solver's piston when the runtime has one (P10 engine); otherwise the tank's side-to-side shake.
  const applyWaves = (machine: WaveMachine | null) => {
    if (!runtime) return;
    const length = tank.max[0] - tank.min[0];
    const result = runtime.status().capabilities.includes('wave-maker')
      ? runtime.setWaveMaker(machine ? waveMachinePiston(machine, length, depthMetres) : null)
      : runtime.setShake(machine ? waveMachineShake(machine, length, depthMetres) : null);
    if (result.ok) commit({ ...stateRef.current, waves: machine });
  };
  const stopFlow = () => { const id = runtime?.status().pour?.activeEmitterId; if (id) runtime!.stopPour(id); };
  /** Places (or moves) the nozzle and restarts its jet; a single emitter for now, so the previous one stops first. */
  const startJet = (jet: { nozzle: Nozzle; rate: JetRate }) => {
    if (!runtime) return;
    stopFlow();
    runtime.setNozzle(jet.nozzle);
    commit({ ...stateRef.current, jet });
    const poured = runtime.pour(jetPour(jet.nozzle, jet.rate, materialId));
    if (!poured.ok) notify(text(poured.code === 'budget' ? c.pourEmpty : c.forcesHint));
  };
  const stopJet = () => { stopFlow(); runtime?.setNozzle(null); commit({ ...stateRef.current, jet: null }); };

  // The drawn nozzle follows the settings in force (rewind included), or the live aim while the handle is pulled.
  useEffect(() => { if (!aiming.current) runtime?.setNozzle(state.jet?.nozzle ?? null); }, [runtime, state.jet]);
  // Presets of the drawer's workshop vignettes, once per runtime, when it is ready.
  const presetDone = useRef<LiquidRuntime | null>(null);
  useEffect(() => {
    if (!runtime || !ready || !preset || !enabled || presetDone.current === runtime) return;
    presetDone.current = runtime;
    const forces = presetForces(preset, tank);
    if (forces.gravity) applyGravity(forces.gravity);
    if (forces.waves) applyWaves(forces.waves);
    if (forces.jet) startJet(forces.jet);
  }, [runtime, ready, preset, enabled]);

  /** Drop of the nozzle at a canvas CSS point: on the wall under it, replacing the previous nozzle with a message. */
  const dropNozzle = (css: Vec2) => {
    if (!runtime) return;
    const ray = runtime.rayAt(css), hit = wallHit(tank, ray.origin, ray.direction);
    if (!hit) { notify(text(c.nozzleMissed)); return; }
    if (stateRef.current.jet) notify(text(c.nozzleMoved));
    startJet({ nozzle: placeNozzle(tank, hit), rate: stateRef.current.jet?.rate ?? 'medium' });
  };
  /** Aim from the nozzle towards the pointer, in the plane through the nozzle that faces the viewer. */
  const aimAt = (css: Vec2): Nozzle | null => {
    const jet = stateRef.current.jet;
    if (!runtime || !jet) return null;
    const at = runtime.screenPoint(jet.nozzle.baseMetres);
    if (!at) return null;
    const ray = runtime.rayAt(css), facing = runtime.rayAt(at).direction;
    const target = rayPlane(ray.origin, ray.direction, jet.nozzle.baseMetres, facing.map(v => -v) as unknown as Vec3);
    return target ? aimNozzle(aiming.current ?? jet.nozzle, target) : null;
  };
  const aimPointer = (event: PointerEvent, phase: 'start' | 'move' | 'end') => {
    const canvas = handle.current?.closest('main')?.querySelector('canvas');
    if (!canvas || !stateRef.current.jet) return;
    event.preventDefault(); event.stopPropagation();
    if (phase === 'start') { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); aiming.current = stateRef.current.jet.nozzle; return; }
    if (!aiming.current) return;
    const rect = canvas.getBoundingClientRect(), aimed = aimAt([event.clientX - rect.left, event.clientY - rect.top]);
    if (aimed) { aiming.current = aimed; runtime?.setNozzle(aimed); }
    if (phase === 'end') {
      const final = aiming.current; aiming.current = null;
      // The jet restarts once, on release: restarting it every frame would quantise a 0.02 L/s flow down to nothing.
      if (final !== stateRef.current.jet.nozzle) startJet({ nozzle: final, rate: stateRef.current.jet.rate });
    }
  };
  const aimKey = (event: KeyboardEvent) => {
    const jet = stateRef.current.jet, turns: Record<string, [number, number]> = { ArrowLeft: [-NOZZLE_KEY_DEG, 0], ArrowRight: [NOZZLE_KEY_DEG, 0], ArrowUp: [0, NOZZLE_KEY_DEG], ArrowDown: [0, -NOZZLE_KEY_DEG] };
    if (!jet || !turns[event.key]) return;
    event.preventDefault(); event.stopPropagation();
    startJet({ nozzle: turnNozzle(jet.nozzle, ...turns[event.key]), rate: jet.rate });
  };
  // The handle sits on the nozzle's tip on screen, every frame (the view and the tank may move).
  useEffect(() => {
    if (!runtime || !state.jet) return;
    let frame = 0;
    const place = () => {
      const element = handle.current, main = element?.closest('main'), canvas = main?.querySelector('canvas'), nozzle = aiming.current ?? stateRef.current.jet?.nozzle;
      if (element && canvas && nozzle) {
        // Ahead of the tip along the jet, so the handle never hides the nozzle itself.
        const ahead = nozzleTip(nozzle).map((p, a) => p + nozzle.direction[a] * HANDLE_AHEAD_METRES) as unknown as Vec3;
        const at = runtime.screenPoint(ahead), rect = canvas.getBoundingClientRect(), origin = main!.getBoundingClientRect();
        element.style.visibility = at ? '' : 'hidden';
        if (at && origin) element.style.transform = `translate(${rect.left - origin.left + at[0]}px, ${rect.top - origin.top + at[1]}px)`;
      }
      frame = requestAnimationFrame(place);
    };
    frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [runtime, !!state.jet]);

  const nozzleHandle = enabled && ready && state.jet && h('button', { ref: handle, type: 'button', class: 'liquid-nozzle-handle',
    'aria-label': text(c.aimNozzle), title: text(c.aimNozzleHint), 'aria-describedby': 'liquid-nozzle-help',
    onPointerDown: (event: PointerEvent) => aimPointer(event, 'start'), onPointerMove: (event: PointerEvent) => aimPointer(event, 'move'),
    onPointerUp: (event: PointerEvent) => aimPointer(event, 'end'), onPointerCancel: (event: PointerEvent) => aimPointer(event, 'end'), onKeyDown: aimKey },
  h('span', { class: 'ui-sr-only', id: 'liquid-nozzle-help' }, text(c.aimNozzleHint)));

  const summary = enabled ? [
    state.gravity ? `${text(c.freeGravity)} : ${text(STRENGTH_COPY[state.gravity.strength])}${state.gravity.strength === 'earth' || state.gravity.strength === 'moon' ? `, ${text(DIRECTION_COPY[dialDirection(state.gravity.angleDeg)])}` : ''}.` : '',
    state.waves ? `${text(c.waveMachine)} : ${text(RHYTHM_COPY[state.waves.rhythm])}, ${text(HEIGHT_COPY[state.waves.height]).toLowerCase()}.` : '',
    state.jet ? `${text(c.waterJet)} : ${text(FLOW_COPY[state.jet.rate])}${status?.pour?.activeEmitterId ? '' : `, ${text(c.pourEmpty)}`}.` : '',
  ].filter(Boolean).join(' ') : '';

  return { state, ready, applyGravity, liveGravity: live, applyWaves, startJet, stopJet, dropNozzle, nozzleHandle, summary,
    flowing: !!status?.pour?.activeEmitterId };
}
export type Forces = ReturnType<typeof useForces>;

/** P10 dial: drag the knob around the disc; the arrow is where the water falls. Keyboard: arrows turn by 15°. */
function GravityDial({ angleDeg, disabled, onChange, onRelease }: { angleDeg: number; disabled: boolean; onChange(angle: number): void; onRelease(angle: number): void }) {
  const dragging = useRef(false), last = useRef(angleDeg);
  const from = (event: PointerEvent) => {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const angle = dialAngle(event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2));
    return angle === null ? null : snapAngle(angle);
  };
  const rad = angleDeg * Math.PI / 180, knob = [50 + 34 * Math.sin(rad), 50 + 34 * Math.cos(rad)];
  const direction = text(DIRECTION_COPY[dialDirection(angleDeg)]);
  return h('div', { class: 'liquid-dial', role: 'slider', tabIndex: disabled ? -1 : 0, 'aria-label': text(c.gravityDial), 'aria-disabled': disabled,
    'aria-valuemin': -180, 'aria-valuemax': 180, 'aria-valuenow': angleDeg, 'aria-valuetext': `${Math.round(angleDeg)}°, ${direction}`,
    onPointerDown: (event: PointerEvent) => {
      if (disabled || event.button !== 0) return;
      (event.currentTarget as Element).setPointerCapture(event.pointerId); dragging.current = true;
      const angle = from(event); if (angle !== null) { last.current = angle; onChange(angle); }
    },
    onPointerMove: (event: PointerEvent) => { if (!dragging.current) return; const angle = from(event); if (angle !== null && angle !== last.current) { last.current = angle; onChange(angle); } },
    onPointerUp: () => { if (dragging.current) { dragging.current = false; onRelease(last.current); } },
    onPointerCancel: () => { if (dragging.current) { dragging.current = false; onRelease(last.current); } },
    onKeyDown: (event: KeyboardEvent) => {
      if (disabled) return;
      const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? DIAL_STEP_DEG : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -DIAL_STEP_DEG : event.key === 'Home' ? -angleDeg : 0;
      if (!step) return;
      event.preventDefault();
      const next = snapAngle(angleDeg + step); last.current = next; onRelease(next);
    } },
  h('svg', { viewBox: '0 0 100 100', 'aria-hidden': true },
    h('circle', { class: 'liquid-dial-ring', cx: 50, cy: 50, r: 46 }),
    // The tank in the middle, as seen from the front: the dial turns in the same frame.
    h('rect', { class: 'liquid-dial-tank', x: 34, y: 38, width: 32, height: 24, rx: 2 }),
    h('path', { class: 'liquid-dial-water', d: 'M35 52 H65 V61 H35 Z' }),
    h('line', { class: 'liquid-dial-arrow', x1: 50, y1: 50, x2: knob[0], y2: knob[1] }),
    h('circle', { class: 'liquid-dial-knob', cx: knob[0], cy: knob[1], r: 8 })),
  h('span', { class: 'liquid-dial-value', 'aria-hidden': true }, `${Math.round(angleDeg)}°`));
}

function Segmented<Id extends string>({ label, options, current, copy, disabled, onChoose }: { label: I18n; options: readonly Id[]; current: Id; copy: Record<Id, I18n>; disabled: boolean; onChoose(id: Id): void }) {
  return h('div', { class: 'liquid-segmented', role: 'radiogroup', 'aria-label': text(label) },
    h('span', { class: 'liquid-segmented-label', 'aria-hidden': true }, text(label)),
    h('div', { class: 'liquid-segmented-options' }, options.map(id => h('button', { key: id, type: 'button', role: 'radio', 'aria-checked': id === current, disabled,
      onClick: () => onChoose(id) }, text(copy[id])))));
}

function ForceToggle({ label, hint, on, disabled, onToggle, icon }: { label: I18n; hint: I18n; on: boolean; disabled: boolean; onToggle(): void; icon: 'gravity' | 'waves' | 'pour' }) {
  return h('div', { class: 'liquid-force-head' },
    h('button', { type: 'button', class: 'liquid-force-toggle', 'aria-pressed': on, disabled, onClick: onToggle },
      h(Icon, { name: icon }), h('span', null, text(label)), h('span', { class: 'liquid-force-switch', 'aria-hidden': true })),
    h('p', { class: 'liquid-force-hint' }, text(hint)));
}

export interface ForcesMenuProps {
  readonly forces: Forces;
  /** Starts dragging the nozzle out of the menu, as objects out of the tray. */
  readonly onNozzlePress: (event: PointerEvent) => void;
  readonly onNozzleClick: (event?: MouseEvent) => void;
  /** Rotation and the up-and-down shake, named here so they are found: in the bar, or in their experiences. */
  readonly spinInBar: boolean;
  readonly shakeInBar: boolean;
}

export function ForcesMenu({ forces, onNozzlePress, onNozzleClick, spinInBar, shakeInBar }: ForcesMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { state, ready } = forces, gravity = state.gravity, dialOff = !gravity || gravity.strength === 'zero' || gravity.strength === 'centre';
  // The settings stay open while one plays with them; a press elsewhere closes the menu.
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const element = menu.current;
      if (element?.open && event.target instanceof Node && !element.contains(event.target) && !(event.target as Element).closest?.('.liquid-nozzle-handle')) element.removeAttribute('open');
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
  const also = (inBar: boolean, label: I18n, href: string) => inBar
    ? h('span', null, `${text(label)} (${text(c.alsoInBar)})`)
    : h('a', { href, onClick: () => menu.current?.removeAttribute('open') }, text(label));
  return h('details', { ref: menu, class: 'liquid-menu liquid-forces-menu' },
    h('summary', { class: 'liquid-menu-trigger', 'aria-label': text(c.forces), title: text(c.forcesHint) }, h(Icon, { name: 'forces' }), h('span', { class: 'ui-tool-label' }, text(c.forces))),
    h('div', { class: 'liquid-menu-options liquid-forces-panel', role: 'group', 'aria-label': text(c.forces) },
      h('section', { class: 'liquid-force', 'data-on': !!gravity },
        h(ForceToggle, { label: c.freeGravity, hint: c.freeGravityHint, on: !!gravity, disabled: !ready, icon: 'gravity',
          onToggle: () => forces.applyGravity(gravity ? null : { strength: 'earth', angleDeg: 0 }) }),
        gravity && h('div', { class: 'liquid-force-settings liquid-gravity-settings' },
          h(GravityDial, { angleDeg: gravity.angleDeg, disabled: !ready || dialOff,
            onChange: angle => forces.liveGravity.push({ ...forces.state.gravity!, angleDeg: angle }),
            onRelease: angle => { forces.liveGravity.cancel(); forces.applyGravity({ ...forces.state.gravity!, angleDeg: angle }); } }),
          h(Segmented<GravityStrength>, { label: c.strengthTitle, options: GRAVITY_STRENGTHS.map(item => item.id), current: gravity.strength, copy: STRENGTH_COPY,
            disabled: !ready, onChoose: strength => forces.applyGravity({ ...gravity, strength }) }))),
      h('section', { class: 'liquid-force', 'data-on': !!state.waves },
        h(ForceToggle, { label: c.waveMachine, hint: c.waveMachineHint, on: !!state.waves, disabled: !ready, icon: 'waves',
          onToggle: () => forces.applyWaves(state.waves ? null : { rhythm: 'slow', height: 'medium' }) }),
        state.waves && h('div', { class: 'liquid-force-settings' },
          h(Segmented<WaveRhythm>, { label: c.rhythm, options: WAVE_RHYTHMS.map(item => item.id), current: state.waves.rhythm, copy: RHYTHM_COPY, disabled: !ready,
            onChoose: rhythm => forces.applyWaves({ ...state.waves!, rhythm }) }),
          h(Segmented<WaveHeight>, { label: c.waveHeight, options: WAVE_HEIGHTS.map(item => item.id), current: state.waves.height, copy: HEIGHT_COPY, disabled: !ready,
            onChoose: height => forces.applyWaves({ ...state.waves!, height }) }))),
      h('section', { class: 'liquid-force', 'data-on': !!state.jet },
        h(ForceToggle, { label: c.waterJet, hint: c.waterJetHint, on: !!state.jet, disabled: !ready, icon: 'pour',
          onToggle: () => state.jet ? forces.stopJet() : onNozzleClick() }),
        h('div', { class: 'liquid-force-settings' },
          h('button', { type: 'button', class: 'liquid-nozzle-chip', disabled: !ready, title: text(c.dragHint),
            onPointerDown: (event: PointerEvent) => { if (event.button === 0) onNozzlePress(event); },
            onClick: onNozzleClick },
          h('span', { class: 'liquid-tray-swatch liquid-tray-nozzle', 'aria-hidden': true }), text(c.nozzle)),
          state.jet && h(Segmented<JetRate>, { label: c.flow, options: JET_RATES.map(item => item.id), current: state.jet.rate, copy: FLOW_COPY, disabled: !ready,
            onChoose: rate => forces.startJet({ ...state.jet!, rate }) }))),
      h('p', { class: 'liquid-forces-also' }, text(c.alsoForces), ' ', also(spinInBar, c.alsoSpin, '#/play/seau-newton'), ' · ', also(shakeInBar, c.alsoShake, '#/play/ondes-faraday'))));
}
