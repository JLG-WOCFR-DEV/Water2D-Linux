import { Fragment, h } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { I18n } from '../params/types';
import {
  GRAVITY_STRENGTHS,
  JET_RATES,
  MAX_NOZZLES,
  WAVE_HEIGHTS,
  WAVE_RHYTHMS,
  dialAngle,
  pulseLabel,
  dialDirection,
  snapAngle,
  DIAL_STEP_DEG,
  type GravityStrength,
  type JetRate,
  type WaveHeight,
  type WaveRhythm,
} from './forces';
import {
  DIRECTION_COPY,
  FLOW_COPY,
  HEIGHT_COPY,
  RHYTHM_COPY,
  STRENGTH_COPY,
  c,
  numbered,
  text,
  type Forces,
  type ForcesMenuProps,
} from './ForcesMenu';
import { Icon, Switch } from './primitives';
import { notify } from './state';

export interface ForcesPanelProps extends ForcesMenuProps {
  /** Closes the menu (a link to another experience was followed). */
  readonly close: () => void;
}

/** P10 dial: drag the knob around the disc; the arrow is where the water falls. Keyboard: arrows turn by 15°. */
function GravityDial({
  angleDeg,
  disabled,
  onChange,
  onRelease,
}: {
  angleDeg: number;
  disabled: boolean;
  onChange(angle: number): void;
  onRelease(angle: number): void;
}) {
  const dragging = useRef(false),
    last = useRef(angleDeg);
  const from = (event: PointerEvent) => {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    const angle = dialAngle(
      event.clientX - (box.left + box.width / 2),
      event.clientY - (box.top + box.height / 2),
    );
    return angle === null ? null : snapAngle(angle);
  };
  const rad = (angleDeg * Math.PI) / 180,
    knob = [50 + 34 * Math.sin(rad), 50 + 34 * Math.cos(rad)];
  const direction = text(DIRECTION_COPY[dialDirection(angleDeg)]);
  return h(
    'div',
    {
      class: 'liquid-dial',
      role: 'slider',
      tabIndex: disabled ? -1 : 0,
      'aria-label': text(c.gravityDial),
      'aria-disabled': disabled,
      'aria-valuemin': -180,
      'aria-valuemax': 180,
      'aria-valuenow': angleDeg,
      'aria-valuetext': `${Math.round(angleDeg)}°, ${direction}`,
      onPointerDown: (event: PointerEvent) => {
        if (disabled || event.button !== 0) return;
        (event.currentTarget as Element).setPointerCapture(event.pointerId);
        dragging.current = true;
        const angle = from(event);
        if (angle !== null) {
          last.current = angle;
          onChange(angle);
        }
      },
      onPointerMove: (event: PointerEvent) => {
        if (!dragging.current) return;
        const angle = from(event);
        if (angle !== null && angle !== last.current) {
          last.current = angle;
          onChange(angle);
        }
      },
      onPointerUp: () => {
        if (dragging.current) {
          dragging.current = false;
          onRelease(last.current);
        }
      },
      onPointerCancel: () => {
        if (dragging.current) {
          dragging.current = false;
          onRelease(last.current);
        }
      },
      onKeyDown: (event: KeyboardEvent) => {
        if (disabled) return;
        const step =
          event.key === 'ArrowRight' || event.key === 'ArrowUp'
            ? DIAL_STEP_DEG
            : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
              ? -DIAL_STEP_DEG
              : event.key === 'Home'
                ? -angleDeg
                : 0;
        if (!step) return;
        event.preventDefault();
        const next = snapAngle(angleDeg + step);
        last.current = next;
        onRelease(next);
      },
    },
    h(
      'svg',
      { viewBox: '0 0 100 100', 'aria-hidden': true },
      h('circle', { class: 'liquid-dial-ring', cx: 50, cy: 50, r: 46 }),
      // The tank in the middle, as seen from the front: the dial turns in the same frame.
      h('rect', { class: 'liquid-dial-tank', x: 34, y: 38, width: 32, height: 24, rx: 2 }),
      h('path', { class: 'liquid-dial-water', d: 'M35 52 H65 V61 H35 Z' }),
      h('line', { class: 'liquid-dial-arrow', x1: 50, y1: 50, x2: knob[0], y2: knob[1] }),
      h('circle', { class: 'liquid-dial-knob', cx: knob[0], cy: knob[1], r: 8 }),
    ),
    h('span', { class: 'liquid-dial-value', 'aria-hidden': true }, `${Math.round(angleDeg)}°`),
  );
}

