import type { Vec3, Vec4 } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import type { ApicLayout } from './layout';

/** Particle ABI, floats within the canonical 80-byte CPU snapshot; GPU scalars use a separate f32 buffer: C, M, Y, salt fraction. */
export const MATTER_LANES = [7, 11, 15, 19] as const;
/**
 * Fluorescein proxy for the three abstract pigments (not three measured ink formulations).
 * Atis et al., Microbial Range Expansions on Liquid Substrates, APS, 2019, Appendix, D=4.25e-10 m²/s at 25°C.
 * https://doi.org/10.1103/PhysRevX.9.021058 (accessed 2026-10-18).
 */
export const DYE_DIFFUSIVITY = 4.25e-10;
/**
 * Order-of-magnitude salt diffusivity, not a calibrated seawater mixture.
 * Wood et al., Delaware Mountain Group (DMG) Hydrology — Salt Removal Potential, D'Appolonia / US DOE, 1982,
 * TME 3166, §3.2.2, adopted 1e-9 m²/s.
 * https://www.wipp.energy.gov/library/cra/cra-2014/References/Others/Wood_etal_1982_ERMS241602.pdf (accessed 2026-10-19).
 */
export const SALT_DIFFUSIVITY = 1e-9;

export function pigments(concentration: number, color: Vec4): Vec3 {
  return color.slice(0, 3).map((c) => Math.max(0, Math.min(1, concentration * (1 - c)))) as unknown as Vec3;
}

/** One explicit exchange per solver quantum. The stability check and the GPU must use the same dt. */
export function diffusionCoefficients(scene: SceneDoc4, dxMetres: number, quantumSeconds: number) {
  const scale = quantumSeconds / dxMetres ** 2;
  const dye = matterConfig(scene).dyeDiffusivity * scale;
  return [dye, dye, dye, SALT_DIFFUSIVITY * scale] as const;
}

/** Equal reference masses (Boussinesq): salinity changes the gravitational force, not the inertial particle mass. */
export function matterConfig(scene: SceneDoc4) {
  const referenceDensity = scene.fluidMaterials[0]?.densityKgPerM3 ?? 998.2;
  const saltDensity = Math.max(
    referenceDensity,
    ...scene.fluidMaterials
      .filter((m) => m.id !== 'miel' && m.id !== 'huile-tournesol')
      .map((m) => m.densityKgPerM3),
  );
  return {
    referenceDensity,
    saltDensity,
    salinity: saltDensity > referenceDensity,
    dyeDiffusivity:
      Math.max(0, ...scene.fluidMaterials.map((m) => m.dyeDiffusivityM2PerSecond)) || DYE_DIFFUSIVITY,
  };
}

export function seedMatter(
  scene: SceneDoc4,
  layout: ApicLayout,
  seed: Float32Array,
  records: Float32Array,
): boolean {
  const config = matterConfig(scene);
  let active = false;
  const contains = (box: { min: Vec3; max: Vec3 }, p: number[]) =>
    p.every((v, a) => v >= box.min[a] && v < box.max[a]);
  for (let i = 0; i < seed.length / 3; i++) {
    const point = [0, 1, 2].map((a) => layout.originMetres[a] + seed[i * 3 + a] * layout.dxMetres);
    let region = scene.initialFluidRegions?.find((r) => contains(r.bounds, point));
    for (const upper of scene.initialFluidRegions ?? []) {
      const perturbation = upper.interfacePerturbation;
      if (
        !perturbation ||
        Math.abs(point[1] - upper.bounds.min[1]) > perturbation.amplitudeMetres ||
        [0, 2].some((a) => point[a] < upper.bounds.min[a] || point[a] >= upper.bounds.max[a])
      )
        continue;
      const lower = scene.initialFluidRegions!.find(
        (r) =>
          r.bounds.max[1] === upper.bounds.min[1] &&
          [0, 2].every(
            (a) => r.bounds.min[a] === upper.bounds.min[a] && r.bounds.max[a] === upper.bounds.max[a],
          ),
      );
      const k = (2 * Math.PI) / perturbation.wavelengthMetres,
        h =
          upper.bounds.min[1] +
          perturbation.amplitudeMetres *
            Math.sin(k * (point[0] - upper.bounds.min[0])) *
            Math.sin(k * (point[2] - upper.bounds.min[2]));
      region = point[1] >= h ? upper : lower;
    }
    const values = [...(region ? pigments(region.dyeConcentration, region.colorLinear) : [0, 0, 0]), 0];
    if (
      region &&
      config.salinity &&
      region.fluidMaterialId !== 'miel' &&
      region.fluidMaterialId !== 'huile-tournesol'
    ) {
      const rho = scene.fluidMaterials.find((m) => m.id === region.fluidMaterialId)!.densityKgPerM3;
      values[3] = Math.max(
        0,
        Math.min(1, (rho - config.referenceDensity) / (config.saltDensity - config.referenceDensity)),
      );
    }
    for (const zone of scene.dyeZones)
      if (contains(zone.bounds, point)) {
        const cmy = pigments(zone.concentration, zone.colorLinear);
        for (let a = 0; a < 3; a++) values[a] = Math.min(1, values[a] + cmy[a]);
      }
    MATTER_LANES.forEach((lane, a) => {
      records[i * 20 + lane] = values[a];
      active ||= values[a] > 0;
    });
  }
  return active;
}

/**
 * Independent 1D finite-volume reference. Each pair exchanges alpha * min(m_i,m_j) * (c_j-c_i).
 * Closed boundaries and empty cells carry no flux. alpha <= 1/2 makes each update a convex combination.
 * The 3D shader uses the identical six-neighbour exchange, with alpha <= 1/6.
 */
export function diffuseReference1d(
  concentration: readonly number[],
  mass: readonly number[],
  alpha: number,
): number[] {
  if (
    mass.length !== concentration.length ||
    !Number.isFinite(alpha) ||
    alpha < 0 ||
    alpha > 0.5 ||
    concentration.some((c) => !Number.isFinite(c) || c < 0 || c > 1) ||
    mass.some((m) => !Number.isFinite(m) || m < 0)
  )
    throw new Error('Invalid diffusion data');
  const out = [...concentration];
  for (let i = 0; i + 1 < mass.length; i++) {
    if (!mass[i] || !mass[i + 1]) continue;
    const flux = alpha * Math.min(mass[i], mass[i + 1]) * (concentration[i + 1] - concentration[i]);
    out[i] += flux / mass[i];
    out[i + 1] -= flux / mass[i + 1];
  }
  return out;
}
