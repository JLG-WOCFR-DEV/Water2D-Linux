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
}
