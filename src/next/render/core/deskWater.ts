import type { Vec3 } from '../../contracts/common';

/**
 * A5: water on the four outer vertical glass faces of a desk aquarium (liquid/apic/spillGlass.ts), read directly by
 * water/14-desk-water.wgsl and water/04-bodies.wgsl without any extra texture.
 */
export interface GlassWaterView {
  /** u32 per glass cell: units of water. */
  readonly volume: GPUBuffer;
  /** u32 per glass cell: bits 0..14 wet trail dampness; 16..31 glow light. */
  readonly shown: GPUBuffer;
  readonly outerLo: Vec3;
  readonly outerHi: Vec3;
  readonly cellMetres: number;
  readonly nuZ: number;
  readonly nuX: number;
  readonly nv: number;
}

/**
 * G1a: the water spilled on the desk, as its owner counts it (liquid/apic/spillObserver.ts SpillTransfer), for
 * water/14-desk-water.wgsl. The source owns the buffers; the renderer only reads them, so that the puddle drawn is the
 * one counted.
 */
export interface DeskWaterView {
  /** u32 per cell: units of water. */
  readonly volume: GPUBuffer;
  /** u32 per cell (spillGlow.wgsl): bit 0 where the desk is covered; 1 to 15, how damp the wood is; 16 to 31, the light of its water. */
  readonly blocked: GPUBuffer;
  /** 32 bytes per slot (spillTransfer.wgsl Flight): the drops between the tray and the desk. */
  readonly flights: GPUBuffer;
  readonly flightSlots: number;
  /** x and z of the grid's corner, in the scene's frame. */
  readonly originMetres: readonly [number, number];
  readonly cellMetres: number;
  readonly dims: readonly [number, number];
  /** Height one unit makes in one cell. */
  readonly unitMetres: number;
  /** A5: outer vertical glass faces, when the scene has four rectangular glass panes. */
  readonly glass?: GlassWaterView | null;
}
