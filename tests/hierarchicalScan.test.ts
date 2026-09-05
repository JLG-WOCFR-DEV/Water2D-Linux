import { describe, expect, it } from 'vitest';
import {
  GRID_CELL_SOFT_MAX_3D,
  GRID_SCAN_BLOCK_SIZE,
  ALIVE_HIERARCHICAL_THRESHOLD_3D,
  boxScaleForParticleCount3D,
  hierarchicalScanPlan,
  maxGridCells3D,
  spawnCapacity3D
} from '../src/sim3d';
import {
  kGridReorderA,
  kGridReorderB,
  kAliveFinalize,
  kAliveFlags,
  kGridScan,
  kGridScanSubgroup,
  kGridScanAdd,
  kGridScanFinalize
} from '../src/wgsl3d';

describe('plan du scan hiérarchique 3D', () => {
  it('reste sur un niveau jusqu’à 512 cellules', () => {
    expect(GRID_SCAN_BLOCK_SIZE).toBe(512);
    expect(hierarchicalScanPlan(1)).toEqual([{ count: 1, blockCount: 1 }]);
    expect(hierarchicalScanPlan(512)).toEqual([{ count: 512, blockCount: 1 }]);
  });

  it('ajoute les niveaux nécessaires au-delà de l’ancienne limite', () => {
    expect(hierarchicalScanPlan(16_384)).toEqual([
      { count: 16_384, blockCount: 32 },
      { count: 32, blockCount: 1 }
    ]);
    expect(hierarchicalScanPlan(GRID_CELL_SOFT_MAX_3D)).toEqual([
      { count: 1_048_576, blockCount: 2048 },
      { count: 2048, blockCount: 4 },
      { count: 4, blockCount: 1 }
    ]);
  });

  it('couvre la compaction 100 k en deux niveaux sans changer le repli produit', () => {
    expect(ALIVE_HIERARCHICAL_THRESHOLD_3D).toBe(32_768);
    expect(hierarchicalScanPlan(100_000)).toEqual([
      { count: 100_000, blockCount: 196 },
      { count: 196, blockCount: 1 }
    ]);
  });

  it('gère exactement le passage d’un bloc à deux', () => {
    expect(hierarchicalScanPlan(513)).toEqual([
      { count: 513, blockCount: 2 },
      { count: 2, blockCount: 1 }
    ]);
  });

  it('refuse les tailles non représentables', () => {
    for (const count of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER]){
      expect(() => hierarchicalScanPlan(count)).toThrow(RangeError);
    }
  });
});

describe('domaine de montée en charge 3D', () => {
  it('conserve le bac produit et atteint 100 k sans changer l espacement', () => {
    expect(spawnCapacity3D(1)).toBe(11_492);
    const scale = boxScaleForParticleCount3D(100_000, 100_000);
    expect(scale).toBeGreaterThan(1.9);
    expect(scale).toBeLessThanOrEqual(2.2);
    expect(spawnCapacity3D(scale)).toBeGreaterThanOrEqual(100_000);
  });

  it('ne grossit pas le domaine pour une charge produit', () => {
    expect(boxScaleForParticleCount3D(6_000, 12_000)).toBe(1);
  });
});

describe('limites du scan hiérarchique 3D', () => {
  it('applique le plafond mémoire explicite sur un adaptateur large', () => {
    expect(maxGridCells3D({
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupsPerDimension: 65_535
    })).toBe(GRID_CELL_SOFT_MAX_3D);
  });

  it('réserve la sentinelle de gstart dans la limite de buffer', () => {
    expect(maxGridCells3D({
      maxStorageBufferBindingSize: (16_384 + 1) * 4,
      maxBufferSize: 1_000_000,
      maxComputeWorkgroupsPerDimension: 65_535
    })).toBe(16_384);
  });

  it('borne aussi les passes un-item-par-invocation', () => {
    expect(maxGridCells3D({
      maxStorageBufferBindingSize: 128 * 1024 * 1024,
      maxBufferSize: 256 * 1024 * 1024,
      maxComputeWorkgroupsPerDimension: 64
    })).toBe(16_384);
  });
});

describe('kernels du scan hiérarchique 3D', () => {
  it('scanne un bloc par workgroup et publie les sommes de blocs', () => {
    expect(kGridScan).toContain('var<workgroup> part : array<u32, 512>');
    expect(kGridScan).toContain('@builtin(workgroup_id) wid');
    expect(kGridScan).toContain('blockSums[wid.x] = part[511]');
    expect(kGridScan).not.toContain('P.gw * P.gh * P.gz');
  });

  it('offre une variante subgroup optionnelle à deux barrières', () => {
    expect(kGridScanSubgroup).toContain('enable subgroups;');
    expect(kGridScanSubgroup).toContain('subgroupExclusiveAdd(pairValue)');
    expect(kGridScanSubgroup).toContain('subgroupAdd(pairValue)');
    expect(kGridScanSubgroup.match(/workgroupBarrier\(\)/g)).toHaveLength(2);
    expect(kGridScanSubgroup).toContain('dst[hi] = prefix + loValue');
  });

  it('propage les offsets parents par bloc de 512', () => {
    expect(kGridScanAdd).toContain('let block = i / 512u');
    expect(kGridScanAdd).toContain('data[i] += offsets[block]');
  });

  it('initialise les curseurs et la sentinelle après propagation', () => {
    expect(kGridScanFinalize).toContain('gcur[i] = gstart[i]');
    expect(kGridScanFinalize).toContain('gstart[count] = total');
    expect(kGridScanFinalize).toContain('atomicStore(&counters[1], total)');
  });

  it('transforme alive en drapeaux puis publie le total et les émissions', () => {
    expect(kAliveFlags).toContain('flags[i] = select(0u, 1u, alive[i] != 0u)');
    expect(kAliveFinalize).toContain('aliveDst[n - 1u] + flags[n - 1u]');
    expect(kAliveFinalize).toContain('atomicStore(&counters[5], live)');
    expect(kAliveFinalize).toContain('min(live + P.emitN, CAPC)');
  });

  it('réordonne physiquement tous les canaux et rend sidx identitaire', () => {
    expect(kGridReorderA).toContain('let activeN = min(P.N, gstart[nCells])');
    expect(kGridReorderA).toContain('pvSorted[i] = pv[src]');
    expect(kGridReorderA).toContain('qqSorted[i] = qq[src]');
    expect(kGridReorderA).toContain('aliveSorted[i] = 1u');
    expect(kGridReorderB).toContain('velSorted[i] = velBuf[src]');
    expect(kGridReorderB).toContain('qvSorted[i] = qv[src]');
    expect(kGridReorderB).toContain('sidx[i] = i');
  });

  it('reste compatible avec la limite WebGPU minimale de 8 buffers storage', () => {
    const storageBindings = (shader: string) =>
      (shader.match(/var<storage,/g) ?? []).length;
    expect(storageBindings(kGridReorderA)).toBeLessThanOrEqual(7);
    expect(storageBindings(kGridReorderB)).toBeLessThanOrEqual(7);
  });
});