function PulseSection({ forces }: { forces: Forces }) {
  const options = forces.pulseOptions,
    [stroke, setStroke] = useState(options[0].id);
  const chosen = options.find((item) => item.id === stroke) ?? options[0];
  const copy = Object.fromEntries(
    options.map((item) => [
      item.id,
      { fr: pulseLabel(item, options, 'fr'), en: pulseLabel(item, options, 'en') },
    ]),
  );
  const sameDuration = options.every((item) => item.spec.durationSeconds === options[0].spec.durationSeconds);
  return h(
    'section',
    { class: 'liquid-force liquid-pulse', 'data-on': forces.pulseReturnable },
    h(
      'div',
      { class: 'liquid-force-head' },
      h('strong', { class: 'liquid-pulse-title' }, h(Icon, { name: 'waves' }), text(c.pulseTitle)),
      h('p', { class: 'liquid-force-hint' }, text(
          options[0]?.spec.holdSeconds !== undefined
            ? c.pulseReturningHint
            : sameDuration
              ? c.pulseHint
              : c.pulseVariableHint,
        )),
    ),
    h(
      'div',
      { class: 'liquid-force-settings' },
      h(Segmented<string>, {
        label: c.pulseStroke,
        options: options.map((item) => item.id),
        current: chosen.id,
        copy,
        disabled: !forces.ready,
        onChoose: setStroke,
      }),
      h(
        'div',
        { class: 'liquid-pulse-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'liquid-pulse-go',
            disabled: !forces.pulseReady,
            onClick: () => forces.playPulse(chosen.spec),
          },
          text(c.pulseGo),
        ),
        // « Ramener le batteur » only when the piston is away from home: otherwise it was a dead greyed button.
        forces.pulseReturnable &&
          h(
            'button',
            {
              type: 'button',
              class: 'liquid-pulse-return',
              onClick: forces.returnPiston,
            },
            text(c.pulseReturn),
          ),
      ),
      // Why « Un coup » is greyed while the wave machine runs, said where the button is.
      forces.wavesRunning && h('p', { class: 'liquid-force-hint' }, text(c.pulseWavesOn)),
    ),
  );
}

function Segmented<Id extends string>({
  label,
  ariaLabel,
  options,
  current,
  copy,
  disabled,
  onChoose,
}: {
  label: I18n;
  ariaLabel?: string;
  options: readonly Id[];
  current: Id;
  copy: Record<Id, I18n>;
  disabled: boolean;
  onChoose(id: Id): void;
}) {
  return h(
    'div',
    { class: 'liquid-segmented', role: 'radiogroup', 'aria-label': ariaLabel ?? text(label) },
    h('span', { class: 'liquid-segmented-label', 'aria-hidden': true }, text(label)),
    h(
      'div',
      { class: 'liquid-segmented-options' },
      options.map((id) =>
        h(
          'button',
          {
            key: id,
            type: 'button',
            role: 'radio',
            'aria-checked': id === current,
            disabled,
            onClick: () => onChoose(id),
          },
          text(copy[id]),
        ),
      ),
    ),
  );
}

function ForceToggle({
  label,
  hint,
  on,
  disabled,
  onToggle,
  icon,
}: {
  label: I18n;
  hint: I18n;
  on: boolean;
  disabled: boolean;
  onToggle(): void;
  icon: 'gravity' | 'waves' | 'pour';
}) {
  return h(
    'div',
    { class: 'liquid-force-head' },
    h(
      'button',
      { type: 'button', class: 'liquid-force-toggle', 'aria-pressed': on, disabled, onClick: onToggle },
      h(Icon, { name: icon }),
      h('span', null, text(label)),
      h('span', { class: 'liquid-force-switch', 'aria-hidden': true }),
    ),
    h('p', { class: 'liquid-force-hint' }, text(hint)),
  );
}

