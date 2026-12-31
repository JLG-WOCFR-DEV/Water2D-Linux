import type { OrbitCamera, V3 } from '../render/core/math';

/**
 * P17: the first view of an experience whose phenomenon reads from one side only (the runtime frames every other tank on
 * its bounds). Presentation choices, checked on the captures of 2026-10-23; the orbit stays free afterwards.
 * A1: the runtime then fits the distance and centres the target to the screen (`framing.ts`); the authored distance
 * only stays in force with `?frame=0`.
 */
export interface ExperienceView {
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
  readonly target?: V3;
  /** A3: the angle in portrait, where a long tank seen from the side is a thin strip. */
  readonly portrait?: { readonly yaw: number; readonly pitch: number };
}
/** Lot 3: a tank without a view of its own, on a phone held upright: seen from nearer its end, it fills a third more. */
export const PORTRAIT_VIEW = { yaw: 1.1, pitch: 0.42 } as const;
export const EXPERIENCE_VIEWS: Readonly<Record<string, ExperienceView>> = {
  // The whole channel, the column on the left and the far shore on the right.
  'rupture-barrage': { yaw: 0.12, pitch: 0.24, distance: 0.95, portrait: { yaw: 1.1, pitch: 0.42 } },
  // Low and from the side: the salt front along the floor, the fresh return above it, all 80 cm.
  'courant-densite': { yaw: 0.04, pitch: 0.1, distance: 0.86, portrait: { yaw: 1.1, pitch: 0.42 } },
  // From above: the ink on the floor and where it gathers.
  'feuilles-the': { yaw: 0.35, pitch: 1.2, distance: 0.74, target: [0, 0.05, 0] },
  // From the side, the planet and the moon above it in one frame.
  marees: { yaw: 0, pitch: 0.1, distance: 1.0, target: [0, 0.36, 0] },
  // P18 From the side: piston, wave and beach in one frame, the line on the beach on the right.
  plage: {
    yaw: 0.06,
    pitch: 0.14,
    distance: 1.35,
    target: [0.8, 0.1, 0],
    portrait: { yaw: 1.1, pitch: 0.42 },
  },
  // Three-quarter view from above, like the diorama it comes from: the island and the waves wrapping round it.
  ile: { yaw: 0.785, pitch: 0.62, distance: 0.56, target: [0, 0.035, 0] },
  // A1 Low and from the side (O1 review): 6 cm of clear water over a white floor cannot be seen from above.
  'ondes-faraday': { yaw: 0.3, pitch: 0.18, distance: 0.75, target: [0, 0.05, 0] },
  // Fontaine: nearly facing the back wall, a little from the right and above: spout, both basins and the pool.
  'fontaine-vasques': { yaw: 0.42, pitch: 0.3, distance: 0.9 },
  // Débordement: three quarters from above, the aquarium and the tray around it on the desk.
  debordement: {
    yaw: 0.55,
    pitch: 0.42,
    distance: 0.82,
    target: [0, 0.04, 0],
    portrait: { yaw: 1.1, pitch: 0.42 },
  },
  // Le galet et l'aquarium and its two bench trials: as `debordement`, the aquarium and its tray, the air above it in view.
  'aquarium-table': {
    yaw: 0.55,
    pitch: 0.38,
    distance: 0.82,
    target: [0, 0.06, 0],
    portrait: { yaw: 1.1, pitch: 0.38 },
  },
  'aquarium-table-moyen': { yaw: 0.55, pitch: 0.38, distance: 0.72, target: [0, 0.06, 0] },
  'aquarium-table-etroit': { yaw: 0.55, pitch: 0.38, distance: 0.64, target: [0, 0.06, 0] },
  // The round vessel, by day (K4 bench) and glowing (K7): three quarters from above, the rim's ellipse open and the
  // floor in view.
  'cuve-ronde': {
    yaw: 0.5,
    pitch: 0.42,
    distance: 0.46,
    target: [0, 0.045, 0],
  },
  // Le verre d'eau: nearly level with it, a little above the rim's ellipse: the foot, the plume and the tap in one frame.
  'verre-eau': { yaw: 0.45, pitch: 0.16, distance: 0.25, target: [0, 0.055, 0] },
  'mer-lumineuse': {
    yaw: 0.5,
    pitch: 0.42,
    distance: 0.46,
    target: [0, 0.045, 0],
  },
  // Vases communicants: nearly from the front, both branches and the passage under the partition in view.
  'vases-communicants': { yaw: 0.18, pitch: 0.16, distance: 0.78, target: [0, 0.1, 0] },
  // Jets de Torricelli: from the front, the three jets in profile.
  'jets-torricelli': { yaw: 0.08, pitch: 0.12, distance: 0.72, target: [0, 0.1, 0] },
  // K8 La vanne: from the front, the shaft, the duct and the jet in profile.
  vanne: { yaw: 0.16, pitch: 0.16, distance: 0.76, target: [0, 0.115, 0] },
  // Le moulin à eau: nearly from the front, showing the headpond, gate and both cascaded paddlewheels.
  moulin: { yaw: 0.14, pitch: 0.16, distance: 0.86, target: [0, 0.165, 0] },
  // L'écluse: from the front and a little above, both gates and the two levels in profile, the weir behind.
  ecluse: { yaw: 0.2, pitch: 0.3, distance: 0.8, target: [0, 0.1, 0] },
  // La crique: from above the sea, looking into the gully and the pool.
  crique: { yaw: -0.35, pitch: 0.62, distance: 1.25 },
  // Le siphon: from the front, the pane cuts it open.
  siphon: { yaw: 0.07, pitch: 0.1, distance: 0.72, target: [-0.03, 0.135, 0] },
  // Le canal d'essai: square to the pane, the whole canal and the splash over it.
  'canal-essai': { yaw: 0.12, pitch: 0.14, distance: 1.7, target: [0.25, 0.15, 0] },
  // Le souffleur: from the front, where the pane cuts the cave open.
  souffleur: { yaw: -0.3, pitch: 0.3, distance: 1.2 },
  // R3 From above at three quarters, as in WebGL Water: the tiles, the ball and the light on the bottom.
  piscine: {
    yaw: 0.6,
    pitch: 0.75,
    distance: 0.95,
    target: [0, 0.08, 0],
    portrait: { yaw: 1.1, pitch: 0.75 },
  },
};
export function applyView(camera: OrbitCamera, view: ExperienceView | undefined): void {
  if (!view) return;
  camera.yaw = view.yaw;
  camera.pitch = view.pitch;
  camera.distance = view.distance;
  if (view.target) camera.target = [...view.target] as unknown as V3;
}
/** The angle on a phone held upright: the experience's own; none where it asks for one side; else the usual one. */
export const portraitViewFor = (sceneId: string): { readonly yaw: number; readonly pitch: number } | null =>
  sceneId in EXPERIENCE_VIEWS ? (EXPERIENCE_VIEWS[sceneId].portrait ?? null) : PORTRAIT_VIEW;
