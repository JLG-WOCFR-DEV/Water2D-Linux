import { h, type ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import {
  Waves,
  Droplets,
  Plus,
  Hand,
  MousePointer2,
  Paintbrush,
  X,
  Play,
  Pause,
  ChevronDown,
  MoveHorizontal,
  ArrowLeft,
  Check,
  Search,
  RotateCcw,
  ArrowDown,
  LayoutGrid,
  Vibrate,
  RefreshCw,
  Sun,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Magnet,
  Share2,
  Camera,
  Video,
  Link,
  CircleStop,
  Layers,
  MoveRight,
  ArrowUpFromDot,
  Tornado,
  Shrink,
  Repeat,
  MoveVertical,
  Palette,
} from 'lucide';

const icons = {
  waves: Waves,
  pour: Droplets,
  plus: Plus,
  hand: Hand,
  select: MousePointer2,
  material: Paintbrush,
  close: X,
  play: Play,
  pause: Pause,
  chevron: ChevronDown,
  divider: MoveHorizontal,
  back: ArrowLeft,
  check: Check,
  search: Search,
  restart: RotateCcw,
  gravity: ArrowDown,
  experiences: LayoutGrid,
  shake: Vibrate,
  spin: RefreshCw,
  light: Sun,
  dive: Eye,
  hide: EyeOff,
  sound: Volume2,
  muted: VolumeX,
  forces: Magnet,
  share: Share2,
  camera: Camera,
  video: Video,
  link: Link,
  record: CircleStop,
  view: Layers,
  push: MoveRight,
  spout: ArrowUpFromDot,
  swirl: Tornado,
  attract: Shrink,
  repeat: Repeat,
  updown: MoveVertical,
  aspect: Palette,
};
export type IconId = keyof typeof icons;
export function Icon({ name }: { name: IconId }) {
  return h(
    'svg',
    {
      class: 'ui-icon',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    icons[name].map(([tag, attributes], index) => h(tag, { ...attributes, key: index })),
  );
}
export interface ButtonProps {
  readonly children?: ComponentChildren;
  readonly label?: string;
  readonly icon?: IconId;
  readonly variant?: 'primary' | 'secondary' | 'quiet';
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly onClick?: (event: MouseEvent) => void;
  readonly type?: 'button' | 'submit';
  readonly id?: string;
}
export function Button({ children, label, icon, variant = 'secondary', ...props }: ButtonProps) {
  return h(
    'button',
    {
      ...props,
      type: props.type ?? 'button',
      class: `ui-button ui-${variant}${children ? '' : ' ui-icon-button'}`,
      'aria-label': label,
      title: label,
      'aria-pressed': props.pressed,
      pressed: undefined,
    },
    icon && h(Icon, { name: icon }),
    children,
  );
}
export function Select({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange(value: string): void;
  disabled?: boolean;
}) {
  const id = useId();
  return h(
    'div',
    { class: 'ui-select-field' },
    h('label', { for: id }, label),
    h(
      'select',
      {
        id,
        value,
        disabled,
        onChange: (event: Event) => onChange((event.currentTarget as HTMLSelectElement).value),
      },
      options.map((option) => h('option', { value: option.value, key: option.value }, option.label)),
    ),
  );
}
export function Switch({
  label,
  checked,
  onChange,
  disabled = false,
  help,
}: {
  label: string;
  checked: boolean;
  onChange(value: boolean): void;
  disabled?: boolean;
  help?: string;
}) {
  const id = useId();
  return h(
    'div',
    { class: 'ui-switch-field' },
    h(
      'label',
      { for: id },
      h('span', null, label),
      h('input', {
        id,
        type: 'checkbox',
        role: 'switch',
        checked,
        disabled,
        'aria-describedby': help ? `${id}-help` : undefined,
        onChange: (event: Event) => onChange((event.currentTarget as HTMLInputElement).checked),
      }),
    ),
    help && h('p', { id: `${id}-help`, class: 'ui-help' }, help),
  );
}
