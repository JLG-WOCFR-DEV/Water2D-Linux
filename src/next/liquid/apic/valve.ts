import type { SceneValve } from '../../scene-v2/types';
import {
  FIXED_BOX_BYTES,
  encodeFixedBoxes,
  fixedFractions,
  seatedOnGrid,
  type FixedBox,
  type FixedRegion,
} from './fixedObstacles';
import type { ApicLayout } from './layout';

/**
 * K8: a sluice gate, the only kind of fixed box that moves (a lock has two). It slides straight up from stop to stop and never rests between
 * two: a stop is a whole cell of the grid of the default quality, so that no cell is ever cut nearly full by the gate (it
 * would trap particles, as with every fixed box). Each stop's cut cells are worked out when the scene loads; on the GPU
 * a move is two copies and one pass, at a quantum of its own, so that a rewind goes through the same water.
 */
/** Time the gate takes from one stop to the next: about 3 cm/s, a hand turning a small sluice. */
export const VALVE_STOP_SECONDS = 0.25;

/** `from`, `stop`: the gate's last move, `movedAt` the tick it happened at; `target`: the stop it was told to go to. */
export interface ValveState {
  readonly from: number;
  readonly stop: number;
  readonly target: number;
  readonly movedAt: number | null;
}

export class ValveClock {
  private state: ValveState;
  private readonly stopTicks: number;
  constructor(
    quantumSeconds: number,
    readonly stops: number,
    start: number,
  ) {
    this.stopTicks = Math.max(1, Math.round(VALVE_STOP_SECONDS / quantumSeconds));
    this.state = { from: start, stop: start, target: start, movedAt: null };
  }
  get stop(): number {
    return this.state.stop;
  }
  get target(): number {
    return this.state.target;
  }
  /** Where the gate goes from now on; the nearest stop of a wrong value is taken. */
  set(target: number): void {
    this.state = { ...this.state, target: clampStop(target, this.stops) };
  }
  /** The stop the gate stands at during quantum `tick`. Called once per quantum, in order. */
  advance(tick: number): number {
    const { stop, target, movedAt } = this.state;
    if (stop !== target && (movedAt === null || tick - movedAt >= this.stopTicks))
      this.state = { from: stop, stop: stop + Math.sign(target - stop), target, movedAt: tick };
    return this.state.stop;
  }
  /** Whether the gate is on its way: an action on the water (calm.ts). */
  moving(tick: number): boolean {
    const { stop, target, movedAt } = this.state;
    return stop !== target || (movedAt !== null && tick - movedAt < this.stopTicks);
  }
  /** Where the gate is drawn at `tick`, in stops: it glides to the one the solver already has it at. */
  shown(tick: number): number {
    const { from, stop, movedAt } = this.state;
    if (movedAt === null) return stop;
    return from + (stop - from) * Math.min(1, Math.max(0, (tick - movedAt) / this.stopTicks));
  }
  save(): ValveState {
    return this.state;
  }
  restore(state: ValveState): void {
    this.state = { ...state };
  }
}
export const clampStop = (value: number, stops: number): number =>
  Math.min(stops, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)));

/** The gap under the gate at a stop, or on its way between two. */
export function openingAt(openings: readonly number[], stop: number): number {
  const below = Math.min(openings.length - 1, Math.max(0, Math.floor(stop))),
    above = Math.min(openings.length - 1, below + 1);
  return openings[below] + (stop - below) * (openings[above] - openings[below]);
}
/** The stop whose gap is nearest to a height. */
export const stopFor = (openings: readonly number[], metres: number): number =>
  openings.reduce((best, v, i) => (Math.abs(v - metres) < Math.abs(openings[best] - metres) ? i : best), 0);
/** The scene's boxes with the gate `cells` up. */
export function boxesAtStop(boxes: readonly FixedBox[], gate: number, cells: number): readonly FixedBox[] {
  return boxes.map((box, i) =>
    i === gate ? { ...box, center: [box.center[0], box.center[1] + cells, box.center[2]] as const } : box,
  );
}

/** The gate's cells at every stop, laid out in one buffer: for each stop its boxes, then the cut cells around the gate. */
export interface ValveStops {
  readonly gate: number;
  readonly boxes: readonly (readonly FixedBox[])[];
  readonly region: FixedRegion;
  readonly bytesPerRow: number;
  /** Bytes from one stop to the next; the cut cells start `FIXED_CUTS_OFFSET` into it. */
  readonly stride: number;
  readonly data: ArrayBuffer;
}
/** Whether two gates cut some of the same cells: each one's stops are worked out with the other shut. */
export const regionsMeet = (a: FixedRegion, b: FixedRegion): boolean =>
  a.origin.every((from, k) => from < b.origin[k] + b.size[k] && b.origin[k] < from + a.size[k]);
export const FIXED_CUTS_OFFSET = Math.ceil(FIXED_BOX_BYTES / 256) * 256;

export function valveStops(
  valve: SceneValve,
  gate: number,
  boxes: readonly FixedBox[],
  layout: ApicLayout,
): ValveStops {
  const openings = valve.openingsMetres.map((v) => v / layout.dxMetres),
    { center, half } = boxes[gate],
    size = layout.dims.map((v) => v + 1),
    from = center.map((c, a) => Math.max(0, Math.floor(c - half[a]) - 2)),
    to = center.map((c, a) =>
      Math.min(size[a], Math.ceil(c + half[a] + (a === 1 ? openings[openings.length - 1] : 0)) + 3),
    ),
    region = {
      origin: from as unknown as FixedRegion['origin'],
      size: to.map((v, a) => v - from[a]) as unknown as FixedRegion['size'],
    },
    bytesPerRow = Math.ceil((region.size[0] * 16) / 256) * 256,
    stride = FIXED_CUTS_OFFSET + bytesPerRow * region.size[1] * region.size[2],
    data = new ArrayBuffer(stride * openings.length),
    // Each stop is a whole cell of the scene's own grid, a hair less than the solver's: seated again where it stands.
    all = openings.map((cells) =>
      boxesAtStop(boxes, gate, cells).map((box, i) => (i === gate ? seatedOnGrid(box, layout) : box)),
    );
  all.forEach((at, stop) => {
    new Uint8Array(data, stop * stride, FIXED_BOX_BYTES).set(new Uint8Array(encodeFixedBoxes(at)));
    const cuts = fixedFractions(at, layout, region),
      row = region.size[0] * 4;
    for (let r = 0; r < region.size[1] * region.size[2]; r++)
      new Float32Array(data, stop * stride + FIXED_CUTS_OFFSET + r * bytesPerRow, row).set(
        cuts.subarray(r * row, (r + 1) * row),
      );
  });
  return { gate, boxes: all, region, bytesPerRow, stride, data };
}
