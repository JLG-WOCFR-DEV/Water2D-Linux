import type { LiquidTier } from '../liquid/tier';

/**
 * Experiences that keep the normal quality (65 k) even when « Légère » is chosen: the light tier (32 k) puts them
 * outside their qualified tolerances (journal P15, « Codex — GPU modestes », M4, 22 octobre 2026). Decision of the
 * user: « Garde 65 k pour les expériences qui sortent des tolérances en qualité légère, même si l'utilisateur a choisi
 * Légère ».
 * - Quantitative flotation (900 kg/m³ sphere 6.4 % > 5 %; small spheres refused): lâcher-balle, bois-pierre, canard.
 * - Rayleigh fingers (4 → 0 at 5 s), lasting vinaigrette separation, drop sphericity (1.31 > 1.1), steady piston
 *   (height +19.7 %), Newton's bucket at 2 rad/s (5.8 % > 5 %).
 * - Six more (vagues, gravité lunaire, tour de densité, Eurêka, vague solitaire, résonance) were held only because
 *   their challenges' stars were not reached at 32 k; they left the list with the challenges (16 December 2026).
 * - P17 density current speed: -23.50% at 32 k, outside the published +/-20% about Fr=.5 (65 k: -17.76%).
 * - P17 bottom ink: radius reduction only 6.69% at 32 k, below the published 10% (65 k: 15.87%).
 * - Fontaine à vasques: its basin walls are 1.6 cm thick, two cells at 65 k (dx 7.2 mm) but not at 32 k (9.1 mm), where
 *   the solver refuses a fixed box thinner than two cells.
 * - Bocal rond: its spherical wall is qualified at 65 k only (16 cells of radius; journal/bocal.md).
 * - L’aquarium qui déborde: laid on the 65 k grid like the fountain (7.2 mm cells, glass walls two cells thick).
 * - Le canard sous le jet: the duck's flotation, as for « Le canard ».
 * - Vases communicants: the partition is laid on the 8 mm grid of 65 k, as the fountain's basins are.
 * - Jets de Torricelli: the holes are two cells of the 6 mm grid of 65 k; finer or coarser, they would not be.
 */
export const FULL_QUALITY_EXPERIENCES: ReadonlySet<string> = new Set([
  'lacher-balle',
  'bois-pierre',
  'canard',
  'doigts-rayleigh',
  'vinaigrette',
  'goutte-apesanteur',
  'seau-newton',
  'courant-densite',
  'feuilles-the',
  'fontaine-vasques',
  'debordement',
  'bocal-rond',
  'canard-jet',
  'vases-communicants',
  'jets-torricelli',
  'vanne', // K8: its duct and the gate's stops are laid on the 7 mm grid of 65 k
  'moulin', // Le moulin à eau: millrace, terrace and gate stops laid on the 7 mm grid of 65 k
  'ecluse', // L'écluse: both reaches, the weir and the gates' stops laid on the 7 mm grid of 65 k
  'siphon', // Le siphon: its legs are four cells wide on the 7 mm grid of 65 k
  'crique', // La crique: at 32 k its gully is two cells wide
  'canal-essai', // Le canal d'essai: at 32 k its bar is five cells across and the push on it is guesswork
  'souffleur', // Le souffleur: at 32 k its chimney is three cells wide
  'aquarium-table', // Le galet et l'aquarium and its two bench trials (aquariumTableScene.ts), as `debordement`
  'aquarium-table-moyen',
  'aquarium-table-etroit',
]);
/** The lowest tier an experience may run at; null for any. */
export const minimumTierFor = (experienceId: string): LiquidTier | null =>
  FULL_QUALITY_EXPERIENCES.has(experienceId) ? 'default' : null;

/**
 * K7: experiences that open in « Légère » on a card that cannot play them in real time at the normal quality (decision
 * of the user, 24 December 2026). The card is timed once the water is ready (LiquidRuntime, `easeTier`); a quality chosen
 * by the visitor, or by the address, is kept as it is, and the measure is never saved as a preference.
 */
export const EASED_EXPERIENCES: ReadonlySet<string> = new Set(['mer-lumineuse']);
