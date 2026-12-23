import type { SceneDoc4 } from '../scene-v2/types';

/**
 * The glass of a desk aquarium is drawn thinner than the solver's walls. The solver needs two cells (15 mm) between the
 * water inside and the water outside; the pane of a real tank this size is 4 to 6 mm thick (visual choice: 5).
 */
export const SHOWN_GLASS_METRES = 0.005;

/**
 * How the drawn space maps onto the solver's, per horizontal axis and symmetrically: the same up to the panes' inner
 * face, the wall's thickness squeezed into the pane's, then the space outside stretched back to the same at the tray.
 * Continuous and increasing, so that water drawn beside the glass touches it and nothing changes sides
 * (`solverAt`, `shownAt` in water/03-geometry.wgsl).
 */
export interface GlassMap {
  /** Half the inside of the glass along x and z (m). */
  readonly inner: readonly [number, number];
  /** Where the outside is the solver's again: the tray's inner faces, or the tank's. */
  readonly outer: readonly [number, number];
  readonly wallMetres: number;
  readonly shownMetres: number;
}
export interface ShownBox {
  readonly id: string;
  readonly glass: boolean;
  readonly centreMetres: readonly [number, number, number];
  readonly halfExtentMetres: readonly [number, number, number];
  readonly orientation: readonly [number, number, number, number];
}

type BoxScene = Pick<SceneDoc4, 'world' | 'colliders' | 'tank'>;

/** The scene's fixed boxes as drawn, and the map between the two spaces (null: drawn where the solver has them). */
export function shownBoxes(scene: BoxScene): {
  readonly boxes: readonly ShownBox[];
  readonly map: GlassMap | null;
} {
  const glassIds = new Set(scene.world.glassColliderIds ?? []);
  const boxes = scene.colliders.flatMap(({ id, shape, transform }): ShownBox[] =>
    shape.kind === 'box'
      ? [
          {
            id,
            glass: glassIds.has(id),
            centreMetres: [...transform.position] as unknown as ShownBox['centreMetres'],
            halfExtentMetres: shape.halfExtentMetres.map(
              (h, a) => h * transform.scale[a],
            ) as unknown as ShownBox['halfExtentMetres'],
            orientation: [...transform.orientation] as unknown as ShownBox['orientation'],
          },
        ]
      : [],
  );
  const map = glassMap(scene, boxes);
  if (!map) return { boxes, map };
  const thinner = map.wallMetres - map.shownMetres;
  return {
    map,
    boxes: boxes.map((box) => {
      if (!box.glass) return box;
      const across = paneAxis(box),
        centre = [...box.centreMetres] as [number, number, number],
        half = [...box.halfExtentMetres] as [number, number, number];
      centre[across] -= Math.sign(centre[across]) * 0.5 * thinner;
      half[across] -= 0.5 * thinner;
      // A pane that covers the ends of its neighbours goes on doing so, no further.
      const along = across === 0 ? 2 : 0,
        i = along === 0 ? 0 : 1;
      if (half[along] > map.inner[i] + 0.5 * map.wallMetres) half[along] = map.inner[i] + map.shownMetres;
      return { ...box, centreMetres: centre, halfExtentMetres: half };
    }),
  };
}

const paneAxis = (box: ShownBox): 0 | 2 => (box.halfExtentMetres[0] < box.halfExtentMetres[2] ? 0 : 2);

/** Four upright panes of one thickness, centred on the tank: the only aquarium there is. Any other is drawn as it is. */
function glassMap(scene: BoxScene, boxes: readonly ShownBox[]): GlassMap | null {
  const panes = boxes.filter((box) => box.glass);
  if (panes.length !== 4 || boxes.some(({ orientation: q }) => q[0] || q[1] || q[2])) return null;
  const inner: [number, number] = [0, 0],
    outer: [number, number] = [scene.tank.bounds.max[0], scene.tank.bounds.max[2]],
    wall = 2 * Math.min(panes[0].halfExtentMetres[0], panes[0].halfExtentMetres[2]);
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  for (const [i, axis] of ([0, 2] as const).entries()) {
    if (!near(scene.tank.bounds.min[axis], -outer[i])) return null;
    const pair = panes.filter((box) => paneAxis(box) === axis);
    if (pair.length !== 2 || !near(pair[0].centreMetres[axis], -pair[1].centreMetres[axis])) return null;
    if (pair.some((box) => !near(2 * box.halfExtentMetres[axis], wall))) return null;
    inner[i] = Math.abs(pair[0].centreMetres[axis]) - 0.5 * wall;
    for (const box of boxes) {
      const face = Math.abs(box.centreMetres[axis]) - box.halfExtentMetres[axis];
      if (!box.glass && face > inner[i] + wall) outer[i] = Math.min(outer[i], face);
    }
  }
  if (wall <= SHOWN_GLASS_METRES || inner.some((a, i) => a <= 0 || a + wall >= outer[i])) return null;
  return { inner, outer, wallMetres: wall, shownMetres: SHOWN_GLASS_METRES };
}

/** Where the solver's x or z is drawn, or with `back` the solver's for one drawn (glassMapped, water/00-bindings.wgsl). */
export function shownAcross(metres: number, axis: 0 | 1, map: GlassMap | null, back = false): number {
  if (!map) return metres;
  const inner = map.inner[axis],
    outer = map.outer[axis],
    [before, after] = back ? [map.shownMetres, map.wallMetres] : [map.wallMetres, map.shownMetres],
    r = Math.abs(metres);
  if (r <= inner || r >= outer) return metres;
  const to =
    r < inner + before
      ? inner + ((r - inner) * after) / before
      : outer - ((outer - r) * (outer - inner - after)) / (outer - inner - before);
  return Math.sign(metres) * to;
}
