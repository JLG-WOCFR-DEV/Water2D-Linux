/**
 * La collision maintient les particules hors du volume du corps. La quantité
 * d'eau déplacée doit donc être estimée dans une coque autour de sa surface,
 * et non en comptant des particules à l'intérieur du corps devenu vide.
 */
export const BUOYANCY_SHELL_SPACING = 1.5;
// Un corps totalement immergé ne peut jamais déplacer plus que son volume.
export const BUOYANCY_MAX_SUBMERSION = 1;
/** Les corps et le fluide subissent la même accélération gravitationnelle. */
export const BODY_GRAVITY_SCALE = 1;
export const BODY_CONTACT_MARGIN_2D = 2;
export const BODY_CONTACT_MARGIN_3D = 3;

/**
 * Masse rapportée au volume sphérique de référence 4/3 π r³.
 *
 * Le proxy composé du canard occupe environ 56 % de ce volume. La masse
 * historique 0,34 est conservée : sa densité effective est donc proche de 0,61
 * et laisse émerger la tête et le dos. La balle
 * est considérée creuse, comme un jouet de bassin, et non en caoutchouc plein.
 */
export const DEFAULT_DUCK_DISPLACEMENT_RATIO_3D = 0.34;
export const DEFAULT_BALL_DISPLACEMENT_RATIO_3D = 0.10;

export function buoyancySampleRadius(radius: number, spacing: number): number {
  const r = Math.max(Number.isFinite(radius) ? radius : 0, 8);
  const s = Math.max(Number.isFinite(spacing) ? spacing : 0, 1);
  return r + s * BUOYANCY_SHELL_SPACING;
}

export function diskVolume2D(radius: number): number {
  const r = Math.max(Number.isFinite(radius) ? radius : 0, 0);
  return Math.PI * r * r;
}

export function sphereVolume3D(radius: number): number {
  const r = Math.max(Number.isFinite(radius) ? radius : 0, 0);
  return 4 / 3 * Math.PI * r * r * r;
}

export function displacedVolume(bodyVolume: number, submersion: number): number {
  if (!(bodyVolume > 0) || !Number.isFinite(submersion)) return 0;
  return bodyVolume * Math.min(Math.max(submersion, 0), BUOYANCY_MAX_SUBMERSION);
}

/**
 * Accélération d’Archimède (pas une force brute) : a = −g · (sub / ratio).
 * Combinée à la gravité +g (2D, y vers le bas) le net est g·(1 − sub/ratio).
 * Neutre quand sub = ratio. Ce n’est pas le sillage ni le guide d’ondes.
 */
export function buoyancyVerticalAcceleration(gravity: number, submersion: number, massRatio: number): number {
  if (!Number.isFinite(gravity) || !Number.isFinite(submersion) || !(massRatio > 0)) return 0;
  const sub = Math.min(Math.max(submersion, 0), BUOYANCY_MAX_SUBMERSION);
  return -gravity * (sub / massRatio);
}

/** Dissipation verticale empirique, distincte d’Archimède. */
export function verticalWakeDamping(submersion: number, dt: number): number {
  const sub = Math.min(Math.max(Number.isFinite(submersion) ? submersion : 0, 0), 1);
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return Math.exp(-8 * sub * step);
}

/** Fraction immergée estimée depuis une coque circulaire échantillonnée. */
export function submergedShellFraction2D(
  count: number,
  radius: number,
  spacing = 11,
  contactMargin = BODY_CONTACT_MARGIN_2D,
): number {
  const r = Math.max(Number.isFinite(radius) ? radius : 0, 8);
  const s = Math.max(Number.isFinite(spacing) ? spacing : 0, 1);
  const inner = r + Math.max(Number.isFinite(contactMargin) ? contactMargin : 0, 0);
  const outer = buoyancySampleRadius(r, s);
  const shellArea = Math.PI * Math.max(outer * outer - inner * inner, 1);
  const samples = Math.max(Number.isFinite(count) ? count : 0, 0);
  return Math.min(samples * s * s / shellArea, BUOYANCY_MAX_SUBMERSION);
}

/** Fraction immergée estimée depuis une coque sphérique échantillonnée. */
export function submergedShellFraction3D(
  count: number,
  radius: number,
  spacing = 16,
  contactMargin = BODY_CONTACT_MARGIN_3D,
): number {
  const r = Math.max(Number.isFinite(radius) ? radius : 0, 8);
  const s = Math.max(Number.isFinite(spacing) ? spacing : 0, 1);
  const inner = r + Math.max(Number.isFinite(contactMargin) ? contactMargin : 0, 0);
  const outer = buoyancySampleRadius(r, s);
  const shellVolume = 4 / 3 * Math.PI * Math.max(outer ** 3 - inner ** 3, 1);
  const samples = Math.max(Number.isFinite(count) ? count : 0, 0);
  return Math.min(samples * s ** 3 / shellVolume, BUOYANCY_MAX_SUBMERSION);
}