/** The settings inside « Forces » (A4: fetched once the water is on screen, or when the menu is first opened). */
export default function ForcesPanel({
  forces,
  onNozzlePress,
  onNozzleClick,
  spinInBar,
  shakeInBar,
  close,
}: ForcesPanelProps) {
  const { state, ready } = forces,
    gravity = state.gravity,
    dialOff = !gravity || gravity.strength === 'zero' || gravity.strength === 'centre';
  const also = (inBar: boolean, label: I18n, href: string) =>
    inBar
      ? h('span', null, `${text(label)} (${text(c.alsoInBar)})`)
      : h('a', { href, onClick: close }, text(label));
  return h(
    Fragment,
    null,
    !forces.pistonOnly &&
      h(
        'section',
        { class: 'liquid-force', 'data-on': !!gravity },
        h(ForceToggle, {
          label: c.freeGravity,
          hint: c.freeGravityHint,
          on: !!gravity,
          disabled: !ready,
          icon: 'gravity',
          onToggle: () => forces.applyGravity(gravity ? null : { strength: 'earth', angleDeg: 0 }),
        }),
        gravity &&
          h(
            'div',
            { class: 'liquid-force-settings liquid-gravity-settings' },
            h(GravityDial, {
              angleDeg: gravity.angleDeg,
              disabled: !ready || dialOff,
              onChange: (angle) => forces.liveGravity.push({ ...forces.state.gravity!, angleDeg: angle }),
              onRelease: (angle) => {
                forces.liveGravity.cancel();
                forces.applyGravity({ ...forces.state.gravity!, angleDeg: angle });
              },
            }),
            h(Segmented<GravityStrength>, {
              label: c.strengthTitle,
              options: GRAVITY_STRENGTHS.map((item) => item.id),
              current: gravity.strength,
              copy: STRENGTH_COPY,
              disabled: !ready,
              onChoose: (strength) => {
                if (strength === 'centre' && gravity.strength !== 'centre') notify(text(c.attractorToast));
                forces.applyGravity({ ...gravity, strength });
              },
            }),
            // « Au centre »: the drag in the tank moves the attractor instead of stirring; said here, with the way back.
            gravity.strength === 'centre' &&
              h(
                'div',
                { class: 'liquid-attractor-settings' },
                h('p', { class: 'liquid-force-hint', id: 'liquid-attractor-help' }, text(c.attractorHint)),
                // Only once the attractor has been moved: a greyed button with nothing to do read as broken.
                state.attractor &&
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'liquid-recentre',
                      disabled: !ready,
                      'aria-describedby': 'liquid-attractor-help',
                      onClick: forces.recentre,
                    },
                    text(c.recentre),
                  ),
              ),
          ),
      ),
    forces.takesPiston &&
      h(
        'section',
        { class: 'liquid-force', 'data-on': !!state.waves },
        h(ForceToggle, {
          label: c.waveMachine,
          hint: forces.sceneWaves ? c.wavePistonHint : c.waveMachineHint,
          on: !!state.waves,
          disabled: !ready,
          icon: 'waves',
          onToggle: () =>
            forces.applyWaves(
              state.waves ? null : { rhythm: forces.sceneWaves?.[0] ?? 'slow', height: 'medium' },
            ),
        }),
        state.waves &&
          h(
            'div',
            { class: 'liquid-force-settings' },
            // A scene with its own piston compares its rhythm with one far off resonance, at the same stroke.
            h(Segmented<WaveRhythm>, {
              label: c.rhythm,
              options: forces.sceneWaves ?? WAVE_RHYTHMS.map((item) => item.id),
              current: state.waves.rhythm,
              copy: RHYTHM_COPY,
              disabled: !ready,
              onChoose: (rhythm) => forces.applyWaves({ ...state.waves!, rhythm }),
            }),
            !forces.sceneWaves &&
              h(Segmented<WaveHeight>, {
                label: c.waveHeight,
                options: WAVE_HEIGHTS.map((item) => item.id),
                current: state.waves.height,
                copy: HEIGHT_COPY,
                disabled: !ready,
                onChoose: (height) => forces.applyWaves({ ...state.waves!, height }),
              }),
          ),
        // Optional: the rim stays closed unless asked, the water then climbing the glass and falling back.
        forces.overflowAvailable &&
          h(Switch, {
            label: text(c.overflow),
            help: text(c.overflowHint),
            checked: forces.overflowOpen,
            disabled: !ready,
            onChange: forces.setOverflow,
          }),
      ),
    // P11c: one stroke of the piston, separate from the continuous machine (never a sinusoidal train).
    forces.pulseAvailable && h(PulseSection, { forces }),
    forces.takesNozzles &&
      h(
        'section',
        { class: 'liquid-force', 'data-on': state.jets.length > 0 },
        h(ForceToggle, {
          label: c.waterJet,
          hint: c.waterJetHint,
          on: state.jets.length > 0,
          disabled: !ready,
          icon: 'pour',
          onToggle: () => (state.jets.length ? forces.removeAllNozzles() : onNozzleClick()),
        }),
        h(
          'div',
          { class: 'liquid-force-settings' },
          h(
            'button',
            {
              type: 'button',
              class: 'liquid-nozzle-chip',
              disabled: !ready || state.jets.length >= MAX_NOZZLES,
              title: text(c.dragHint),
              onPointerDown: (event: PointerEvent) => {
                if (event.button === 0) onNozzlePress(event);
              },
              onClick: onNozzleClick,
            },
            h('span', { class: 'liquid-tray-swatch liquid-tray-nozzle', 'aria-hidden': true }),
            text(c.nozzle),
          ),
          state.jets.length > 0 &&
            h(
              'ol',
              { class: 'liquid-nozzle-list' },
              state.jets.map((jet) => {
                const name = numbered(c.nozzleNumber, jet.label);
                return h(
                  'li',
                  { key: jet.key, class: 'liquid-nozzle-item', 'data-flowing': forces.flowing(jet) },
                  h(
                    'div',
                    { class: 'liquid-nozzle-row' },
                    h('span', { class: 'liquid-nozzle-badge', 'aria-hidden': true }, String(jet.label)),
                    h('strong', null, name),
                    !forces.flowing(jet) &&
                      h('span', { class: 'liquid-nozzle-state' }, text(c.nozzleStopped)),
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'liquid-nozzle-remove-item',
                        disabled: !ready,
                        'aria-label': numbered(c.removeNozzle, jet.label),
                        title: text(c.removeNozzleHint),
                        onClick: () => forces.removeNozzle(jet.key),
                      },
                      h(Icon, { name: 'close' }),
                    ),
                  ),
                  h(Segmented<JetRate>, {
                    label: c.flow,
                    ariaLabel: `${text(c.flow)}, ${name}`,
                    options: JET_RATES.map((item) => item.id),
                    current: jet.rate,
                    copy: FLOW_COPY,
                    disabled: !ready,
                    onChoose: (rate) => forces.changeNozzle(jet.key, { rate }),
                  }),
                );
              }),
            ),
          state.jets.length > 0 &&
            forces.reserve !== null &&
            h(
              'div',
              { class: 'liquid-reserve', title: text(c.reserveHint) },
              h('span', { id: 'liquid-reserve-label' }, text(c.reserve)),
              h('meter', {
                min: 0,
                max: 100,
                low: 15,
                optimum: 100,
                value: forces.reserve,
                'aria-labelledby': 'liquid-reserve-label',
              }),
              h('span', { class: 'liquid-reserve-value' }, `${forces.reserve} %`),
            ),
        ),
      ),
    h(
      'p',
      { class: 'liquid-forces-also' },
      text(c.alsoForces),
      ' ',
      also(spinInBar, c.alsoSpin, '#/play/seau-newton'),
      ' · ',
      also(shakeInBar, c.alsoShake, '#/play/ondes-faraday'),
    ),
  );
}
