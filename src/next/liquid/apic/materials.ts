import liquids from '../../content/liquids.json';
import { refusal, success, type Result } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import { checkPour, LIQUID_LIMITS, type JetDescriptor, type PourRequest } from '../api';
import type { Vec3 } from '../../contracts/common';
import type { ApicLayout } from './layout';

/** Stable sidecar ABI: 0 inactive, 1 water, 2 salt water, 3 honey, 4 sunflower oil. The 64-byte particle record and f32 scalar sidecar are separate.
 * Physical values and complete references: content/liquids.json, consulted 2026-10-19.
 * Honey: Frontiers in Soft Matter, Influence of particle fluorination on the stability of honey foam, 2023.
 * Oil: RSC, Oil-in-oil emulsions stabilised solely by solid particles, 2016; CSIC, Sunflower oil obtained by a new
 * device and extraction system using hydrostatic pressing, 2024. No interfacial tension model is implied here.
 */
export const MATERIAL_IDS = ['eau', 'eau-salee', 'miel', 'huile-tournesol'] as const;
export const MATERIALS = MATERIAL_IDS.map((id) => {
  const m = liquids.liquids.find((m) => m.id === id)!;
  return { id, density: m.densityKgPerM3.value, viscosity: m.viscosityPaSeconds.value };
});
export const materialCode = (id: string): number =>
  MATERIAL_IDS.indexOf(id as (typeof MATERIAL_IDS)[number]) + 1;
export const particleLitres = (dx: number): number => (dx ** 3 / 8) * 1000;
/** Room for the water poured in: what the scene's taps hold, else half as much again as the quality asks for. */
export const particleCapacity = (seed: number, tier: number, poured?: { litres: number; dx: number }): number =>
  seed + (poured ? Math.round(poured.litres / particleLitres(poured.dx)) : Math.floor(tier / 2));
/** Symmetric strain at the 3D Nyquist mode: lambda(A)=1+24a, point diagonal=1+8a.
 * Plain Jacobi reaches spectral radius 1 at a=1/8. Half weighting keeps its eigenvalues inside the unit disk.
 * This changes convergence, not mu or the backward-Euler equation.
 */
export function viscosityRelaxation(alpha: number): number {
  return alpha < 1 / 8 ? 1 : 0.5;
}
/** Quantisation is tied to the emitter's start tick. The error is always less than one particle volume. */
export function emittedParticles(
  rate: number,
  elapsedTicks: number,
  dx: number,
  quantumSeconds = 1 / 120,
): number {
  return Math.floor((rate * elapsedTicks * quantumSeconds) / particleLitres(dx) + 1e-9);
}
export const crossedRim = (y: number, rim: number, margin: number): boolean => y > rim + margin;

export function seedMaterialCodes(
  scene: SceneDoc4,
  layout: ApicLayout,
  seed: Float32Array,
  capacity: number,
): Uint32Array {
  const codes = new Uint32Array(capacity);
  for (let i = 0; i < seed.length / 3; i++) {
    const point = [0, 1, 2].map((a) => layout.originMetres[a] + seed[i * 3 + a] * layout.dxMetres);
    const region = scene.initialFluidRegions?.find((r) =>
      point.every((p, a) => p >= r.bounds.min[a] && p < r.bounds.max[a]),
    );
    codes[i] = materialCode(region?.fluidMaterialId ?? scene.fluidMaterials[0]?.id ?? 'eau') || 1;
  }
  return codes;
}

export interface PourEmitter extends PourRequest {
  readonly id: string;
  readonly startTick: number;
  readonly startIndex: number;
  emitted: number;
}
/**
 * A tap or a spout, not a directed nozzle: within 10° of straight down. Such a pour is not lit: light is guided along a
 * jet that curves, as Colladon's does. Lit, the spouts of Jets de Torricelli made a glowing white block over the
 * reservoir (O1, 10 December).
 */
export const isVerticalPour = (v: readonly number[]) =>
  v[1] < 0 && Math.hypot(v[0], v[2]) <= Math.tan(Math.PI / 18) * -v[1];
