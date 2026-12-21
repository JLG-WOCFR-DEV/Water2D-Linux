import type { Vec2, Vec3 } from '../../contracts/common';

// Shared records of the spilled water (lot 1). Volumes are whole units (units.ts), lengths metres, times solver ticks.
// Types only for what later lots fill: the candidates (lot 2), the flights (lot 3), the beads (lot 8), the view (lot 6).

/** How far a scene goes: nothing allocated, impacts recorded only, or water moved to its surfaces. */
export type SpillMode = 'off' | 'observe' | 'transfer';

/** A flat grid of cells on the desk or a pane, shared by the solver, the renderer and the bench. */
export interface SpillSurface {
  readonly id: string;
  /** Metres at the corner of cell (0, 0); point = origin + u × uAxis + v × vAxis. */
  readonly originMetres: Vec3;
  readonly uAxis: Vec3;
  readonly vAxis: Vec3;
  readonly normal: Vec3;
  readonly cellMetres: number;
  readonly dims: readonly [nu: number, nv: number];
  /** 1 where no water may stand: under the container, under a tray's rim. */
  readonly blocked: Uint8Array;
  /** Past the grid's edge: a wall, or a fall off the desk (counted once, as gone). */
  readonly edge: 'closed' | 'open';
}

/** The water of one surface. A cell's record is 16 bytes: volume, momentum along u and v, wetting memory. */
export interface SurfaceState {
  readonly volume: Uint32Array;
  readonly momentumU: Int32Array;
  readonly momentumV: Int32Array;
  readonly memory: Uint32Array;
}

/** Which particle hit what, and when: the canonical order of arrivals. */
export interface ImpactId {
  readonly tick: number;
  readonly substep: number;
  readonly particle: number;
}
export interface ImpactCandidate extends ImpactId {
  /** Share of the substep's path travelled at the hit, 0 to 1. */
  readonly fraction: number;
  /** `exit`: over the tray's rim and out; `limit`: the edge of the simulated domain, never a surface. */
  readonly contact: 'table' | 'pane' | 'rim' | 'exit' | 'limit';
  readonly surfaceId: string | null;
  readonly pointMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
}

export interface SpillDeposit extends ImpactId {
  readonly units: number;
  /** Metres from the surface's origin along its axes. */
  readonly uvMetres: Vec2;
  /** Along the surface's axes; the normal part is lost in the hit. */
  readonly velocityMPerSecond: Vec2;
  consumed: boolean;
}

export interface SpillFlight {
  readonly positionMetres: Vec3;
  readonly velocityMPerSecond: Vec3;
  readonly units: number;
  readonly source: ImpactId;
  readonly surfaceId: string | null;
}

export interface BeadState {
  readonly id: number;
  readonly surfaceId: string;
  readonly uvMetres: Vec2;
  readonly velocityMPerSecond: Vec2;
  readonly units: number;
  readonly stuck: boolean;
}

/** Derived for drawing only: rebuilt at will, never advances time, never counted. */
export interface SpillView {
  readonly surfaceId: string;
  readonly tick: number;
  readonly revision: number;
  readonly heightMetres: Float32Array;
  readonly coverage: Float32Array;
}
