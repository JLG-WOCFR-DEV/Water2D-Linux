import { h } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ExperienceTool } from '../content/schema';
import type { ToolPointerEvent } from '../contracts/tools';
import {
  DEFAULT_BRUSH,
  LIQUID_LIMITS,
  type BoxBoundsSpec,
  type BrushTool,
  type DyePigment,
  type GraphicsSpec,
  type LightSpec,
  type LiquidCapability,
  type LiquidStatus,
  type LiquidTier,
  type LiquidTool,
  type PlaybackRate,
  type PourRequest,
  type ShakeSpec,
  type ViewSpec,
} from '../liquid/api';
import type { LiquidRuntime } from '../liquid/runtime';
import { loadRuntime } from '../liquid/loadRuntime';
import type { I18n } from '../params/types';
import type { SceneDoc4 } from '../scene-v2/types';
import type { SolidDef } from '../content/schema';
import solidsDocument from '../content/solids.json';
import type { BodyInspectorProps } from './BodyInspector';
import { bodyListLabel, bodyName } from './bodyLabels';
export { selectionView } from './bodyLabels';
import { deferred } from './deferred';
import {
  CALLOUT_EASE_MS,
  calloutPlacement,
  easeCalloutPose,
  easeToward,
  menuShift,
  type CalloutPose,
} from './callout';
import { BubbleSound } from './bubbleSound';
import { Loading, type LoadingSource } from './Loading';
import { TimeBar } from './TimeBar';
import { inspectorCopy, liquidWorkshopCopy } from './copy';
import { Dialog } from './overlays';
import { Icon } from './primitives';
import { TRAY_OBJECTS, traySize, type TrayObject } from './objectTray';
import { pinchStep } from './workshopGestures';
import {
  liftMakesSense,
  reserveFullest,
  reserveRanDry,
  sloshFrequencyHz,
  gravityFromDial,
  tiltFromDrag,
  tiltRelaxed,
  takesNozzles,
  waveFrequencyHz,
  type WorkshopPreset,
} from './forces';
import { ForcesMenu, useForces } from './ForcesMenu';
import { LIGHT_PRESETS, LightMenu, lightLabel, litWaterBounds, openingLight, presetLight } from './LightMenu';
import { PhysicsOverlay, ViewMenu, viewOfKey } from './ViewMenu';
import { AspectMenu } from './AspectMenu';
import { DAY_SECONDS, hourOf, sunAt } from './dayCycle';
import { atmosphereOf, type AtmosphereId } from './atmosphere';
import { DEFAULT_WATER_STYLE, foamKindOf, isDefaultStyle, styledWater, type WaterStyle } from '../liquid/waterStyle';
import { ViewDivider } from './ViewDivider';
import { BrushMenu, BrushRing } from './BrushMenu';
import { TryCompare } from './TryCompare';
import { PerformanceHud } from './PerformanceHud';
import { FluidsMenu } from './FluidsMenu';
import { MenuCloseButton, closeOtherMenus } from './menuClose';
import { saveTierPreference } from '../liquid/api';
import { readGraphicsPreference, saveGraphicsPreference } from '../liquid/graphicsPrefs';
import { clearTierPreference, readTierPreference } from '../liquid/tier';
import { BareView } from './BareView';
import { KeyboardView } from './keyboardView';
import { createActiveDose, resumeDose, stepActiveDose, type ActiveDose } from './doseControl';
import { tapVelocity } from '../render/core/tap/Tap';
import { isVerticalPour } from '../liquid/apic/materials';
import { createStatusGate } from './statusGate';
import { moveInGroup } from './navigation';
import { EASED_EXPERIENCES, minimumTierFor } from '../play/quality';
import { thumbnailFor } from '../play/thumbnails';
import type { JourneyRoute } from '../play/journeys';
import { JourneyCard } from './JourneyCard';
import { advanceTour, readTourDone, tourStep, writeTourDone, TOUR_STEPS, type TourStep } from './tour';
import { bodyChanges, isUntouched, lightChange, sceneBodies, type Composition } from './composition';
import { decodeShare, SHARE_PARAM, sharedBodyRequests, type SharedSettings } from './share';
import type { Vec2, Vec3 } from '../contracts/common';
import { notify, say, ui } from './state';
import { applyView, EXPERIENCE_VIEWS, portraitViewFor } from '../play/views';
import { freeArea } from '../render/core/scene/framing';
import type { CameraView } from '../render/core/math';
import { bubbleFor } from './bubbles';
import { OPENING_RATES, openingFor } from '../play/openings';
import { HELD_AT_START } from '../play/held';
import { INVITATIONS, INVITATION_PAUSE_MS, nextInvitation, type InvitationStep } from '../play/invitations';
import type { MoonHandle as MoonHandlePart } from './MoonHandle';
import type { ProbeHandle as ProbeHandlePart } from './ProbeHandle';
import type { PushGauge as PushGaugePart } from './PushGauge';
import type { ValveHandle as ValveHandlePart } from './ValveHandle';
import { probeStart } from './probe';
import { tidesOf } from './tides';
import './liquidWorkshop.css';

/** O3: what the loading screen reads while the engine's chunk is on its way: nothing yet, stage « adapter » at 0 %. */
const ENGINE_PENDING: LoadingSource = {
  status: () => null,
  subscribe: () => () => {},
  onProgress: () => () => {},
};

/**
 * O3: parts that only some visits show (the Moon of the tides, the pressure probe, the push on the bar), fetched when they first appear.
 */
type PropsOf<C> = C extends (props: infer P) => unknown ? P : never;
const MoonHandle = deferred<PropsOf<typeof MoonHandlePart>>(() =>
  import('./MoonHandle').then((module) => module.MoonHandle),
);
const ProbeHandle = deferred<PropsOf<typeof ProbeHandlePart>>(() =>
  import('./ProbeHandle').then((module) => module.ProbeHandle),
);
const PushGauge = deferred<PropsOf<typeof PushGaugePart>>(() =>
  import('./PushGauge').then((module) => module.PushGauge),
);
const ValveHandle = deferred<PropsOf<typeof ValveHandlePart>>(() =>
  import('./ValveHandle').then((module) => module.ValveHandle),
);

/** A4: the object inspector is not in the first image; fetched once the water is on screen. */
const BodyInspector = deferred<BodyInspectorProps>(() =>
  import('./BodyInspector').then((module) => module.BodyInspector),
);

export const GRAVITY_PRESETS = [
  { id: 'earth', gravity: [0, -9.81, 0] as const, copy: 'earth' },
  { id: 'moon', gravity: [0, -1.62, 0] as const, copy: 'moon' },
  { id: 'weightless', gravity: [0, 0, 0] as const, copy: 'weightless' },
  { id: 'inverted', gravity: [0, 9.81, 0] as const, copy: 'inverted' },
] as const;
/** A1: panels that may run across the canvas; the free area between them is where the tank is framed. */
const FRAMING_OVERLAYS = '.play-experience-banner, .liquid-journey, .liquid-workshop-dock';

/**
 * P17 Courant de densité: the floor tilted towards the far end, as Codex's measured course does it (gₓ = 3 then
 * 6 m/s², gᵧ unchanged); offered only where the experience was measured with them.
 */
export const SLOPE_PRESETS = [
  { id: 'slope', gravity: [3, -9.81, 0] as const, copy: 'slope' },
  { id: 'steep', gravity: [6, -9.81, 0] as const, copy: 'steep' },
] as const;
const SLOPE_SCENES: ReadonlySet<string> = new Set(['courant-densite']);
const ALL_GRAVITY_PRESETS = [...GRAVITY_PRESETS, ...SLOPE_PRESETS] as const;
export type GravityPresetId = (typeof ALL_GRAVITY_PRESETS)[number]['id'];

/**
 * P4 shake presets, from linear water waves f = sqrt(g k tanh(k h)) / 2π (MIT OCW, Hydrodynamics, 2005). Side to side
 * drives the first sloshing mode, k = π / L, 4 mm. Up and down drives Faraday waves at twice the frequency of the mode
 * of half the tank length, k = 2π / (L / 2) (6 cm of water: 4.2 Hz), at 3 mm: 1.5 times the measured threshold (2 mm),
 * a saturated wave of about 15 mm instead of 4 mm's 42 mm overshoot (journal/P4.md, sweep of 18 October).
 */
export type ShakePresetId = 'off' | 'vertical' | 'horizontal';
const SHAKE_AMPLITUDE_METRES = 0.004;
const FARADAY_AMPLITUDE_METRES = 0.0065;
/** Standing-wave seed for Faraday resonance: excites the subharmonic mode cleanly across the tank. */
export const FARADAY_SEED = { radiusMetres: 0.06, upMetresPerSecond: 0.22 } as const;
export { sloshFrequencyHz, waveFrequencyHz } from './forces';
export function shakeSpecFor(id: ShakePresetId, lengthMetres: number, depthMetres: number): ShakeSpec | null {
  if (id === 'off') return null;
  return id === 'vertical'
    ? {
        axis: 'y',
        amplitudeMetres: FARADAY_AMPLITUDE_METRES,
        frequencyHz: 2 * waveFrequencyHz(lengthMetres / 2, depthMetres),
      }
    : {
        axis: 'x',
        amplitudeMetres: SHAKE_AMPLITUDE_METRES,
        frequencyHz: sloshFrequencyHz(lengthMetres, depthMetres),
      };
}
const shakePresetOf = (shake: { readonly axis: 'x' | 'y' } | null | undefined): ShakePresetId =>
  !shake ? 'off' : shake.axis === 'y' ? 'vertical' : 'horizontal';
/** P4 spin presets, rad/s (Newton's bucket: the surface is z = ω²r² / 2g; 4 rad/s is the scene's default). */
export const SPIN_PRESETS = [
  { id: 'off', radiansPerSecond: 0 },
  { id: 'slow', radiansPerSecond: 2 },
  { id: 'fast', radiansPerSecond: 4 },
  { id: 'faster', radiansPerSecond: 6 },
] as const;
/** P17 Feuilles de thé: 6 rad/s is the measured course's spin; elsewhere it would spill the product tank. */
const FASTER_SPIN_SCENES: ReadonlySet<string> = new Set(['feuilles-the']);
/** P17 Feuilles de thé: the ink gathers once the spinning tank stops; said once, after about ten simulated seconds. */
const STOP_REMINDER_SECONDS = 10;
const spinPresetOf = (omega: number | undefined): SpinPresetId =>
  SPIN_PRESETS.reduce((best, preset) =>
    Math.abs(preset.radiansPerSecond - (omega ?? 0)) < Math.abs(best.radiansPerSecond - (omega ?? 0))
      ? preset
      : best,
  ).id;
export type SpinPresetId = (typeof SPIN_PRESETS)[number]['id'];

export type LiquidWorkshopTool =
  | 'stir'
  | 'grab'
  | 'orbit'
  | 'ball'
  | 'waves'
  | 'gravity'
  | 'forces'
  | 'shake'
  | 'spin'
  | 'light'
  | 'dive'
  | 'matter'
  | 'layers'
  | 'sound'
  | 'pour'
  | 'pause'
  | 'rate';
/** P7 tap: what it can pour (liquids.json ids) and the rate, within LIQUID_LIMITS.pour. */
export const POUR_MATERIALS = ['eau', 'eau-salee', 'huile-tournesol', 'miel'] as const;
export type PourMaterial = (typeof POUR_MATERIALS)[number];
export const POUR_RATE_LITRES_PER_SECOND = 0.08;
/** P8: a scene whose emitter has an initial velocity is a directed nozzle (Fontaine de Colladon); Verser relaunches it. */
export function sceneNozzle(scene: SceneDoc4): {
  materialId: string;
  positionMetres: Vec3;
  rateLitresPerSecond: number;
  velocityMPerSecond: Vec3;
} | null {
  const emitter = scene.emitters.find(
    (candidate) =>
      candidate.enabled && candidate.massKgPerSecond > 0 && Math.hypot(...candidate.velocityMPerSecond) > 0,
  );
  const density =
    emitter &&
    scene.fluidMaterials.find((material) => material.id === emitter.fluidMaterialId)?.densityKgPerM3;
  if (!emitter || !density) return null;
  return {
    materialId: emitter.fluidMaterialId,
    positionMetres: emitter.bounds.min.map((v, a) => (v + emitter.bounds.max[a]) / 2) as unknown as Vec3,
    rateLitresPerSecond: (emitter.massKgPerSecond / density) * 1000,
    velocityMPerSecond: [...emitter.velocityMPerSecond] as unknown as Vec3,
  };
}
/** The liquid an experience pours by default: the one of its fluid materials that is not water, else water. */
export function defaultPourMaterial(scene: SceneDoc4, tools: readonly ExperienceTool[]): PourMaterial {
  if (!tools.includes('pour')) return 'eau';
  const ids = scene.fluidMaterials.map((material) => material.id);
  if (scene.id === 'miel' || ids.includes('miel')) return 'miel';
  if (ids.includes('huile-tournesol') || ids.includes('huile-olive')) return 'huile-tournesol';
  if (ids.includes('eau-salee')) return 'eau-salee';
  return 'eau';
}
/** P6 ink: a tap on the water drops this much pigment in a 3 cm sphere, 2 cm under the picked surface point. */
export const INK_DROP = { radiusMetres: 0.03, amount: 0.6, depthMetres: 0.02 } as const;
export type Pigment = 'cyan' | 'magenta' | 'yellow';
/**
 * P6 layers: the same two stacked liquids with the heavier one below (stable) or on top (Rayleigh-Taylor), the
 * interface perturbation only in the unstable order. Scenes with other region layouts are returned unchanged.
 */
