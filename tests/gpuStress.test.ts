import { describe, expect, it } from 'vitest';
import {
  GPU_STRESS_MINIMUM_DURATION_MS,
  createGpuStressReport,
} from '../scripts/gpuStressCore.mjs';

const environment = {
  browser: '151.0.7922.173',
  executable: '/usr/bin/chromium',
  headed: true,
  software: false,
  adapter: { vendor: 'nvidia', architecture: 'pascal' },
};

const health = (frameCount: number, extra = {}) => ({
  ready: true,
  frameCount,
  particleCount: 12_000,
  paused: false,
  hidden: false,
  fatalGpuError: null,
  rendererError: null,
  simulationError: null,
  ...extra,
});

const validInput = () => ({
  startedAt: 0,
  endedAt: GPU_STRESS_MINIMUM_DURATION_MS,
  targetDurationMs: GPU_STRESS_MINIMUM_DURATION_MS,
  environment,
  particleCount: 12_000,
  checkpoints: [
    { elapsedMs: 0, health: health(10) },
    { elapsedMs: 600_000, health: health(30_000) },
    { elapsedMs: GPU_STRESS_MINIMUM_DURATION_MS, health: health(60_000) },
  ],
});

describe('stress GPU continu', () => {
  it('valide 20 minutes actives sans erreur ni device loss', () => {
    const report = createGpuStressReport(validInput());
    expect(report.decision.passed).toBe(true);
    expect(report.scene).toMatchObject({
      id: 'stress-3d-pbf',
      durationMs: 1_200_000,
      frames: 59_990,
      deviceLosses: 0,
    });
  });

  it('marque explicitement un aperçu court comme non canonique', () => {
    const input = validInput();
    input.endedAt = 10_000;
    input.targetDurationMs = 10_000;
    const report = createGpuStressReport(input);
    expect(report.decision.passed).toBe(false);
    expect(report.decision.gates.canonicalTarget).toBe(false);
    expect(report.decision.reasons.join(' ')).toContain('1200000');
  });

  it('refuse une simulation figée même si la durée murale est atteinte', () => {
    const input = validInput();
    input.checkpoints[2].health = health(30_000);
    const report = createGpuStressReport(input);
    expect(report.decision.gates.frameProgress).toBe(false);
    expect(report.decision.reasons.join(' ')).toContain('bloqué');
  });

  it('ignore un checkpoint final quasi simultané', () => {
    const input = validInput();
    input.checkpoints.push({
      elapsedMs: GPU_STRESS_MINIMUM_DURATION_MS + 2,
      health: health(60_000),
    });
    const report = createGpuStressReport(input);
    expect(report.decision.gates.frameProgress).toBe(true);
  });

  it('refuse une perte de device ou une page masquée', () => {
    const input = validInput();
    input.checkpoints[2].health = health(60_000, {
      hidden: true,
      fatalGpuError: 'device lost: unknown',
    });
    const report = createGpuStressReport(input);
    expect(report.decision.gates.deviceLossFree).toBe(false);
    expect(report.decision.gates.runtimeClean).toBe(false);
  });
});
