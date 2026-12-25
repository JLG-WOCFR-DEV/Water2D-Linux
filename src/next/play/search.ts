import type { ExperienceDef, ExperienceTool } from '../content/schema';
import type { I18n } from '../params/types';

/** Lot 3: what the drawer of experiments can be searched for: an experiment, a guided visit or a vignette. */
export interface SearchEntry {
  readonly id: string;
  /** Where it opens. */
  readonly href: string;
  readonly title: I18n;
  readonly summary: I18n;
  /** Words that name it without being shown, in both languages. */
  readonly words?: string;
}

/** What one does in an experiment, in the words a visitor would type. */
const TOOL_WORDS: Readonly<Record<ExperienceTool, string>> = {
  stir: 'remuer doigt stir',
  grab: 'saisir objet grab object',
  orbit: '',
  ball: 'balle bille objet ball object',
  waves: 'vague wave',
  gravity: 'gravité pesanteur gravity',
  light: 'lumière soleil lampe light sun lamp',
  dive: 'plonger sous l’eau dive underwater',
  time: '',
  shake: 'secouer shake',
  spin: 'tourner rotation spin',
  pour: 'verser robinet pour tap',
  matter: 'encre couleur ink colour',
  layers: 'couches sel layers salt',
  sound: 'son bruit sound',
  forces: 'forces jet buse nozzle',
};
export const experienceWords = (experience: ExperienceDef): string =>
  experience.tools.map((tool) => TOOL_WORDS[tool]).join(' ');

/** Small letters without accents nor ligatures; anything else than a letter or a digit separates two words. */
export const searchable = (value: string): string =>
  value
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const both = (copy: I18n) => ` ${searchable(`${copy.fr} ${copy.en}`)}`;
/** Each word asked for must start one of the text's. */
const holds = (haystack: string, words: readonly string[]) =>
  words.every((word) => haystack.includes(` ${word}`));

/**
 * The entries that answer, the best first: named so, then described so, then where one does so. A plural finds the
 * singular as well (« vagues », « Vague solitaire »). An empty question answers nothing: the list is then shown whole.
 */
export function searchEntries<Entry extends SearchEntry>(
  entries: readonly Entry[],
  question: string,
): Entry[] {
  const words = searchable(question)
    .split(' ')
    .filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word));
  if (!words.length) return [];
  const ranks: Entry[][] = [[], [], []];
  for (const entry of entries) {
    const title = both(entry.title),
      described = title + both(entry.summary);
    const rank = holds(title, words)
      ? 0
      : holds(described, words)
        ? 1
        : holds(`${described} ${searchable(entry.words ?? '')}`, words)
          ? 2
          : -1;
    if (rank >= 0) ranks[rank].push(entry);
  }
  return ranks.flat();
}