export function layeredScene(scene: SceneDoc4, heavyOnTop: boolean): SceneDoc4 {
  const regions = scene.initialFluidRegions ?? [];
  if (regions.length !== 2) return scene;
  const density = (id: string) =>
    scene.fluidMaterials.find((material) => material.id === id)?.densityKgPerM3 ?? 0;
  const [light, heavy] = [...regions].sort((a, b) => density(a.fluidMaterialId) - density(b.fluidMaterialId));
  if (density(light.fluidMaterialId) === density(heavy.fluidMaterialId)) return scene;
  const bottom = Math.min(light.bounds.min[1], heavy.bounds.min[1]),
    thick = (r: typeof light) => r.bounds.max[1] - r.bounds.min[1];
  const lower = heavyOnTop ? light : heavy,
    upper = heavyOnTop ? heavy : light;
  const place = (r: typeof light, y0: number, perturb: boolean) => ({
    ...r,
    bounds: {
      min: [r.bounds.min[0], y0, r.bounds.min[2]] as const,
      max: [r.bounds.max[0], y0 + thick(r), r.bounds.max[2]] as const,
    },
    ...(perturb && heavy.interfacePerturbation ? { interfacePerturbation: heavy.interfacePerturbation } : {}),
  });
  const { interfacePerturbation: _dropped, ...upperBase } = upper;
  return {
    ...scene,
    initialFluidRegions: [
      place({ ...lower, interfacePerturbation: undefined } as typeof light, bottom, false),
      place(upperBase as typeof light, bottom + thick(lower), heavyOnTop),
    ],
  };
}
type PointerTool = LiquidTool;
const HINT_STORAGE_KEY = 'water2d.gestureHintSeen';
/** U3 drag and drop: a tray object released over the tank falls from the rim above the picked point, kept off the walls. */
export function dropPointAt(
  tank: { readonly min: readonly number[]; readonly max: readonly number[] },
  size: number,
  picked: readonly number[],
): [number, number, number] {
  const inside = (axis: 0 | 2) =>
    Math.min(tank.max[axis] - size * 1.2, Math.max(tank.min[axis] + size * 1.2, picked[axis]));
  return [inside(0), tank.max[1] - size * 1.5, inside(2)];
}
/** A press becomes a drag once the pointer has moved this far (CSS pixels). */
export const DRAG_THRESHOLD_PX = 6;
/** Drop points walk a 4 x 2 pattern above the water so new objects do not land on one another. */
export function dropPoint(
  tank: { readonly min: readonly number[]; readonly max: readonly number[] },
  size: number,
  index: number,
): [number, number, number] {
  const column = index % 4,
    row = Math.floor(index / 4) % 2;
  const x = tank.min[0] + (tank.max[0] - tank.min[0]) * (0.2 + 0.2 * column),
    z = tank.min[2] + (tank.max[2] - tank.min[2]) * (row ? 0.65 : 0.35);
  return [x, tank.max[1] - size * 1.5, z];
}
const readHintSeen = () => {
  try {
    return localStorage.getItem(HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};
const writeHintSeen = () => {
  try {
    localStorage.setItem(HINT_STORAGE_KEY, '1');
  } catch {
    /* private mode: the hint simply returns */
  }
};
const RATES: readonly PlaybackRate[] = [1, 0.5, 0.25, 0.1];
const SOLIDS = solidsDocument.solids as readonly SolidDef[];
/** Canvas bands the callout stays out of: the header bar above, the dock below (CSS pixels). */
const CALLOUT_RESERVE = { top: 72, bottom: 88 } as const;
/** Height kept free above the dock for a message: the toast (38 px) and its 12 px gap. */
const TOAST_SLOT = 50;
/** Said or refused once, not at every experience: the light-quality offer once declined, the note on a kept quality. */
const session = { paceDeclined: false, qualityNoted: false, invited: false };
const OBJECT_TARGET_MIN = 36;
const TOOL_HINTS = {
  stir: 'stirHint',
  grab: 'grabHint',
  orbit: 'orbitHint',
  ball: 'ballHint',
  waves: 'waveHint',
  gravity: 'gravityHint',
  forces: 'forcesHint',
  shake: 'shakeHint',
  spin: 'spinHint',
  light: 'lightHint',
  dive: 'diveHint',
  matter: 'inkHint',
  layers: 'layersHint',
  sound: 'soundHint',
  pour: 'pourHint',
  pause: 'pauseHint',
  rate: 'speedHint',
} as const satisfies Record<LiquidWorkshopTool, keyof typeof liquidWorkshopCopy>;

export function workshopHint(tool: LiquidWorkshopTool): I18n {
  return liquidWorkshopCopy[TOOL_HINTS[tool]];
}

export function nextRate(rate: PlaybackRate): PlaybackRate {
  return RATES[(RATES.indexOf(rate) + 1) % RATES.length];
}

/** Dock actions of an experience; stir, grab and turn are gestures (phase 3) but stay listed for help and capability checks. */
export function visibleTools(
  capabilities: readonly LiquidCapability[],
  tools: readonly ExperienceTool[],
): readonly LiquidWorkshopTool[] {
  const visible: LiquidWorkshopTool[] = [];
  if (tools.includes('stir')) visible.push('stir');
  if (tools.includes('grab') && capabilities.includes('bodies')) visible.push('grab');
  visible.push('orbit');
  if (tools.includes('ball') && capabilities.includes('bodies')) visible.push('ball');
  if (tools.includes('waves') && capabilities.includes('waves')) visible.push('waves');
  if (tools.includes('gravity') && capabilities.includes('gravity-vector')) visible.push('gravity');
  if (tools.includes('forces') && capabilities.includes('gravity-vector')) visible.push('forces'); // P10: gravity, waves and jet
  if (tools.includes('shake') && capabilities.includes('shake')) visible.push('shake');
  if (tools.includes('spin') && capabilities.includes('rotation')) visible.push('spin');
  // The light is set live in every experience (it changes no simulated state); the 'light' tool marks the ones about it.
  if (capabilities.includes('caustics')) visible.push('light');
  if (tools.includes('dive') && capabilities.includes('underwater')) visible.push('dive');
  if (tools.includes('matter') && capabilities.includes('dye')) visible.push('matter');
  if (tools.includes('layers') && capabilities.includes('salinity')) visible.push('layers');
  if (tools.includes('sound') && capabilities.includes('audio-events')) visible.push('sound');
  if (tools.includes('pour')) visible.push('pour'); // refused by the runtime until it pours
  visible.push('pause', 'rate');
  return visible;
}

export interface PointerEventLike {
  readonly clientX: number;
  readonly clientY: number;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly buttons: number;
  readonly timeStamp: number;
}
export interface CanvasRectLike {
  readonly left: number;
  readonly top: number;
}

export function toPointerEvent(
  event: PointerEventLike,
  canvasRect: CanvasRectLike,
  phase: ToolPointerEvent['phase'],
): ToolPointerEvent {
  const device = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
  return {
    device,
    pointerId: event.pointerId,
    phase,
    canvasCssPixels: [event.clientX - canvasRect.left, event.clientY - canvasRect.top],
    worldMetres: null,
    pressure: Math.min(1, Math.max(0, event.pressure)),
    tiltRadians: [(event.tiltX * Math.PI) / 180, (event.tiltY * Math.PI) / 180],
    buttons: event.buttons,
    timestampSeconds: event.timeStamp / 1000,
  };
}

export function cycleSelection(
  ids: readonly string[],
  currentId: string | null,
  direction: -1 | 1,
): string | null {
  if (!ids.length) return null;
  const index = ids.indexOf(currentId ?? '');
  if (index === -1) return direction === 1 ? ids[0] : ids[ids.length - 1];
  return ids[(index + direction + ids.length) % ids.length];
}

export interface PendingSelection {
  readonly id: string;
  readonly expiresAt: number;
}
export function pendingSelectionActive(
  pending: PendingSelection | null,
  selectedId: string | null,
  now: number,
): boolean {
  return pending !== null && pending.id === selectedId && now < pending.expiresAt;
}

export type WorkshopShortcut =
  | 'toggle-pause'
  | 'step'
  | 'wave'
  | 'add-ball'
  | 'previous-body'
  | 'next-body'
  | 'inspect-body'
  | 'remove-body'
  | 'release-body'
  | 'toggle-interface'
  | 'deselect';
export interface ShortcutModifiers {
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly altGraph?: boolean;
}
export function shortcutFor(
  key: string,
  focusInField: boolean,
  modifiers: boolean | ShortcutModifiers = false,
): WorkshopShortcut | null {
  // Option/AltGr may produce the bracket character itself, notably on French layouts.
  const layoutBracket =
    typeof modifiers !== 'boolean' &&
    (key === '[' || key === ']') &&
    !modifiers.metaKey &&
    (!modifiers.ctrlKey || modifiers.altGraph);
  const modified =
    typeof modifiers === 'boolean'
      ? modifiers
      : !!(modifiers.metaKey || modifiers.ctrlKey || modifiers.altKey) && !layoutBracket;
  if (focusInField || modified) return null;
  if (key.toLowerCase() === 'w') return 'wave';
  if (key.toLowerCase() === 'b') return 'add-ball';
  if (key === '[') return 'previous-body';
  if (key === ']') return 'next-body';
  if (key.toLowerCase() === 'o') return 'inspect-body';
  if (key.toLowerCase() === 'l') return 'release-body';
  if (key.toLowerCase() === 'h') return 'toggle-interface';
  if (key === 'Delete' || key === 'Backspace') return 'remove-body';
  return key === 'Escape' ? 'deselect' : null;
}

/** Objects just put back are read from the card within this long (ms): a second « Recommencer » before it keeps them. */
const SETTLING_MS = 1000;

export interface LiquidWorkshopProps {
  readonly scene: SceneDoc4;
  readonly title: I18n;
  readonly tools: readonly ExperienceTool[];
  /** P10: a workshop vignette of the drawer (ball, wave machine, jet), applied once the water is ready. */
  readonly preset?: WorkshopPreset | null;
  /** P15: the free workshop opened as the home page shows the first-launch tour (once per browser). */
  readonly tour?: boolean;
  /** A1: which opening plays (`openings.ts`): the experience's id, or `atelier` for the free workshop. */
  readonly openingKey?: string;
  /** Fiche 6: active guided journey route, when entered via `#/parcours/<id>/<step>`. */
  readonly journey?: JourneyRoute | null;
}

const text = (copy: I18n) => say(copy.fr, copy.en);
const sameGravity = (left: readonly number[], right: readonly number[]) =>
  left.every((value, index) => value === right[index]);
const presetFor = (gravity: readonly number[]): GravityPresetId =>
  ALL_GRAVITY_PRESETS.find((preset) => sameGravity(preset.gravity, gravity))?.id ?? 'earth';
/** The share link of the page, when it reads (P14). */
const sharedOnPage = (): SharedSettings | null => {
  const code = new URLSearchParams(location.search).get(SHARE_PARAM);
  return code ? decodeShare(code) : null;
};
const focusInField = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])');

