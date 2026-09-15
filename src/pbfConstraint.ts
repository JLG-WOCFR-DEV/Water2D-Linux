/** Macklin / Müller PBF : C_i = ρ_i/ρ0 − 1, λ_i = −C_i / (|∇C|² + ε). */

export const PBF_LAMBDA_EPSILON = 0.005;

export function pbfDensityConstraint(density: number, restDensity: number): number {
  if (!(restDensity > 0) || !Number.isFinite(density)) return 0;
  return density / restDensity - 1;
}

/** Free-surface liquid resists compression; cohesion is a separate force.
 * The signed constraint above remains available for diagnostics and equality constraints.
 */
export function pbfCompressionConstraint(density: number, restDensity: number): number {
  return Math.max(pbfDensityConstraint(density, restDensity), 0);
}

export function pbfLambda(constraint: number, gradConstraintSq: number, epsilon = PBF_LAMBDA_EPSILON): number {
  if (!Number.isFinite(constraint) || !Number.isFinite(gradConstraintSq) || !(epsilon >= 0)) return 0;
  return -constraint / (gradConstraintSq + epsilon);
}
