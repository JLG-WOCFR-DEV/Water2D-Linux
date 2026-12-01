import type { ApicLayout } from '../liquid/apic/layout';
import { PLAGE_PROFILE } from '../content/scenes/plageScene';

function phiAt(phi: Float32Array, layout: ApicLayout, point: number[]) {
  const q = point.map((v, a) =>
    Math.max(0, Math.min(layout.dims[a] - 1.001, (v - layout.originMetres[a]) / layout.dxMetres - 0.5)),
  );
  const cell = q.map(Math.floor),
    fraction = q.map((v, a) => v - cell[a]);
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const offset = [k & 1, (k >> 1) & 1, k >> 2],
      weight = offset.map((v, a) => (v ? fraction[a] : 1 - fraction[a]));
    sum +=
      weight[0] *
      weight[1] *
      weight[2] *
      phi[
        cell[0] + offset[0] + layout.dims[0] * (cell[1] + offset[1] + layout.dims[1] * (cell[2] + offset[2]))
      ];
  }
  return sum;
}

/** First connected wet/dry crossing from the toe, not the highest isolated droplet.
 * Probe a quarter-cell above the bed, median of three transverse samples; return the BED elevation.
 * This resolved-film definition underestimates a vanishingly thin shoreline by O(dx), explicitly reported.
 */
export function plageShoreline(phi: Float32Array, layout: ApicLayout) {
  const { slope, toeXMetres: toe, widthMetres: width } = PLAGE_PROFILE;
  const dx = layout.dxMetres,
    theta = Math.atan(slope),
    normal = [-Math.sin(theta), Math.cos(theta), 0],
    samples = [];
  let lastX = toe,
    lastPhi = NaN;
  for (let x = toe; x <= 1.55; x += dx / 2) {
    const y = slope * (x - toe),
      values = [-width / 4, 0, width / 4]
        .map((z) => phiAt(phi, layout, [x + 0.25 * dx * normal[0], y + 0.25 * dx * normal[1], z]))
        .sort((a, b) => a - b);
    const value = values[1];
    samples.push({ x, y, phi: value });
    if (value >= 0 && lastPhi < 0) {
      const at = lastX + ((x - lastX) * -lastPhi) / (value - lastPhi);
      return { x: at, y: slope * (at - toe), bounded: false, samples };
    }
    if (value >= 0 && x === toe) return { x: toe, y: 0, bounded: true, samples };
    lastX = x;
    lastPhi = value;
  }
  return { x: lastX, y: slope * (lastX - toe), bounded: true, samples };
}

// Synolakis, The runup of solitary waves, Cambridge UP, JFM 185, 1987, pp.523–545,
// https://doi.org/10.1017/S002211208700329X (accessed 2026-10-23).
// Nonbreaking runup criterion also reproduced by Pujara, Liu & Yeh, The swash of solitary waves on a plane beach,
// Cambridge UP, JFM 779 (2015), pp.556–597, eqs.2.6–2.7, https://doi.org/10.1017/jfm.2015.435
// (accessed 2026-10-23). It is an indicator, not a local breaking detector.
export const PLAGE_RUNUP_TOLERANCE = 0.4; // Numerical acceptance fixed before the 65k/32k sweep, not experimental uncertainty.
export const plageRunupReference = (heightOverDepth: number) =>
  2.831 * Math.sqrt(1 / PLAGE_PROFILE.slope) * heightOverDepth ** 1.25;
export const plageNonbreakingLimit = 0.8183 * PLAGE_PROFILE.slope ** (10 / 9);
