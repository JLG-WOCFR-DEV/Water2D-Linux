import { h } from 'preact';
import { useEffect, useId, useState } from 'preact/hooks';
import type { ParamDef } from '../params/types';
import type { ParamStore } from '../params/store';
import { formatValue } from '../params/validation';
import { Button } from './primitives';
import { parseNumberDraft } from './navigation';

export function NumberControl({
  def,
  store,
  disabled = false,
}: {
  def: Extract<ParamDef, { kind: 'number' }>;
  store: ParamStore;
  disabled?: boolean;
}) {
  const id = useId(),
    locale = store.locale.value,
    label = def.label[locale],
    value = store.values.value[def.id] as number;
  const [draft, setDraft] = useState(String(value)),
    [error, setError] = useState(false),
    [adjusted, setAdjusted] = useState(false);
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const apply = (requested: number | null) => {
    if (disabled) return;
    if (requested === null) {
      setError(true);
      return;
    }
    try {
      const result = store.apply({ [def.id]: requested })[0];
      setDraft(String(result.applied));
      setAdjusted(result.adjusted);
      setError(false);
    } catch {
      setError(true);
    }
  };
  return h(
    'form',
    {
      class: 'ui-number',
      noValidate: true,
      onSubmit: (event: Event) => {
        event.preventDefault();
        apply(parseNumberDraft(draft, locale));
      },
    },
    h(
      'div',
      { class: 'ui-number-heading' },
      h('label', { for: `${id}-range` }, label),
      h('span', { class: 'ui-value' }, formatValue(def, value, locale)),
    ),
    h('input', {
      id: `${id}-range`,
      type: 'range',
      min: def.min,
      max: def.max,
      step: def.step,
      value,
      disabled,
      'aria-describedby': `${id}-hint`,
      onInput: (event: Event) => apply(Number((event.currentTarget as HTMLInputElement).value)),
    }),
    h(
      'div',
      { class: 'ui-precise' },
      h(
        'label',
        { for: `${id}-exact`, class: 'ui-sr-only' },
        `${label} : ${locale === 'fr' ? 'saisie précise' : 'precise input'}`,
      ),
      h('input', {
        id: `${id}-exact`,
        type: 'text',
        inputMode: 'decimal',
        value: draft,
        disabled,
        'aria-invalid': error,
        'aria-describedby': error ? `${id}-error ${id}-hint` : `${id}-hint`,
        onInput: (event: Event) => {
          setDraft((event.currentTarget as HTMLInputElement).value);
          setError(false);
        },
      }),
      h(Button, { type: 'submit', disabled }, locale === 'fr' ? 'Appliquer' : 'Apply'),
    ),
    h(
      'p',
      { id: `${id}-hint`, class: 'ui-help' },
      `${def.min}–${def.max}${def.unit ? ` ${def.unit}` : ''} · ${locale === 'fr' ? 'pas' : 'step'} ${def.step}`,
    ),
    h(
      'p',
      { class: 'ui-applied' },
      `${locale === 'fr' ? 'Valeur appliquée' : 'Applied value'} : ${formatValue(def, value, locale)}${adjusted ? (locale === 'fr' ? ' (ajustée)' : ' (adjusted)') : ''}`,
    ),
    error &&
      h(
        'p',
        { id: `${id}-error`, class: 'ui-error', role: 'alert' },
        locale === 'fr'
          ? 'Entrez un nombre fini. La valeur appliquée est conservée.'
          : 'Enter a finite number. The applied value is preserved.',
      ),
  );
}
