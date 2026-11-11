import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './fontaine-vasques.json';

// Wall fountain with two basins, after the wall fountain replayed by mjurczyk's Alembic demo (X, 2026-11-11), here
// simulated live. Tank 30.2 x 25.9 x 22.3 cm; a spout on the back wall pours 0.1 L/s (the « Fort » step of the Forces
// menu) into an upper basin (7.2 x 5.8 cm inside), which spills over its front lip into a lower basin (10.1 x 12.2 cm),
// which spills into the pool (3.84 cm deep). A drain on the pool floor feeds the spout: the scene recirculates its own
// water (`pump.wgsl`), so it never runs dry.
// All dimensions, the flow rate and the spout velocity are authored initial conditions, not measurements. They are laid
// on the grid of the default 65 k tier: the cell is 7.2 mm (the pool depth is what makes the water volume exactly
// 7.2 mm³ x 65 536 / 8), every box face lies 0.2 mm beyond a grid plane, floors and walls are two cells thick. A first
// version off the grid left 2 mm of water above the lower basin's floor in a cut cell: its corners trapped up to 6 000
// particles in one cell, released in a surge every ten seconds.
// Spout radius from continuity, Q = pi r² |v| (8.2 mm at 0.47 m/s). A lip of width b carrying Q runs about the critical
// depth (q²/g)^(1/3), q = Q/b: 5.9 mm over the 7 cm lip, 4.6 mm over the 10 cm lip, under one grid cell — the sheets are
// at the limit of what the grid resolves. Continuity and projectile motion: OpenStax / Rice University, University
// Physics Vol. 1, 2016, §§4.3, 14.5, https://openstax.org/books/university-physics-volume-1/pages/14-5-fluid-dynamics ;
// (consulted 2026-10-20, as in forcesScenes.ts); critical depth of a rectangular section, the textbook result
// h_c = (q²/g)^(1/3): Chanson, The Hydraulics of Open Channel Flow, 2nd ed., Elsevier, 2004,
// https://doi.org/10.1016/B978-0-7506-5978-9.X5000-4 (the DOI resolved to the book on 2026-11-11; its text was not
// opened, the publisher's site refusing automated reading).
// Water at 20 C as in forcesScenes.ts (NBS 1952; MIT Lienhard 2023). Slip boundary, friction = 0: the only closure
// fixedObstacles.ts supports.
export const fontaineScene = scene as unknown as SceneDoc4;
