import type { BrushShape } from '../liquid/api';
import type { I18n } from '../params/types';

/**
 * K7: an experience that opens on still water says what to do first, then, once the visitor has done it, which gesture
 * of the Gesture menu to try next. It takes the place of the general gesture hint (`bubbles.ts`).
 */
export interface Invitation {
  readonly touch: I18n;
  readonly next: I18n;
  readonly accept: I18n;
  readonly gesture: BrushShape;
}
export const INVITATIONS: Readonly<Record<string, Invitation>> = {
  'mer-lumineuse': {
    touch: {
      fr: 'L’eau dort dans le noir. Passez le doigt dedans.',
      en: 'The water sleeps in the dark. Run a finger through it.',
    },
    next: {
      fr: 'Elle s’allume là où elle bouge. Essayez un tourbillon : appuyez et maintenez.',
      en: 'It lights up where it moves. Try a whirlpool: press and hold.',
    },
    accept: { fr: 'Prendre le tourbillon', en: 'Take the whirlpool' },
    gesture: 'swirl',
  },
};
/** Between the end of the first gesture and the second message: the water fades back to black in front of the visitor. */
export const INVITATION_PAUSE_MS = 2500;

/** `touch` until the first gesture, `watch` while its light fades, then `next` until it is answered. */
export type InvitationStep = 'touch' | 'watch' | 'next' | 'done';
export function nextInvitation(
  step: InvitationStep,
  event: 'gesture' | 'faded' | 'answered',
  seen: { readonly brushHeld: boolean; readonly already: boolean },
): InvitationStep {
  if (step === 'done' || event === 'answered') return 'done';
  if (step === 'touch' && event === 'gesture') return seen.brushHeld || seen.already ? 'done' : 'watch';
  if (step === 'watch' && event === 'faded') return seen.brushHeld ? 'done' : 'next';
  return step;
}
