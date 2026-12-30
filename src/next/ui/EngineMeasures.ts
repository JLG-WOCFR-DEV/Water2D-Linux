import { h } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { GpuCosts, LiquidRuntimeHandle, PictureTime, WaterCount } from '../liquid/api';
import { byFamily, quantile, type PassFamily } from '../liquid/pictureStats';
import { Switch } from './primitives';
import { ui } from './state';

// Expert mode: where the time of a picture goes, and whether the water is all there.

const say = (fr: string, en: string) => (ui.params.locale.value === 'en' ? en : fr);
const number = (value: number, digits: number) =>
  value.toLocaleString(ui.params.locale.value === 'en' ? 'en' : 'fr', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const ms = (value: number | null) => (value === null ? '—' : `${number(value, 1)} ms`);
const FAMILY_LABELS: Record<PassFamily, readonly [string, string]> = {
  pressure: ['Pression et densité, multigrille', 'Pressure and density, multigrid'],
  transfer: ['Particules et grille', 'Particles and grid'],
  density: ['Correction de densité', 'Density correction'],
  solver: ['Reste du calcul de l’eau', 'Rest of the water solver'],
  surface: ['Surface de l’eau', 'Water surface'],
  picture: ['Image finale', 'Final picture'],
  spray: ['Écume et gouttes', 'Foam and drops'],
  light: ['Caustiques et lumière', 'Caustics and light'],
  finish: ['Antialiasing et finition', 'Antialiasing and finishing'],
};
const WIDTH = 240,
  HEIGHT = 34;
/** 60 pictures a second. */
const BUDGET_MS = 1000 / 60;

/** One measure over the last pictures: its line under the 60 Hz budget, its median and its slow tail beside it. */
function TimeRow({
  label,
  values,
  top,
}: {
  readonly label: string;
  readonly values: readonly (number | null)[];
  readonly top: number;
}) {
  const known = values.filter((value): value is number => value !== null),
    median = quantile(known, 0.5),
    slow = quantile(known, 0.95),
    y = (value: number) => HEIGHT - 1 - (Math.min(value, top) / top) * (HEIGHT - 2),
    step = WIDTH / Math.max(1, values.length - 1);
  let line = '',
    pen = 'M';
  values.forEach((value, i) => {
    if (value === null) {
      pen = 'M';
      return;
    }
    line += `${pen}${(i * step).toFixed(1)} ${y(value).toFixed(1)}`;
    pen = 'L';
  });
  return h(
    'div',
    { class: 'liquid-measure-row' },
    h(
      'div',
      { class: 'liquid-measure-label' },
      h('span', null, label),
      h('strong', null, ms(median)),
      h('span', null, `95 % : ${ms(slow)}`),
    ),
    h(
      'svg',
      { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'none', 'aria-hidden': true },
      h('line', { x1: 0, x2: WIDTH, y1: y(BUDGET_MS), y2: y(BUDGET_MS), class: 'liquid-measure-budget' }),
      h('path', { d: line, class: 'liquid-measure-line' }),
    ),
  );
}

export interface EngineMeasuresProps {
  readonly runtime: LiquidRuntimeHandle | null;
}
export function EngineMeasures({ runtime }: EngineMeasuresProps) {
  const [times, setTimes] = useState<readonly PictureTime[]>([]),
    [costs, setCosts] = useState<GpuCosts>({ state: 'off' }),
    [count, setCount] = useState<WaterCount | null>(null);
  useEffect(() => {
    if (!runtime) return;
    const read = () => {
      setTimes([...(runtime.pictureTimes?.() ?? [])]);
      setCosts(runtime.gpuCosts?.() ?? { state: 'unsupported' });
      setCount(runtime.waterCount?.() ?? null);
    };
    read();
    const timer = window.setInterval(read, 500);
    return () => {
      window.clearInterval(timer);
      runtime.measurePasses?.(false); // it costs a little: only while it is looked at
    };
  }, [runtime]);
  // One scale for the three: they are parts of the same picture.
  const all = times.flatMap(({ intervalMs, cpuMs, gpuMs }) => [intervalMs, cpuMs, gpuMs ?? 0]),
    top = Math.max(1.25 * BUDGET_MS, quantile(all, 0.98) ?? 0),
    families = costs.state === 'measured' ? byFamily(costs.passes) : [],
    whole = families.reduce((sum, part) => sum + part.ms, 0),
    gap = count ? count.enteredLitres - count.insideLitres - count.outLitres : 0;
  return h(
    'div',
    { class: 'liquid-measures' },
    h('div', { class: 'liquid-view-section-title' }, say('Temps par image', 'Time per picture')),
    h(TimeRow, {
      label: say('Intervalle', 'Interval'),
      values: times.map((t) => t.intervalMs),
      top,
    }),
    h(TimeRow, { label: say('Processeur', 'Processor'), values: times.map((t) => t.cpuMs), top }),
    h(TimeRow, { label: say('Carte graphique', 'Graphics card'), values: times.map((t) => t.gpuMs), top }),
    h(
      'p',
      { class: 'liquid-measure-note' },
      say(
        'Médiane, puis 95 % des images sous cette durée. Trait pointillé : 60 images par seconde. La carte compte aussi l’attente des autres programmes.',
        'Median, then 95 % of pictures under that time. Dashed: 60 pictures a second. The card’s time includes waiting for other programs.',
      ),
    ),
    h(Switch, {
      label: say('Mesurer les passes de la carte', 'Measure the card’s passes'),
      checked: costs.state === 'measured' || costs.state === 'waiting',
      disabled: costs.state === 'unsupported',
      help:
        costs.state === 'unsupported'
          ? say('Ce navigateur ne donne pas ces durées.', 'This browser does not give these times.')
          : say('Ralentit un peu l’eau tant que c’est actif.', 'Slows the water a little while it is on.'),
      onChange: (on) => {
        runtime?.measurePasses?.(on);
        setCosts(runtime?.gpuCosts?.() ?? { state: 'unsupported' });
      },
    }),
    costs.state === 'waiting' &&
      h('p', { class: 'liquid-measure-note' }, say('En attente d’une image…', 'Waiting for a picture…')),
    costs.state === 'measured' &&
      h(
        'table',
        { class: 'liquid-measure-table' },
        h(
          'caption',
          null,
          say(
            `${ms(whole)} par image, en moyenne sur ${costs.pictures}`,
            `${ms(whole)} per picture, averaged over ${costs.pictures}`,
          ),
        ),
        h(
          'tbody',
          null,
          families.map(({ family, ms: spent }) =>
            h(
              'tr',
              { key: family },
              h(
                'th',
                { scope: 'row' },
                say(...FAMILY_LABELS[family]),
                h('i', {
                  'aria-hidden': true,
                  style: `width:${((100 * spent) / families[0].ms).toFixed(1)}%`,
                }),
              ),
              h('td', null, ms(spent)),
            ),
          ),
        ),
      ),
    count && h('div', { class: 'liquid-view-section-title' }, say('Compte de l’eau', 'Water count')),
    count &&
      h(
        'p',
        { class: 'liquid-measure-count' },
        say(
          `${number(count.insideLitres, 3)} L dans le bac + ${number(count.outLitres, 3)} L sortis = ${number(count.enteredLitres, 3)} L. `,
          `${number(count.insideLitres, 3)} L in the tank + ${number(count.outLitres, 3)} L out = ${number(count.enteredLitres, 3)} L. `,
        ),
        h(
          'strong',
          null,
          Math.abs(gap) < 1e-9
            ? say('Rien ne manque.', 'Nothing is missing.')
            : say(`Écart : ${number(1000 * gap, 2)} mL.`, `Gap: ${number(1000 * gap, 2)} mL.`),
        ),
      ),
  );
}
