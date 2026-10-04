import { effect } from '@preact/signals';
import { params } from '../params';
import { createParamStore } from '../params/store';
import { loadParams, readParamUrl, saveParams, writeParamUrl } from '../params/codec';
import type { Locale } from '../params/types';
import { formatValue } from '../params/validation';

if (new URLSearchParams(location.search).get('engine') !== 'next') throw new Error('Development fixture requires engine=next');
const store = createParamStore(params);
const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const picker = element<HTMLSelectElement>('parameter'), request = element<HTMLInputElement>('request');
const locale = element<HTMLSelectElement>('locale'), applied = element<HTMLOutputElement>('applied'), status = element('storage');
for (const id of ['render.ssfrIor', 'lighting.sunAz3', 'tools.mR']) picker.add(new Option(params.get(id).label.fr, id));
const failure = (error: unknown) => { applied.textContent = String(error instanceof Error ? error.message : error); };
function translate() {
  const en = store.locale.value === 'en'; document.documentElement.lang = store.locale.value;
  for (const option of picker.options) option.text = params.get(option.value).label[store.locale.value];
  const texts = { intro: en ? 'Isolated check: values are not sent to the legacy engine.' : 'Contrôle isolé : les valeurs ne sont pas envoyées au moteur historique.',
    localeLabel: en ? 'Language' : 'Langue', parameterLabel: en ? 'Parameter' : 'Paramètre', requestLabel: en ? 'Requested value' : 'Valeur demandée',
    apply: en ? 'Apply' : 'Appliquer', save: en ? 'Save' : 'Enregistrer', restore: en ? 'Restore' : 'Restaurer', url: en ? 'Write link' : 'Écrire le lien' };
  for (const [id, text] of Object.entries(texts)) element(id).textContent = text;
  const def = params.get(picker.value);
  if (def.kind === 'number') element('domain').textContent = `${def.min}…${def.max}, ${en ? 'step' : 'pas'} ${def.step}`;
  const current = formatValue(def, store.values.value[def.id], store.locale.value);
  element('current').textContent = `${en ? 'Current applied value' : 'Valeur appliquée actuelle'} : ${current}`;
  const result = store.applied.value.find(value => value.id === def.id);
  applied.textContent = result ? `${def.label[store.locale.value]} : ${en ? 'applied value' : 'valeur appliquée'} ${current}${result.adjusted ? en ? ' (adjusted)' : ' (ajustée)' : ''}.`
    : en ? 'Apply a value to see the result.' : 'Appliquez une valeur pour voir le résultat.';
}
effect(translate);
locale.addEventListener('change', () => { store.locale.value = locale.value as Locale; });
picker.addEventListener('change', () => { request.value = String(store.values.value[picker.value]); translate(); });
element('form').addEventListener('submit', event => {
  event.preventDefault();
  try { store.apply({ [picker.value]: request.value === '' ? NaN : Number(request.value) }); } catch (error) { failure(error); }
});
element('save').addEventListener('click', () => {
  const result = saveParams(params, store.values.value, localStorage);
  status.textContent = result.ok ? store.locale.value === 'fr' ? 'Enregistré.' : 'Saved.' : result.error;
});
element('restore').addEventListener('click', () => {
  const result = loadParams(params, localStorage);
  if (!result.ok) { status.textContent = result.error; return; }
  try { store.apply(result.patch); status.textContent = store.locale.value === 'fr' ? 'Restauré.' : 'Restored.'; } catch (error) { failure(error); }
});
element('url').addEventListener('click', () => {
  const url = new URL(location.href); url.search = writeParamUrl(params, store.values.value, url.search).toString();
  history.replaceState(null, '', url); element('link').textContent = url.href;
});
try { store.apply(readParamUrl(params, location.search)); } catch (error) { failure(error); }
