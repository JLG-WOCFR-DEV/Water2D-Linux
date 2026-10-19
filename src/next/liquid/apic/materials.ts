import liquids from '../../content/liquids.json';
import { refusal, success, type Result } from '../../contracts/common';
import type { SceneDoc4 } from '../../scene-v2/types';
import { checkPour, type PourRequest } from '../api';
import type { ApicLayout } from './layout';

/** Stable sidecar ABI: 0 inactive, 1 water, 2 salt water, 3 honey, 4 sunflower oil. The 48-byte particle record and f32 scalar sidecar are separate.
 * Physical values and complete references: content/liquids.json, consulted 2026-10-19.
 * Honey: Frontiers in Soft Matter, Influence of particle fluorination on the stability of honey foam, 2023.
 * Oil: RSC, Oil-in-oil emulsions stabilised solely by solid particles, 2016; CSIC, Sunflower oil obtained by a new
 * device and extraction system using hydrostatic pressing, 2024. No interfacial tension model is implied here.
 */
export const MATERIAL_IDS = ['eau', 'eau-salee', 'miel', 'huile-tournesol'] as const;
export const MATERIALS = MATERIAL_IDS.map(id => {
  const m = liquids.liquids.find(m => m.id === id)!;
  return { id, density: m.densityKgPerM3.value, viscosity: m.viscosityPaSeconds.value };
});
export const materialCode = (id: string): number => MATERIAL_IDS.indexOf(id as typeof MATERIAL_IDS[number]) + 1;
export const particleLitres = (dx: number): number => dx ** 3 / 8 * 1000;
export const particleCapacity = (seed: number, tier: number): number => seed + Math.floor(tier / 2);
/** Symmetric strain at the 3D Nyquist mode: lambda(A)=1+24a, point diagonal=1+8a.
 * Plain Jacobi reaches spectral radius 1 at a=1/8. Half weighting keeps its eigenvalues inside the unit disk.
 * This changes convergence, not mu or the backward-Euler equation.
 */
export function viscosityRelaxation(alpha: number): number { return alpha < 1 / 8 ? 1 : 0.5; }
/** Quantisation is tied to the emitter's start tick. The error is always less than one particle volume. */
export function emittedParticles(rate: number, elapsedTicks: number, dx: number): number {
  return Math.floor(rate * elapsedTicks / (120 * particleLitres(dx)) + 1e-9);
}
export const crossedRim = (y: number, rim: number, margin: number): boolean => y > rim + margin;

export function seedMaterialCodes(scene: SceneDoc4, layout: ApicLayout, seed: Float32Array, capacity: number): Uint32Array {
  const codes = new Uint32Array(capacity);
  for (let i = 0; i < seed.length / 3; i++) {
    const point = [0, 1, 2].map(a => layout.originMetres[a] + seed[i * 3 + a] * layout.dxMetres);
    const region = scene.initialFluidRegions?.find(r => point.every((p, a) => p >= r.bounds.min[a] && p < r.bounds.max[a]));
    codes[i] = materialCode(region?.fluidMaterialId ?? scene.fluidMaterials[0]?.id ?? 'eau') || 1;
  }
  return codes;
}

export interface PourEmitter extends PourRequest { readonly id: string; readonly startTick: number; readonly startIndex: number }
/** One tap at a time: changing its material/position means stop then pour. No hidden wall-clock remainder. */
export class PourClock {
  emitter: PourEmitter | null = null;
  serial = 0;
  constructor(readonly capacity: number, readonly dx: number, public highWater: number) {}
  start(request: PourRequest, tick: number, tank: ApicLayout['tank']): Result<string> {
    const valid = checkPour(request); if (!valid.ok) return valid;
    if (!materialCode(request.materialId)) return refusal('unsupported', 'Unknown APIC material');
    if (request.positionMetres.some((p, a) => p <= tank.min[a] || p >= tank.max[a])) return refusal('invalid-input', 'Tap must be inside the tank');
    if (request.velocityMPerSecond) {
      const speed = Math.hypot(...request.velocityMPerSecond), radius = Math.sqrt(request.rateLitresPerSecond / (1000 * Math.PI * speed));
      const extent = request.velocityMPerSecond.map(v => radius * Math.sqrt(Math.max(0, 1 - (v / speed) ** 2)));
      if (!Number.isFinite(radius) || extent.some((r, a) => request.positionMetres[a] - r <= tank.min[a] || request.positionMetres[a] + r >= tank.max[a])) {
        return refusal('invalid-input', 'Directed nozzle disk must fit inside the tank');
      }
    }
    if (this.emitter) return refusal('busy', 'Stop the active tap first');
    if (this.highWater >= this.capacity) return refusal('budget', 'Particle reservoir exhausted');
    const id = `pour-${++this.serial}`;
    this.emitter = structuredClone({ ...request, positionMetres: [...request.positionMetres], id, startTick: tick, startIndex: this.highWater });
    return success(id);
  }
  stop(id: string): Result<void> {
    if (this.emitter?.id !== id) return refusal('invalid-input', 'Unknown tap');
    this.emitter = null; return success(undefined);
  }
  next(tick: number): { first: number; count: number; emitter: PourEmitter } | null {
    const emitter = this.emitter; if (!emitter) return null;
    const end = Math.min(this.capacity, emitter.startIndex + emittedParticles(emitter.rateLitresPerSecond, tick + 1 - emitter.startTick, this.dx));
    const first = this.highWater; this.highWater = end;
    if (end === this.capacity) this.emitter = null;
    return { first, count: end - first, emitter };
  }
  save() { return structuredClone({ highWater: this.highWater, serial: this.serial, emitter: this.emitter }); }
  restore(state: ReturnType<PourClock['save']>): void { this.highWater = state.highWater; this.serial = state.serial; this.emitter = structuredClone(state.emitter); }
}
