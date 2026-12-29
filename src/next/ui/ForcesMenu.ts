import { h } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Aabb, Vec2, Vec3 } from '../contracts/common';
import type { LiquidStatus } from '../liquid/api';
import type { SceneDoc4 } from '../scene-v2/types';
import type { LiquidRuntime } from '../liquid/runtime';
import type { I18n } from '../params/types';
import { liquidWorkshopCopy } from './copy';
import { MenuCloseButton } from './menuClose';
import {
  CENTRE_FIELD_ID,
  MAX_NOZZLES,
  NO_FORCES,
  pistonOnly,
  takesNozzles,
  pulseCanReturn,
  pulseCanStart,
  pulseOptionsFor,
  sceneRhythms,
  addJet,
  initialForces,
  sceneForces,
  aimNozzle,
  attractorCentred,
  attractorUnder,
  dialDirection,
  gravityCommands,
  jetFlowing,
  jetPour,
  latestPerFrame,
  nextDefaultNozzle,
  nozzleTip,
  placeNozzle,
  presetForces,
  rayPlane,
  removeJet,
  reservePercent,
  tankCentre,
  timelineAt,
  timelineSet,
  turnNozzle,
  updateJet,
  waveMachinePiston,
  waveMachineShake,
  wallHit,
  type DialDirection,
  type ForcesState,
  type GravityForce,
  type GravityStrength,
  type JetRate,
  type JetSetting,
  type Nozzle,
  type TimelineEntry,
  type WaveHeight,
  type WaveMachine,
  type WaveRhythm,
  type WorkshopPreset,
} from './forces';
import { Icon } from './primitives';
import { deferred } from './deferred';
import type { ForcesPanelProps } from './ForcesPanel';
import { forcesChange, type ForcesChange } from './composition';
import { SHARE_PARAM } from './share';
import { notify, say } from './state';
import type { WaveMakerPulseSpec } from '../liquid/api';
import './forces.css';

export const text = (copy: I18n) => say(copy.fr, copy.en);
export const c = liquidWorkshopCopy;
export const STRENGTH_COPY: Record<GravityStrength, I18n> = {
  earth: c.earth,
  moon: c.moon,
  zero: c.strengthZero,
  centre: c.strengthCentre,
};
export const RHYTHM_COPY: Record<WaveRhythm, I18n> = {
  slow: c.rhythmSlow,
  medium: c.rhythmMedium,
  fast: c.rhythmFast,
  resonance: c.rhythmResonance,
  offbeat: c.rhythmOffbeat,
  regular: c.rhythmRegular,
  spaced: c.rhythmSpaced,
};
export const HEIGHT_COPY: Record<WaveHeight, I18n> = {
  gentle: c.heightGentle,
  medium: c.heightMedium,
  strong: c.heightStrong,
  storm: c.heightStorm,
};
export const FLOW_COPY: Record<JetRate, I18n> = {
  trickle: c.flowTrickle,
  medium: c.flowMedium,
  strong: c.flowStrong,
};
export const DIRECTION_COPY: Record<DialDirection, I18n> = {
  down: c.dirDown,
  downRight: c.dirDownRight,
  right: c.dirRight,
  upRight: c.dirUpRight,
  up: c.dirUp,
  upLeft: c.dirUpLeft,
  left: c.dirLeft,
  downLeft: c.dirDownLeft,
};
/** Keyboard turn of the nozzle handle, degrees per arrow press. */
const NOZZLE_KEY_DEG = 10;
/** The aiming handle sits this far beyond the nozzle's tip, on the jet's line. */
const HANDLE_AHEAD_METRES = 0.05;

export interface ForcesOptions {
  readonly runtime: LiquidRuntime | null;
  readonly status: LiquidStatus | null;
  readonly tank: Aabb;
  readonly depthMetres: number;
  /** Liquid the nozzles pour (the scene's). */
  readonly materialId: string;
  readonly preset: WorkshopPreset | null;
  readonly enabled: boolean;
  /** P11: the scene, for the forces it sets itself (attractor, piston, nozzles). */
  readonly scene: SceneDoc4;
}
export const numbered = (copy: I18n, n: number) => text(copy).replace('{n}', String(n));

