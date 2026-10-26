import type { SceneDoc4 } from '../../scene-v2/types';
import scene from './orbe.json';

// Orb, after an orb demo by Simone_dev_com (X, October 2026): a ball of water held by a central pull, dye in it and a
// light at its heart, drawn without the tank (studio stage, play/stage.ts). Visual demonstration, not a measurement:
// 2.1 L as seven square slabs stacked into a rough 8 cm radius ball (a cube collapses symmetrically and throws jets
// along the axes), dx ≈ 6.4 mm at 64 k, in an invisible 28 cm cube (a 36 cm one has four times the cells of
// planete-eau); range 0.26 m covers its half diagonal, so water thrown into a corner still falls back. Two large dye
// reservoirs, cyan below and magenta at the heart: small patches mix into one lavender within seconds.
// Water at 20 C as planete-eau, dye diffusivity as encre.
export const orbeScene = scene as unknown as SceneDoc4;
