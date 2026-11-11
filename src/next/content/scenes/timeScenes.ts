import type { SceneDoc4 } from '../../scene-v2/types';
import drop from './goutte-apesanteur.json';
import fountain from './fontaine-colladon.json';

// Geometry and flow are authored initial conditions. Physical water properties: liquids.json (20°C),
// MIT Lienhard Research Group, Thermophysical properties of seawater, tables 2/8/21, 2023,
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (consulted 2026-10-19).
/** A 6 cm cube in a 12 cm tank: dx ≈ 3 mm at 65k, rather than an unresolved 2 cm bead on a 17 mm grid. */
export const dropScene = drop as unknown as SceneDoc4;
/** Q=0.05 L/s, diameter=1 cm, centre 8 cm above the initial 4 cm water layer; open overflow.
 * B6 (11 November 2026): a drain in the middle of the far half of the floor feeds the nozzle (`pump.wgsl`); the level
 * stays at 4 cm and the jet no longer stops when a reservoir runs out (it did after 11.5 s). The tank lies on the 65 k
 * grid (46 x 23 cells less 0.02) and the nozzle stays 6 mm (1.16 cell) from its wall: under one cell the wall slows the jet. */
export const fountainScene = fountain as unknown as SceneDoc4;
