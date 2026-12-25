import { describe, expect, it } from 'vitest';
import { loadExperiences } from '../src/next/play/model';
import { experienceWords, searchable, searchEntries } from '../src/next/play/search';

const entries = loadExperiences().map((experience) => ({
  id: experience.id,
  href: `#/play/${experience.id}`,
  title: experience.title,
  summary: experience.summary,
  words: experienceWords(experience),
}));
const find = (question: string) => searchEntries(entries, question).map((entry) => entry.id);

describe('the search of the experiments drawer', () => {
  it('ignores accents, capitals and ligatures', () => {
    expect(searchable('  L’Écume & les BULLES, œuf ')).toBe('l ecume les bulles oeuf');
    expect(find('ÉCUME')[0]).toBe('ecume-bulles');
    expect(find('ecume')).toEqual(find('Écume'));
  });
  it('finds every experiment by its own title, first or beside its namesakes, in both languages', () => {
    for (const { id, title } of entries)
      for (const name of [title.fr, title.en]) expect(find(name).slice(0, 3), name).toContain(id);
  });
  it('puts the titles before the descriptions and the gestures', () => {
    const waves = find('vagues');
    expect(new Set(waves.slice(0, 2))).toEqual(new Set(['vague-solitaire', 'vagues']));
    expect(waves.length).toBeGreaterThan(3);
  });
  it('wants every word, from its start', () => {
    expect(find('canard jet')).toEqual(['canard-jet']);
    expect(find('anard')).toEqual([]);
  });
  it('answers nothing to nothing', () => {
    expect(find('')).toEqual([]);
    expect(find(' ’ ')).toEqual([]);
    expect(find('zeppelin')).toEqual([]);
  });
});
