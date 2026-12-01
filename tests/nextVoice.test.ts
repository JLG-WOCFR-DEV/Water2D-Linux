import { describe, expect, it } from 'vitest';
import challenges from '../src/next/content/challenges.json';
import experiences from '../src/next/content/experiences.json';
import * as copy from '../src/next/ui/copy';

/** A6: the French texts speak to the visitor one way, « vous » (decision D4 of the 10 November plan, default kept). */
const TU =
  /\b(tu|toi|ton|ta|tes)\b|\b(Agite|Pousse|Fais|Reprends|Replonge|Tourne|Déplace|Accélère|Règle|Verse|Enfonce|Donne|Relève|Monte|Conduis|Arrête|Dose|Suis|Accompagne|Emporte|Réveille|Remue|Lâche|Pose|Touche|Regarde|Devine|Plonge|Coupe|Secoue|Glisse|Ouvre|Choisis)\b/u;

const frenchOf = (value: unknown, path: string, out: { path: string; text: string }[]) => {
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (key === 'fr' && typeof item === 'string') out.push({ path, text: item });
    else frenchOf(item, `${path}.${key}`, out);
  }
};

describe('A6 one voice', () => {
  it('no French text of the experiences, the challenges or the interface says « tu »', () => {
    const texts: { path: string; text: string }[] = [];
    frenchOf(experiences, 'experiences', texts);
    frenchOf(challenges, 'challenges', texts);
    frenchOf(copy, 'copy', texts);
    expect(texts.length).toBeGreaterThan(300);
    expect(texts.filter((t) => TU.test(t.text)).map((t) => `${t.path}: ${t.text}`)).toEqual([]);
  });

  it('every challenge brief starts with the gesture, addressed with « vous »', () => {
    for (const challenge of (challenges as { challenges: { id: string; brief: { fr: string } }[] })
      .challenges) {
      expect(challenge.brief.fr, challenge.id).toMatch(/^(\p{Lu}\p{L}*ez|Faites)\b/u);
    }
  });
});
