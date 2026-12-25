import { h } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { GraphicsSpec, LiquidRuntimeHandle, LiquidTier, RuntimeStats, WaterLookId } from '../liquid/api';
import { Switch } from './primitives';
import { ui } from './state';
import { MenuCloseButton } from './menuClose';
import { deferred } from './deferred';
import type { SimulationSettingsProps } from './SimulationSettings';
import { readTierPreference } from '../liquid/tier';
import {
  hasOverrides,
  readExpertMode,
  readSimulationOverrides,
  saveExpertMode,
} from '../liquid/simulationPrefs';

/** O3: the solver's settings exist only in expert mode; fetched when the panel first shows them. */
const SimulationSettings = deferred<SimulationSettingsProps>(() =>
  import('./SimulationSettings').then((module) => module.SimulationSettings),
);
const say = (fr: string, en: string) => (ui.params.locale.value === 'en' ? en : fr);

const TIER_OPTIONS: readonly {
  readonly id: LiquidTier;
  readonly fr: string;
  readonly en: string;
  readonly count: string;
}[] = [
  { id: 'low', fr: 'Légère', en: 'Light', count: '32 k' },
  { id: 'default', fr: 'Standard', en: 'Standard', count: '65 k' },
  { id: 'high', fr: 'Haute', en: 'High', count: '262 k' },
  { id: 'ultra', fr: 'Ultra', en: 'Ultra', count: '524 k' },
];

const SCALE_OPTIONS: readonly { readonly id: 'auto' | number; readonly label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 0.65, label: '65 %' },
  { id: 0.8, label: '80 %' },
  { id: 1, label: '100 %' },
];

const LOOK_OPTIONS: readonly { readonly id: WaterLookId; readonly fr: string; readonly en: string }[] = [
  { id: 'clear', fr: 'Claire', en: 'Clear' },
  { id: 'aquarium', fr: 'Aquarium', en: 'Aquarium' },
  { id: 'pool', fr: 'Piscine', en: 'Pool' },
  { id: 'sea', fr: 'Mer', en: 'Sea' },
];

