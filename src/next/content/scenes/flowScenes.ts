import type { SceneDoc4 } from '../../scene-v2/types';
import dam from './rupture-barrage.json';
import current from './courant-densite.json';
import tea from './feuilles-the.json';
import tides from './marees.json';
import type { Vec3 } from '../../contracts/common';
import { referenceGravityFieldAcceleration } from '../../scene-v2/gravity';

// T6 authored dimensions and initial conditions; no fitted force or time shift.
// Water: NBS, Absolute viscosity of water, 1952 (998.2 kg/m³, .001002 Pa s),
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; surface tension:
// MIT Lienhard Research Group, Thermophysical properties of seawater, 2023,
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (accessed 2026-10-23).
// Martin & Moyce, Part IV. An experimental study of the collapse of liquid columns on a rigid horizontal plane,
// The Royal Society, Phil. Trans. A 244, 1952, pp.312–324, https://doi.org/10.1098/rsta.1952.0006 .
// Table 2 p.317, n²=2, mean for a=2¼ inch, checked against the original scan on 2026-10-23:
// https://www.math.ntu.edu.tw/~shyue/orch08/benchmarks/lowmach/broken-dam/91519.pdf .
// Our a=.12m, height=2a, channel .6×.1m. T=t sqrt(2g/a), Z=x/a, x measured from the left wall.
// The article normalises experimental time at Z=1.44 (T=1.19); our simulation uses tick zero without refitting.
// ±15% is an authored numerical acceptance tolerance, NOT an experimental confidence interval.
export const damBreakScene = dam as unknown as SceneDoc4;

// Full-depth lock exchange; density contrast is unchanged from P6 (998.2 / 1024.9 kg/m³).
// Benjamin, Gravity currents and related phenomena, Cambridge UP, JFM 31, 1968, pp.209–248,
// https://doi.org/10.1017/S0022112068000133 ; Shin, Dalziel & Linden, Gravity currents produced by lock exchange,
// Cambridge UP, JFM 521, 2004, pp.1–34, https://doi.org/10.1017/S002211200400165X (accessed 2026-10-23).
// U=.5 sqrt(g' H) uses the TOTAL initial depth H, not the approximately H/2 current head depth.
// MIT Lienhard seawater tables above: 35g/kg at 20°C. Salt fraction is the P6 Boussinesq label, not g/kg.
// The zero-stroke stationary piston selects the P10 free-slip tangential boundary path; it never moves.
// Channel .8×.08m, H=.12m; +/-20% numerical acceptance about Fr=.5, no increase of density contrast.
// Free slip: NETL / US DOE, MFiX Verification and Validation Manual, MMS05 (undated),
// https://mfix.netl.doe.gov/doc/vvuq-manual/main/html/mms/mms-05.html (accessed 2026-10-23).
export const densityCurrentScene = current as unknown as SceneDoc4;
export function densityCurrentSpeed(
  depthMetres: number,
  freshDensity = 998.2,
  saltDensity = 1024.9,
  gravity = 9.81,
) {
  return 0.5 * Math.sqrt(((gravity * (saltDensity - freshDensity)) / freshDensity) * depthMetres);
}

// Einstein, Die Ursache der Mäanderbildung der Flußläufe und des sogenannten Baerschen Gesetzes,
// Springer, Die Naturwissenschaften 14, 1926, pp.223–224, https://doi.org/10.1007/BF01510300 (accessed 2026-10-23).
// Authored square tank .3×.3m, .1m water, rotation 4rad/s. Passive magenta ink in the bottom 18mm,
// rather than an unqualified 32mm solid. Stop manually: the JSON deliberately contains no timed command.
// P4 wall momentum closure: effective diffusivity 2e-4 m²/s over two cells, NOT molecular water viscosity
// or a resolved Ekman layer; see apic/tankMotion.ts and journal/P4.md. Only qualitative inward transport is tested.
// Dye diffusivity proxy 4.25e-10m²/s: Atis et al., Microbial Range Expansions on Liquid Substrates, APS PRX, 2019,
// https://doi.org/10.1103/PhysRevX.9.021058 (accessed 2026-10-23), as in P6; not an actual tea infusion diffusivity.
export const teaLeavesScene = tea as unknown as SceneDoc4;

// Parker, Tidal analysis and prediction, NOAA Special Publication NOS CO-OPS 3, 2007, §2.1.2 pp.24–26,
// https://repository.library.noaa.gov/view/noaa/50576 (accessed 2026-10-23): differential field / equilibrium tide.
// Our field is S6, NOT Newtonian. Outside the soft core, a(r)=A(1-r/R)^2 and
// Phi(r)=A[r-r²/R+r³/(3R²)]+constant. Subtract the moon's uniform acceleration at the planet centre.
// At moon separation d: J_parallel=2A/R(1-d/R), J_transverse=-A(1-d/R)^2/d, both in s^-2.
// Residual potential = -[J_parallel*y²+J_transverse*(x²+z²)]/2. Constant volume fixes its isotropic part.
// delta r_parallel=r²(J_parallel-J_transverse)/(3*g_c), delta r_transverse=-delta r_parallel/2.
// Ellipticity (a-b)/r = r*(J_parallel-J_transverse)/(2*g_c); finite r/d≈.29 motivates order-of-magnitude +/-50%.
// Authored near-sphere seed from 52 non-overlapping rectangular columns, 2.5cm Y/Z steps, radius .1m.
// Tank .4×.5×.4m, moon y=.55m in the larger scene world: the solver grid remains the tank, not that world.
export const tidesScene = tides as unknown as SceneDoc4;
export function softenedTidalReference(radiusMetres: number) {
  const central = tidesScene.gravityFields[0],
    moon = tidesScene.gravityFields[1];
  const separation = Math.hypot(...moon.centerMetres.map((v, a) => v - central.centerMetres[a]));
  if (!(
    Number.isFinite(radiusMetres) &&
    radiusMetres > central.softeningMetres &&
    radiusMetres < central.rangeMetres &&
    separation - radiusMetres > moon.softeningMetres &&
    separation + radiusMetres < moon.rangeMetres
  ))
    throw new Error('Tidal expansion requires water outside both soft cores and inside both ranges');
  const u = 1 - separation / moon.rangeMetres,
    A = moon.maxAccelerationMPerSecond2;
  const parallel = ((2 * A) / moon.rangeMetres) * u,
    transverse = (-A * u * u) / separation;
  const centralAcceleration =
    central.maxAccelerationMPerSecond2 * (1 - radiusMetres / central.rangeMetres) ** 2;
  const potentialDifference = 0.5 * (parallel - transverse) * radiusMetres ** 2;
  return {
    radiusMetres,
    separationMetres: separation,
    parallelPerSecond2: parallel,
    transversePerSecond2: transverse,
    centralAccelerationMPerSecond2: centralAcceleration,
    potentialDifferenceM2PerSecond2: potentialDifference,
    polarBulgeMetres: (radiusMetres ** 2 * (parallel - transverse)) / (3 * centralAcceleration),
    ellipticity: potentialDifference / (centralAcceleration * radiusMetres),
  };
}
/** Keep the planet's accelerating frame when moving the moon; two existing API commands, no solver extension. */
export function balancedMoonGravity(centerMetres: Vec3): Vec3 {
  const [central, moon] = tidesScene.gravityFields;
  const a = referenceGravityFieldAcceleration(
    { ...moon, centerMetres },
    tidesScene,
    central.centerMetres,
    'fluid',
  );
  return a.map((v) => -v) as unknown as Vec3;
}
