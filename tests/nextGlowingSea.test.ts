import { describe, expect, it } from 'vitest';
import { cuveScene, GLOWING_SEA_ID, glowingSeaScene } from '../src/next/content/scenes/cuveScene';
import { sceneById } from '../src/next/content/scenes';
import { SOFT_GLOW, GLOW_DECAY_SECONDS, GLOW_RISE_SECONDS } from '../src/next/liquid/apic/GlowField';
import { readTrial, trialKey, writeTrial } from '../src/next/liquid/qualityTrial';
import { playsInRealTime } from '../src/next/liquid/smoothView';
import { INVITATIONS, nextInvitation } from '../src/next/play/invitations';
import { experienceById, experienceState, loadExperiences } from '../src/next/play/model';
import { STILL_ON_PURPOSE } from '../src/next/play/openings';
import { EASED_EXPERIENCES, minimumTierFor } from '../src/next/play/quality';
import { thumbnailFor } from '../src/next/play/thumbnails';
import { EXPERIENCE_VIEWS } from '../src/next/play/views';
import { bubbleFor } from '../src/next/ui/bubbles';
import { openingLight } from '../src/next/ui/LightMenu';

describe("K7 « La mer qui s'allume »", () => {
  it('is an experience of the catalogue, the vessel of K4 with glowing water', () => {
    const experience = loadExperiences().find((item) => item.id === GLOWING_SEA_ID)!;
    expect(experienceState(experience)).toBe('playable');
    const scene = sceneById(experience.scene!)!;
    expect(scene.world).toEqual({ ...cuveScene.world, glow: 'plankton' });
    expect(scene.tank).toEqual(cuveScene.tank);
    expect(cuveScene.world.glow).toBeUndefined(); // the bench pilot stays by day
    expect(EXPERIENCE_VIEWS[GLOWING_SEA_ID]).toEqual(EXPERIENCE_VIEWS['cuve-ronde']);
    expect(thumbnailFor(GLOWING_SEA_ID)).not.toBeNull();
  });
  it('says in three sentences what plankton does, what is shown and what is not computed, in both languages', () => {
    const { science } = experienceById(GLOWING_SEA_ID)!;
    for (const text of [science!.text.fr, science!.text.en]) expect(text.match(/\.(\s|$)/g)).toHaveLength(3);
    expect(science!.sources).toHaveLength(2);
  });
  it('opens in the dark, still on purpose, not even a lamp in the room', () => {
    expect(openingLight(glowingSeaScene)).toMatchObject({ ambiance: 'night', roomLamp: false, spot: null });
    expect(openingLight(cuveScene).ambiance).toBe('day');
    expect(STILL_ON_PURPOSE[GLOWING_SEA_ID]).toBeTruthy();
  });
  it('invites to touch the water, then to take the whirlpool, once a visit', () => {
    const seen = { brushHeld: false, already: false };
    expect(INVITATIONS[GLOWING_SEA_ID].gesture).toBe('swirl');
    expect(nextInvitation('touch', 'gesture', seen)).toBe('watch');
    expect(nextInvitation('watch', 'gesture', seen)).toBe('watch');
    expect(nextInvitation('watch', 'faded', seen)).toBe('next');
    expect(nextInvitation('next', 'gesture', seen)).toBe('next');
    expect(nextInvitation('next', 'answered', seen)).toBe('done');
    expect(nextInvitation('done', 'gesture', seen)).toBe('done');
    // A visitor who already chose a gesture, or was told before, is left alone.
    expect(nextInvitation('touch', 'gesture', { ...seen, already: true })).toBe('done');
    expect(nextInvitation('touch', 'gesture', { ...seen, brushHeld: true })).toBe('done');
    expect(nextInvitation('watch', 'faded', { ...seen, brushHeld: true })).toBe('done');
  });
  it('shows the invitation after the urgent messages, before the general hint', () => {
    const base = {
      ready: true,
      tour: false,
      reserveDry: false,
      paceOffer: false,
      hintPending: true,
      invitePending: true,
    };
    expect(bubbleFor(base)).toBe('invite');
    expect(bubbleFor({ ...base, paceOffer: true })).toBe('pace');
    expect(bubbleFor({ ...base, invitePending: false })).toBe('hint');
  });
  it('opens in the light quality where the normal one would be slow, and only there', () => {
    expect([...EASED_EXPERIENCES]).toEqual([GLOWING_SEA_ID]);
    expect(minimumTierFor(GLOWING_SEA_ID)).toBeNull(); // or the light quality would be raised back
    expect(playsInRealTime(6.2, 1 / 120)).toBe(false); // Standard on the GTX 1070 (journal K6)
    expect(playsInRealTime(3, 1 / 120)).toBe(true);
  });
  it('remembers for the visit what a card can hold, card by card and scene by scene', () => {
    const card = { vendor: 'nvidia', architecture: 'pascal', device: '', description: '' },
      kept = new Map<string, string>(),
      tab = {
        getItem: (key: string) => kept.get(key) ?? null,
        setItem: (k: string, v: string) => kept.set(k, v),
      };
    const key = trialKey('a', card);
    expect(readTrial(tab, key)).toBeNull();
    writeTrial(tab, key, false);
    expect([...kept]).toEqual([[key, '0']]);
    expect(readTrial(tab, key)).toBe(false);
    expect(readTrial(tab, trialKey('b', card))).toBeNull();
    expect(readTrial(tab, trialKey('a', { ...card, architecture: 'lovelace' }))).toBeNull();
    kept.set(trialKey('c', card), '1'); // written by the page before a reload
    expect(readTrial(tab, trialKey('c', card))).toBe(true);
    kept.set(trialKey('d', card), 'later version');
    expect(readTrial(tab, trialKey('d', card))).toBeNull();
    // A frame without storage: the page's memory answers.
    const closed = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    writeTrial(closed, trialKey('e', card), true);
    expect(readTrial(closed, trialKey('e', card))).toBe(true);
    expect(readTrial(null, trialKey('e', card))).toBe(true);
  });
  it('softens the light for a system that asks for less motion', () => {
    expect(SOFT_GLOW.riseSeconds).toBeGreaterThan(4 * GLOW_RISE_SECONDS);
    expect(SOFT_GLOW.decaySeconds).toBeGreaterThan(2 * GLOW_DECAY_SECONDS);
    expect(SOFT_GLOW.sparks).toBe(false);
  });
  it('counts flashes as WCAG 2.3.1 does (scripts/flashes.mjs)', async () => {
    // @ts-expect-error a script, without types
    const { flashesPerSecond } = await import('../scripts/flashes.mjs');
    const wave = (hertz: number, low: number, high: number, delay = 0) =>
      Array.from({ length: 180 }, (_, i) =>
        Math.sin((2 * Math.PI * hertz * (i - delay)) / 60) > 0 ? high : low,
      );
    const screen = (lit: number, of: (cell: number) => number[]) =>
      Array.from({ length: 32 * 20 }, (_, cell) =>
        cell % 32 < 4 && cell < 32 * lit ? of(cell) : wave(1, 0, 0),
      );
    const count = (cells: number[][]) => flashesPerSecond(cells, 32) as number;
    expect(Math.abs(count(screen(4, () => wave(5, 0, 0.5))) - 5)).toBeLessThanOrEqual(0.5); // 16 cells together
    expect(Math.abs(count(screen(4, () => wave(2, 0, 0.5))) - 2)).toBeLessThanOrEqual(0.5);
    expect(count(screen(3, () => wave(5, 0, 0.5)))).toBe(0); // 12 cells: too small a place
    expect(count(screen(4, (cell) => wave(5, 0, 0.5, 4 * (cell >> 5))))).toBe(0); // one row after another
    expect(count(screen(4, () => wave(5, 0.3, 0.38)))).toBe(0); // under a tenth
    expect(count(screen(4, () => wave(5, 0.82, 1)))).toBe(0); // the darker end too bright
  });
});
