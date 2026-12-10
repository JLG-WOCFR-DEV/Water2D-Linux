import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { LiquidRuntimeHandle, SimulationState } from '../liquid/api';
import {
  STRUCTURE_CHOICES,
  TUNING_LIMITS,
  type SolverStructure,
  type SolverTuning,
  type SolverTuningPatch,
} from '../liquid/apic/tuning';
import {
  hasOverrides,
  mergeTuningPatch,
  NO_OVERRIDES,
  readSimulationOverrides,
  saveSimulationOverrides,
} from '../liquid/simulationPrefs';
import { Switch } from './primitives';
import { ui } from './state';

// O3 expert mode: every solver setting, the live ones applied between two quanta (and journaled for the rewind), the
// creation-time ones staged until « Appliquer et recharger ». Changes last for the tab (simulationPrefs.ts).

const say = (fr: string, en: string) => (ui.params.locale.value === 'en' ? en : fr);
const fr = (value: number, digits: number) =>
  value.toLocaleString(ui.params.locale.value === 'en' ? 'en' : 'fr', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const percent = (value: number) => `${Math.round(value * 100)} %`;
const exponent = (value: number) => `1e${fr(Math.log10(value), 2).replace(/[.,]?0+$/, '')}`;
const particles = (n: number) => `${Math.floor(n / 1000)} k`; // as the Particles pills: 32 k, 65 k, 262 k
const quantum = (seconds: number) => `1/${Math.round(1 / seconds)} s`;

interface SliderProps {
  readonly label: string;
  readonly value: number;
  readonly fallback: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly format: (value: number) => string;
  readonly disabled?: boolean;
  readonly help?: string;
  /** Slider position from a value and back, for the logarithmic tolerance. */
  readonly toSlider?: (value: number) => number;
  readonly fromSlider?: (position: number) => number;
  readonly onCommit: (value: number) => void;
}

/** A slider that shows its value while dragged and applies it once released (one journal entry per change). */
function Slider({
  label,
  value,
  fallback,
  min,
  max,
  step,
  format,
  disabled = false,
  help,
  toSlider = (v) => v,
  fromSlider = (p) => p,
  onCommit,
}: SliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const changed = Math.abs(value - fallback) > 1e-9;
  return h(
    'label',
    { class: 'liquid-box-slider liquid-sim-slider', 'data-changed': changed },
    h(
      'span',
      null,
      label,
      h(
        'strong',
        {
          title: say(`Valeur de l’expérience : ${format(fallback)}`, `Experience value: ${format(fallback)}`),
        },
        format(shown),
      ),
    ),
    h('input', {
      type: 'range',
      min: toSlider(min),
      max: toSlider(max),
      step,
      value: toSlider(shown),
      disabled,
      'aria-label': label,
      onInput: (event: Event) =>
        setDraft(fromSlider(Number((event.currentTarget as HTMLInputElement).value))),
      onChange: (event: Event) => {
        setDraft(null);
        onCommit(fromSlider(Number((event.currentTarget as HTMLInputElement).value)));
      },
    }),
    help && h('small', { class: 'ui-help' }, help),
  );
}

function Pills<T extends string | number>({
  label,
  value,
  options,
  format,
  disabled = false,
  onPick,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly T[];
  readonly format: (value: T) => string;
  readonly disabled?: boolean;
  readonly onPick: (value: T) => void;
}) {
  return h(
    'div',
    { class: 'liquid-sim-field' },
    h('span', { class: 'liquid-sim-label' }, label),
    h(
      'div',
      { class: 'liquid-perf-pills', role: 'radiogroup', 'aria-label': label },
      options.map((option) =>
        h(
          'button',
          {
            key: String(option),
            type: 'button',
            role: 'radio',
            'aria-checked': option === value,
            disabled,
            onClick: () => onPick(option),
          },
          format(option),
        ),
      ),
    ),
  );
}

const SOLVER_NAMES: Record<SolverStructure['pressureSolver'], [string, string]> = {
  mgpcg: ['MGPCG', 'MGPCG'],
  multigrid: ['Multigrille', 'Multigrid'],
  sor: ['SOR', 'SOR'],
};

export interface SimulationSettingsProps {
  readonly runtime: LiquidRuntimeHandle | null;
  readonly ready: boolean;
  /** Recreates the runtime (the creation-time settings apply then). */
  readonly onReload: () => void;
}

export function SimulationSettings({ runtime, ready, onReload }: SimulationSettingsProps) {
  const [state, setState] = useState<SimulationState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [staged, setStaged] = useState<Partial<SolverStructure>>({});
  const [overrides, setOverrides] = useState(readSimulationOverrides);

  useEffect(() => {
    if (!runtime || !ready || !runtime.simulation) {
      setState(null);
      return;
    }
    const read = () => setState(runtime.simulation!());
    read();
    const timer = window.setInterval(read, 500);
    return () => window.clearInterval(timer);
  }, [runtime, ready]);

  if (!state)
    return h(
      'p',
      { class: 'ui-help' },
      say('Les réglages apparaissent une fois l’eau chargée.', 'Settings appear once the water is loaded.'),
    );

  const t = state.tuning,
    d = state.defaults,
    L = TUNING_LIMITS;
  const apply = (patch: SolverTuningPatch) => {
    const result = runtime!.setSimulation!(patch);
    if (!result.ok) {
      setError(result.detail);
      return;
    }
    setError(null);
    const next = { ...overrides, tuning: mergeTuningPatch(overrides.tuning, patch) };
    setOverrides(next);
    saveSimulationOverrides(next);
    setState(runtime!.simulation!());
  };
  const structure = { ...state.structure, ...staged };
  const pending = (Object.keys(staged) as (keyof SolverStructure)[]).some(
    (key) => staged[key] !== state.structure[key],
  );
  const stage = (patch: Partial<SolverStructure>) => setStaged((prev) => ({ ...prev, ...patch }));
  const reloadWith = () => {
    const next = {
      ...overrides,
      structure: Object.fromEntries(
        Object.entries({ ...overrides.structure, ...staged }).filter(
          ([key, value]) => state.structureDefaults[key as keyof SolverStructure] !== value,
        ),
      ),
    };
    saveSimulationOverrides(next);
    setOverrides(next);
    setStaged({});
    onReload();
  };
  const reset = () => {
    const structural = Object.keys(overrides.structure).length > 0;
    saveSimulationOverrides(NO_OVERRIDES);
    setOverrides(NO_OVERRIDES);
    setStaged({});
    setError(null);
    if (structural) onReload();
    else {
      const result = runtime!.setSimulation!(withoutUnavailable(d, state));
      if (!result.ok) setError(result.detail);
      setState(runtime!.simulation!());
    }
  };

  return h(
    'div',
    { class: 'liquid-sim-settings' },
    h(
      'div',
      { class: 'liquid-perf-summary' },
      h(
        'div',
        null,
        h('strong', null, `${state.grid.join(' × ')}`),
        h(
          'span',
          null,
          say(`maille ${fr(state.cellMillimetres, 1)} mm`, `cell ${fr(state.cellMillimetres, 1)} mm`),
        ),
      ),
      h(
        'div',
        null,
        h('strong', null, t.calm.enabled ? percent(state.calmAmount) : say('coupé', 'off')),
        h('span', null, say('calme de l’eau', 'water calm')),
      ),
    ),
    ui.mode.value === 'challenge' &&
      h(
        'p',
        { class: 'ui-help liquid-sim-warning' },
        say(
          'Mode Défi : avec d’autres réglages, la mesure n’est plus celle du défi.',
          'Challenge mode: with other settings the measure is no longer the challenge’s.',
        ),
      ),

    h('div', { class: 'liquid-view-section-title' }, say('Transport (à chaud)', 'Transport (live)')),
    h(Slider, {
      label: say('FLIP intérieur', 'Interior FLIP'),
      value: t.flipRatio,
      fallback: d.flipRatio,
      min: L.flipRatio[0],
      max: L.flipRatio[1],
      step: 0.01,
      format: percent,
      help: say(
        '0 = APIC pur (amorti), haut = vif mais bruité',
        '0 = pure APIC (damped), high = lively but noisy',
      ),
      onCommit: (flipRatio) => apply({ flipRatio }),
    }),
    h(Slider, {
      label: say('FLIP en surface', 'Surface FLIP'),
      value: t.surfaceFlipRatio,
      fallback: d.surfaceFlipRatio,
      min: L.surfaceFlipRatio[0],
      max: L.surfaceFlipRatio[1],
      step: 0.01,
      format: percent,
      onCommit: (surfaceFlipRatio) => apply({ surfaceFlipRatio }),
    }),
    h(Slider, {
      label: say('Confinement de vorticité ε', 'Vorticity confinement ε'),
      value: t.vorticity,
      fallback: d.vorticity,
      min: L.vorticity[0],
      max: L.vorticity[1],
      step: 0.05,
      format: (v) => fr(v, 2),
      disabled: !state.vorticityAvailable,
      help: state.vorticityAvailable
        ? undefined
        : say(
            'Coupé dans cette expérience : le cisaillement y est la physique mesurée.',
            'Off in this experience: its shear is the measured physics.',
          ),
      onCommit: (vorticity) => apply({ vorticity }),
    }),
    h(Slider, {
      label: say('Vitesse maximale', 'Speed limit'),
      value: t.maxSpeed,
      fallback: d.maxSpeed,
      min: L.maxSpeed[0],
      max: L.maxSpeed[1],
      step: 0.5,
      format: (v) => `${fr(v, 1)} m/s`,
      onCommit: (maxSpeed) => apply({ maxSpeed }),
    }),
    h(Slider, {
      label: say('Rayon de surface', 'Surface radius'),
      value: t.surfaceRadiusCells,
      fallback: d.surfaceRadiusCells,
      min: L.surfaceRadiusCells[0],
      max: L.surfaceRadiusCells[1],
      step: 0.05,
      format: (v) => say(`${fr(v, 2)} maille`, `${fr(v, 2)} cell`),
      help: say(
        'Rayon des particules dans la surface libre ; sous 0,55 l’eau au repos se tasse.',
        'Particle radius in the free surface; below 0.55 water at rest packs down.',
      ),
      onCommit: (surfaceRadiusCells) => apply({ surfaceRadiusCells }),
    }),

    h('div', { class: 'liquid-view-section-title' }, say('Pression (à chaud)', 'Pressure (live)')),
    h(Slider, {
      label:
        state.structure.pressureSolver === 'multigrid'
          ? say('Cycles en V', 'V-cycles')
          : say('Itérations MGPCG au plus', 'MGPCG iterations at most'),
      value: t.pressureIterations,
      fallback: d.pressureIterations,
      min: L.pressureIterations[0],
      max: L.pressureIterations[1],
      step: 1,
      format: (v) => String(v),
      disabled: state.structure.pressureSolver === 'sor',
      onCommit: (pressureIterations) => apply({ pressureIterations }),
    }),
    h(Slider, {
      label: say('Tolérance du résidu', 'Residual tolerance'),
      value: t.pressureTolerance,
      fallback: d.pressureTolerance,
      min: L.pressureTolerance[0],
      max: L.pressureTolerance[1],
      step: 0.25,
      format: exponent,
      toSlider: Math.log10,
      fromSlider: (p) => Number((10 ** p).toPrecision(3)),
      disabled: state.structure.pressureSolver !== 'mgpcg',
      onCommit: (pressureTolerance) => apply({ pressureTolerance }),
    }),
    h(
      'div',
      { class: 'liquid-perf-toggles' },
      h(Switch, {
        label: say('Correction de densité', 'Density correction'),
        checked: t.densityCorrection && state.densityAvailable,
        disabled: !state.densityAvailable,
        help: say(
          'Écarte les particules tassées, une fois par quantum (MGPCG seulement).',
          'Moves packed particles apart, once per quantum (MGPCG only).',
        ),
        onChange: (densityCorrection) => apply({ densityCorrection }),
      }),
    ),
    h(Pills<SolverTuning['bodyForces']>, {
      label: say('Poussée sur les objets', 'Force on objects'),
      value: t.bodyForces,
      options: ['surface', 'faces'],
      format: (v) => (v === 'surface' ? say('Surface', 'Surface') : say('Faces (ancien)', 'Faces (old)')),
      onPick: (bodyForces) => apply({ bodyForces }),
    }),

    h('div', { class: 'liquid-view-section-title' }, say('Calme de l’eau (à chaud)', 'Water calm (live)')),
    h(
      'div',
      { class: 'liquid-perf-toggles' },
      h(Switch, {
        label: say('L’eau laissée seule se calme', 'Water left alone settles'),
        checked: t.calm.enabled,
        onChange: (enabled) => apply({ calm: { enabled } }),
      }),
    ),
    h(Slider, {
      label: say('Après', 'After'),
      value: t.calm.afterSeconds,
      fallback: d.calm.afterSeconds,
      min: L.calmAfterSeconds[0],
      max: L.calmAfterSeconds[1],
      step: 1,
      format: (v) => `${fr(v, 0)} s`,
      disabled: !t.calm.enabled,
      onCommit: (afterSeconds) => apply({ calm: { afterSeconds } }),
    }),
    h(Slider, {
      label: say('Montée', 'Ramp'),
      value: t.calm.rampSeconds,
      fallback: d.calm.rampSeconds,
      min: L.calmRampSeconds[0],
      max: L.calmRampSeconds[1],
      step: 0.5,
      format: (v) => `${fr(v, 1)} s`,
      disabled: !t.calm.enabled,
      onCommit: (rampSeconds) => apply({ calm: { rampSeconds } }),
    }),
    h(Slider, {
      label: say('Amortissement', 'Damping'),
      value: t.calm.ratePerSecond,
      fallback: d.calm.ratePerSecond,
      min: L.calmRatePerSecond[0],
      max: L.calmRatePerSecond[1],
      step: 0.1,
      format: (v) => `${fr(v, 1)} /s`,
      disabled: !t.calm.enabled,
      onCommit: (ratePerSecond) => apply({ calm: { ratePerSecond } }),
    }),

    h(
      'div',
      { class: 'liquid-view-section-title' },
      say('Résolution (rechargement)', 'Resolution (reloads)'),
    ),
    h(Pills<number>, {
      label: say('Particules', 'Particles'),
      value: structure.targetParticles,
      options: STRUCTURE_CHOICES.targetParticles,
      format: particles,
      onPick: (targetParticles) => stage({ targetParticles }),
    }),
    h(Pills<number>, {
      label: say('Quantum de temps', 'Time quantum'),
      value:
        STRUCTURE_CHOICES.quantumSeconds.find((q) => Math.abs(q - structure.quantumSeconds) < 1e-9) ?? -1,
      options: STRUCTURE_CHOICES.quantumSeconds,
      format: quantum,
      onPick: (quantumSeconds) => stage({ quantumSeconds }),
    }),
    h(Pills<number>, {
      label: say('Sous-pas par quantum', 'Substeps per quantum'),
      value: structure.substepsPerQuantum,
      options: STRUCTURE_CHOICES.substepsPerQuantum,
      format: String,
      onPick: (substepsPerQuantum) => stage({ substepsPerQuantum }),
    }),
    h(Pills<SolverStructure['pressureSolver']>, {
      label: say('Solveur de pression', 'Pressure solver'),
      value: structure.pressureSolver,
      options: STRUCTURE_CHOICES.pressureSolver,
      format: (v) => say(...SOLVER_NAMES[v]),
      onPick: (pressureSolver) => stage({ pressureSolver }),
    }),
    structure.pressureSolver === 'sor' &&
      h(Pills<number>, {
        label: say('Balayages SOR', 'SOR sweeps'),
        value: structure.pressureSweeps,
        options: STRUCTURE_CHOICES.pressureSweeps,
        format: String,
        onPick: (pressureSweeps) => stage({ pressureSweeps }),
      }),
    structure.pressureSolver !== 'sor' &&
      h(Pills<SolverStructure['multigridCoarsening']>, {
        label: say('Grossissement multigrille', 'Multigrid coarsening'),
        value: structure.multigridCoarsening,
        options: STRUCTURE_CHOICES.multigridCoarsening,
        format: (v) => (v === 'fraction' ? say('Remplissage', 'Fill fraction') : say('Air', 'Air')),
        onPick: (multigridCoarsening) => stage({ multigridCoarsening }),
      }),
    h(
      'p',
      { class: 'ui-help' },
      say(
        'Ces réglages remplacent ceux du menu Particules et rechargent l’expérience.',
        'These settings replace the Particles choice and reload the experience.',
      ),
    ),
    h(
      'div',
      { class: 'liquid-sim-actions' },
      h(
        'button',
        { type: 'button', class: 'liquid-sim-apply', disabled: !pending, onClick: reloadWith },
        say('Appliquer et recharger', 'Apply and reload'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'liquid-sim-reset',
          disabled: !hasOverrides(overrides) && !pending,
          onClick: reset,
        },
        say('Réglages de l’expérience', 'Experience settings'),
      ),
    ),
    error && h('p', { class: 'ui-error', role: 'alert' }, error),
  );
}

/** The experience's settings, without vorticity where this solver compiled none. */
function withoutUnavailable(defaults: SolverTuning, state: SimulationState): SolverTuningPatch {
  return state.vorticityAvailable ? defaults : { ...defaults, vorticity: 0 };
}