function formatParticles(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)} k`;
  return String(n);
}

export interface PerformanceHudProps {
  readonly runtime: LiquidRuntimeHandle | null;
  readonly ready: boolean;
  readonly graphics: Required<GraphicsSpec>;
  readonly isBowl: boolean;
  readonly minimumTier?: LiquidTier | null;
  readonly realTimeRatio?: number | null;
  readonly onGraphicsChange: (patch: GraphicsSpec) => void;
  /** Null: automatic, the choice is no longer remembered. */
  readonly onTierChange: (tier: LiquidTier | null) => void;
  /** O3 expert mode: recreates the runtime with its creation-time settings. */
  readonly onReload: () => void;
}

export function PerformanceHud({
  runtime,
  ready,
  graphics,
  isBowl,
  minimumTier = null,
  realTimeRatio = null,
  onGraphicsChange,
  onTierChange,
  onReload,
}: PerformanceHudProps) {
  const host = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<RuntimeStats | null>(null);
  const [expert, setExpert] = useState(() => readExpertMode());
  // Out of the expert mode its settings are ignored; switching with some set reloads with or without them.
  const toggleExpert = (on: boolean) => {
    setExpert(on);
    saveExpertMode(on);
    if (hasOverrides(readSimulationOverrides())) onReload();
  };

  useEffect(() => {
    if (!runtime || !ready || !runtime.stats) return;
    const read = () => setStats(runtime.stats!());
    read();
    const timer = window.setInterval(read, 350);
    return () => window.clearInterval(timer);
  }, [runtime, ready]);

  const closePanel = () => {
    setOpen(false);
    queueMicrotask(() => chip.current?.focus());
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePanel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const fps = stats ? Math.round(stats.fps) : 0;
  const health = fps >= 50 ? 'good' : fps >= 30 ? 'warn' : 'low';
  const activeTier = stats?.tier ?? 'default';
  /** Lot 3: the only quality setting; what it runs with under Auto is said above it, in particles. */
  const automatic = readTierPreference() === null;
  const fpsText = ready && stats ? `${fps} FPS` : '— FPS';
  const metaText =
    ready && stats ? `${stats.frameMs.toFixed(1)} ms · ${formatParticles(stats.particles)}` : '';

  return h(
    'div',
    { ref: host, class: 'liquid-perf-hud' },
    h(
      'button',
      {
        ref: chip,
        type: 'button',
        class: 'liquid-perf-chip',
        'aria-expanded': open,
        title: say(
          'Compteur FPS et réglages graphiques / particules',
          'FPS counter & graphics / particle settings',
        ),
        onClick: () => setOpen((v) => !v),
      },
      h('span', { class: `liquid-perf-dot liquid-perf-dot-${ready ? health : 'idle'}`, 'aria-hidden': true }),
      h('span', { class: 'liquid-perf-fps' }, fpsText),
      expert && h('span', { class: 'liquid-perf-expert' }, ` ${say('Expert', 'Expert')}`),
      metaText && h('span', { class: 'liquid-perf-meta' }, ` ${metaText}`),
      h(
        'span',
        { class: 'ui-sr-only' },
        ` — ${say('Performances et options graphiques', 'Performance and graphics settings')}`,
      ),
    ),
    open &&
      h(
        'div',
        {
          class: 'liquid-perf-panel',
          role: 'dialog',
          'aria-label': say('Graphismes et simulation', 'Graphics and simulation'),
        },
        stats &&
          h(
            'div',
            { class: 'liquid-perf-summary' },
            h(
              'div',
              null,
              h('strong', null, `${stats.fps.toFixed(1)} FPS`),
              h(
                'span',
                null,
                realTimeRatio !== null && Number.isFinite(realTimeRatio)
                  ? `${stats.frameMs.toFixed(1)} ms · ×${realTimeRatio.toFixed(2)}`
                  : `${stats.frameMs.toFixed(1)} ${say('ms par image', 'ms per frame')}`,
              ),
            ),
            h(
              'div',
              null,
              h('strong', null, `${stats.particles.toLocaleString()} p.`),
              h('span', null, `${Math.round(stats.renderScale * 100)} % rés.`),
            ),
          ),
        h(
          'div',
          { class: 'liquid-view-section-title' },
          say('Qualité · l’eau repart de zéro', 'Quality · the water starts again'),
        ),
        h(
          'div',
          {
            class: 'liquid-perf-pills',
            role: 'radiogroup',
            'aria-label': say('Qualité', 'Quality'),
          },
          h(
            'button',
            {
              key: 'auto',
              type: 'button',
              role: 'radio',
              'aria-checked': automatic,
              disabled: !ready,
              title: say('Choisie d’après votre carte graphique', 'Chosen from your graphics card'),
              onClick: () => {
                if (automatic) return;
                closePanel();
                onTierChange(null);
              },
            },
            'Auto',
          ),
          TIER_OPTIONS.map((t) => {
            const locked = t.id === 'low' && minimumTier === 'default';
            return h(
              'button',
              {
                key: t.id,
                type: 'button',
                role: 'radio',
                'aria-checked': !automatic && activeTier === t.id,
                disabled: !ready || locked,
                title: locked
                  ? say(
                      'Cette expérience requiert au moins 65 k particules pour rester précise',
                      'This experience requires at least 65 k particles to stay accurate',
                    )
                  : undefined,
                onClick: () => {
                  if (!locked && (automatic || activeTier !== t.id)) {
                    closePanel();
                    onTierChange(t.id);
                  }
                },
              },
              `${say(t.fr, t.en)} · ${t.count}`,
            );
          }),
        ),
        h('div', { class: 'liquid-view-section-title' }, say('Échelle de rendu', 'Render scale')),
        h(
          'div',
          {
            class: 'liquid-perf-pills',
            role: 'radiogroup',
            'aria-label': say('Échelle de rendu', 'Render scale'),
          },
          SCALE_OPTIONS.map((opt) => {
            const active =
              opt.id === 'auto'
                ? graphics.renderScale === 'auto'
                : typeof graphics.renderScale === 'number' && Math.abs(graphics.renderScale - opt.id) < 0.03;
            return h(
              'button',
              {
                key: String(opt.id),
                type: 'button',
                role: 'radio',
                'aria-checked': active,
                disabled: !ready,
                onClick: () => onGraphicsChange({ renderScale: opt.id }),
              },
              opt.label,
            );
          }),
        ),
        h('div', { class: 'liquid-view-section-title' }, say('Options graphiques', 'Graphics options')),
        h(
          'div',
          { class: 'liquid-perf-toggles' },
          h(Switch, {
            label: say('Caustiques', 'Caustics'),
            checked: !isBowl && graphics.caustics,
            disabled: !ready || isBowl,
            onChange: (checked) => onGraphicsChange({ caustics: checked }),
          }),
          h(Switch, {
            label: say('Mousse & bulles', 'Foam & bubbles'),
            checked: !isBowl && graphics.splashes,
            disabled: !ready || isBowl,
            onChange: (checked) => onGraphicsChange({ splashes: checked }),
          }),
          h(Switch, {
            label: say('Micro-rides', 'Micro-ripples'),
            checked: !isBowl && graphics.ripples,
            disabled: !ready || isBowl,
            onChange: (checked) => onGraphicsChange({ ripples: checked }),
          }),
          h(Switch, {
            label: say('Antialiasing (TAA)', 'Antialiasing (TAA)'),
            checked: graphics.taa,
            disabled: !ready,
            onChange: (checked) => onGraphicsChange({ taa: checked }),
          }),
          h(Switch, {
            label: say('Surface fine', 'Fine surface'),
            checked: !isBowl && graphics.fineSurface,
            disabled: !ready || isBowl,
            onChange: (checked) => onGraphicsChange({ fineSurface: checked }),
          }),
          h(Switch, {
            label: 'Bloom',
            checked: graphics.bloom,
            disabled: !ready,
            onChange: (checked) => onGraphicsChange({ bloom: checked }),
          }),
        ),
        h('div', { class: 'liquid-view-section-title' }, say('Aspect de l’eau', 'Water look')),
        h(
          'div',
          {
            class: 'liquid-perf-pills',
            role: 'radiogroup',
            'aria-label': say('Aspect de l’eau', 'Water look'),
          },
          LOOK_OPTIONS.map((l) =>
            h(
              'button',
              {
                key: l.id,
                type: 'button',
                role: 'radio',
                'aria-checked': graphics.waterLook === l.id,
                disabled: !ready,
                onClick: () => onGraphicsChange({ waterLook: l.id }),
              },
              say(l.fr, l.en),
            ),
          ),
        ),
        h('div', { class: 'liquid-view-section-title' }, say('Simulation', 'Simulation')),
        h(
          'div',
          { class: 'liquid-perf-toggles' },
          h(Switch, {
            label: say('Mode expert', 'Expert mode'),
            checked: expert,
            help: say(
              'Montre tous les réglages du solveur. Ils valent pour cet onglet.',
              'Shows every solver setting. They last for this tab.',
            ),
            onChange: toggleExpert,
          }),
        ),
        expert && h(SimulationSettings, { active: true, runtime, ready, onReload }),
        h(MenuCloseButton, { onClose: closePanel }),
      ),
  );
}
