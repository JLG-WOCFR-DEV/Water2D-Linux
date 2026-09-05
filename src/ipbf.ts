/**
 * Briques numériques de l'IPBF de Diaz et al. (SIGGRAPH Asia 2025).
 *
 * Pour une particule i, le solveur minimise l'énergie locale
 *   Psi_i = 1/2 sum_{j in P_i} max(rho_j/rho0 - 1, 0)^2
 * par Newton, puis applique la moitié du déplacement en Jacobi. Le terme
 * d'inertie est omis (compliance alpha = 0), comme dans la majorité des
 * résultats du papier. Les fonctions pures ci-dessous servent d'oracle CPU
 * aux kernels WGSL 3D.
 */

export type Vec3 = readonly [number, number, number];

/** Matrice symétrique [xx, xy, xz, yy, yz, zz]. */
export type Symmetric3 = readonly [number, number, number, number, number, number];

export const IPBF_JACOBI_RELAXATION = 0.5;
export const IPBF_HESSIAN_EPSILON = 1e-6;
export const IPBF_INTERIOR_NEIGHBORS = 18;
export const IPBF_DAMPING_COMPLIANCE = 1 / 1000;
export const IPBF_DAMPING_BETA = 60;

export interface KernelDerivatives3 {
  value: number;
  gradient: Vec3;
  hessian: Symmetric3;
}

export interface IpbfEnergyTerm3 {
  gradient: Vec3;
  hessian: Symmetric3;
}

const finite = (value: number): number => Number.isFinite(value) ? value : 0;

/** Valeur, gradient et Hessienne exacts du noyau poly6 K(h²-r²)³. */
export function poly6Derivatives3(
  dx: number,
  dy: number,
  dz: number,
  radius: number,
  coefficient: number,
): KernelDerivatives3 {
  const x = finite(dx), y = finite(dy), z = finite(dz);
  const h = Number.isFinite(radius) && radius > 0 ? radius : 0;
  const k = finite(coefficient);
  const r2 = x * x + y * y + z * z;
  const t = h * h - r2;
  if (h === 0 || k === 0 || t <= 0) {
    return { value: 0, gradient: [0, 0, 0], hessian: [0, 0, 0, 0, 0, 0] };
  }

  const t2 = t * t;
  const gradientScale = -6 * k * t2;
  const outerScale = 24 * k * t;
  const diagonal = -6 * k * t2;
  return {
    value: k * t2 * t,
    gradient: [gradientScale * x, gradientScale * y, gradientScale * z],
    hessian: [
      outerScale * x * x + diagonal,
      outerScale * x * y,
      outerScale * x * z,
      outerScale * y * y + diagonal,
      outerScale * y * z,
      outerScale * z * z + diagonal,
    ],
  };
}

/**
 * Gradient et Hessienne PSD approchée de 1/2 max(C, 0)^2.
 * Le terme C Hess(C), potentiellement indéfini, est remplacé par une
 * diagonale positive contenant la norme de chacune de ses colonnes.
 */
export function ipbfEnergyTerm3(
  constraint: number,
  gradient: Vec3,
  constraintHessian: Symmetric3,
  allowTension = false,
): IpbfEnergyTerm3 {
  const raw = finite(constraint);
  const c = allowTension ? raw : Math.max(0, raw);
  if (c === 0) return { gradient: [0, 0, 0], hessian: [0, 0, 0, 0, 0, 0] };

  const gx = finite(gradient[0]), gy = finite(gradient[1]), gz = finite(gradient[2]);
  const hxx = finite(constraintHessian[0]);
  const hxy = finite(constraintHessian[1]);
  const hxz = finite(constraintHessian[2]);
  const hyy = finite(constraintHessian[3]);
  const hyz = finite(constraintHessian[4]);
  const hzz = finite(constraintHessian[5]);
  const magnitude = Math.abs(c);
  const dxx = magnitude * Math.hypot(hxx, hxy, hxz);
  const dyy = magnitude * Math.hypot(hxy, hyy, hyz);
  const dzz = magnitude * Math.hypot(hxz, hyz, hzz);
  return {
    gradient: [c * gx, c * gy, c * gz],
    hessian: [
      gx * gx + dxx,
      gx * gy,
      gx * gz,
      gy * gy + dyy,
      gy * gz,
      gz * gz + dzz,
    ],
  };
}

/** Résout une matrice symétrique 3x3 régularisée; renvoie zéro si elle dégénère. */
export function solveSymmetricPositive3(
  matrix: Symmetric3,
  rhs: Vec3,
  epsilon = IPBF_HESSIAN_EPSILON,
): [number, number, number] {
  const jitter = Number.isFinite(epsilon) && epsilon > 0 ? epsilon : IPBF_HESSIAN_EPSILON;
  const a = finite(matrix[0]) + jitter;
  const b = finite(matrix[1]);
  const c = finite(matrix[2]);
  const d = finite(matrix[3]) + jitter;
  const e = finite(matrix[4]);
  const f = finite(matrix[5]) + jitter;
  const x = finite(rhs[0]), y = finite(rhs[1]), z = finite(rhs[2]);
  const det = a * (d * f - e * e) - b * (b * f - c * e) + c * (b * e - c * d);
  if (!Number.isFinite(det) || det <= jitter * jitter * jitter) return [0, 0, 0];

  const ox = ((d * f - e * e) * x + (c * e - b * f) * y + (b * e - c * d) * z) / det;
  const oy = ((c * e - b * f) * x + (a * f - c * c) * y + (b * c - a * e) * z) / det;
  const oz = ((b * e - c * d) * x + (b * c - a * e) * y + (a * d - b * b) * z) / det;
  return [finite(ox), finite(oy), finite(oz)];
}

/** Pas de Newton relaxé x <- x - omega H^-1 grad(Psi). */
export function ipbfNewtonStep3(
  gradient: Vec3,
  hessian: Symmetric3,
  relaxation = IPBF_JACOBI_RELAXATION,
): [number, number, number] {
  const omega = Number.isFinite(relaxation) ? Math.max(0, relaxation) : 0;
  const step = solveSymmetricPositive3(hessian, [-gradient[0], -gradient[1], -gradient[2]]);
  return [omega * step[0], omega * step[1], omega * step[2]];
}

/** Facteur de vitesse de l'amortissement artificiel, équations 17–18. */
export function ipbfDampingScale(
  positionDistance: number,
  kernelRadius: number,
  velocityMagnitude: number,
  softVelocityMagnitude: number,
  beta = IPBF_DAMPING_BETA,
): number {
  const distance = Math.max(0, finite(positionDistance));
  const radius = Math.max(0, finite(kernelRadius));
  const v = Math.max(0, finite(velocityMagnitude));
  const soft = Math.max(0, finite(softVelocityMagnitude));
  const width = Math.max(0, finite(beta)) * radius;
  if (width <= 0 || distance >= width || soft >= v || v <= 1e-12) return 1;
  const dampingWeight = 1 - distance / width;
  const energyRatio = (v * v - soft * soft) / (v * v);
  return Math.sqrt(Math.max(0, 1 - dampingWeight * energyRatio));
}
