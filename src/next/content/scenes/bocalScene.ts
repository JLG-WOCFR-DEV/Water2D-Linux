import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './bocal-rond.json';

// A round glass bowl, half full: the water lives in the sphere inscribed in the tank bounds (`world.tankShape`), inner
// radius 9 cm, closed. The idea of a globe of water one tilts comes from the open-source « Globes » (W. Waltz, MIT
// licence, read 2026-11-17 at https://github.com/jeantimex/water-ball); nothing of its code is used here.
// Radius, fill and glass thickness are authored initial conditions, not measurements. Water at 20 C as in
// forcesScenes.ts (NBS 1952; MIT Lienhard 2023). Slip boundary, friction = 0: the only closure fixedObstacles.ts supports.
export const bocalScene = scene as unknown as SceneDoc4;
