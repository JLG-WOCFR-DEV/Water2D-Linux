/** Référence CPU indépendante du SDF WGSL (géométrie du 4 septembre 2026).
 * Sert à reproduire les abandons du raymarch ; ce n'est pas un renderer CPU
 * produit ni une distance exacte à l'union. */
const parts = [
  [[0, -0.06, -0.08], [0.78, 0.56, 1.08]],
  [[0, 0.4112, 0.13], [0.20, 0.20, 0.20]],
  [[0, 0.62, 0.42], [0.42, 0.42, 0.42]],
  [[-0.70, -0.02, -0.14], [0.40, 0.16, 0.52]],
  [[0.70, -0.02, -0.14], [0.40, 0.16, 0.52]],
  [[0, 0.14, -1.06], [0.10, 0.22, 0.36]],
  [[0, 0.55268, 0.8484], [0.126, 0.0672, 0.2604]],
];
const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const smoothMin = (a, b, k) => {
  const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (b - a) / k));
  return b + (a - b) * h - k * h * (1 - h);
};

export function duckSurfaceDistance(point, radius) {
  const s = parts.map(([center, radii]) => (
    Math.hypot(...point.map((value, axis) => (value / radius - center[axis]) / radii[axis])) - 1
  ) * Math.min(...radii) * radius);
  let d = smoothMin(s[0], s[1], 0.13 * radius);
  d = smoothMin(d, s[2], 0.12 * radius);
  d = smoothMin(d, Math.min(s[3], s[4]), 0.075 * radius);
  d = smoothMin(d, s[5], 0.085 * radius);
  return smoothMin(d, s[6], 0.045 * radius);
}

export function traceDuckSurface(origin, direction, radius, maxSteps) {
  const b = dot(origin, direction);
  const discriminant = b * b - dot(origin, origin) + (radius * 1.56) ** 2;
  if (discriminant < 0) return null;
  let distance = Math.max(-b - Math.sqrt(discriminant), 0.02);
  const end = -b + Math.sqrt(discriminant);
  const epsilon = Math.max(radius * 0.0055, 0.075);
  for (let step = 0; step < maxSteps && distance <= end; step++) {
    const d = duckSurfaceDistance(origin.map((value, axis) => value + direction[axis] * distance), radius);
    if (Math.abs(d) <= epsilon) return { distance, steps: step + 1 };
    distance += Math.max(Math.abs(d) * 0.72, epsilon * 0.48);
  }
  return null;
}
