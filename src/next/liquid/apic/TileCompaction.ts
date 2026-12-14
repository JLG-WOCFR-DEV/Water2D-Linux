import shader from './tileCompaction.wgsl?raw';

export interface TileCompactionBuffers {
  readonly phi: GPUBuffer;
  readonly phiB: GPUBuffer;
  readonly cellType: GPUBuffer;
}

export interface TileStats {
  readonly totalTiles: number;
  readonly activeTiles: number;
  readonly evictedTiles: number;
  readonly activeFractionPct: number;
}

const TILE_SIZE = 4;
const SCAN_WG = 256;

/**
 * N5 bounded tile-compaction pass for `redistanceInit` + `redistance`.
 * Uses 4x4x4 tiles (64 threads/workgroup), exact L1<=5 stencil halo dilation (33 neighbours),
 * ascending-index integer prefix sums, indirect workgroup dispatches, and evicted-tile clearing.
 */
export class TileCompaction {
  readonly bDims: readonly [number, number, number];
  readonly tileCount: number;
  readonly scanBlocks: number;
  private readonly owned: GPUBuffer[] = [];
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private readonly groups = new Map<string, GPUBindGroup>();
  private readonly paramsBuf: GPUBuffer;
  private readonly rawMask: GPUBuffer;
  private readonly activeMask: GPUBuffer;
  private readonly prevMask: GPUBuffer;
  private readonly evictMask: GPUBuffer;
  private readonly activePrefix: GPUBuffer;
  private readonly activeBlockSums: GPUBuffer;
  private readonly activeBlockOffsets: GPUBuffer;
  private readonly evictPrefix: GPUBuffer;
  private readonly evictBlockSums: GPUBuffer;
  private readonly evictBlockOffsets: GPUBuffer;
  private readonly activeList: GPUBuffer;
  private readonly evictList: GPUBuffer;
  private readonly activeIndirect: GPUBuffer;
  private readonly evictIndirect: GPUBuffer;

