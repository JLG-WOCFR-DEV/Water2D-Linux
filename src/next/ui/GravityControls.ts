import { h } from 'preact';
import type { GravityField } from '../scene-v2/types';
import { PREVIEW_GRAVITY_LIMITS } from '../water/radialGravity';
import { Button, Select, Switch } from './primitives';
import { say } from './state';

function fieldLabel(field: GravityField, index: number): string {
  return `${field.kind === 'attractor' ? say('Attraction', 'Attraction') : say('Répulsion', 'Repulsion')} ${index + 1}`;
}

export function GravityControls({ fields, selectedId, select, change, disabled }: {
  fields: readonly GravityField[]; selectedId: string; select(id: string): void;
  change(fields: readonly GravityField[]): void; disabled: boolean;
}) {
  const selected = fields.find(field => field.id === selectedId) ?? fields[0];
  const patch = (update: Partial<GravityField>) => {
    if (selected) change(fields.map(field => field.id === selected.id ? { ...field, ...update } : field));
  };
  const position = (axis: 0 | 1 | 2, value: number) => {
    if (!selected) return;
    const center: [number, number, number] = [...selected.centerMetres]; center[axis] = value;
    patch({ centerMetres: center });
  };
  const add = () => {
    let index = 1; while (fields.some(field => field.id === `gravity-${index}`)) index++;
    const field: GravityField = { id: `gravity-${index}`, kind: 'repulsor', centerMetres: [0, 1.5, 0],
      rangeMetres: 0.8, softeningMetres: 0.05, maxAccelerationMPerSecond2: 3,
      profile: 'softened-quadratic-v1', contribution: 'external', affectOutsideTank: false,
      affectFluid: true, affectBodies: true, enabled: true };
    change([...fields, field]); select(field.id);
  };
  const slider = (id: string, label: string, value: number, min: number, max: number, step: number,
    unit: string, update: (value: number) => void) => h('div', { class: 'ui-gravity-slider', key: id },
    h('label', { for: id, class: 'ui-water-range' }, h('span', null, label),
      h('output', { for: id }, `${value.toFixed(step < 0.1 ? 2 : 1)} ${unit}`)),
    h('input', { id, type: 'range', min, max, step, value, disabled,
      onInput: (event: Event) => update(Number((event.currentTarget as HTMLInputElement).value)) }));
  return h('section', { class: 'ui-gravity-controls', 'aria-label': say('Boules de gravité', 'Gravity balls') },
    h('h3', null, say('Boules de gravité', 'Gravity balls')),
    h('p', { class: 'ui-help' }, say('Placez une zone dans le bac, puis choisissez attraction ou répulsion. La sphère visible indique sa portée.',
      'Place a field in the tank, then choose attraction or repulsion. The visible sphere shows its range.')),
    h(Button, { onClick: add, disabled: disabled || fields.length >= PREVIEW_GRAVITY_LIMITS.maxFields },
      say('Ajouter une sphère', 'Add a sphere')),
    selected && h('div', { class: 'ui-stack' },
      h(Select, { label: say('Sphère sélectionnée', 'Selected sphere'), value: selected.id,
        options: fields.map((field, index) => ({ value: field.id, label: fieldLabel(field, index) })),
        onChange: select, disabled }),
      h(Select, { label: say('Action', 'Action'), value: selected.kind,
        options: [{ value: 'attractor', label: say('Attirer', 'Attract') },
          { value: 'repulsor', label: say('Repousser', 'Repel') }],
        onChange: value => patch({ kind: value as GravityField['kind'] }), disabled }),
      h(Switch, { label: say('Champ actif', 'Field active'), checked: selected.enabled,
        onChange: value => patch({ enabled: value }), disabled }),
      slider('gravity-x', say('Position gauche–droite', 'Left–right position'), selected.centerMetres[0], -2.2, 2.2, 0.05, 'm', value => position(0, value)),
      slider('gravity-y', say('Hauteur', 'Height'), selected.centerMetres[1], 0, 3, 0.05, 'm', value => position(1, value)),
      slider('gravity-z', say('Position avant–arrière', 'Front–back position'), selected.centerMetres[2], -2.2, 2.2, 0.05, 'm', value => position(2, value)),
      slider('gravity-range', say('Portée', 'Range'), selected.rangeMetres, 0.05, 1, 0.05, 'm', value => patch({ rangeMetres: value })),
      slider('gravity-force', say('Force maximale', 'Maximum force'), selected.maxAccelerationMPerSecond2, 0, 20, 0.5, 'm/s²', value => patch({ maxAccelerationMPerSecond2: value })),
      h(Button, { onClick: () => { const remaining = fields.filter(field => field.id !== selected.id);
        change(remaining); select(remaining[0]?.id ?? ''); }, disabled }, say('Supprimer cette sphère', 'Remove this sphere'))));
}
