import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './ile.json';

// Island tank, after the « Island Jelly » diorama (vib3coded, X, 2026-10-04): 32 x 32 cm, still depth 5.5 cm, an island of
// four fixed boxes at the centre (shelf 1 cm under the water line, octagonal shore 1.5 cm above, rock 3.5 cm above, tank 10 cm tall).
// Dimensions are authored for the default 64 k tier (dx ≈ 8.5 mm, every box at least two cells thick), not a measurement.
// Water at 20 C is unchanged from calme: NBS, Absolute viscosity of water, 1952,
// https://nvlpubs.nist.gov/nistpubs/jres/048/jresv48n1p1_A1b.pdf ; MIT Lienhard Research Group,
// Thermophysical properties of seawater, 2023,
// https://web.mit.edu/seawater/2017_MIT_Seawater_Property_Tables_r2b_2023c.pdf (accessed 2026-10-19).
// Slip boundary, friction=0: the only closure fixedObstacles.ts supports (see plageScene.ts for its source).
export const ileScene = scene as unknown as SceneDoc4;
