import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './ballon.json';

// A 13 cm water balloon, as in Lund & Dalziel, Bursting water balloons, J. Fluid Mech. 756, pp.771–815, Cambridge UP,
// 2014, https://doi.org/10.1017/jfm.2014.453 (consulted 2026-10-25; supplementary movie 2, 130 mm). The water fills a
// 64 mm sphere inside the 65 mm membrane: the 5 % of air at the top keeps a free surface, hence a pressure reference, in
// the closed balloon. Arrow 45 m/s (Pontzer et al. 2017), rubber edge 30 m/s, wake 2.5 m/s: sources and engineering
// choices in liquid/apic/balloon.ts. Water at 20 °C as in Plage (NBS 1952; MIT Lienhard 2023).
export const ballonScene = scene as unknown as SceneDoc4;