/** Stable nozzle/tap description in SI. The default tap retains the P7 one-centimetre nozzle fall. */
export function jetDescriptor(id: string, request: PourRequest, active = true): JetDescriptor {
  const velocity = request.velocityMPerSecond ?? [0, -Math.sqrt(2 * 9.81 * 0.01), 0],
    speed = Math.hypot(...velocity);
  return {
    id,
    positionMetres: [...request.positionMetres],
    direction: velocity.map((v) => v / speed) as unknown as Vec3,
    velocityMPerSecond: [...velocity] as Vec3,
    radiusMetres: Math.sqrt(request.rateLitresPerSecond / (1000 * Math.PI * speed)),
    active,
  };
}
/** Maximum flow rate one recirculating emitter may ask of the drains in a single tick (litres/s, independent of grid resolution). */
export const PUMP_MAX_RATE_LPS = LIQUID_LIMITS.pour.rateLitresPerSecond.max;
/** Per-tick particle cap for one recirculating emitter, scaled to its physical flow limit and bounded by scene capacity. */
export function pumpTickLimit(dx: number, quantumSeconds: number, capacity: number): number {
  return Math.min(
    capacity,
    Math.max(1, Math.ceil((PUMP_MAX_RATE_LPS * quantumSeconds) / particleLitres(dx))),
  );
}
/** Four tick-quantised emitters, allocated in start order in one monotone shared reservoir.
 * Fontaine: in a `recirculating` scene (one with drains) they are fed by the drains instead (`pump.wgsl`): `first` is
 * then a rank among the particles found in the drains at that tick, and the reservoir is never touched. */
export class PourClock {
  emitters: PourEmitter[] = [];
  get emitter(): PourEmitter | null {
    return this.emitters[0] ?? null;
  }
  serial = 0;
  constructor(
    readonly capacity: number,
    readonly dx: number,
    public highWater: number,
    readonly recirculating = false,
    readonly quantumSeconds = 1 / 120,
  ) {}
  /** `tank`: where water may be let out, the air over a round vessel's rim included. */
  start(request: PourRequest, tick: number, tank: ApicLayout['tank']): Result<string> {
    const valid = checkPour(request);
    if (!valid.ok) return valid;
    if (!materialCode(request.materialId)) return refusal('unsupported', 'Unknown APIC material');
    if (request.positionMetres.some((p, a) => p <= tank.min[a] || p >= tank.max[a]))
      return refusal('invalid-input', 'Tap must be inside the tank');
    if (request.velocityMPerSecond) {
      const speed = Math.hypot(...request.velocityMPerSecond),
        radius = Math.sqrt(request.rateLitresPerSecond / (1000 * Math.PI * speed));
      const extent = request.velocityMPerSecond.map(
        (v) => radius * Math.sqrt(Math.max(0, 1 - (v / speed) ** 2)),
      );
      if (
        !Number.isFinite(radius) ||
        extent.some(
          (r, a) =>
            request.positionMetres[a] - r <= tank.min[a] || request.positionMetres[a] + r >= tank.max[a],
        )
      ) {
        return refusal('invalid-input', 'Directed nozzle disk must fit inside the tank');
      }
    }
    if (this.emitters.length >= LIQUID_LIMITS.pour.maxEmitters)
      return refusal('busy', 'At most four active emitters');
    if (!this.recirculating && this.highWater >= this.capacity)
      return refusal('budget', 'Particle reservoir exhausted');
    const id = `pour-${++this.serial}`;
    this.emitters.push(
      structuredClone({
        ...request,
        positionMetres: [...request.positionMetres],
        id,
        startTick: tick,
        startIndex: this.highWater,
        emitted: 0,
      }),
    );
    return success(id);
  }
  stop(id: string): Result<void> {
    const index = this.emitters.findIndex((emitter) => emitter.id === id);
    if (index < 0) return refusal('invalid-input', 'Unknown tap');
    this.emitters.splice(index, 1);
    return success(undefined);
  }
  next(tick: number): { first: number; count: number; emitter: PourEmitter } | null {
    return this.nextAll(tick)[0] ?? null;
  }
  nextAll(tick: number): { first: number; count: number; emitter: PourEmitter }[] {
    const result = [];
    if (this.recirculating) {
      let rank = 0;
      for (const emitter of this.emitters) {
        const desired = emittedParticles(
          emitter.rateLitresPerSecond,
          tick + 1 - emitter.startTick,
          this.dx,
          this.quantumSeconds,
        );
        const limit = pumpTickLimit(this.dx, this.quantumSeconds, this.capacity);
        const count = Math.min(limit, Math.max(0, desired - emitter.emitted));
        emitter.emitted = desired; // a starved or capped tick is not made up later
        result.push({ first: rank, count, emitter });
        rank += count;
      }
      return result;
    }
    for (const emitter of this.emitters) {
      const desired = emittedParticles(
        emitter.rateLitresPerSecond,
        tick + 1 - emitter.startTick,
        this.dx,
        this.quantumSeconds,
      );
      const first = this.highWater,
        count = Math.min(this.capacity - first, Math.max(0, desired - emitter.emitted));
      this.highWater += count;
      emitter.emitted += count;
      result.push({ first, count, emitter });
    }
    if (this.highWater === this.capacity) this.emitters = [];
    return result;
  }
  save() {
    return structuredClone({ highWater: this.highWater, serial: this.serial, emitters: this.emitters });
  }
  restore(state: ReturnType<PourClock['save']>): void {
    this.highWater = state.highWater;
    this.serial = state.serial;
    this.emitters = structuredClone(state.emitters);
  }
}
