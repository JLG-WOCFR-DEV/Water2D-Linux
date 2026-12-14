import { describe, expect, it } from 'vitest';
import {
  buildLockDraft,
  measureOpeningTransfer,
  validateCircuitDraft,
  validateCircuitDraftAcrossTiers,
  validateCircuitScene,
  type CircuitOpeningSpec,
} from '../src/next/liquid/apic/circuit';
import { TIERS } from '../src/next/liquid/apic/layout';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../src/next/liquid/apic/particleLayout';
import { parseSceneDoc4, serializeSceneDoc4 } from '../src/next/scene-v2/codec';
import { params } from '../src/next/params';

describe('N6 circuit validator (buildLockDraft, validateCircuitDraft, validateCircuitScene)', () => {
  it('snaps a 2-compartment lock onto grid planes, verifies passage & compartment volumes, and round-trips through SceneDoc4', () => {
    const draft = buildLockDraft({
      partitionXMetres: 0,
      partitionThicknessMetres: 0.02,
      openingBottomMetres: 0,
      openingHeightMetres: 0.032,
      openingDepthMetres: 0.064,
      leftLevelMetres: 0.16,
      rightLevelMetres: 0.06,
    });

    const report = validateCircuitDraft(draft, TIERS.default);
    expect(report.refusals).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.scene).not.toBeNull();
    expect(report.layout).not.toBeNull();
    expect(report.passageResolved).toBe(true);
    expect(report.passageOpenCells).toBeGreaterThan(0);
    expect(report.pieces).toHaveLength(3); // back, front, lintel
    for (const p of report.pieces) {
      expect(p.sizeCells[0]).toBeGreaterThanOrEqual(2);
      expect(p.sizeCells[1]).toBeGreaterThanOrEqual(2);
      expect(p.sizeCells[2]).toBeGreaterThanOrEqual(2);
      // Faces lie strictly on layout grid planes (originMetres + k * dx)
      for (let a = 0; a < 3; a++) {
        expect(p.boundsMetres.min[a]).toBeCloseTo(
          report.layout!.originMetres[a] + p.cellMin[a] * report.layout!.dxMetres,
          9,
        );
        expect(p.boundsMetres.max[a]).toBeCloseTo(
          report.layout!.originMetres[a] + p.cellMax[a] * report.layout!.dxMetres,
          9,
        );
      }
    }
    expect(report.compartments).toHaveLength(2);
    expect(report.compartments[0].initialWaterLitres).toBeGreaterThan(report.compartments[1].initialWaterLitres);

    // Serialize -> parse -> revalidate on import
    const serialized = serializeSceneDoc4(report.scene!, params);
    expect(serialized.ok).toBe(true);
    const parsed = parseSceneDoc4(serialized.ok ? serialized.value : '', params);
    expect(parsed.ok).toBe(true);
    const imported = validateCircuitScene(parsed.ok ? parsed.value : report.scene!, TIERS.default, {
      compartments: draft.compartments,
      opening: draft.opening,
    });
    expect(imported.ok).toBe(true);
    expect(imported.passageResolved).toBe(true);
  });

  it('detects grid-plane snapping oscillation and refuses with both incompatible dimensions', () => {
    // A large submerged block whose left face crosses a half-cell rounding boundary creates a true 2-cycle:
    // larger dx -> face rounds down -> wider solid -> less free water -> smaller dx -> face rounds up -> narrower solid -> larger dx.
    const base = buildLockDraft({
      partitionThicknessMetres: 0.02,
      openingHeightMetres: 0.04,
      leftLevelMetres: 0.16,
      rightLevelMetres: 0.16,
    });
    let found = null as ReturnType<typeof validateCircuitDraft> | null;
    for (let step = 0; step < 80; step++) {
      const xMin = -0.14 + step * 0.00025;
      const candidate = validateCircuitDraft(
        {
          ...base,
          boxes: [
            ...base.boxes,
            { id: 'bloc-oscillant', bounds: { min: [xMin, 0, -0.064], max: [xMin + 0.09, 0.16, 0.064] } },
          ],
        },
        TIERS.default,
      );
      if (candidate.oscillation) {
        found = candidate;
        break;
      }
    }
    expect(found).not.toBeNull();
    expect(found!.ok).toBe(false);
    expect(found!.refusals.some((r) => r.code === 'oscillation')).toBe(true);
    expect(found!.oscillation!.first.dxMetres).not.toBeCloseTo(found!.oscillation!.second.dxMetres, 6);
  });

  it('reports per-piece refusals for thin walls, >8 boxes, blocked passages, blocked emitters/drains, and quality differences', () => {
    // 1) Thin wall at Standard (12 mm < 2 * dx ~ 16 mm) passes at High (dx ~ 5 mm -> 2 dx ~ 10 mm)
    const thinLock = buildLockDraft({
      partitionThicknessMetres: 0.012,
      openingHeightMetres: 0.032,
      leftLevelMetres: 0.16,
      rightLevelMetres: 0.06,
    });
    const across = validateCircuitDraftAcrossTiers(thinLock, {
      default: TIERS.default,
      high: TIERS.high,
    });
    expect(across.default.ok).toBe(false);
    expect(across.default.refusals.some((r) => r.code === 'thin-wall')).toBe(true);
    expect(across.high.refusals).toEqual([]);
    expect(across.high.ok).toBe(true);

    // 2) Blocked passage (full-height solid partition with 0 opening)
    const blocked = buildLockDraft({
      partitionThicknessMetres: 0.02,
      openingHeightMetres: 0,
      leftLevelMetres: 0.16,
      rightLevelMetres: 0.06,
    });
    const blockedReport = validateCircuitDraft(blocked, TIERS.default);
    expect(blockedReport.ok).toBe(false);
    expect(blockedReport.passageResolved).toBe(false);
    expect(blockedReport.refusals.some((r) => r.code === 'blocked-passage')).toBe(true);

    // 3) >8 boxes refused
    const base = buildLockDraft({
      partitionThicknessMetres: 0.02,
      openingHeightMetres: 0.04,
      leftLevelMetres: 0.16,
      rightLevelMetres: 0.06,
    });
    const nineBoxes = Array.from({ length: 9 }, (_, i) => ({
      id: `box-${i}`,
      bounds: { min: [-0.01, 0.05, -0.02] as const, max: [0.01, 0.09, 0.02] as const },
    }));
    const tooMany = validateCircuitDraft({ ...base, boxes: nineBoxes }, TIERS.default);
    expect(tooMany.ok).toBe(false);
    expect(tooMany.refusals.some((r) => r.code === 'too-many-boxes' && r.pieceId === 'box-8')).toBe(true);

    // 4) Blocked emitter inside the lintel wall
    const blockedEmitter = validateCircuitDraft(
      {
        ...base,
        emitters: [
          {
            id: 'nozzle-in-wall',
            bounds: { min: [-0.005, 0.14, -0.005], max: [0.005, 0.16, 0.005] },
            fluidMaterialId: 'eau',
            massKgPerSecond: 0.1,
            velocityMPerSecond: [0, -0.3, 0],
            dyeConcentration: 0,
            colorLinear: [0, 0, 0, 0],
            enabled: true,
          },
        ],
      },
      TIERS.default,
    );
    expect(blockedEmitter.ok).toBe(false);
    expect(
      blockedEmitter.refusals.some((r) => r.code === 'blocked-emitter' && r.pieceId === 'nozzle-in-wall'),
    ).toBe(true);
  });

  it('measures clean opening transfer, isolates ambiguous & pump-teleport crossings, and matches compartment volume delta', () => {
    const dx = 0.01;
    const layout = {
      dxMetres: dx,
      dims: [36, 28, 16] as const,
      lo: [2, 2, 2] as const,
      hi: [34, 26, 14] as const,
      originMetres: [-0.18, -0.02, -0.08] as const,
      tank: { min: [-0.16, 0, -0.06] as const, max: [0.16, 0.24, 0.06] as const },
    };
    const opening: CircuitOpeningSpec = {
      axis: 0,
      planeMetres: 0,
      bounds: { min: [-0.01, 0, -0.02], max: [0.01, 0.04, 0.02] },
    };

    // 6 particles (cell coordinates -> metres via origin + cell * dx):
    // 0: clean forward (-0.01 -> +0.01) through y=0.02, z=0
    // 1: clean forward (-0.01 -> +0.01) through y=0.02, z=0
    // 2: clean backward (+0.01 -> -0.01) through y=0.02, z=0
    // 3: ambiguous forward (-0.01 -> +0.01) OVER the partition at y=0.20 (outside opening y <= 0.04!)
    // 4: pump teleport (-0.12 -> +0.12, dist = 0.24 m > maxStep 0.08 m)
    // 5: stays on left side (-0.05 -> -0.04)
    const pairs: Array<[[number, number, number], [number, number, number]]> = [
      [[-0.01, 0.02, 0], [0.01, 0.02, 0]],
      [[-0.01, 0.02, 0], [0.01, 0.02, 0]],
      [[0.01, 0.02, 0], [-0.01, 0.02, 0]],
      [[-0.01, 0.2, 0], [0.01, 0.2, 0]],
      [[-0.12, 0.02, 0], [0.12, 0.02, 0]],
      [[-0.05, 0.02, 0], [-0.04, 0.02, 0]],
    ];

    const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
    const b0 = new ArrayBuffer(pairs.length * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const b1 = new ArrayBuffer(pairs.length * SNAPSHOT_PARTICLE_STRIDE_BYTES);
    const f0 = new Float32Array(b0);
    const f1 = new Float32Array(b1);
    pairs.forEach(([p0, p1], i) => {
      for (let a = 0; a < 3; a++) {
        f0[i * stride + a] = (p0[a] - layout.originMetres[a]) / dx;
        f1[i * stride + a] = (p1[a] - layout.originMetres[a]) / dx;
      }
    });

    const flow = measureOpeningTransfer(b0, b1, layout, opening, 0.05);
    expect(flow.forwardCount).toBe(2);
    expect(flow.backwardCount).toBe(1);
    expect(flow.netCount).toBe(1);
    expect(flow.ambiguousForwardCount).toBe(1);
    expect(flow.ambiguousBackwardCount).toBe(0);
    expect(flow.recirculationForwardCount).toBe(1);
    expect(flow.recirculationBackwardCount).toBe(0);
    expect(flow.volumeCheckDiscrepancyLitres).toBeCloseTo(0, 12);
    expect(flow.netFlowLitresPerSecond).toBeCloseTo((1 * flow.particleLitres) / 0.05, 10);
  });
});