export function LiquidWorkshop({
  scene: authoredScene,
  title,
  tools,
  preset = null,
  tour = false,
  openingKey,
  journey = null,
}: LiquidWorkshopProps) {
  // P6 layers: the authored order is "heavy on top" when the scene stacks two liquids that way; the toggle restarts.
  const authoredHeavyOnTop = useMemo(
    () =>
      layeredScene(authoredScene, true) === authoredScene ||
      JSON.stringify(layeredScene(authoredScene, true).initialFluidRegions) ===
        JSON.stringify(authoredScene.initialFluidRegions),
    [authoredScene],
  );
  const [heavyOnTop, setHeavyOnTop] = useState(authoredHeavyOnTop);
  const scene = useMemo(
    () => (heavyOnTop === authoredHeavyOnTop ? authoredScene : layeredScene(authoredScene, heavyOnTop)),
    [authoredScene, heavyOnTop, authoredHeavyOnTop],
  );
  const [pigment, setPigment] = useState<Pigment>('cyan');
  // P7 sound: one synth per workshop, started from the button (browsers need a gesture), silenced on leaving.
  const sound = useRef<BubbleSound | null>(null);
  // P7 tap: one pour at a time, from the spout, of the experience's liquid (a menu picks it when several make sense).
  const [pourMaterial, setPourMaterial] = useState<PourMaterial>(() =>
    defaultPourMaterial(authoredScene, tools),
  );
  const nozzle = useMemo(() => sceneNozzle(authoredScene), [authoredScene]);
  /** A jet out of a wall, against a tap's stream falling straight down (Miel, L'aquarium qui déborde). */
  const directed = nozzle !== null && !isVerticalPour(nozzle.velocityMPerSecond);
  const tides = useMemo(() => tidesOf(authoredScene), [authoredScene]);
  const pourCopy = {
    eau: liquidWorkshopCopy.pourWater,
    'eau-salee': liquidWorkshopCopy.pourSalt,
    'huile-tournesol': liquidWorkshopCopy.pourOil,
    miel: liquidWorkshopCopy.pourHoney,
  } as const;
  const [soundOn, setSoundOn] = useState(false);
  useEffect(
    () => () => {
      sound.current?.dispose();
      sound.current = null;
    },
    [],
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<LiquidRuntime | null>(null);
  const activePointers = useRef(new Map<number, PointerTool>());
  const pressOrigin = useRef(new Map<number, Vec2>());
  /** Bocal rond: the pointer leaning the bowl, where its drag started and the angle it holds; the frame of the return. */
  const tilting = useRef<{ pointerId: number; x: number; angle: number } | null>(null),
    tiltReturn = useRef(0);
  /** The object under each pressing pointer: a release without a drag opens its settings. */
  const grabbed = useRef(new Map<number, string | null>());
  const touches = useRef(new Map<number, Vec2>());
  const pinch = useRef<[Vec2, Vec2] | null>(null);
  /** P10: the pointer moving the « Au centre » attractor, if any (one at a time). */
  const attracting = useRef<number | null>(null);
  const [runtime, setRuntime] = useState<LiquidRuntime | null>(null);
  const [status, setStatus] = useState<LiquidStatus | null>(null);
  // The visitor's tap is not the Forces menu's nozzles, which may have started first.
  const pourId = (nozzle ? status?.pour?.activeEmitterId : status?.pour?.tapEmitterId) ?? null;
  const pourEmpty = (status?.pour?.remainingParticles ?? 1) <= 0;
  const [retry, setRetry] = useState(0);
  /** O3: the engine's chunk could not be fetched; the loading screen offers a retry. */
  const [engineFailed, setEngineFailed] = useState(false);
  const [gesture, setGesture] = useState<PointerTool | null>(null);
  /** K3: what a drag in the water does; a chosen gesture comes before moving the attractor. */
  const [brush, setBrush] = useState<BrushTool>(DEFAULT_BRUSH);
  const [comparing, setComparing] = useState(false);
  const brushHeld = useRef(false);
  brushHeld.current = brush.shape !== 'push';
  useEffect(() => {
    runtime?.setBrush?.(brush);
  }, [runtime, brush]);
  // P15 first launch: three gestures, each done by doing it; the single hint stays for the other routes.
  const [tourActive, setTourActive] = useState(() => tour && !readTourDone());
  const [tourDone, setTourDone] = useState<TourStep[]>([]);
  const stirredOnce = useRef(false);
  useEffect(() => {
    if (gesture === 'stir') stirredOnce.current = true;
  }, [gesture]);
  const [gravity, setGravity] = useState<GravityPresetId>(() => presetFor(scene.gravityMPerSecond2));
  const [shake, setShake] = useState<ShakePresetId>(() => shakePresetOf(scene.tankMotion?.shake));
  const [spin, setSpin] = useState<SpinPresetId>(() =>
    spinPresetOf(scene.tankMotion?.rotationRadiansPerSecond),
  );
  const defaultLightForScene = (): LightSpec => openingLight(scene);
  const [light, setLight] = useState<LightSpec>(defaultLightForScene);
  const sun = light.sun;
  const journeyInitialView = journey?.journey.steps[journey.stepIndex]?.initialView;
  /** Le canal d'essai: the push on the bar is read over the canal, above the bar. */
  const pushAnchor = useMemo((): Vec3 | null => {
    const { rock, bounds } = scene.world;
    return rock?.gauge ? [rock.blocks[0].centerMetres[0], bounds.max[1], bounds.max[2]] : null;
  }, [scene]);
  const defaultLevelMarks = scene.world.levelMarks !== undefined || !!journeyInitialView?.levelMarks;
  const [view, setView] = useState<Required<ViewSpec>>({
    diorama: false,
    viz: 'water',
    split: 0,
    slice: 0.5,
    noclip: false,
    levelMarks: defaultLevelMarks,
    obstacleMaterial: 'sand',
    rain: 'off',
  });
  const viewRef = useRef(view);
  viewRef.current = view;
  // O3: each scene opens with its own choice of graduations (Vases communicants, Torricelli, or a guided step).
  useEffect(() => {
    setView((prev) => ({ ...prev, levelMarks: defaultLevelMarks }));
  }, [scene.id, defaultLevelMarks]);
  const [journeyFolded, setJourneyFolded] = useState<boolean | null>(null);
  const [box, setBox] = useState<Required<BoxBoundsSpec>>({ widthFraction: 1, depthFraction: 1 });
  const [graphics, setGraphics] = useState<Required<GraphicsSpec>>(() => {
    const saved = readGraphicsPreference();
    return {
      caustics: saved?.caustics ?? true,
      splashes: saved?.splashes ?? true,
      ripples: saved?.ripples ?? true,
      taa: saved?.taa ?? true,
      bloom: saved?.bloom ?? true,
      waterLook: 'clear',
      renderScale: saved?.renderScale ?? 'auto',
      fineSurface: saved?.fineSurface ?? false,
    };
  });
  const graphicsRef = useRef(graphics);
  graphicsRef.current = graphics;
  const waterLookEdited = useRef(false);
  const [waterStyle, setWaterStyle] = useState<WaterStyle>(DEFAULT_WATER_STYLE);
  const waterStyleRef = useRef(waterStyle);
  waterStyleRef.current = waterStyle;
  useEffect(() => {
    runtime?.setWaterStyle?.(waterStyle);
  }, [runtime, waterStyle]);
  const [dayCycle, setDayCycle] = useState(false);
  const dayCycleRef = useRef(dayCycle);
  dayCycleRef.current = dayCycle;
  const [atmosphere, setAtmosphere] = useState<AtmosphereId | null>(null);
  const atmosphereRef = useRef(atmosphere);
  atmosphereRef.current = atmosphere;
  const [pourRateLps, setPourRateLps] = useState(POUR_RATE_LITRES_PER_SECOND);
  const [pourDoseMl, setPourDoseMl] = useState(200);
  const [tapFraction, setTapFraction] = useState(0.5);
  const [tapShown, setTapShown] = useState(false);
  useEffect(() => {
    if (runtime && status?.phase === 'ready' && journeyInitialView?.levelMarks)
      runtime.setView?.({ levelMarks: true });
  }, [runtime, status?.phase, journeyInitialView?.levelMarks]);
  // Lot 2: the pressure probe (View menu); a new runtime (quality change, reload, scene change) gets it back once ready.
  const [probeOn, setProbeOn] = useState(false);
  useEffect(() => {
    if (runtime && status?.phase === 'ready' && probeOn && !runtime.pressureProbe)
      runtime.setPressureProbe(
        probeStart(runtime.liveTankBounds?.() ?? scene.tank.bounds, scene.initialFluidRegions),
      );
  }, [runtime, status?.phase, probeOn, scene.tank.bounds, scene.initialFluidRegions]);
  const activeDose = useRef<ActiveDose | null>(null);
  const applyViewSpec = (next: Required<ViewSpec>) => {
    viewRef.current = next;
    setView(next);
    runtime?.setView?.(next);
  };
  const applyViewRef = useRef(applyViewSpec);
  applyViewRef.current = applyViewSpec;
  const applyBoxSpec = (next: Required<BoxBoundsSpec>) => {
    runtime?.setBox?.(next);
    // A closed box stops where its water fills it: the sliders show where the walls really go.
    setBox(runtime?.canResizeBox ? runtime.box() : next);
  };
  // The walls also move by themselves: undone by a rewind, pushed back by water poured in. The sliders follow.
  useEffect(() => {
    if (!runtime?.canResizeBox || status?.phase !== 'ready') return;
    const live = runtime.box();
    if (live.widthFraction !== box.widthFraction || live.depthFraction !== box.depthFraction) setBox(live);
  }, [runtime, status]);
  const applyGraphicsSpec = (patch: GraphicsSpec) => {
    if (patch.waterLook !== undefined) waterLookEdited.current = true;
    saveGraphicsPreference(patch);
    setGraphics((prev) => {
      const next: Required<GraphicsSpec> = { ...prev, ...patch };
      graphicsRef.current = next;
      runtime?.setGraphics?.(next);
      return next;
    });
  };
  const changeTier = (tier: LiquidTier | null) => {
    if (tier === 'low' && minimumTierFor(authoredScene.id) === 'default') return;
    if (tier) saveTierPreference(tier);
    else clearTierPreference();
    // Told to keep the quality it already runs with: the water goes on.
    if (tier && tier === runtimeRef.current?.stats().tier) return;
    restart({ sameView: true });
  };
  useEffect(() => {
    if (runtime) runtime.setView?.(view);
  }, [runtime, view]);
  useEffect(() => {
    if (!runtime || status?.phase !== 'ready' || !runtime.graphics) return;
    const base = runtime.graphics();
    const cur = graphicsRef.current;
    const merged: Required<GraphicsSpec> = {
      caustics: cur.caustics,
      splashes: cur.splashes,
      ripples: cur.ripples,
      taa: cur.taa,
      bloom: cur.bloom,
      renderScale: cur.renderScale,
      fineSurface: cur.fineSurface,
      waterLook: waterLookEdited.current ? cur.waterLook : base.waterLook,
    };
    graphicsRef.current = merged;
    setGraphics(merged);
    runtime.setGraphics?.(merged);
  }, [runtime, status?.phase]);
  /** On every publication, not every render: a dose measured ten times a second would run over by up to 8 mL. */
  const followDose = (next: LiquidStatus) => {
    const dose = activeDose.current;
    if (!dose) return;
    const step = stepActiveDose(
      dose,
      next.simSeconds,
      next.pour?.tapEmitterId ?? null,
      next.pour?.remainingParticles ?? null,
    );
    activeDose.current = step.next;
    if (step.stopEmitterId) runtimeRef.current?.stopPour(step.stopEmitterId);
  };
  const [underwater, setUnderwater] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [selectionAnnouncement, setSelectionAnnouncement] = useState('');
  const [hintSeen, setHintSeen] = useState(readHintSeen);
  // E1b: a body held from the start (the pilot's pebble), its help until the first gesture of each run.
  const heldAtStart = HELD_AT_START[authoredScene.id] ?? [];
  const heldBody = heldAtStart.length ? (status?.bodies[0] ?? null) : null;
  const [heldTouched, setHeldTouched] = useState(false);
  useEffect(() => setHeldTouched(false), [runtime]);
  useEffect(() => {
    if (gesture) setHeldTouched(true);
  }, [gesture]);
  // K7: what the experience invites to do on its still water, from the start of each run.
  const invitation = INVITATIONS[authoredScene.id];
  const [inviteStep, setInviteStep] = useState<InvitationStep>('touch');
  const invite = (event: Parameters<typeof nextInvitation>[1]) =>
    setInviteStep((step) => {
      const next = nextInvitation(step, event, { brushHeld: brushHeld.current, already: session.invited });
      if (next === 'next') session.invited = true;
      return next;
    });
  useEffect(() => setInviteStep('touch'), [runtime]);
  useEffect(() => {
    if (!invitation) return;
    if (gesture === 'stir') invite('gesture');
    if (gesture !== null || inviteStep !== 'watch') return;
    const timer = setTimeout(() => invite('faded'), INVITATION_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [gesture, inviteStep]);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  /** The object whose settings sheet is, or was last, open on a phone: the focus goes back to it. */
  const sheetBody = useRef<string | null>(null);
  if (selectedId) sheetBody.current = selectedId;
  const suppressFocusOpen = useRef<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const objectLayer = useRef<HTMLDivElement>(null);
  const callout = useRef<HTMLElement>(null);
  const visible = visibleTools(status?.capabilities ?? [], tools);
  const ready = status?.phase === 'ready';
  // B6: the tap and nozzles share a reservoir that is never refilled; once a pour drains it, say so and offer a restart.
  const reserveFull = useRef<{ runtime: LiquidRuntime | null; particles: number }>({
    runtime: null,
    particles: 0,
  });
  if (reserveFull.current.runtime !== runtime) reserveFull.current = { runtime, particles: 0 };
  reserveFull.current.particles = reserveFullest(reserveFull.current.particles, status?.pour);
  const reserveDry = ready && reserveRanDry(status?.pour, reserveFull.current.particles);
  const limitReached = (status?.bodies.length ?? 0) >= LIQUID_LIMITS.maxBodies;
  const canAdd = visible.includes('ball') || visible.includes('grab');
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const heldAtStartRef = useRef(false);
  heldAtStartRef.current = heldAtStart.length > 0;
  const dropOrRetakeRef = useRef<() => void>(() => {});
  const selectionPending = pendingSelectionActive(pending, selectedId, performance.now());
  const waterDepth =
    (scene.initialFluidRegions?.[0]?.bounds.max[1] ?? scene.tank.bounds.min[1] + 0.1) -
    scene.tank.bounds.min[1];
  const [narrow, setNarrow] = useState(false);
  /** U4: what the visitor made of the experience, put back on the next solver; null on a first opening. */
  const kept = useRef<Composition | null>(null);
  const forces = useForces({
    runtime,
    status,
    tank: scene.tank.bounds,
    depthMetres: waterDepth,
    materialId: pourMaterial,
    preset: kept.current ? null : preset, // its forces are in what is kept
    enabled: visible.includes('forces'),
    scene,
  });
  const forcesRef = useRef(forces);
  forcesRef.current = forces;
  const lightRef = useRef(light);
  lightRef.current = light;
  /** The solver on which what was kept is back in place, since when (ms), and whether its rim opened by itself. */
  const composed = useRef<{ runtime: LiquidRuntime; at: number; overflowOpen: boolean } | null>(null);
  /** A shared link lists every object: the experience then has none of its own, after a restart too (B1). */
  const bare = useRef(false);
  const startAfresh = useRef(false);
  const viewKept = useRef<CameraView | null>(null);
  /** Lot 7: the last gesture, still there to repeat on the next solver: the same gesture for two tries. */
  const gestureKept = useRef<LiquidRuntime['lastGesture']>(null);
  /** Reads what the visitor made before a solver goes. One that never was ready, or whose objects have only just been
   * put back (they are read from the card a few frames later), leaves what was already kept. */
  const keepComposition = (instance: LiquidRuntime, from: SceneDoc4) => {
    const fresh = startAfresh.current;
    startAfresh.current = false;
    gestureKept.current = instance.lastGesture ?? gestureKept.current;
    if (fresh) {
      kept.current = null;
      bare.current = false;
      setView((prev) => ({ ...prev, obstacleMaterial: 'sand', rain: 'off' }));
      setWaterStyle(DEFAULT_WATER_STYLE);
      setDayCycle(false);
      setAtmosphere(null);
    }
    if (fresh || composed.current?.runtime !== instance) return;
    if (kept.current && performance.now() - composed.current.at < SETTLING_MS) return;
    const open = instance.status().overflowOpen ?? false;
    const gates = instance.status().valves?.map((valve) => valve.target);
    const mat = viewRef.current.obstacleMaterial;
    const rain = viewRef.current.rain;
    kept.current = {
      light: lightChange(openingLight(from), lightRef.current),
      forces: forcesRef.current.changes(),
      overflowOpen: open === composed.current.overflowOpen ? null : open,
      repeat: instance.repeatedGesture(),
      valves: gates?.some((stop, i) => stop !== from.world.valves?.[i]?.startStop) ? gates : null,
      ...(mat !== 'sand' ? { obstacleMaterial: mat } : {}),
      ...(rain !== 'off' ? { rain } : {}),
      ...(isDefaultStyle(waterStyleRef.current) ? {} : { waterStyle: waterStyleRef.current }),
      ...(dayCycleRef.current ? { dayCycle: true } : {}),
      ...(atmosphereRef.current ? { atmosphere: atmosphereRef.current } : {}),
      ...bodyChanges(sceneBodies(from), instance.bodyPlacements()),
    };
  };

  useEffect(() => {
    if (!pending) return;
    if (pending.id !== selectedId || status?.bodies.some((body) => body.id === pending.id)) {
      if (pending.id === selectedId)
        setSelectionAnnouncement(
          text(inspectorCopy.selected).replace(
            '{number}',
            String(status!.bodies.findIndex((body) => body.id === pending.id) + 1),
          ),
        );
      setPending(null);
      return;
    }
    const timer = window.setTimeout(
      () => setPending((current) => (current === pending ? null : current)),
      Math.max(0, pending.expiresAt - performance.now()),
    );
    return () => window.clearTimeout(timer);
  }, [pending, selectedId, status?.bodies]);

  // Fiche 5: when a rewind removes the selected object, close the inspector without stealing focus from the time bar.
  useEffect(() => {
    if (!selectedId || !ready || selectionPending) return;
    if (status?.bodies.some((body) => body.id === selectedId)) return;
    const focusInCallout =
      document.activeElement instanceof Node && (callout.current?.contains(document.activeElement) ?? false);
    setSelectedId(null);
    setSelectionAnnouncement('');
    if (focusInCallout) queueMicrotask(() => canvas.current?.focus());
  }, [selectedId, ready, selectionPending, status?.bodies]);

  useEffect(() => {
    let mounted = true,
      release: (() => void) | null = null;
    setEngineFailed(false);
    // O3: the engine is a chunk of its own (loadRuntime); the dock and the loading screen are up while it arrives.
    loadRuntime().then(
      (Runtime) => {
        if (mounted) release = startRuntime(Runtime);
      },
      () => {
        if (mounted) setEngineFailed(true);
      },
    );
    return () => {
      mounted = false;
      release?.();
    };
  }, [scene, retry]);

  function startRuntime(Runtime: typeof LiquidRuntime): () => void {
    const element = canvas.current!;
    let mounted = true;
    const back = kept.current && !isUntouched(kept.current);
    if (sharedOnPage()) bare.current = true;
    const started = bare.current ? { ...scene, bodies: [] } : scene;
    const instance = new Runtime({
      canvas: element,
      scene: started,
      minimumTier: minimumTierFor(authoredScene.id),
      heldBodies: heldAtStart,
      ...(scene.world.glow ? { light: openingLight(scene) } : {}),
      additions: {
        light: openingLight(scene),
        anything: back || sharedOnPage() !== null,
        jets: preset === 'jet',
        // The piston of an opening too: its plate comes into the picture half a second after the water.
        waves:
          preset === 'vagues' ||
          openingFor(openingKey ?? authoredScene.id).some((action) => action.kind === 'piston'),
      },
      softGlow: matchMedia('(prefers-reduced-motion: reduce)').matches,
      easeTier: EASED_EXPERIENCES.has(authoredScene.id),
      rate: OPENING_RATES[openingKey ?? authoredScene.id],
    });
    applyView(instance.camera, EXPERIENCE_VIEWS[authoredScene.id]);
    instance.setViewAngles(portraitViewFor(authoredScene.id));
    const sameView = viewKept.current;
    viewKept.current = null;
    if (sameView) instance.setViewpoint(sameView);
    instance.setOpening(
      openingFor(openingKey ?? authoredScene.id, {
        shared: sharedOnPage() !== null || !!back,
        disabled: new URLSearchParams(location.search).get('opening') === '0',
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }),
    );
    runtimeRef.current = instance;
    setRuntime(instance);
    setStatus(instance.status());
    setGravity(presetFor(scene.gravityMPerSecond2));
    setShake(shakePresetOf(scene.tankMotion?.shake));
    setSpin(spinPresetOf(scene.tankMotion?.rotationRadiansPerSecond));
    setLight(defaultLightForScene());
    setUnderwater(!!sameView?.diving);
    activeDose.current = null;
    setSelectedId(null);
    setPending(null);
    setSelectionAnnouncement('');
    const gate = createStatusGate(setStatus);
    const detach = instance.subscribe((next) => {
      if (!mounted) return;
      gate.push(next);
      followDose(next);
    });
    const resize = () => {
      const rect = element.getBoundingClientRect();
      instance.resize(rect.width, rect.height, window.devicePixelRatio);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    void instance.start();
    return () => {
      mounted = false;
      observer.disconnect();
      detach();
      gate.dispose();
      keepComposition(instance, started);
      instance.dispose();
      activePointers.current.clear();
      touches.current.clear();
      pinch.current = null;
      if (runtimeRef.current === instance) runtimeRef.current = null;
    };
  }

  // A3: the message bubble sits just above the dock, however many rows the dock wraps onto (two or three on a phone).
  useEffect(() => {
    const main = canvas.current?.closest<HTMLElement>('main'),
      dock = main?.querySelector<HTMLElement>('.liquid-workshop-dock');
    if (!main || !dock) return;
    const place = () => {
      const clear = main.getBoundingClientRect().bottom - dock.getBoundingClientRect().top + 12;
      main.style.setProperty('--liquid-dock-clear', `${Math.max(0, Math.round(clear))}px`);
    };
    const observer = new ResizeObserver(place);
    observer.observe(dock);
    observer.observe(main);
    place();
    return () => observer.disconnect();
  }, [runtime]);

  // A1: the panels that run across the canvas (banner, journey card, dock) leave a free area; the first view frames
  // the tank in it, and follows it when the screen changes or a panel opens or closes, until the user turns or zooms.
  useEffect(() => {
    const element = canvas.current;
    if (!runtime || !element) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = element.getBoundingClientRect();
        const overlays = [...document.querySelectorAll<HTMLElement>(FRAMING_OVERLAYS)]
          .map((o) => o.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0)
          .map((r) => ({
            left: r.left - box.left,
            top: r.top - box.top,
            right: r.right - box.left,
            bottom: r.bottom - box.top,
          }));
        runtime.setFreeArea(freeArea(box.width, box.height, overlays));
      });
    };
    // Only the canvas is watched: a panel whose text grows by a line must not move the view; opening or closing a panel re-measures through the dependencies below.
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [runtime, ready, narrow, tourActive, mobile]);

  useEffect(() => {
    const query = matchMedia('(max-width: 480px)');
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    const query = matchMedia('(max-width: 760px)');
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  // U5: object targets and the callout follow the objects on screen; eased because positions arrive every body read-back.
  useEffect(() => {
    if (!runtime) return;
    let frame = 0,
      last = performance.now(),
      calloutRoom = -1;
    let calloutState: { id: string; pose: CalloutPose } | null = null;
    const shown = new Map<string, { cx: number; cy: number; top: number; bottom: number }>();
    const tick = (now: number) => {
      const elapsed = now - last;
      last = now;
      const element = canvas.current,
        main = element?.closest('main');
      if (element && main) {
        const rect = element.getBoundingClientRect(),
          origin = main.getBoundingClientRect();
        const offsetX = rect.left - origin.left,
          offsetY = rect.top - origin.top,
          live = new Set<string>();
        for (const anchor of runtime.bodyScreenAnchors()) {
          live.add(anchor.id);
          const previous = shown.get(anchor.id),
            top = Math.min(anchor.top[1], anchor.bottom[1]),
            bottom = Math.max(anchor.top[1], anchor.bottom[1]);
          shown.set(
            anchor.id,
            previous
              ? {
                  cx: easeToward(previous.cx, anchor.centre[0], elapsed),
                  cy: easeToward(previous.cy, anchor.centre[1], elapsed),
                  top: easeToward(previous.top, top, elapsed),
                  bottom: easeToward(previous.bottom, bottom, elapsed),
                }
              : { cx: anchor.centre[0], cy: anchor.centre[1], top, bottom },
          );
        }
        for (const id of shown.keys()) if (!live.has(id)) shown.delete(id);
        for (const target of objectLayer.current?.querySelectorAll<HTMLElement>('[data-body]') ?? []) {
          const at = shown.get(target.dataset.body!);
          if (!at) {
            target.style.visibility = 'hidden';
            continue;
          }
          const size = Math.max(OBJECT_TARGET_MIN, at.bottom - at.top);
          target.style.visibility = '';
          target.style.width = target.style.height = `${size}px`;
          target.style.transform = `translate(${offsetX + at.cx - size / 2}px, ${offsetY + at.cy - size / 2}px)`;
        }
        const box = callout.current,
          at = selectedRef.current ? shown.get(selectedRef.current) : undefined;
        if (box && at) {
          // The dock wraps onto two or three rows on a narrow screen: its measured top, not a fixed band.
          // A bubble above the dock (first-launch tour, an offer) is part of that band too, and so is the line where a
          // message appears for a few seconds: it must not land on the callout's buttons.
          const floor = Math.min(
            ...[...main.querySelectorAll('.liquid-workshop-dock, .liquid-gesture-hint')].map(
              (panel) => panel.getBoundingClientRect().top,
            ),
          );
          const reserve = {
            top: CALLOUT_RESERVE.top,
            bottom: Math.max(
              CALLOUT_RESERVE.bottom,
              Number.isFinite(floor) ? rect.bottom - floor + TOAST_SLOT + 8 : 0,
            ),
          };
          // Unfolded on a short screen, the settings scroll inside the free band instead of running over the dock.
          const room = Math.round(rect.height - reserve.top - reserve.bottom);
          if (room !== calloutRoom) {
            calloutRoom = room;
            box.style.setProperty('--callout-room', `${room}px`);
          }
          const placement = calloutPlacement(
            { centre: [at.cx, at.cy], top: [at.cx, at.top], bottom: [at.cx, at.bottom] },
            { width: box.offsetWidth, height: box.offsetHeight },
            { width: rect.width, height: rect.height },
            reserve,
          );
          const id = selectedRef.current!;
          const targetPose: CalloutPose = {
            x: offsetX + placement.x,
            y: offsetY + placement.y,
            tailX: placement.tailX,
            tailY: placement.tailY,
          };
          const interacting =
            box.matches(':hover') ||
            (document.activeElement instanceof Node && box.contains(document.activeElement));
          const reducedMotion =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          const prevPose = calloutState && calloutState.id === id ? calloutState.pose : null;
          const nextPose = easeCalloutPose(prevPose, targetPose, elapsed, {
            freeze: interacting,
            reducedMotion,
            timeConstantMs: CALLOUT_EASE_MS,
          });
          calloutState = { id, pose: nextPose };
          box.style.transform = `translate3d(${nextPose.x.toFixed(1)}px, ${nextPose.y.toFixed(1)}px, 0)`;
          box.style.setProperty('--tail-x', `${nextPose.tailX.toFixed(1)}px`);
          box.style.setProperty('--tail-y', `${nextPose.tailY.toFixed(1)}px`);
          box.dataset.side = placement.side;
          box.dataset.placed = 'true';
        } else if (box) {
          box.dataset.placed = 'false';
          calloutState = null;
        }
        if (!box) {
          calloutRoom = -1; // a new callout element starts without the variable
          calloutState = null;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [runtime]);

  // P7: experiences that pour show the tap on the back rim (the pour control itself needs the `pour` runtime).
  // A directed nozzle (P8 Fontaine) replaces the tap: the jet leaves the wall, not a spout.
  useEffect(() => {
    runtime?.setTap(
      ((tools.includes('pour') || tapShown) && !nozzle) ||
        (import.meta.env.DEV && new URLSearchParams(location.search).has('tap'))
        ? tapFraction
        : null,
    );
  }, [runtime, tools, nozzle, tapFraction, tapShown]);
  // G7: the renderer draws a rim on the selected object (an id still being added is ignored until it exists).
  useEffect(() => {
    if (runtime && status?.phase === 'ready')
      runtime.setSelection(
        selectedId && status.bodies.some((body) => body.id === selectedId) ? selectedId : null,
      );
  }, [runtime, selectedId, status?.phase, status?.bodies]);

  const makeWave = () => {
    runtimeRef.current?.makeWave(0.6);
  };
  const chooseGravity = (id: GravityPresetId) => {
    const preset = ALL_GRAVITY_PRESETS.find((candidate) => candidate.id === id)!;
    if (runtimeRef.current?.setGravity(preset.gravity).ok) setGravity(id);
  };
  // Faraday waves grow from a standing-wave disturbance: opposing vertical kicks excite the subharmonic mode right away.
  const seedFaraday = () => {
    const tank = scene.tank.bounds,
      spanX = tank.max[0] - tank.min[0],
      spanZ = tank.max[2] - tank.min[2],
      depth = (scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.1) - tank.min[1],
      y = tank.min[1] + 0.65 * depth,
      cx = (tank.min[0] + tank.max[0]) * 0.5,
      cz = (tank.min[2] + tank.max[2]) * 0.5;
    const kicks: readonly [number, number, number][] = [
      [cx - 0.25 * spanX, cz, FARADAY_SEED.upMetresPerSecond],
      [cx + 0.25 * spanX, cz, -FARADAY_SEED.upMetresPerSecond],
      [cx, cz + 0.26 * spanZ, FARADAY_SEED.upMetresPerSecond * 0.72],
      [cx, cz - 0.26 * spanZ, -FARADAY_SEED.upMetresPerSecond * 0.72],
    ];
    for (const [x, z, vy] of kicks) {
      runtimeRef.current?.command({
        kind: 'impulse',
        centerMetres: [x, y, z],
        radiusMetres: FARADAY_SEED.radiusMetres,
        deltaVelocityMPerSecond: [0, vy, 0],
      });
    }
  };
  const seeded = useRef(false);
  useEffect(() => {
    // a scene that starts shaking up and down is seeded once it is ready
    if (status?.phase !== 'ready') {
      seeded.current = false;
      return;
    }
    if (!seeded.current && scene.tankMotion?.shake?.axis === 'y') {
      seeded.current = true;
      seedFaraday();
    }
  }, [status?.phase, runtime]);
  const chooseShake = (id: ShakePresetId) => {
    const tank = scene.tank.bounds,
      depth = (scene.initialFluidRegions?.[0]?.bounds.max[1] ?? tank.min[1] + 0.1) - tank.min[1];
    if (runtimeRef.current?.setShake(shakeSpecFor(id, tank.max[0] - tank.min[0], depth)).ok) {
      setShake(id);
      if (id === 'vertical') seedFaraday();
    }
  };
  const applyLightSpec = (next: LightSpec) => {
    if (!runtimeRef.current?.setLight(next).ok) return false;
    setLight(next);
    return true;
  };
  useEffect(() => {
    if (status?.phase !== 'ready' || (scene.id !== 'piscine-nuit' && !scene.world.glassColliderIds?.length))
      return;
    const initial = openingLight(scene);
    if (runtimeRef.current?.setLight(initial).ok) setLight(initial);
  }, [status?.phase, runtime, scene.id]);
  // The sun that walks by itself: the picture follows at 30 a second, the menu's sliders twice a second.
  useEffect(() => {
    if (!dayCycle || !runtime || status?.phase !== 'ready') return;
    let hour = hourOf(lightRef.current.sun),
      last = performance.now(),
      drawn = 0,
      told = 0,
      frame = 0;
    const walk = (now: number) => {
      frame = requestAnimationFrame(walk);
      if (!runtime.time().paused) hour += Math.min(now - last, 100) / 1000 / DAY_SECONDS;
      last = now;
      if (runtime.time().paused || now - drawn < 33) return;
      drawn = now;
      const next = { ...lightRef.current, sun: sunAt(hour), ambiance: 'day' as const };
      runtime.setLight(next);
      if (now - told < 500) return;
      told = now;
      setLight(next);
    };
    frame = requestAnimationFrame(walk);
    return () => cancelAnimationFrame(frame);
  }, [dayCycle, runtime, status?.phase]);
  /** The visitor's tap as set, its mouth where the water leaves (`tapOutlet`). null without a tap. */
  const tapPour = (
    instance: LiquidRuntime,
    materialId: PourMaterial,
    rateLitresPerSecond: number,
  ): PourRequest | null => {
    const positionMetres = instance.tapOutlet(),
      velocityMPerSecond = tapVelocity(rateLitresPerSecond);
    return (
      positionMetres && {
        materialId,
        positionMetres,
        rateLitresPerSecond,
        ...(velocityMPerSecond ? { velocityMPerSecond } : {}),
      }
    );
  };
  const openTap = (instance: LiquidRuntime): string | null => {
    if (!nozzle && !instance.tapOutlet()) {
      setTapShown(true);
      instance.setTap(tapFraction);
    }
    const request = nozzle ?? tapPour(instance, pourMaterial, pourRateLps);
    if (!request) return null;
    const result = instance.pour(request);
    if (result.ok) return result.value;
    notify(text(result.code === 'budget' ? liquidWorkshopCopy.pourEmpty : inspectorCopy.refusedHint));
    return null;
  };
  const togglePour = () => {
    const instance = runtimeRef.current;
    if (!instance) return;
    const pendingDose = activeDose.current;
    activeDose.current = null;
    if (pourId || pendingDose) instance.stopPour(pourId ?? pendingDose!.emitterId);
    else openTap(instance);
  };
  const pourDose = () => {
    const instance = runtimeRef.current;
    if (!instance || pourId || activeDose.current) return;
    const id = openTap(instance);
    if (id) activeDose.current = createActiveDose(id, instance.status().simSeconds, pourDoseMl, pourRateLps);
  };
  /** Moves the tap, or changes what it pours or how fast: water already running follows, a dose keeps its amount. */
  const changeTap = (change: { fraction?: number; material?: PourMaterial; rateLps?: number }) => {
    const instance = runtimeRef.current,
      material = change.material ?? pourMaterial,
      rateLps = change.rateLps ?? pourRateLps;
    setPourMaterial(material);
    setPourRateLps(rateLps);
    if (change.fraction !== undefined) {
      setTapFraction(change.fraction);
      setTapShown(true);
      instance?.setTap(change.fraction);
    }
    const dose = activeDose.current,
      running = instance?.status().pour?.tapEmitterId ?? null;
    if (!instance || nozzle || !running) return;
    const request = tapPour(instance, material, rateLps);
    if (!request) return;
    instance.stopPour(running);
    const next = instance.pour(request);
    activeDose.current =
      dose && next.ok
        ? resumeDose(dose, next.value, instance.status().simSeconds, pourRateLps, rateLps)
        : null;
    if (!next.ok)
      notify(text(next.code === 'budget' ? liquidWorkshopCopy.pourEmpty : inspectorCopy.refusedHint));
  };
  const dropInk = (dropPigment: DyePigment) => {
    const instance = runtimeRef.current;
    if (!instance) return;
    const tank = scene.tank.bounds;
    const level = scene.initialFluidRegions?.[0]?.bounds.max[1] ?? (tank.min[1] + tank.max[1]) * 0.5;
    instance.paintDye({
      positionMetres: [
        tank.min[0] + (tank.max[0] - tank.min[0]) * tapFraction,
        Math.max(tank.min[1] + INK_DROP.radiusMetres, level - INK_DROP.depthMetres),
        (tank.min[2] + tank.max[2]) * 0.5,
      ],
      radiusMetres: INK_DROP.radiusMetres * 1.15,
      pigment: dropPigment,
      amount: INK_DROP.amount,
    });
  };
  // Silenced by hand, the sound stays off when an atmosphere is chosen.
  const silenced = useRef(false);
  const toggleSound = async () => {
    const instance = runtimeRef.current;
    if (!instance) return;
    if (soundOn) {
      await sound.current?.disable();
      setSoundOn(false);
      silenced.current = true;
      return;
    }
    sound.current ??= new BubbleSound();
    const ok = await sound.current.enable((listener) => instance.onEvents(listener));
    if (ok) setSoundOn(true);
    else notify(text(liquidWorkshopCopy.soundUnavailable));
  };
  // A restart or another quality is another runtime: the sound follows it instead of listening to the one left behind.
  useEffect(() => {
    if (runtime && soundOn) void sound.current?.enable((listener) => runtime.onEvents(listener));
  }, [runtime, soundOn]);
  useEffect(() => {
    if (!runtime || !soundOn) return;
    sound.current?.setPaused(runtime.time().paused);
    const stopPause = runtime.subscribe(() => sound.current?.setPaused(runtime.time().paused));
    const stopImmersion = runtime.onImmersion((wet, silent) => sound.current?.setImmersed(wet, silent));
    return () => {
      stopPause();
      stopImmersion();
    };
  }, [runtime, soundOn]);
  // What is heard round the tank stops with the page out of sight, as the water does.
  useEffect(() => {
    if (!soundOn) return;
    const heard = () => void sound.current?.setRoom(document.hidden ? [] : (atmosphereOf(atmosphere)?.beds ?? []));
    heard();
    document.addEventListener('visibilitychange', heard);
    return () => document.removeEventListener('visibilitychange', heard);
  }, [atmosphere, soundOn]);
  const canRain = scene.world.tankShape !== 'sphere';
  /** Lot 5: the light, the rain and the sounds together; null puts back those the experience opens with. */
  const chooseAtmosphere = (id: AtmosphereId | null) => {
    const chosen = atmosphereOf(id),
      aquarium = scene.world.glassColliderIds?.length ? litWaterBounds(scene) : null;
    setDayCycle(false);
    // Water that glows is only seen in the dark: there an atmosphere is what is heard, and the rain.
    if (!chosen) applyLightSpec(openingLight(scene));
    else if (!scene.world.glow)
      applyLightSpec(
        presetLight(LIGHT_PRESETS.find(({ id }) => id === chosen.light)!, lightRef.current, aquarium),
      );
    const rain = (canRain && chosen?.rain) || 'off';
    if (viewRef.current.rain !== rain) applyViewSpec({ ...viewRef.current, rain });
    setAtmosphere(id);
    if (chosen && !soundOn && !silenced.current && (status?.capabilities ?? []).includes('audio-events'))
      void toggleSound();
  };
  const toggleDive = () => {
    const next = !underwater;
    runtimeRef.current?.setUnderwater(next);
    setUnderwater(next);
  };
  const chooseSpin = (id: SpinPresetId) => {
    if (runtimeRef.current?.setRotation(SPIN_PRESETS.find((preset) => preset.id === id)!.radiansPerSecond).ok)
      setSpin(id);
  };
  const reminded = useRef<LiquidRuntime | null>(null);
  useEffect(() => {
    if (
      !FASTER_SPIN_SCENES.has(scene.id) ||
      !runtime ||
      reminded.current === runtime ||
      spin === 'off' ||
      (status?.simSeconds ?? 0) < STOP_REMINDER_SECONDS
    )
      return;
    reminded.current = runtime;
    notify(text(liquidWorkshopCopy.teaStopHint));
  }, [runtime, spin, status?.simSeconds]);
  const selectBody = (id: string | null, options?: { readonly returnToObject?: boolean }) => {
    const previous = selectedRef.current;
    setSelectedId(id);
    const bodies = runtimeRef.current?.status().bodies ?? [],
      index = bodies.findIndex((body) => body.id === id);
    setPending(id !== null && index === -1 ? { id, expiresAt: performance.now() + 1000 } : null);
    if (id === null || index === -1) setSelectionAnnouncement('');
    if (id !== null && id !== previous && index !== -1)
      setSelectionAnnouncement(text(inspectorCopy.selected).replace('{number}', String(index + 1)));
    if (id === null) {
      if (options?.returnToObject && previous && bodies.some((body) => body.id === previous)) {
        suppressFocusOpen.current = previous;
        queueMicrotask(() => {
          const button = objectLayer.current?.querySelector<HTMLButtonElement>(
            `button[data-body="${CSS.escape(previous)}"]`,
          );
          if (button) button.focus();
          else {
            suppressFocusOpen.current = null;
            canvas.current?.focus();
          }
        });
      } else {
        queueMicrotask(() => canvas.current?.focus());
      }
    }
  };
  const addObject = (object: TrayObject, at?: [number, number, number], select = true) => {
    const instance = runtimeRef.current;
    if (!instance) return null;
    const tank = scene.tank.bounds,
      count = instance.status().bodies.length,
      size = traySize(object, tank);
    const defaultWheelPoint = (): [number, number, number] => {
      const cx = (tank.min[0] + tank.max[0]) / 2;
      const cy = tank.min[1] + 0.52 * (tank.max[1] - tank.min[1]);
      const cz = (tank.min[2] + tank.max[2]) / 2;
      const spanX = tank.max[0] - tank.min[0];
      const offset = count === 0 ? 0 : ((count % 3) - 1) * Math.min(size * 2.5, spanX * 0.25);
      return [Math.max(tank.min[0] + size * 1.6, Math.min(tank.max[0] - size * 1.6, cx + offset)), cy, cz];
    };
    const result = instance.addBody({
      shape: 'sphere',
      sizeMetres: size,
      densityKgPerM3: object.densityKgPerM3,
      materialId: object.materialId ?? undefined,
      ...(object.drawnAs ? { drawnAs: object.drawnAs } : {}),
      ...(object.id === 'boulder' ? { label: object.label } : {}),
      colourLinear: object.colourLinear,
      positionMetres: at ?? (object.drawnAs === 'wheel' ? defaultWheelPoint() : dropPoint(tank, size, count)),
    });
    // On a phone the settings are a sheet over the lower half of the screen: it no longer opens by itself on the object
    // that has just been dropped (a tap on the object opens it); beside the object, on a wide screen, it still does.
    if (result.ok) {
      if (select && !matchMedia('(max-width: 760px)').matches) selectBody(result.value);
      return result.value;
    }
    notify(text(result.code === 'budget' ? inspectorCopy.limitReached : inspectorCopy.refusedHint));
    return null;
  };
  /** E1b « Lâcher le galet »; once it has fallen, the same button takes it back in hand before the drop (rewind window),
   * or starts the experience again beyond it. */
  const dropOrRetake = () => {
    const instance = runtimeRef.current;
    if (!instance || !heldBody) return;
    setHeldTouched(true);
    if (heldBody.held) {
      if (instance.releaseBody(heldBody.id).ok) {
        if (selectedRef.current) selectBody(null); // the panel would hide the impact
      } else notify(text(inspectorCopy.refusedHint));
    } else if (!instance.retakeBody().ok) restart();
  };
  dropOrRetakeRef.current = dropOrRetake;
  /** U4: the experience starts again with what the visitor made of it, or as authored (`afresh`); from its first view,
   * or from the visitor's (`sameView`), when only the settings of the calculation change. */
  // Lot 3: the interface hidden (H, or the View menu), or contemplative mode (hidden UI + slow camera drift).
  const [bareView, setBareView] = useState<false | 'key' | 'menu' | 'contemplative'>(false);
  const bareRef = useRef(bareView);
  bareRef.current = bareView;
  useEffect(() => {
    runtime?.setContemplative(bareView === 'contemplative');
    return () => runtime?.setContemplative(false);
  }, [runtime, bareView]);
  const showInterface = () => {
    setBareView(false);
    queueMicrotask(() => canvas.current?.focus({ preventScroll: true }));
  };
  const restart = ({ afresh = false, sameView = false } = {}) => {
    startAfresh.current = afresh;
    viewKept.current = sameView ? (runtimeRef.current?.viewpoint() ?? null) : null;
    activeDose.current = null;
    setBox({ widthFraction: 1, depthFraction: 1 });
    setSelectedId(null);
    setPending(null);
    setRetry((value) => value + 1);
  };

  // U4: what was kept is put back once, through the same commands as by hand. The changes to the experience's own
  // objects wait for the first list of objects, which names them.
  const pendingEdits = useRef<Pick<Composition, 'edits' | 'removed'> | null>(null);
  useEffect(() => {
    if (!runtime || !ready || composed.current?.runtime === runtime) return;
    composed.current = {
      runtime,
      at: performance.now(),
      overflowOpen: runtime.status().overflowOpen ?? false,
    };
    pendingEdits.current = null;
    runtime.lastGesture = gestureKept.current;
    const back = kept.current;
    if (!back || isUntouched(back)) return;
    if (back.light) applyLightSpec(back.light);
    forces.applyChanges(back.forces);
    if (back.overflowOpen !== null) runtime.setOverflow(back.overflowOpen);
    if (back.repeat) runtime.repeatGesture(back.repeat);
    back.valves?.forEach((stop, gate) => runtime.setValve(stop, gate));
    if (back.obstacleMaterial || back.rain) {
      applyViewSpec({
        ...viewRef.current,
        ...(back.obstacleMaterial ? { obstacleMaterial: back.obstacleMaterial } : {}),
        ...(back.rain ? { rain: back.rain } : {}),
      });
    }
    if (back.waterStyle) setWaterStyle(back.waterStyle);
    if (back.dayCycle) setDayCycle(true);
    if (back.atmosphere) setAtmosphere(back.atmosphere);
    const refused = sharedBodyRequests(back.objects).filter((request) => !runtime.addBody(request).ok).length;
    if (back.edits.length || back.removed.length) pendingEdits.current = back;
    notify(text(refused ? liquidWorkshopCopy.compositionPartial : liquidWorkshopCopy.compositionKept), {
      label: text(liquidWorkshopCopy.compositionReset),
      run: () => restart({ afresh: true }),
    });
  }, [runtime, ready]);
  useEffect(() => {
    const waiting = pendingEdits.current;
    if (!runtime || !waiting || composed.current?.runtime !== runtime) return;
    const listed = new Set(status?.bodies.map((body) => body.id));
    if (![...waiting.edits.map(({ id }) => id), ...waiting.removed].every((id) => listed.has(id))) return;
    pendingEdits.current = null;
    for (const { id, ...patch } of waiting.edits) runtime.setBody(id, patch);
    for (const id of waiting.removed) runtime.removeBody(id);
    composed.current = { ...composed.current, at: performance.now() };
  }, [runtime, status?.bodies]);

  // A picture is seldom waited for, and only on a first visit: said when it lasts.
  useEffect(() => {
    if (!status?.preparing) return;
    const timer = window.setTimeout(() => notify(text(liquidWorkshopCopy.picturePreparing)), 500);
    return () => window.clearTimeout(timer);
  }, [status?.preparing]);

  // A share link is replayed once, when the water is ready, through the same commands as by hand; then it leaves the
  // address bar, so that a page loaded again opens the experience itself. Each object is added whole, in one command.
  const sharedDone = useRef<LiquidRuntime | null>(null);
  useEffect(() => {
    if (!runtime || !ready || sharedDone.current === runtime) return;
    sharedDone.current = runtime;
    const code = new URLSearchParams(location.search).get(SHARE_PARAM);
    if (!code) return;
    const url = new URL(location.href);
    url.searchParams.delete(SHARE_PARAM);
    history.replaceState(history.state, '', url);
    const shared = decodeShare(code);
    if (!shared) {
      notify(text(liquidWorkshopCopy.linkInvalid));
      return;
    }
    const preset = LIGHT_PRESETS.find((item) => item.id === shared.light);
    if (visible.includes('light') && (preset || shared.sun)) {
      applyLightSpec({
        ...light,
        sun: shared.sun ?? { ...preset!.sun },
        ambiance: preset?.ambiance ?? 'day',
        roomLamp: preset?.roomLamp ?? false,
      });
    }
    if (shared.forces && visible.includes('forces')) forces.applyShared(shared.forces);
    const refused = sharedBodyRequests(shared.objects).filter(
      (request) => !runtime.addBody(request).ok,
    ).length;
    notify(text(refused ? liquidWorkshopCopy.linkPartial : liquidWorkshopCopy.linkApplied));
  }, [runtime, ready]);
  // U3: drag an object out of the tray and drop it where the pointer points in the tank; a plain click still works.
  // P10: the nozzle is dragged the same way, out of the tray or the Forces menu, onto a wall.
  const [drag, setDrag] = useState<{ object: TrayObject | 'nozzle'; x: number; y: number } | null>(null);
  const press = useRef<{
    object: TrayObject | 'nozzle';
    pointerId: number;
    x: number;
    y: number;
    dragging: boolean;
  } | null>(null);
  const dropHere = (object: TrayObject, clientX: number, clientY: number) => {
    const rect = canvas.current?.getBoundingClientRect(),
      instance = runtimeRef.current;
    if (!rect || !instance) return;
    const picked = instance.pickWorld([clientX - rect.left, clientY - rect.top]);
    const size = traySize(object, scene.tank.bounds);
    addObject(object, picked ? dropPointAt(scene.tank.bounds, size, picked) : undefined);
  };
  // Settings menus stay open until « Fermer »; opening one closes the others (they share the toolbar's space).
  useEffect(() => {
    document.addEventListener('toggle', closeOtherMenus, true);
    return () => document.removeEventListener('toggle', closeOtherMenus, true);
  }, []);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      if (!p.dragging && Math.hypot(event.clientX - p.x, event.clientY - p.y) < DRAG_THRESHOLD_PX) return;
      if (!p.dragging) {
        p.dragging = true;
        canvas.current
          ?.closest('main')
          ?.querySelectorAll('.liquid-add-menu, .liquid-forces-menu')
          .forEach((menu) => menu.removeAttribute('open'));
      }
      setDrag({ object: p.object, x: event.clientX, y: event.clientY });
    };
    const up = (event: PointerEvent) => {
      const p = press.current;
      if (!p || event.pointerId !== p.pointerId) return;
      press.current = null;
      setDrag(null);
      // Brought back over the bar: the user gave up.
      if (
        p.dragging &&
        document.elementFromPoint(event.clientX, event.clientY)?.closest('.liquid-workshop-dock')
      )
        return;
      if (p.dragging && p.object === 'nozzle') {
        const rect = canvas.current?.getBoundingClientRect();
        if (rect) forcesRef.current.dropNozzle([event.clientX - rect.left, event.clientY - rect.top]);
      } else if (p.dragging && p.object !== 'nozzle') dropHere(p.object, event.clientX, event.clientY);
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerId !== press.current?.pointerId) return;
      press.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, [scene]);
  const pressNozzle = (event: PointerEvent) => {
    press.current = {
      object: 'nozzle',
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
  };
  /** A click on the nozzle (no drag) puts one more on the next free wall (left, right, back, front), aimed across and a
   * little up; four at most. */
  const clickNozzle = (event?: MouseEvent) => {
    if (press.current?.dragging) return;
    (event?.currentTarget as HTMLElement | undefined)?.closest('.liquid-add-menu')?.removeAttribute('open');
    forces.addDefaultNozzle();
  };
  const dismissHint = () => {
    writeHintSeen();
    setHintSeen(true);
  };
  // P15: the pace governor suggests a lighter tier when the water cannot keep up; accepting it recreates the simulation.
  const [paceDismissed, setPaceDismissed] = useState(() => session.paceDeclined);
  // An experience held at the normal quality (P15) never offers the light one: it would be raised back anyway.
  const minimumTier = minimumTierFor(authoredScene.id);
  const suggestedTier =
    ready &&
    !paceDismissed &&
    !minimumTier &&
    status?.pace?.suggestedTier &&
    status.pace.suggestedTier !== status.pace.tier
      ? status.pace.suggestedTier
      : null;
  // Said once per visit: « Légère » is chosen, but this experience keeps the normal quality to stay accurate.
  useEffect(() => {
    if (
      !ready ||
      session.qualityNoted ||
      !minimumTier ||
      readTierPreference() !== 'low' ||
      status?.pace?.tier !== minimumTier
    )
      return;
    session.qualityNoted = true;
    notify(text(liquidWorkshopCopy.qualityKept));
  }, [ready, status?.pace?.tier]);
  const acceptTier = () => {
    if (suggestedTier) {
      saveTierPreference(suggestedTier);
      setPaceDismissed(true);
      restart({ sameView: true });
    }
  };
  const tourFacts = {
    stirred: stirredOnce.current || gesture === 'stir',
    objects: status?.bodies.length ?? 0,
    forceOn: !!(forces.state.gravity || forces.state.waves || forces.state.jets.length),
  };
  useEffect(() => {
    if (!tourActive || !ready) return;
    const next = advanceTour(tourFacts, tourDone);
    if (next.length !== tourDone.length) setTourDone(next);
  }, [tourActive, ready, tourFacts.stirred, tourFacts.objects, tourFacts.forceOn]);
  const endTour = () => {
    writeTourDone();
    writeHintSeen();
    setHintSeen(true);
    setTourActive(false);
  };
  const step = tourActive ? tourStep(tourFacts, tourDone) : null;
  // A3: one bubble at a time above the bar, the most urgent first (`bubbles.ts`).
  const bubble = bubbleFor({
    ready,
    tour: tourActive && !!step,
    reserveDry,
    paceOffer: !!suggestedTier,
    hintPending: !hintSeen && !heldAtStart.length && !invitation,
    invitePending: !!invitation && (inviteStep === 'touch' || inviteStep === 'next'),
    releasePending: !!heldBody?.held && !heldTouched,
  });

  // A message (toast) sits above whatever stands over the bar: the bubble when there is one, else the bar itself. It
  // used to land on the tools.
  useEffect(() => {
    const main = canvas.current?.closest<HTMLElement>('main'),
      dock = main?.querySelector<HTMLElement>('.liquid-workshop-dock');
    if (!main || !dock) return;
    const hint = main.querySelector<HTMLElement>('.liquid-gesture-hint');
    const place = () => {
      const top = Math.min(dock.getBoundingClientRect().top, hint?.getBoundingClientRect().top ?? Infinity);
      document.documentElement.style.setProperty(
        '--ui-toast-bottom',
        `${Math.max(0, Math.round(window.innerHeight - top + 12))}px`,
      );
    };
    const observer = new ResizeObserver(place);
    observer.observe(dock);
    observer.observe(main);
    if (hint) observer.observe(hint);
    place();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--ui-toast-bottom');
    };
  }, [runtime, bubble, step]);

  // A panel of the bar opens over its button: near an edge it slides back inside the screen.
  useEffect(() => {
    const main = canvas.current?.closest<HTMLElement>('main'),
      dock = main?.querySelector<HTMLElement>('.liquid-workshop-dock');
    if (!main || !dock) return;
    const sizes = new ResizeObserver(() => fit());
    const fit = () => {
      sizes.disconnect();
      for (const panel of dock.querySelectorAll<HTMLElement>('.liquid-menu[open] > .liquid-menu-options')) {
        panel.style.removeProperty('--menu-shift');
        const box = panel.getBoundingClientRect(),
          shift = menuShift(box.left, box.right, window.innerWidth);
        if (shift) panel.style.setProperty('--menu-shift', `${shift}px`);
        sizes.observe(panel);
      }
    };
    dock.addEventListener('toggle', fit, true);
    window.addEventListener('resize', fit);
    fit();
    return () => {
      sizes.disconnect();
      dock.removeEventListener('toggle', fit, true);
      window.removeEventListener('resize', fit);
    };
  }, [runtime, ready, tourActive]);

  // On a narrow screen the journey card spans the width under the banner: the FPS chip goes under it,
  // folded or not, instead of on its title (O1, 10 December; fiche 6).
  useEffect(() => {
    const hud = canvas.current?.closest('main')?.querySelector<HTMLElement>('.liquid-perf-hud');
    const cards = [...(hud?.parentElement?.querySelectorAll<HTMLElement>('.liquid-journey') ?? [])];
    if (!hud || !cards.length) return;
    const place = () => {
      hud.style.removeProperty('top');
      let maxBottom = 0;
      for (const card of cards) {
        if (card.offsetLeft < hud.offsetLeft + hud.offsetWidth && card.offsetTop < 100)
          maxBottom = Math.max(maxBottom, card.offsetTop + card.offsetHeight);
      }
      if (maxBottom > 0) hud.style.top = `${maxBottom + 6}px`;
    };
    const sizes = new ResizeObserver(place);
    for (const card of cards) sizes.observe(card);
    window.addEventListener('resize', place);
    place();
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', place);
      hud.style.removeProperty('top');
    };
  }, [ready, narrow, journey, journeyFolded, tourActive]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const contexts = [event.target, document.activeElement, ...event.composedPath()].filter(
        (node): node is Element => node instanceof Element,
      );
      // Escape closes the open menu from any of its controls, a slider or a checkbox included.
      const inOpenMenu = contexts.some((node) => node.closest('details.liquid-menu[open]'));
      const shortcut =
        event.key === 'Escape' && inOpenMenu
          ? 'deselect'
          : shortcutFor(event.key, contexts.some(focusInField), {
              metaKey: event.metaKey,
              ctrlKey: event.ctrlKey,
              altKey: event.altKey,
              altGraph: event.getModifierState('AltGraph'),
            });
      const instance = runtimeRef.current;
      const shown = viewOfKey(event.code);
      if (
        shown &&
        !shortcut &&
        !event.repeat &&
        !event.defaultPrevented &&
        !(event.metaKey || event.ctrlKey || event.altKey || event.getModifierState('AltGraph')) &&
        !contexts.some((node) => focusInField(node) || node.closest('dialog[open]')) &&
        instance?.status().phase === 'ready'
      ) {
        event.preventDefault();
        // The same key takes the plain water back.
        applyViewRef.current({ ...viewRef.current, viz: viewRef.current.viz === shown ? 'water' : shown });
        return;
      }
      if (
        !shortcut ||
        !instance ||
        instance.status().phase !== 'ready' ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      if (shortcut === 'toggle-interface' || (shortcut === 'deselect' && bareRef.current)) {
        if (contexts.some((node) => node.closest('dialog[open]'))) return;
        event.preventDefault();
        if (event.repeat) return;
        if (bareRef.current) showInterface();
        else setBareView('key');
        return;
      }
      const modal = contexts.map((node) => node.closest('dialog[open], [role="dialog"]')).find(Boolean);
      if (modal && !modal.querySelector('.body-inspector')) return;
      const canvasShortcut = shortcut === 'toggle-pause' || shortcut === 'step' || shortcut === 'wave';
      if (canvasShortcut && (modal || contexts.some((node) => node.closest('button, a, summary')))) return;
      if (shortcut === 'wave' && !visibleRef.current.includes('waves')) return;
      if (
        shortcut === 'add-ball' &&
        !(visibleRef.current.includes('ball') || visibleRef.current.includes('grab'))
      )
        return;
      if (event.repeat && (shortcut === 'add-ball' || shortcut === 'remove-body')) {
        event.preventDefault();
        return;
      }
      if (shortcut === 'release-body' && (!heldAtStartRef.current || event.repeat)) return;
      event.preventDefault();
      if (shortcut === 'release-body') dropOrRetakeRef.current();
      else if (shortcut === 'step') instance.step();
      else if (shortcut === 'wave') makeWave();
      else if (shortcut === 'add-ball') {
        if (instance.status().bodies.length >= LIQUID_LIMITS.maxBodies)
          notify(text(inspectorCopy.limitReached));
        else addObject(TRAY_OBJECTS[0]);
      } else if (shortcut === 'deselect') {
        const openMenu = document.querySelector<HTMLDetailsElement>('details.liquid-menu[open]');
        if (openMenu) {
          openMenu.removeAttribute('open');
          openMenu.querySelector<HTMLElement>('summary')?.focus();
        } else if (selectedRef.current) {
          selectBody(null, { returnToObject: true });
        }
      } else if (shortcut === 'remove-body') {
        if (!selectedRef.current) return;
        const removed = instance.removeBody(selectedRef.current);
        if (removed.ok) {
          selectBody(null);
          notify(text(inspectorCopy.removed));
        } else notify(text(inspectorCopy.refusedHint));
      } else {
        const ids = instance.status().bodies.map((body) => body.id);
        const id =
          shortcut === 'inspect-body'
            ? ids.includes(selectedRef.current ?? '')
              ? selectedRef.current
              : (ids[0] ?? null)
            : cycleSelection(ids, selectedRef.current, shortcut === 'previous-body' ? -1 : 1);
        selectBody(id);
        if (shortcut === 'inspect-body' || contexts.some((node) => node.closest('.liquid-objects'))) {
          queueMicrotask(() =>
            canvas.current
              ?.closest('main')
              ?.querySelector<HTMLElement>('.liquid-object[aria-pressed="true"]')
              ?.focus(),
          );
        }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  // A synthetic orbit pointer at the two fingers' midpoint; id -1 never collides with a real pointer.
  const pinchPointer = (pair: [Vec2, Vec2], phase: ToolPointerEvent['phase']) => {
    const rect = canvas.current!.getBoundingClientRect(),
      mid: Vec2 = [(pair[0][0] + pair[1][0]) / 2, (pair[0][1] + pair[1][1]) / 2];
    runtimeRef.current?.pointer(
      toPointerEvent(
        {
          clientX: mid[0],
          clientY: mid[1],
          pointerId: -1,
          pointerType: 'touch',
          pressure: 0.5,
          tiltX: 0,
          tiltY: 0,
          buttons: 1,
          timeStamp: performance.now(),
        },
        rect,
        phase,
      ),
      'orbit',
    );
  };
  // The lean goes straight to the engine, one command per pointer event or frame: the Forces menu keeps showing an
  // upright gravity, which is where the gesture always ends, and the workshop is not redrawn at every frame. (It does
  // not make the held bowl faster: its 15 i/s are the solver's wall path, journal/bocal.md.)
  const lean = (angleDeg: number) => {
    const instance = runtimeRef.current;
    if (instance) instance.setGravity(gravityFromDial(angleDeg, 9.81, instance.screenRight()));
  };
  const releaseTilt = (from: number) => {
    const start = performance.now();
    const step = (now: number) => {
      const angle = tiltRelaxed(from, now - start);
      if (Math.abs(angle) < 0.5) {
        lean(0);
        return;
      }
      lean(angle);
      tiltReturn.current = requestAnimationFrame(step);
    };
    cancelAnimationFrame(tiltReturn.current);
    tiltReturn.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(tiltReturn.current), []);
  const pointer = (event: PointerEvent, phase: ToolPointerEvent['phase']) => {
    if (!ready) return;
    event.preventDefault();
    const instance = runtimeRef.current!,
      rect = canvas.current!.getBoundingClientRect();
    const translated = toPointerEvent(event, rect, phase);
    if (event.pointerType === 'touch') {
      if (phase === 'start') touches.current.set(event.pointerId, [event.clientX, event.clientY]);
      else if (phase === 'move' && touches.current.has(event.pointerId))
        touches.current.set(event.pointerId, [event.clientX, event.clientY]);
      const fingers = [...touches.current.values()];
      if (phase === 'start' && fingers.length === 2) {
        // A second finger turns the touch into a pinch: the first finger's stir, grab or attractor drag ends here.
        for (const [id, tool] of activePointers.current)
          instance.pointer({ ...translated, pointerId: id, phase: 'cancel' }, tool);
        activePointers.current.clear();
        if (attracting.current !== null) {
          forcesRef.current.dragAttractor(translated.canvasCssPixels, 'cancel');
          attracting.current = null;
        }
        if (tilting.current) {
          releaseTilt(tilting.current.angle);
          tilting.current = null;
        }
        pinch.current = [fingers[0], fingers[1]];
        pinchPointer(pinch.current, 'start');
        setGesture('orbit');
        canvas.current?.setPointerCapture(event.pointerId);
        return;
      }
      if (pinch.current) {
        if (phase === 'move' && fingers.length === 2) {
          const next: [Vec2, Vec2] = [fingers[0], fingers[1]],
            step = pinchStep(pinch.current, next);
          instance.zoom(step.zoom);
          pinchPointer(next, 'move');
          pinch.current = next;
        }
        if (phase === 'end' || phase === 'cancel') {
          touches.current.delete(event.pointerId);
          pinchPointer(pinch.current, 'end');
          pinch.current = null;
          setGesture(null);
        }
        return;
      }
      if (phase === 'end' || phase === 'cancel') touches.current.delete(event.pointerId);
    }
    // Bocal rond: a drag on the bowl leans it (gravity leans in its frame); let go, it comes back upright.
    if (tilting.current?.pointerId === event.pointerId) {
      if (phase === 'move') {
        tilting.current.angle = tiltFromDrag(event.clientX - tilting.current.x);
        lean(tilting.current.angle);
      }
      if (phase === 'end' || phase === 'cancel') {
        releaseTilt(tilting.current.angle);
        tilting.current = null;
        pressOrigin.current.delete(event.pointerId);
        setGesture(null);
      }
      return;
    }
    // P10 « Au centre »: a drag in the tank moves the attractor's centre instead of stirring the water.
    if (attracting.current === event.pointerId) {
      forcesRef.current.dragAttractor(translated.canvasCssPixels, phase);
      if (phase === 'end' || phase === 'cancel') {
        attracting.current = null;
        pressOrigin.current.delete(event.pointerId);
        setGesture(null);
      }
      return;
    }
    let pointerTool = activePointers.current.get(event.pointerId);
    if (phase === 'start') {
      pressOrigin.current.set(event.pointerId, [event.clientX, event.clientY]);
      pointerTool = instance.gestureAt(translated.canvasCssPixels, event.button, event.shiftKey);
      if (
        pointerTool === 'stir' &&
        scene.world.tankShape === 'sphere' &&
        visibleRef.current.includes('forces')
      ) {
        cancelAnimationFrame(tiltReturn.current);
        tilting.current = { pointerId: event.pointerId, x: event.clientX, angle: 0 };
        canvas.current?.setPointerCapture(event.pointerId);
        setGesture('grab');
        return;
      }
      if (
        pointerTool === 'stir' &&
        !brushHeld.current &&
        forcesRef.current.attractorActive &&
        attracting.current === null
      ) {
        attracting.current = event.pointerId;
        forcesRef.current.dragAttractor(translated.canvasCssPixels, 'start');
        canvas.current?.setPointerCapture(event.pointerId);
        setGesture('stir');
        return;
      }
      // A tap on an object opens its settings (on release, below); carrying it does not: the panel used to pop up
      // over the tank at every move.
      if (pointerTool === 'grab')
        grabbed.current.set(event.pointerId, instance.bodyAt(translated.canvasCssPixels));
      activePointers.current.set(event.pointerId, pointerTool);
      canvas.current?.setPointerCapture(event.pointerId);
      setGesture(pointerTool);
    }
    if (!pointerTool) return;
    instance.pointer(translated, pointerTool);
    if (phase === 'end') {
      // P6 ink: a tap (no drag) on the water drops pigment under the picked point.
      const origin = pressOrigin.current.get(event.pointerId);
      if (
        pointerTool === 'stir' &&
        !brushHeld.current &&
        visibleRef.current.includes('matter') &&
        origin &&
        Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) < DRAG_THRESHOLD_PX
      ) {
        const picked = instance.pickWorld(translated.canvasCssPixels);
        if (picked)
          instance.paintDye({
            positionMetres: [
              picked[0],
              Math.max(scene.tank.bounds.min[1] + INK_DROP.radiusMetres, picked[1] - INK_DROP.depthMetres),
              picked[2],
            ],
            radiusMetres: INK_DROP.radiusMetres,
            pigment,
            amount: INK_DROP.amount,
          });
      }
    }
    if (phase === 'end' && pointerTool === 'grab') {
      const origin = pressOrigin.current.get(event.pointerId),
        id = grabbed.current.get(event.pointerId);
      // E1b: a tap on a body held from the start keeps it in hand without opening its panel over the impact.
      if (
        id &&
        origin &&
        !heldAtStartRef.current &&
        Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) < DRAG_THRESHOLD_PX
      )
        selectBody(id);
    }
    if (phase === 'end' || phase === 'cancel') {
      activePointers.current.delete(event.pointerId);
      pressOrigin.current.delete(event.pointerId);
      grabbed.current.delete(event.pointerId);
      if (!activePointers.current.size) setGesture(null);
    }
  };
  const canLift =
    (gravity === 'earth' || gravity === 'moon') &&
    !scene.gravityFields.some((field) => field.enabled && field.affectBodies) &&
    (!visible.includes('forces') || liftMakesSense(forces.state.gravity));
  const selectedIndex = status?.bodies.findIndex((body) => body.id === selectedId) ?? -1;
  const selectedName =
    selectedIndex >= 0
      ? bodyName(status!.bodies[selectedIndex], selectedIndex, ui.params.locale.value)
      : null;
  const gravityCopy = liquidWorkshopCopy[ALL_GRAVITY_PRESETS.find((preset) => preset.id === gravity)!.copy];
  const shakeCopy = {
    off: liquidWorkshopCopy.shakeOff,
    vertical: liquidWorkshopCopy.shakeVertical,
    horizontal: liquidWorkshopCopy.shakeHorizontal,
  } as const;
  const spinCopy = {
    off: liquidWorkshopCopy.spinOff,
    slow: liquidWorkshopCopy.spinSlow,
    fast: liquidWorkshopCopy.spinFast,
    faster: liquidWorkshopCopy.spinFaster,
  } as const;
  // P7 Eurêka, and any tank opened from the View menu: the water gone over the rim, summed over materials, in mL.
  const spilledMl = status?.overflowedLitres
    ? Math.round(Object.values(status.overflowedLitres).reduce((sum, litres) => sum + litres, 0) * 1000)
    : 0;
  const overflowedMl =
    status?.overflowedLitres &&
    (status.capabilities ?? []).includes('overflow') &&
    scene.world.tankTopBoundary === 'open' &&
    (tools.includes('ball') || (status.overflowOpen === true && spilledMl > 0))
      ? spilledMl
      : null;
  const inkCopy = {
    cyan: liquidWorkshopCopy.inkCyan,
    magenta: liquidWorkshopCopy.inkMagenta,
    yellow: liquidWorkshopCopy.inkYellow,
  } as const;
  const summary = [
    visible.includes('forces') || tides
      ? ''
      : `${text(liquidWorkshopCopy.summaryGravity)} : ${text(gravityCopy)}.`,
    visible.includes('light')
      ? `${text(liquidWorkshopCopy.summaryLight)} : ${lightLabel(sun, light.ambiance ?? 'day')}.`
      : '',
    visible.includes('dive') && underwater ? `${text(liquidWorkshopCopy.summaryUnderwater)}.` : '',
    visible.includes('matter') ? `${text(liquidWorkshopCopy.summaryInk)} : ${text(inkCopy[pigment])}.` : '',
    visible.includes('pour')
      ? `${text(directed ? liquidWorkshopCopy.summaryJet : liquidWorkshopCopy.summaryPour)} : ${text(pourCopy[pourMaterial])}${pourId ? ' (' + text(directed ? liquidWorkshopCopy.jetStart : liquidWorkshopCopy.pourStart).toLowerCase() + ')' : ''}${pourEmpty ? ', ' + text(liquidWorkshopCopy.pourEmpty) : ''}.`
      : '',
    overflowedMl !== null ? `${text(liquidWorkshopCopy.overflowed)} : ${overflowedMl} mL.` : '',
    visible.includes('layers')
      ? `${text(heavyOnTop ? liquidWorkshopCopy.layersHeavyTop : liquidWorkshopCopy.layersHeavyBottom)}.`
      : '',
    visible.includes('shake') ? `${text(liquidWorkshopCopy.summaryShake)} : ${text(shakeCopy[shake])}.` : '',
    visible.includes('spin') ? `${text(liquidWorkshopCopy.summarySpin)} : ${text(spinCopy[spin])}.` : '',
    forces.summary,
  ]
    .filter(Boolean)
    .join(' ');
  const radioMenu = <Id extends string>(
    className: string,
    label: I18n,
    icon: 'shake' | 'spin' | 'light' | 'material',
    options: readonly Id[],
    current: Id,
    copy: Record<Id, I18n>,
    choose: (id: Id) => void,
  ) =>
    h(
      'details',
      { class: `liquid-menu ${className}` },
      h(
        'summary',
        { class: 'liquid-menu-trigger', 'aria-label': text(label) },
        h(Icon, { name: icon }),
        h('span', { class: 'ui-tool-label' }, text(label)),
      ),
      h(
        'div',
        { class: 'liquid-menu-options', role: 'menu' },
        options.map((id) =>
          h(
            'button',
            {
              key: id,
              type: 'button',
              role: 'menuitemradio',
              'aria-checked': id === current,
              disabled: !ready,
              // The menu stays open to try each preset on the fly; « Fermer » closes it.
              onClick: () => choose(id),
            },
            h('span', { 'aria-hidden': true }, id === current ? '✓' : ''),
            text(copy[id]),
          ),
        ),
        h(MenuCloseButton, null),
      ),
    );

  return h(
    'main',
    { class: 'ui-workshop liquid-workshop', id: 'main', tabIndex: -1, onKeyDown: moveInGroup },
    h('h1', { class: 'ui-sr-only' }, text(title)),
    h('canvas', {
      ref: canvas,
      class: 'ui-water-canvas liquid-workshop-canvas',
      tabIndex: 0,
      role: 'img',
      'aria-label': text(liquidWorkshopCopy.canvasLabel),
      'aria-describedby': 'liquid-help liquid-summary liquid-keyboard-help',
      'data-gesture': gesture ?? 'idle',
      onPointerDown: (event: PointerEvent) => pointer(event, 'start'),
      onPointerMove: (event: PointerEvent) => pointer(event, 'move'),
      onPointerUp: (event: PointerEvent) => pointer(event, 'end'),
      onPointerCancel: (event: PointerEvent) => pointer(event, 'cancel'),
      onContextMenu: (event: MouseEvent) => event.preventDefault(),
      onWheel: (event: WheelEvent) => {
        if (!ready) return;
        event.preventDefault();
        runtimeRef.current?.zoom(Math.exp(Math.max(-700, Math.min(700, event.deltaY)) * 0.001));
      },
    }),
    forces.attractorMark,
    ready && h(BrushRing, { canvas, runtime, brush }),
    ready &&
      runtime &&
      h(KeyboardView, {
        canvas,
        runtime,
        tank: scene.tank.bounds,
        onStir: (stirring) => setGesture(stirring ? 'stir' : null),
      }),
    h('p', { id: 'liquid-summary', class: 'ui-sr-only' }, summary),
    h('p', { id: 'liquid-help', class: 'ui-sr-only' }, text(liquidWorkshopCopy.gestureHint)),
    h(
      'p',
      { id: 'liquid-keyboard-help', class: 'ui-sr-only' },
      [
        liquidWorkshopCopy.keyboardLookHint,
        liquidWorkshopCopy.keyboardStirHint,
        liquidWorkshopCopy.keyboardHint,
        liquidWorkshopCopy.keyboardViewHint,
      ]
        .map(text)
        .join(' · '),
    ),
    // U5: seen while the water has the keyboard's focus; the paragraph above says the same to a screen reader.
    h(
      'p',
      { class: 'liquid-key-hint', 'aria-hidden': true },
      h('span', null, text(liquidWorkshopCopy.keyboardLookHint)),
      h('span', null, text(liquidWorkshopCopy.keyboardStirHint)),
      h('span', null, text(liquidWorkshopCopy.keyboardViewHint)),
    ),
    bareView &&
      h(BareView, {
        focusButton: bareView === 'menu' || bareView === 'contemplative',
        contemplative: bareView === 'contemplative',
        onShow: showInterface,
      }),
    h(
      'p',
      {
        id: 'liquid-selection-status',
        class: 'ui-sr-only',
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': true,
      },
      selectionAnnouncement,
    ),
    // U5: one keyboard target per object, over the object; Tab walks them, Enter opens the settings next to it.
    ready &&
      (status?.bodies.length ?? 0) > 0 &&
      h(
        'div',
        {
          ref: objectLayer,
          class: 'liquid-objects',
          role: 'group',
          'aria-label': text(inspectorCopy.objectsTitle),
          'aria-describedby': 'liquid-object-help',
        },
        h('p', { id: 'liquid-object-help', class: 'ui-sr-only' }, text(inspectorCopy.objectKeyHint)),
        status!.bodies.map((body, index) =>
          h('button', {
            key: body.id,
            type: 'button',
            class: 'liquid-object',
            'data-body': body.id,
            'aria-pressed': body.id === selectedId,
            'aria-label': bodyListLabel(
              body,
              index,
              status!.liquidDensityKgPerM3,
              ui.params.locale.value,
              SOLIDS,
            ),
            onFocus: () => {
              if (suppressFocusOpen.current === body.id) {
                suppressFocusOpen.current = null;
                return;
              }
              // On a phone the settings are a modal sheet: opened by the focus alone, it held Tab on the first object.
              if (selectedRef.current !== body.id && !mobile) selectBody(body.id);
            },
            onClick: () => {
              selectBody(body.id);
              requestAnimationFrame(() =>
                callout.current?.querySelector<HTMLElement>('select, button:not(.ui-icon-button)')?.focus(),
              );
            },
          }),
        ),
      ),
    // Right after the objects in the tab order: Tab from the last object, or Enter on one, lands in its settings.
    runtime &&
      selectedId &&
      !mobile &&
      h(
        'aside',
        {
          ref: callout,
          class: 'liquid-callout',
          'data-placed': 'false',
          'data-moving': gesture === 'grab',
          'aria-labelledby': 'liquid-callout-title',
          onKeyDown: (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            selectBody(null, { returnToObject: true });
          },
        },
        h('span', { class: 'liquid-callout-tail', 'aria-hidden': true }),
        h(BodyInspector, {
          active: ready || selectedId !== null,
          runtime,
          selectedId,
          onSelect: selectBody,
          pending: selectionPending,
          onClose: () => selectBody(null, { returnToObject: true }),
          headingId: 'liquid-callout-title',
          canLift,
        }),
      ),

    bubble === 'pace' &&
      h(
        'div',
        { class: 'liquid-gesture-hint liquid-pace-offer', role: 'status' },
        h('p', null, text(liquidWorkshopCopy.paceHint)),
        h(
          'div',
          { class: 'liquid-tour-actions' },
          h(
            'button',
            { type: 'button', class: 'ui-button ui-primary', onClick: acceptTier },
            text(liquidWorkshopCopy.paceAccept),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'ui-button ui-quiet',
              onClick: () => {
                session.paceDeclined = true;
                setPaceDismissed(true);
              },
            },
            text(liquidWorkshopCopy.paceDismiss),
          ),
        ),
      ),
    bubble === 'reserve' &&
      h(
        'div',
        { class: 'liquid-gesture-hint liquid-reserve-empty', role: 'status' },
        h(
          'p',
          null,
          h('strong', null, text(liquidWorkshopCopy.reserveEmpty)),
          ' · ',
          text(liquidWorkshopCopy.reserveEmptyHint),
        ),
        h(
          'button',
          { type: 'button', class: 'ui-button ui-primary', onClick: () => restart() },
          text(liquidWorkshopCopy.restart),
        ),
      ),
    bubble === 'tour' &&
      step &&
      h(
        'section',
        { class: 'liquid-gesture-hint liquid-tour', 'aria-labelledby': 'liquid-tour-title' },
        h(
          'p',
          { class: 'liquid-tour-count', 'aria-hidden': true },
          TOUR_STEPS.map((id) =>
            h('span', {
              key: id,
              class: 'liquid-tour-dot',
              'data-done': tourDone.includes(id),
              'data-current': id === step,
            }),
          ),
        ),
        h('h2', { id: 'liquid-tour-title', class: 'ui-sr-only' }, text(liquidWorkshopCopy.tourTitle)),
        h(
          'p',
          { role: 'status', 'aria-live': 'polite' },
          step === 'end'
            ? text(liquidWorkshopCopy.tourEndHint)
            : `${TOUR_STEPS.indexOf(step) + 1}/3 · ${text(liquidWorkshopCopy[step === 'stir' ? 'tourStir' : step === 'object' ? 'tourObject' : 'tourForce'])}`,
        ),
        step === 'stir' && mobile && h('p', null, text(liquidWorkshopCopy.pinchHint)),
        h(
          'div',
          { class: 'liquid-tour-actions' },
          step === 'end'
            ? h(
                'button',
                { type: 'button', class: 'ui-button ui-primary', onClick: endTour },
                text(liquidWorkshopCopy.tourGo),
              )
            : h(
                'button',
                { type: 'button', class: 'ui-button ui-quiet', onClick: endTour },
                text(liquidWorkshopCopy.tourSkip),
              ),
        ),
      ),
    bubble === 'release' &&
      h(
        'div',
        { class: 'liquid-gesture-hint liquid-release-hint', role: 'note' },
        h('p', null, text(liquidWorkshopCopy.releaseHint)),
        h(
          'button',
          { type: 'button', class: 'ui-button ui-primary', 'aria-keyshortcuts': 'L', onClick: dropOrRetake },
          text(liquidWorkshopCopy.releasePebble),
        ),
      ),
    bubble === 'invite' &&
      h(
        'div',
        { class: 'liquid-gesture-hint liquid-invitation', role: 'status' },
        h('p', null, text(inviteStep === 'next' ? invitation.next : invitation.touch)),
        inviteStep === 'next' &&
          h(
            'div',
            { class: 'liquid-tour-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'ui-button ui-primary',
                onClick: () => {
                  const next = { ...brush, shape: invitation.gesture };
                  runtime?.setBrush?.(next); // at once: the press that follows may come before the next picture
                  setBrush(next);
                  invite('answered');
                },
              },
              text(invitation.accept),
            ),
            h(
              'button',
              { type: 'button', class: 'ui-button ui-quiet', onClick: () => invite('answered') },
              text(liquidWorkshopCopy.paceDismiss),
            ),
          ),
      ),
    bubble === 'hint' &&
      h(
        'div',
        { class: 'liquid-gesture-hint', role: 'note' },
        h('p', null, text(liquidWorkshopCopy.gestureHint)),
        mobile && h('p', null, text(liquidWorkshopCopy.pinchHint)),
        h(
          'button',
          { type: 'button', class: 'ui-button ui-secondary', onClick: dismissHint },
          text(liquidWorkshopCopy.gotIt),
        ),
      ),
    h(
      'div',
      {
        class: 'ui-workshop-dock liquid-workshop-dock',
        inert: !navigator.gpu || engineFailed || status?.phase === 'fault', // behind the message that covers it
      },
      h(
        'div',
        {
          class: 'ui-toolbar liquid-workshop-toolbar',
          role: 'toolbar',
          'aria-label': text(liquidWorkshopCopy.dockLabel),
        },
        canAdd &&
          h(
            'details',
            { class: 'liquid-menu liquid-add-menu' },
            h(
              'summary',
              { class: 'liquid-menu-trigger', 'aria-label': text(liquidWorkshopCopy.add) },
              h(Icon, { name: 'plus' }),
              h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.add)),
            ),
            h(
              'div',
              {
                class: 'liquid-menu-options liquid-tray',
                role: 'menu',
                'aria-label': text(liquidWorkshopCopy.trayTitle),
              },
              limitReached && h('p', { class: 'liquid-tray-limit' }, text(inspectorCopy.limitReached)),
              // A6 (C12): the object's name is the item's name; the hint stays its description (title).
              TRAY_OBJECTS.map((object) =>
                h(
                  'button',
                  {
                    key: object.id,
                    type: 'button',
                    role: 'menuitem',
                    disabled: !ready || limitReached,
                    'aria-label': text(object.label),
                    title: text(liquidWorkshopCopy.dragHint),
                    onPointerDown: (event: PointerEvent) => {
                      if (event.button === 0)
                        press.current = {
                          object,
                          pointerId: event.pointerId,
                          x: event.clientX,
                          y: event.clientY,
                          dragging: false,
                        };
                    },
                    onClick: (event: MouseEvent) => {
                      if (press.current?.dragging) return;
                      addObject(object);
                      const menu = (event.currentTarget as HTMLElement).closest('details');
                      menu?.removeAttribute('open');
                      menu?.querySelector<HTMLElement>('summary')?.focus(); // the item under the focus goes away
                    },
                  },
                  h('span', { class: `liquid-tray-swatch liquid-tray-${object.id}`, 'aria-hidden': true }),
                  text(object.label),
                ),
              ),
              visible.includes('forces') &&
                takesNozzles(scene) &&
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'menuitem',
                    disabled: !ready,
                    'aria-label': text(liquidWorkshopCopy.nozzle),
                    title: text(liquidWorkshopCopy.waterJetHint),
                    onPointerDown: (event: PointerEvent) => {
                      if (event.button === 0) pressNozzle(event);
                    },
                    onClick: clickNozzle,
                  },
                  h('span', { class: 'liquid-tray-swatch liquid-tray-nozzle', 'aria-hidden': true }),
                  text(liquidWorkshopCopy.nozzle),
                ),
            ),
          ),
        visible.includes('stir') &&
          h(BrushMenu, {
            brush,
            disabled: !ready,
            repeat: status?.repeat,
            onChange: setBrush,
            onRepeat: (on) => {
              if (runtime && !runtime.repeatLast(on).ok) notify(text(inspectorCopy.refusedHint));
            },
          }),
        visible.includes('waves') &&
          h(
            'button',
            {
              type: 'button',
              'aria-label': text(liquidWorkshopCopy.waves),
              title: text(liquidWorkshopCopy.waveHint),
              disabled: !ready,
              onClick: makeWave,
            },
            h(Icon, { name: 'waves' }),
            h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.waves)),
          ),
        visible.includes('gravity') &&
          h(
            'details',
            { class: 'liquid-menu liquid-gravity-menu' },
            h(
              'summary',
              { class: 'liquid-menu-trigger', 'aria-label': text(liquidWorkshopCopy.gravity) },
              h(Icon, { name: 'gravity' }),
              h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.gravity)),
            ),
            h(
              'div',
              { class: 'liquid-menu-options', role: 'menu' },
              (SLOPE_SCENES.has(scene.id) ? ALL_GRAVITY_PRESETS : GRAVITY_PRESETS).map((preset) =>
                h(
                  'button',
                  {
                    key: preset.id,
                    type: 'button',
                    role: 'menuitemradio',
                    'aria-checked': preset.id === gravity,
                    disabled: !ready,
                    onClick: () => chooseGravity(preset.id),
                  },
                  h('span', { 'aria-hidden': true }, preset.id === gravity ? '✓' : ''),
                  text(liquidWorkshopCopy[preset.copy]),
                ),
              ),
              h(MenuCloseButton, null),
            ),
          ),
        visible.includes('forces') &&
          h(ForcesMenu, {
            forces,
            onNozzlePress: pressNozzle,
            onNozzleClick: clickNozzle,
            spinInBar: visible.includes('spin'),
            shakeInBar: visible.includes('shake'),
          }),
        visible.includes('shake') &&
          radioMenu(
            'liquid-shake-menu',
            liquidWorkshopCopy.shake,
            'shake',
            ['off', 'vertical', 'horizontal'] as const,
            shake,
            shakeCopy,
            chooseShake,
          ),
        visible.includes('spin') &&
          radioMenu(
            'liquid-spin-menu',
            liquidWorkshopCopy.spin,
            'spin',
            SPIN_PRESETS.filter((preset) => preset.id !== 'faster' || FASTER_SPIN_SCENES.has(scene.id)).map(
              (preset) => preset.id,
            ),
            spin,
            spinCopy,
            chooseSpin,
          ),
        visible.includes('light') &&
          h(LightMenu, {
            light,
            tankBounds: litWaterBounds(scene),
            aquarium: (scene.world.glassColliderIds?.length ?? 0) > 0,
            lampTank:
              scene.world.tankShape === 'sphere' ||
              scene.world.surface === 'desk' ||
              scene.world.glassColliderIds?.length
                ? undefined
                : scene.tank.bounds,
            disabled: !ready,
            onOpened: () => runtimeRef.current?.prepareLaser(),
            dayCycle,
            onDayCycle: setDayCycle,
            atmosphere,
            onAtmosphere: chooseAtmosphere,
            apply: (next) => {
              // A hand on the sun stops its walk; a lamp or the milk does not.
              const moved = (['azimuthDeg', 'elevationDeg', 'colorTemperatureK', 'intensity'] as const).some(
                (key) => next.sun[key] !== light.sun[key],
              );
              if (dayCycle && (moved || next.ambiance !== light.ambiance)) setDayCycle(false);
              return applyLightSpec(next);
            },
          }),
        scene.world.tankShape !== 'sphere' &&
          !nozzle &&
          h(FluidsMenu, {
            material: pourMaterial,
            rateLps: pourRateLps,
            doseMl: pourDoseMl,
            tapFraction,
            pouring: pourId !== null,
            empty: pourEmpty,
            remainingMl: runtime?.stats ? runtime.stats().remainingLitres * 1000 : null,
            // K4: a litre more would stand over the round rim, and until K5 it has nowhere to run.
            canPour: scene.world.tankShape !== 'cylinder',
            canDye: (status?.capabilities ?? []).includes('dye'),
            pigment,
            viz: view.viz,
            disabled: !ready,
            onMaterialChange: (material) => changeTap({ material }),
            onRateChange: (rateLps) => changeTap({ rateLps }),
            onDoseChange: setPourDoseMl,
            onTapFractionChange: (fraction) => changeTap({ fraction }),
            onPourDose: pourDose,
            onTogglePour: togglePour,
            onPigmentChange: setPigment,
            onDropInk: dropInk,
            onTogglePhaseViz: () =>
              applyViewSpec({ ...view, viz: view.viz === 'phases' ? 'water' : 'phases' }),
          }),
        h(AspectMenu, {
          style: waterStyle,
          graphics,
          tankShape: scene.world.tankShape,
          ownFoam: foamKindOf(scene.id, graphics.waterLook),
          disabled: !ready,
          onLook: (waterLook) => applyGraphicsSpec({ waterLook }),
          onStyle: (patch) => setWaterStyle((prev) => styledWater(prev, patch)),
        }),
        h(ViewMenu, {
          view,
          canShowHistory: graphics.taa,
          box,
          canShowLevelMarks: runtime?.canShowLevelMarks ?? false,
          canStyleObstacles: runtime?.hasOpaqueObstacles ?? false,
          canRain,
          canResizeBox: runtime?.canResizeBox ?? false,
          // K4: over a round rim the water has nowhere to go yet; K5 gives it the table.
          canOpenTop:
            scene.world.tankTopBoundary === 'open' &&
            !scene.world.tankShape &&
            (status?.capabilities ?? []).includes('overflow'),
          overflowOpen: status?.overflowOpen ?? false,
          disabled: !ready,
          onChange: applyViewSpec,
          onBoxChange: applyBoxSpec,
          onOverflowChange: (open) => {
            if (runtime && !runtime.setOverflow(open).ok) notify(text(inspectorCopy.refusedHint));
          },
          onHideInterface: () => setBareView('menu'),
          onContemplative: () => setBareView('contemplative'),
          comparing,
          onCompareChange: setComparing,
          soundOn,
          onSoundChange: (status?.capabilities ?? []).includes('audio-events')
            ? (on: boolean) => {
                if (on !== soundOn) void toggleSound();
              }
            : undefined,
          probeOn,
          onProbeChange: (on: boolean) => {
            runtime?.setPressureProbe(
              on
                ? probeStart(runtime.liveTankBounds?.() ?? scene.tank.bounds, scene.initialFluidRegions)
                : null,
            );
            setProbeOn(on);
          },
        }),
        overflowedMl !== null &&
          h(
            'span',
            { class: 'liquid-readout', role: 'status', 'aria-live': 'polite' },
            `${text(liquidWorkshopCopy.overflowed)} ${overflowedMl} mL`,
          ),
        visible.includes('pour') &&
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': pourId !== null,
              title: text(directed ? liquidWorkshopCopy.jetHint : liquidWorkshopCopy.pourHint),
              disabled: !ready || (pourId === null && pourEmpty),
              onClick: togglePour,
            },
            h(Icon, { name: 'pour' }),
            h(
              'span',
              { class: 'ui-tool-label' },
              text(
                pourId
                  ? directed
                    ? liquidWorkshopCopy.jetStop
                    : liquidWorkshopCopy.pourStop
                  : directed
                    ? liquidWorkshopCopy.jetStart
                    : liquidWorkshopCopy.pourStart,
              ),
            ),
          ),
        visible.includes('pour') &&
          scene.id === 'tour-densite' &&
          radioMenu(
            'liquid-pour-menu',
            liquidWorkshopCopy.summaryPour,
            'material',
            ['eau-salee', 'huile-tournesol'] as const,
            pourMaterial,
            pourCopy,
            (material) => changeTap({ material }),
          ),
        visible.includes('matter') &&
          radioMenu(
            'liquid-ink-menu',
            liquidWorkshopCopy.ink,
            'material',
            ['cyan', 'magenta', 'yellow'] as const,
            pigment,
            inkCopy,
            setPigment,
          ),
        visible.includes('layers') &&
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': heavyOnTop,
              title: text(liquidWorkshopCopy.layersHint),
              disabled: !ready,
              onClick: () => {
                setHeavyOnTop((value) => !value);
                setSelectedId(null);
                setPending(null);
              },
            },
            h(Icon, { name: 'gravity' }),
            h(
              'span',
              { class: 'ui-tool-label' },
              text(heavyOnTop ? liquidWorkshopCopy.layersHeavyTop : liquidWorkshopCopy.layersHeavyBottom),
            ),
          ),
        visible.includes('sound') &&
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': soundOn,
              title: text(liquidWorkshopCopy.soundHint),
              disabled: !ready,
              onClick: () => {
                void toggleSound();
              },
            },
            h(Icon, { name: soundOn ? 'sound' : 'muted' }),
            // One name for both states: « Muet, not pressed » said the contrary of what it meant.
            h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.sound)),
          ),
        visible.includes('dive') &&
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': underwater,
              'aria-label': text(underwater ? liquidWorkshopCopy.surface : liquidWorkshopCopy.dive),
              title: text(liquidWorkshopCopy.diveHint),
              disabled: !ready,
              onClick: toggleDive,
            },
            h(Icon, { name: 'dive' }),
            h(
              'span',
              { class: 'ui-tool-label' },
              text(underwater ? liquidWorkshopCopy.surface : liquidWorkshopCopy.dive),
            ),
          ),
        // One « Lâcher le galet » at a time: the opening bubble has it, then the bar.
        heldAtStart.length > 0 &&
          bubble !== 'release' &&
          h(
            'button',
            {
              type: 'button',
              class: 'liquid-release',
              'aria-keyshortcuts': 'L',
              title: text(liquidWorkshopCopy.releaseHint),
              disabled: !ready || !heldBody,
              onClick: dropOrRetake,
            },
            h(Icon, { name: heldBody && !heldBody.held ? 'hand' : 'gravity' }),
            h(
              'span',
              { class: 'ui-tool-label' },
              text(
                heldBody && !heldBody.held
                  ? liquidWorkshopCopy.retakePebble
                  : liquidWorkshopCopy.releasePebble,
              ),
            ),
          ),
        runtime && h(TimeBar, { runtime, capabilities: status?.capabilities ?? [] }),
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-restart',
            'aria-label': text(liquidWorkshopCopy.restart),
            disabled: !runtime,
            onClick: () => restart(),
          },
          h(Icon, { name: 'restart' }),
          h('span', { class: 'ui-tool-label' }, text(liquidWorkshopCopy.restart)),
        ),
      ),
    ),

    comparing && h(TryCompare, { runtime, onClose: () => setComparing(false) }),
    forces.overlays,
    h(PerformanceHud, {
      runtime,
      ready,
      graphics,
      isBowl: scene.world.tankShape === 'sphere',
      minimumTier,
      realTimeRatio: status?.pace?.realTimeRatio ?? null,
      onGraphicsChange: applyGraphicsSpec,
      onTierChange: changeTier,
      onReload: () => restart({ sameView: true }),
    }),
    h(PhysicsOverlay, { runtime, viz: view.viz }),
    view.viz !== 'water' &&
      view.split > 0 &&
      h(ViewDivider, { split: view.split, onChange: (split) => applyViewSpec({ ...view, split }) }),
    tides && h(MoonHandle, { active: true, runtime, ready, tides, world: scene.world.bounds }),
    ready &&
      status?.valves?.map((valve, gate) =>
        h(ValveHandle, {
          key: valve.id,
          active: true,
          runtime,
          ready,
          valve,
          gate,
          labelSide: gate === 0 && status.valves!.length > 1 ? 'left' : 'right',
        }),
      ),
    pushAnchor && ready && h(PushGauge, { active: true, runtime, over: pushAnchor, reading: status?.push }),
    probeOn &&
      ready &&
      h(ProbeHandle, {
        active: true,
        runtime,
        ready,
        tank: scene.tank.bounds,
        reading: status?.probe ?? null,
      }),
    journey &&
      !tourActive &&
      h(JourneyCard, {
        route: journey,
        folded: journeyFolded ?? narrow,
        onFold: setJourneyFolded,
      }),
    drag &&
      h(
        'div',
        {
          class: 'liquid-drag-ghost',
          'aria-hidden': true,
          style: `transform: translate(${drag.x}px, ${drag.y}px)`,
        },
        h('span', {
          class: `liquid-tray-swatch liquid-tray-${drag.object === 'nozzle' ? 'nozzle' : drag.object.id}`,
        }),
      ),
    runtime &&
      h(
        Dialog,
        {
          open: mobile && selectedId !== null,
          // Told twice, once closed as well: the second time would send the focus to the canvas, away from the object.
          onClose: () => selectedRef.current && selectBody(null),
          title: selectedName ?? text(inspectorCopy.title),
          sheet: true,
          returnFocus: () =>
            objectLayer.current?.querySelector<HTMLElement>(`[data-body="${sheetBody.current}"]`) ??
            canvas.current,
        },
        mobile &&
          selectedId &&
          h(BodyInspector, {
            active: ready || selectedId !== null,
            runtime,
            selectedId,
            onSelect: selectBody,
            pending: selectionPending,
            untitled: true,
            canLift,
          }),
      ),
    status?.phase !== 'ready' &&
      h(Loading, {
        key: runtime ? 'runtime' : 'engine',
        source: runtime ?? ENGINE_PENDING,
        fault: engineFailed,
        gpuAvailable: !!navigator.gpu,
        posterUrl: thumbnailFor(authoredScene.id),
        onRetry: () => setRetry((value) => value + 1),
        backHref: '#/play',
      }),
  );
}
