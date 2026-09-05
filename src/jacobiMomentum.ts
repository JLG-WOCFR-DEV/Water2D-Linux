/**
 * Accélération heavy-ball historique du Jacobi PBF.
 *
 * Ce pas n'est pas l'IPBF de Diaz et al. : il ne minimise aucune énergie
 * implicite et ne construit pas de Hessienne locale. Le nom séparé évite de
 * confondre cette optimisation empirique avec le solveur IPBF expérimental.
 */

export const JACOBI_MOMENTUM_BETA = 0.35;

export function jacobiMomentumCorrect(
  cur: number,
  prev: number,
  delta: number,
  beta = JACOBI_MOMENTUM_BETA,
): number {
  const b = Number.isFinite(beta) ? beta : 0;
  const c = Number.isFinite(cur) ? cur : 0;
  const p = Number.isFinite(prev) ? prev : c;
  const d = Number.isFinite(delta) ? delta : 0;
  return c + d + b * (c - p);
}

/** Borne le vecteur de correction (composantes packées) à `maxLen`. */
export function clampStep(dx: number, dy: number, dz: number, maxLen: number): [number, number, number] {
  const cap = Number.isFinite(maxLen) && maxLen > 0 ? maxLen : 0;
  const len = Math.hypot(dx, dy, dz);
  if (len <= cap || len < 1e-12) return [dx, dy, dz];
  const f = cap / len;
  return [dx * f, dy * f, dz * f];
}