/**
 * P10 forces of the free workshop. The settings live on a timeline of simulated ticks, so that the menu follows the
 * solver through a rewind and the replay of its journal; every change goes through the existing runtime commands.
 */
export function useForces({
  runtime,
  status,
  tank,
  depthMetres,
  materialId,
  preset,
  enabled,
  scene,
}: ForcesOptions) {
  const timeline = useRef<TimelineEntry<ForcesState>[]>([]);
  const [version, setVersion] = useState(0);
  const tick = status?.tick ?? 0,
    ready = status?.phase === 'ready';
  // P11: what the scene does by itself (its attractor, its piston, its nozzles) is the menu's starting state, read once
  // the solver is ready (its emitter ids); before any change and after a rewind to the start, the menu shows it.
  const authored = useMemo(() => sceneForces(scene), [scene]);
  const initial = useRef<{ runtime: LiquidRuntime | null; state: ForcesState }>({
    runtime: null,
    state: NO_FORCES,
  });
  if (runtime && ready && initial.current.runtime !== runtime)
    initial.current = { runtime, state: initialForces(scene, runtime.status().jets ?? [], tank) };
  const start = initial.current.runtime === runtime ? initial.current.state : NO_FORCES;
  const centreId = authored.centre?.id ?? CENTRE_FIELD_ID,
    home = authored.centre?.centerMetres ?? tankCentre(tank);
  const state = useMemo(() => timelineAt(timeline.current, tick, start), [tick, version, start]);
  const stateRef = useRef(state);
  stateRef.current = state;
  /** The nozzle whose handle is being pulled, and its live aim (the jet restarts on release). */
  const aiming = useRef<{ key: number; nozzle: Nozzle } | null>(null);
  /** Each nozzle's grip (aim handle and remove button) on the canvas, by key; the attractor's mark. */
  const grips = useRef(new Map<number, HTMLElement>());
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    timeline.current = [];
    aiming.current = null;
    setVersion((value) => value + 1);
  }, [runtime]);
  const commit = (next: ForcesState) => {
    if (!runtime) return;
    timeline.current = timelineSet(timeline.current, runtime.status().tick, next);
    stateRef.current = next;
    setVersion((value) => value + 1);
  };

  const applyGravity = (force: GravityForce | null) => {
    if (!runtime) return;
    const before = stateRef.current.gravity,
      commands = gravityCommands(force, tank, runtime.screenRight(), authored.centre);
    const centred = (before?.strength === 'centre') !== (force?.strength === 'centre');
    if (centred) {
      const fields = runtime.setFields(commands.fields);
      if (!fields.ok) {
        notify(text(c.forcesRefused));
        return;
      }
    }
    // Turning « Au centre » on or off puts the attractor back at the tank's centre (setFields).
    if (runtime.setGravity(commands.gravity).ok)
      commit({ ...stateRef.current, gravity: force, attractor: centred ? null : stateRef.current.attractor });
  };
  // The dial sends one command per display frame at most, the latest angle winning.
  const live = useMemo(
    () =>
      latestPerFrame(
        applyGravity,
        (callback) => requestAnimationFrame(callback),
        (handle) => cancelAnimationFrame(handle),
      ),
    [runtime, tank],
  );
  useEffect(() => () => live.cancel(), [live]);

  // The wave machine is the solver's piston when the runtime has one (P10 engine); otherwise the tank's side-to-side shake.
  const applyWaves = (machine: WaveMachine | null) => {
    if (!runtime) return;
    const length = tank.max[0] - tank.min[0];
    const result = runtime.status().capabilities.includes('wave-maker')
      ? runtime.setWaveMaker(
          machine ? waveMachinePiston(machine, length, depthMetres, authored.waveMaker) : null,
        )
      : runtime.setShake(machine ? waveMachineShake(machine, length, depthMetres) : null);
    if (result.ok) commit({ ...stateRef.current, waves: machine });
    else if (result.code === 'busy') notify(text(c.pulseBusy)); // a stroke's piston must be back at the wall first
  };

  // ---------- one stroke (P11c): the solver's piston state is the truth, through rewinds and pauses ----------
  /** The piston is a flat wall that advances: a round vessel has none (K4). */
  const takesPiston = scene.world.tankShape !== 'cylinder';
  const piston = status?.waveMaker ?? null;
  const pulseAvailable = enabled && takesPiston && (status?.capabilities ?? []).includes('wave-maker');
  const pulseOptions = useMemo(() => pulseOptionsFor(scene.id), [scene]);
  const playPulse = (spec: WaveMakerPulseSpec) => {
    const result = runtime?.pulseWaveMaker(spec);
    if (result && !result.ok) notify(text(result.code === 'busy' ? c.pulseBusy : c.forcesRefused));
  };
  const returnPiston = () => {
    runtime?.setWaveMaker(null);
  };
  // The open rim is the solver's state (journaled, so a rewind brings it back as it was), not the menu's.
  const overflowAvailable =
    enabled &&
    (status?.capabilities ?? []).includes('overflow') &&
    scene.world.tankTopBoundary === 'open' &&
    !scene.world.tankShape;
  const setOverflow = (open: boolean) => {
    if (runtime && !runtime.setOverflow(open).ok) notify(text(c.forcesRefused));
  };

  // ---------- nozzles: up to four emitters, one shared reservoir (API 9) ----------
  /** Starts a nozzle's jet; the solver's emitter id, or null with a message when it refuses (reservoir empty, limit). */
  const pourFrom = (nozzle: Nozzle, rate: JetRate): string | null => {
    const poured = runtime!.pour(jetPour(nozzle, rate, materialId));
    if (poured.ok) return poured.value;
    notify(text(poured.code === 'budget' ? c.pourEmpty : c.forcesRefused));
    return null;
  };
  // An emitter the reservoir already stopped is unknown to the solver: the refusal changes nothing.
  const stopEmitter = (id: string | null) => {
    if (id) runtime?.stopPour(id);
  };
  /** Places one more nozzle and starts its jet; four at most. */
  const addNozzle = (nozzle: Nozzle, rate: JetRate = stateRef.current.jets.at(-1)?.rate ?? 'medium') => {
    if (!runtime) return;
    if (stateRef.current.jets.length >= MAX_NOZZLES) {
      notify(text(c.nozzlesFull));
      return;
    }
    const emitterId = pourFrom(nozzle, rate),
      jets = addJet(stateRef.current.jets, { emitterId, nozzle, rate });
    if (jets) commit({ ...stateRef.current, jets });
  };
  /** Moves, aims or changes the rate of one nozzle: its jet restarts under a new emitter id. */
  const changeNozzle = (key: number, change: { nozzle?: Nozzle; rate?: JetRate }) => {
    const jet = stateRef.current.jets.find((item) => item.key === key);
    if (!runtime || !jet) return;
    stopEmitter(jet.emitterId);
    const nozzle = change.nozzle ?? jet.nozzle,
      rate = change.rate ?? jet.rate;
    commit({
      ...stateRef.current,
      jets: updateJet(stateRef.current.jets, key, { nozzle, rate, emitterId: pourFrom(nozzle, rate) }),
    });
  };
  /** Stops one nozzle's jet (`stopPour(id)`) and takes it off its wall; the others keep flowing. */
  const removeNozzle = (key: number) => {
    const jet = stateRef.current.jets.find((item) => item.key === key);
    if (!runtime || !jet) return;
    stopEmitter(jet.emitterId);
    if (aiming.current?.key === key) aiming.current = null;
    commit({ ...stateRef.current, jets: removeJet(stateRef.current.jets, key) });
  };
  const removeAllNozzles = () => {
    if (!runtime) return;
    for (const jet of stateRef.current.jets) stopEmitter(jet.emitterId);
    aiming.current = null;
    commit({ ...stateRef.current, jets: [] });
  };
  /** The jet button without a drag: the next free wall (left, right, back, front). */
  const addDefaultNozzle = () =>
    addNozzle(
      nextDefaultNozzle(
        tank,
        stateRef.current.jets.map((jet) => jet.nozzle),
      ),
    );

  // The drawn nozzles follow the settings in force (rewind included), or the live aim while a handle is pulled.
  const drawNozzles = () =>
    runtime?.setNozzles(
      stateRef.current.jets.map((jet) =>
        aiming.current?.key === jet.key ? aiming.current.nozzle : jet.nozzle,
      ),
    );
  useEffect(() => {
    drawNozzles();
  }, [runtime, state.jets]);
  // Presets of the drawer's workshop vignettes, once per runtime, when it is ready.
  const presetDone = useRef<LiquidRuntime | null>(null);
  useEffect(() => {
    if (!runtime || !ready || !preset || !enabled || presetDone.current === runtime) return;
    // A share link carries the whole state, the preset's included: it replaces the preset (P14).
    if (new URLSearchParams(location.search).has(SHARE_PARAM)) {
      presetDone.current = runtime;
      return;
    }
    presetDone.current = runtime;
    const forces = presetForces(preset, tank);
    if (forces.gravity) applyGravity(forces.gravity);
    if (forces.waves) applyWaves(forces.waves);
    for (const jet of forces.jets) addNozzle(jet.nozzle, jet.rate);
  }, [runtime, ready, preset, enabled]);

  /** Drop of a nozzle at a canvas CSS point: on the wall under it, as one more nozzle. */
  const dropNozzle = (css: Vec2) => {
    if (!runtime) return;
    const ray = runtime.rayAt(css),
      hit = wallHit(tank, ray.origin, ray.direction);
    if (!hit) {
      notify(text(c.nozzleMissed));
      return;
    }
    addNozzle(placeNozzle(tank, hit));
  };
  const canvasOf = (element: Element | null | undefined) =>
    element?.closest('main')?.querySelector('canvas') ?? null;
  /** Aim from a nozzle towards the pointer, in the plane through the nozzle that faces the viewer. */
  const aimAt = (jet: JetSetting, css: Vec2): Nozzle | null => {
    if (!runtime) return null;
    const at = runtime.screenPoint(jet.nozzle.baseMetres);
    if (!at) return null;
    const ray = runtime.rayAt(css),
      facing = runtime.rayAt(at).direction;
    const target = rayPlane(
      ray.origin,
      ray.direction,
      jet.nozzle.baseMetres,
      facing.map((v) => -v) as unknown as Vec3,
    );
    return target
      ? aimNozzle(aiming.current?.key === jet.key ? aiming.current.nozzle : jet.nozzle, target)
      : null;
  };
  const aimPointer = (key: number, event: PointerEvent, phase: 'start' | 'move' | 'end') => {
    const canvas = canvasOf(event.currentTarget as Element),
      jet = stateRef.current.jets.find((item) => item.key === key);
    if (!canvas || !jet) return;
    event.preventDefault();
    event.stopPropagation();
    if (phase === 'start') {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      aiming.current = { key, nozzle: jet.nozzle };
      return;
    }
    if (aiming.current?.key !== key) return;
    const rect = canvas.getBoundingClientRect(),
      aimed = aimAt(jet, [event.clientX - rect.left, event.clientY - rect.top]);
    if (aimed) {
      aiming.current = { key, nozzle: aimed };
      drawNozzles();
    }
    if (phase === 'end') {
      const final = aiming.current.nozzle;
      aiming.current = null;
      // The jet restarts once, on release: restarting it every frame would quantise a 0.02 L/s flow down to nothing.
      if (final !== jet.nozzle) changeNozzle(key, { nozzle: final });
      else drawNozzles();
    }
  };
  const aimKey = (key: number, event: KeyboardEvent) => {
    const jet = stateRef.current.jets.find((item) => item.key === key);
    const turns: Record<string, [number, number]> = {
      ArrowLeft: [-NOZZLE_KEY_DEG, 0],
      ArrowRight: [NOZZLE_KEY_DEG, 0],
      ArrowUp: [0, NOZZLE_KEY_DEG],
      ArrowDown: [0, -NOZZLE_KEY_DEG],
    };
    if (!jet || !turns[event.key]) return;
    event.preventDefault();
    event.stopPropagation();
    changeNozzle(key, { nozzle: turnNozzle(jet.nozzle, ...turns[event.key]) });
  };

  // ---------- attractor under the finger (« Au centre ») ----------
  const attractorActive = enabled && state.gravity?.strength === 'centre';
  /** The drag in progress: the plane it moves in (through the centre at its start, facing the viewer), the last centre sent. */
  const attracting = useRef<{ planePoint: Vec3; planeNormal: Vec3; centre: Vec3 | null } | null>(null);
  const moveLive = useMemo(
    () =>
      latestPerFrame(
        (centre: Vec3) => {
          if (runtime?.moveField(centreId, centre).ok && attracting.current)
            attracting.current.centre = centre;
        },
        (callback) => requestAnimationFrame(callback),
        (handle) => cancelAnimationFrame(handle),
      ),
    [runtime, centreId],
  );
  useEffect(() => () => moveLive.cancel(), [moveLive]);
  /** A drag in the tank while « Au centre » is on: the attractor's centre follows the finger, one `moveField` per frame at
   * most; released, it stays there. A press without a move leaves it where it is. */
  const dragAttractor = (css: Vec2, phase: 'start' | 'move' | 'end' | 'cancel') => {
    if (!runtime) return;
    if (phase === 'start') {
      const centre = runtime.fieldCentre(centreId) ?? stateRef.current.attractor ?? home,
        at = runtime.screenPoint(centre);
      attracting.current = {
        planePoint: centre,
        planeNormal: runtime.rayAt(at ?? css).direction.map((v) => -v) as unknown as Vec3,
        centre: null,
      };
      return;
    }
    const drag = attracting.current;
    if (!drag) return;
    if (phase === 'move') {
      const ray = runtime.rayAt(css),
        centre = attractorUnder(tank, ray.origin, ray.direction, drag.planePoint, drag.planeNormal);
      if (centre) moveLive.push(centre);
      return;
    }
    moveLive.flush();
    attracting.current = null;
    if (drag.centre)
      commit({
        ...stateRef.current,
        attractor: attractorCentred(tank, drag.centre, home) ? null : drag.centre,
      });
  };
  const recentre = () => {
    if (runtime?.moveField(centreId, home).ok) commit({ ...stateRef.current, attractor: null });
  };

  // Grips sit on the nozzles' tips and the mark on the attractor, every frame (the view and the tank may move; the
  // attractor's centre is the solver's, so the mark follows a rewind and the replay).
  const overlaysOn = enabled && ready && (state.jets.length > 0 || attractorActive);
  useEffect(() => {
    if (!runtime || !overlaysOn) return;
    let frame = 0;
    const place = (element: HTMLElement | null | undefined, point: Vec3 | null) => {
      const canvas = canvasOf(element),
        main = canvas?.closest('main');
      if (!element || !canvas || !main) return;
      const at = point ? runtime.screenPoint(point) : null,
        rect = canvas.getBoundingClientRect(),
        origin = main.getBoundingClientRect();
      element.style.visibility = at ? '' : 'hidden';
      if (at)
        element.style.transform = `translate(${rect.left - origin.left + at[0]}px, ${rect.top - origin.top + at[1]}px)`;
    };
    const loop = () => {
      for (const jet of stateRef.current.jets) {
        const nozzle = aiming.current?.key === jet.key ? aiming.current.nozzle : jet.nozzle;
        // Ahead of the tip along the jet, so the handle never hides the nozzle itself.
        place(
          grips.current.get(jet.key),
          nozzleTip(nozzle).map((p, a) => p + nozzle.direction[a] * HANDLE_AHEAD_METRES) as unknown as Vec3,
        );
      }
      place(mark.current, runtime.fieldCentre(centreId));
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [runtime, overlaysOn]);

  const overlays = enabled &&
    ready && [
      ...state.jets.map((jet) =>
        h(
          'div',
          {
            key: `nozzle-${jet.key}`,
            class: 'liquid-nozzle-grip',
            'data-flowing': jetFlowing(jet, status?.jets),
            ref: (element: HTMLDivElement | null) => {
              if (element) grips.current.set(jet.key, element);
              else grips.current.delete(jet.key);
            },
          },
          h(
            'button',
            {
              type: 'button',
              class: 'liquid-nozzle-handle',
              'aria-label': numbered(c.aimNozzle, jet.label),
              title: text(c.aimNozzleHint),
              'aria-describedby': 'liquid-nozzle-help',
              onPointerDown: (event: PointerEvent) => aimPointer(jet.key, event, 'start'),
              onPointerMove: (event: PointerEvent) => aimPointer(jet.key, event, 'move'),
              onPointerUp: (event: PointerEvent) => aimPointer(jet.key, event, 'end'),
              onPointerCancel: (event: PointerEvent) => aimPointer(jet.key, event, 'end'),
              onKeyDown: (event: KeyboardEvent) => aimKey(jet.key, event),
            },
            h('span', { class: 'liquid-nozzle-number', 'aria-hidden': true }, String(jet.label)),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'liquid-nozzle-remove',
              'aria-label': numbered(c.removeNozzle, jet.label),
              title: text(c.removeNozzleHint),
              onPointerDown: (event: PointerEvent) => event.stopPropagation(),
              onClick: () => removeNozzle(jet.key),
            },
            h(Icon, { name: 'close' }),
          ),
        ),
      ),
      state.jets.length > 0 &&
        h(
          'span',
          { key: 'nozzle-help', class: 'ui-sr-only', id: 'liquid-nozzle-help' },
          text(c.aimNozzleHint),
        ),
    ];
  // Under the menus (the workshop renders it before its dock): a mark, not a control.
  const attractorMark =
    enabled &&
    ready &&
    attractorActive &&
    h('div', { ref: mark, class: 'liquid-attractor-mark', 'aria-hidden': true });

  // The reservoir only shrinks (no recycling) and a rewind gives back at most what it held at the start: its fullest
  // reading for this runtime is the 100 % of the gauge.
  const reserveFull = useRef<{ runtime: LiquidRuntime | null; particles: number }>({
    runtime: null,
    particles: 0,
  });
  if (reserveFull.current.runtime !== runtime) reserveFull.current = { runtime, particles: 0 };
  reserveFull.current.particles = Math.max(
    reserveFull.current.particles,
    status?.pour?.remainingParticles ?? 0,
  );
  const reserve = reservePercent(status?.pour, reserveFull.current.particles || undefined);
  const summary = enabled
    ? [
        state.gravity
          ? `${text(c.freeGravity)} : ${text(STRENGTH_COPY[state.gravity.strength])}${state.gravity.strength === 'earth' || state.gravity.strength === 'moon' ? `, ${text(DIRECTION_COPY[dialDirection(state.gravity.angleDeg)])}` : ''}${attractorActive && state.attractor ? `, ${text(c.attractorMoved)}` : ''}.`
          : '',
        state.waves
          ? `${text(c.waveMachine)} : ${text(RHYTHM_COPY[state.waves.rhythm])}, ${text(HEIGHT_COPY[state.waves.height]).toLowerCase()}.`
          : '',
        state.jets.length
          ? `${text(c.waterJet)} : ${state.jets.map((jet) => `${numbered(c.nozzleNumber, jet.label).toLowerCase()} ${text(FLOW_COPY[jet.rate]).toLowerCase()}${jetFlowing(jet, status?.jets) ? '' : ` (${text(c.nozzleStopped)})`}`).join(', ')}${reserve === null ? '' : `, ${text(c.reserve).toLowerCase()} ${reserve} %`}.`
          : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  /** P14: replays the forces of a share link through the same commands as by hand (once, when the water is ready). */
  const applyShared = (shared: {
    readonly gravity: GravityForce | null;
    readonly waves: WaveMachine | null;
    readonly jets: readonly { readonly nozzle: Nozzle; readonly rate: JetRate }[];
    readonly attractor: Vec3 | null;
  }) => {
    if (!runtime) return;
    if (shared.gravity) applyGravity(shared.gravity);
    if (shared.waves) applyWaves(shared.waves);
    for (const jet of shared.jets) addNozzle(jet.nozzle, jet.rate);
    if (
      shared.attractor &&
      shared.gravity?.strength === 'centre' &&
      runtime.moveField(centreId, shared.attractor).ok
    )
      commit({ ...stateRef.current, attractor: shared.attractor });
  };

  /** U4: what differs from the forces the scene starts with, and the way to put it back on a new solver. */
  const changes = (): ForcesChange => forcesChange(start, stateRef.current);
  const applyChanges = ({ gravity, waves, jets, attractor }: ForcesChange) => {
    if (!runtime) return;
    if (gravity !== undefined) applyGravity(gravity);
    if (waves !== undefined) applyWaves(waves);
    if (jets) {
      const own = stateRef.current.jets;
      own.forEach((jet, index) => jets.authored.includes(index) || removeNozzle(jet.key));
      for (const jet of jets.added) addNozzle(jet.nozzle, jet.rate);
    }
    if (attractor && runtime.moveField(centreId, attractor).ok) commit({ ...stateRef.current, attractor });
  };

  return {
    state,
    ready,
    changes,
    applyChanges,
    applyGravity,
    liveGravity: live,
    applyWaves,
    addNozzle,
    applyShared,
    addDefaultNozzle,
    changeNozzle,
    removeNozzle,
    removeAllNozzles,
    dropNozzle,
    overlays,
    attractorMark,
    summary,
    reserve,
    attractorActive,
    dragAttractor,
    recentre,
    sceneWaves: authored.waveMaker ? sceneRhythms(scene.id) : null,
    overflowAvailable,
    overflowOpen: status?.overflowOpen ?? false,
    setOverflow,
    pulseAvailable,
    pulseReady: ready && !state.waves && pulseCanStart(piston),
    pulseReturnable: ready && pulseCanReturn(piston),
    wavesRunning: !!state.waves,
    playPulse,
    returnPiston,
    pulseOptions,
    pistonOnly: pistonOnly(scene.id),
    takesNozzles: takesNozzles(scene),
    takesPiston,
    flowing: (jet: JetSetting) => jetFlowing(jet, status?.jets),
  };
}
export type Forces = ReturnType<typeof useForces>;

export interface ForcesMenuProps {
  readonly forces: Forces;
  /** Starts dragging a nozzle out of the menu, as objects out of the tray; a plain click places it on the next free wall. */
  readonly onNozzlePress: (event: PointerEvent) => void;
  readonly onNozzleClick: (event?: MouseEvent) => void;
  /** Rotation and the up-and-down shake, named here so they are found: in the bar, or in their experiences. */
  readonly spinInBar: boolean;
  readonly shakeInBar: boolean;
}

const ForcesPanel = deferred<ForcesPanelProps>(() =>
  import('./ForcesPanel').then((module) => module.default),
);

export function ForcesMenu(props: ForcesMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null),
    [opened, setOpened] = useState(false);
  // The settings stay open while one plays with the water; « Fermer » closes the menu.
  return h(
    'details',
    {
      ref: menu,
      class: 'liquid-menu liquid-forces-menu',
      onToggle: () => {
        if (menu.current?.open) setOpened(true);
      },
    },
    h(
      'summary',
      { class: 'liquid-menu-trigger', 'aria-label': text(c.forces), title: text(c.forcesHint) },
      h(Icon, { name: 'forces' }),
      h('span', { class: 'ui-tool-label' }, text(c.forces)),
    ),
    h(
      'div',
      { class: 'liquid-menu-options liquid-forces-panel', role: 'group', 'aria-label': text(c.forces) },
      h(ForcesPanel, {
        ...props,
        active: props.forces.ready || opened,
        close: () => menu.current?.removeAttribute('open'),
      }),
      h(MenuCloseButton, null),
    ),
  );
}