  constructor(
    private readonly device: GPUDevice,
    dims: readonly [number, number, number],
    private readonly buffers: TileCompactionBuffers,
  ) {
    this.bDims = [
      Math.ceil(dims[0] / TILE_SIZE),
      Math.ceil(dims[1] / TILE_SIZE),
      Math.ceil(dims[2] / TILE_SIZE),
    ];
    this.tileCount = this.bDims[0] * this.bDims[1] * this.bDims[2];
    this.scanBlocks = Math.ceil(this.tileCount / SCAN_WG);
    if (this.scanBlocks > SCAN_WG) {
      throw new Error(`TileCompaction supports at most ${SCAN_WG * SCAN_WG} tiles (got ${this.tileCount})`);
    }

    const make = (
      label: string,
      bytes: number,
      usage: GPUBufferUsageFlags = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
    ) => {
      const buf = device.createBuffer({ label: `tileCompact ${label}`, size: Math.max(16, bytes), usage });
      this.owned.push(buf);
      return buf;
    };

    this.paramsBuf = make('params', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(
      this.paramsBuf,
      0,
      new Uint32Array([dims[0], dims[1], dims[2], 0, this.bDims[0], this.bDims[1], this.bDims[2], this.tileCount]),
    );

    const tileBytes = this.tileCount * 4;
    const blockBytes = this.scanBlocks * 4;
    this.rawMask = make('rawMask', tileBytes);
    this.activeMask = make('activeMask', tileBytes);
    this.prevMask = make('prevMask', tileBytes);
    this.evictMask = make('evictMask', tileBytes);
    this.activePrefix = make('activePrefix', tileBytes);
    this.activeBlockSums = make('activeBlockSums', blockBytes);
    this.activeBlockOffsets = make('activeBlockOffsets', blockBytes);
    this.evictPrefix = make('evictPrefix', tileBytes);
    this.evictBlockSums = make('evictBlockSums', blockBytes);
    this.evictBlockOffsets = make('evictBlockOffsets', blockBytes);
    this.activeList = make('activeList', tileBytes);
    this.evictList = make('evictList', tileBytes);
    this.activeIndirect = make(
      'activeIndirect',
      16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC,
    );
    this.evictIndirect = make(
      'evictIndirect',
      16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_SRC,
    );
    this.resetPrevMask();
  }

  /** Marks all tiles previously active so the next pass clears any inactive tile outputs to +PHI_FAR. */
  resetPrevMask(): void {
    const ones = new Uint32Array(this.tileCount);
    ones.fill(1);
    this.device.queue.writeBuffer(this.prevMask, 0, ones);
  }

  async compile(): Promise<void> {
    const module = this.device.createShaderModule({ label: 'N5 tile compaction', code: shader });
    const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (errors.length) throw new Error(errors.map((m) => `${m.lineNum}: ${m.message}`).join('\n'));

    const entries = [
      'markOccupiedTiles',
      'dilateAndDiffTiles',
      'scanTileBlocks',
      'scanTileTotals',
      'scatterTileLists',
      'clearEvictedTiles',
      'redistanceInitTiled',
      'redistanceTiled',
    ] as const;

    for (const entryPoint of entries) {
      this.pipelines.set(
        entryPoint,
        await this.device.createComputePipelineAsync({
          label: `tileCompact ${entryPoint}`,
          layout: 'auto',
          compute: { module, entryPoint },
        }),
      );
    }

    const bind = (entry: string, key: string, slots: Record<number, GPUBuffer>) => {
      this.groups.set(
        key,
        this.device.createBindGroup({
          layout: this.pipelines.get(entry)!.getBindGroupLayout(0),
          entries: Object.entries(slots).map(([binding, buffer]) => ({
            binding: Number(binding),
            resource: { buffer },
          })),
        }),
      );
    };

    const { phi, phiB, cellType } = this.buffers;
    bind('markOccupiedTiles', 'mark', { 0: this.paramsBuf, 1: phi, 3: cellType, 4: this.rawMask });
    bind('dilateAndDiffTiles', 'dilate', {
      0: this.paramsBuf,
      4: this.rawMask,
      5: this.activeMask,
      6: this.prevMask,
      7: this.evictMask,
    });
    bind('scanTileBlocks', 'scanBlocks', {
      0: this.paramsBuf,
      5: this.activeMask,
      7: this.evictMask,
      8: this.activePrefix,
      9: this.activeBlockSums,
      11: this.evictPrefix,
      12: this.evictBlockSums,
    });
    bind('scanTileTotals', 'scanTotals', {
      0: this.paramsBuf,
      9: this.activeBlockSums,
      10: this.activeBlockOffsets,
      12: this.evictBlockSums,
      13: this.evictBlockOffsets,
      16: this.activeIndirect,
      17: this.evictIndirect,
    });
    bind('scatterTileLists', 'scatter', {
      0: this.paramsBuf,
      5: this.activeMask,
      7: this.evictMask,
      8: this.activePrefix,
      10: this.activeBlockOffsets,
      11: this.evictPrefix,
      13: this.evictBlockOffsets,
      14: this.activeList,
      15: this.evictList,
    });
    bind('clearEvictedTiles', 'clearEvicted', {
      0: this.paramsBuf,
      2: phi,
      15: this.evictList,
      18: phiB,
    });
    // levelSet wrote to phi -> redistanceInit reads phi, writes phiB (exact match with ApicSim3d!)
    bind('redistanceInitTiled', 'init', {
      0: this.paramsBuf,
      1: phi,
      2: phiB,
      3: cellType,
      14: this.activeList,
    });
    // Pass 0 (AB): reads phiB, writes phi; Pass 1 (BA): reads phi, writes phiB; ... (even count ends in phi!)
    bind('redistanceTiled', 'ab', {
      0: this.paramsBuf,
      1: phiB,
      2: phi,
      3: cellType,
      14: this.activeList,
    });
    bind('redistanceTiled', 'ba', {
      0: this.paramsBuf,
      1: phi,
      2: phiB,
      3: cellType,
      14: this.activeList,
    });
  }

  encode(
    encoder: GPUCommandEncoder,
    passes: number,
    timing?: (label: string) => GPUComputePassTimestampWrites | undefined,
  ): void {
    const runDirect = (label: string, entry: string, key: string, x: number) => {
      const pass = encoder.beginComputePass({
        label,
        ...(timing ? { timestampWrites: timing(label) } : {}),
      });
      pass.setPipeline(this.pipelines.get(entry)!);
      pass.setBindGroup(0, this.groups.get(key)!);
      pass.dispatchWorkgroups(x);
      pass.end();
    };
    const runIndirect = (label: string, entry: string, key: string, indirect: GPUBuffer) => {
      const pass = encoder.beginComputePass({
        label,
        ...(timing ? { timestampWrites: timing(label) } : {}),
      });
      pass.setPipeline(this.pipelines.get(entry)!);
      pass.setBindGroup(0, this.groups.get(key)!);
      pass.dispatchWorkgroupsIndirect(indirect, 0);
      pass.end();
    };

    if (!timing) {
      // Unprofiled hot path: fuse all tile-compaction and redistance dispatches into one compute pass.
      const pass = encoder.beginComputePass({ label: 'tileCompact redistance' });
      pass.setPipeline(this.pipelines.get('markOccupiedTiles')!);
      pass.setBindGroup(0, this.groups.get('mark')!);
      pass.dispatchWorkgroups(this.tileCount);

      pass.setPipeline(this.pipelines.get('dilateAndDiffTiles')!);
      pass.setBindGroup(0, this.groups.get('dilate')!);
      pass.dispatchWorkgroups(Math.ceil(this.tileCount / 64));

      pass.setPipeline(this.pipelines.get('scanTileBlocks')!);
      pass.setBindGroup(0, this.groups.get('scanBlocks')!);
      pass.dispatchWorkgroups(this.scanBlocks);

      pass.setPipeline(this.pipelines.get('scanTileTotals')!);
      pass.setBindGroup(0, this.groups.get('scanTotals')!);
      pass.dispatchWorkgroups(1);

      pass.setPipeline(this.pipelines.get('scatterTileLists')!);
      pass.setBindGroup(0, this.groups.get('scatter')!);
      pass.dispatchWorkgroups(Math.ceil(this.tileCount / 64));

      pass.setPipeline(this.pipelines.get('clearEvictedTiles')!);
      pass.setBindGroup(0, this.groups.get('clearEvicted')!);
      pass.dispatchWorkgroupsIndirect(this.evictIndirect, 0);

      pass.setPipeline(this.pipelines.get('redistanceInitTiled')!);
      pass.setBindGroup(0, this.groups.get('init')!);
      pass.dispatchWorkgroupsIndirect(this.activeIndirect, 0);

      pass.setPipeline(this.pipelines.get('redistanceTiled')!);
      for (let i = 0; i < passes; i++) {
        pass.setBindGroup(0, this.groups.get(i % 2 === 0 ? 'ab' : 'ba')!);
        pass.dispatchWorkgroupsIndirect(this.activeIndirect, 0);
      }
      pass.end();
      return;
    }

    runDirect('tileCompact.mark', 'markOccupiedTiles', 'mark', this.tileCount);
    runDirect('tileCompact.dilate', 'dilateAndDiffTiles', 'dilate', Math.ceil(this.tileCount / 64));
    runDirect('tileCompact.scan', 'scanTileBlocks', 'scanBlocks', this.scanBlocks);
    runDirect('tileCompact.totals', 'scanTileTotals', 'scanTotals', 1);
    runDirect('tileCompact.scatter', 'scatterTileLists', 'scatter', Math.ceil(this.tileCount / 64));
    runIndirect('tileCompact.clearEvicted', 'clearEvictedTiles', 'clearEvicted', this.evictIndirect);
    runIndirect('redistanceInit', 'redistanceInitTiled', 'init', this.activeIndirect);
    for (let i = 0; i < passes; i++) {
      runIndirect('redistance', 'redistanceTiled', i % 2 === 0 ? 'ab' : 'ba', this.activeIndirect);
    }
  }

  async readStats(): Promise<TileStats> {
    const staging = this.device.createBuffer({
      label: 'tileCompact stats readback',
      size: 32,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const enc = this.device.createCommandEncoder({ label: 'tileCompact stats copy' });
      enc.copyBufferToBuffer(this.activeIndirect, 0, staging, 0, 16);
      enc.copyBufferToBuffer(this.evictIndirect, 0, staging, 16, 16);
      this.device.queue.submit([enc.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const data = new Uint32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      const activeTiles = data[0];
      const evictedTiles = data[4];
      return {
        totalTiles: this.tileCount,
        activeTiles,
        evictedTiles,
        activeFractionPct: Number(((100 * activeTiles) / Math.max(1, this.tileCount)).toFixed(1)),
      };
    } finally {
      staging.destroy();
    }
  }

  dispose(): void {
    this.owned.forEach((b) => b.destroy());
    this.owned.length = 0;
  }
}
