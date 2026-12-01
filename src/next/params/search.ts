import type { ParamRegistry } from './registry';
import type { Locale } from './types';
const folded = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
/** Palette entries refer to ParamDef; they don't maintain a parallel label/help list. */
export function createParamSearch(registry: ParamRegistry, locale: Locale) {
  const index = registry.defs
    .filter((def) => def.urlFlag)
    .map((def) => ({ def, text: folded(`${def.label[locale]} ${def.help[locale]} ${def.group} ${def.id}`) }));
  return (query: string) => {
    const words = folded(query).trim().split(/\s+/);
    return index
      .filter((entry) => words.every((word) => entry.text.includes(word)))
      .map((entry) => entry.def);
  };
}
