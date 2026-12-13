import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import type { ApicTier } from '../liquid/apic/layout';
import { fixedBoxes, fixedDistance } from '../liquid/apic/fixedObstacles';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../liquid/apic/particleLayout';
import { plageScene, PLAGE_PROFILE, PLAGE_PULSES } from '../content/scenes/plageScene';
import { advance, take } from './timeCheck';
import { midFlumeHeight } from './forcesCheck';
import {
  plageShoreline,
  plageRunupReference,
  plageNonbreakingLimit,
  plageSwashSummary,
  PLAGE_RUNUP_TOLERANCE,
} from './plageMetrics';

/** P18: ?scenario=plage&counts=65536 (or 32768); ?scenario=plage-breaking is qualitative only.
 * Fresh scene per stroke; 2s settling, 2.8s observation, every quantum. Incident H is read at x=.45m
 * before t=1.2s (return reflection excluded). R is bed elevation above the AUTHORED still level,
 * without subtracting the measured rest shoreline or fitting either H or R to the reference.
 */
export async function plageCheck(device: GPUDevice, tier: ApicTier, breaking = false) {
  const { depthMetres: depth, toeXMetres: toe, slope, gaugeXMetres: gaugeX } = PLAGE_PROFILE;
  const quantum = tier.quantumSeconds ?? QUANTUM_SECONDS;
  const settleTicks = Math.round(2 / quantum);
  const observationTicks = Math.round(4 / quantum);
  const pulses = breaking
    ? [PLAGE_PULSES.strong]
    : [0.045, 0.0525, 0.06].map((strokeMetres) => ({ strokeMetres, durationSeconds: 0.8 }));
  const results = [];
  for (const pulse of pulses) {
    const sim = take(await ApicSim3d.create(device, plageScene, tier));
    try {
      await advance(device, sim, settleTicks);
      const initialPhi = await sim.readCellPhi(),
        initialShore = plageShoreline(initialPhi, sim.layout);
      const restGauge = midFlumeHeight(initialPhi, sim, gaugeX),
        count = sim.count,
        boxes = take(fixedBoxes(plageScene.colliders, sim.layout));
      const samples = [],
        dx = sim.layout.dxMetres,
        stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4;
      let maxH = 0,
        maxY = initialShore.y,
        bounded = initialShore.bounded,
        penetrations = 0,
        nonFinite = 0,
        minDistance = Infinity;
      let peak: Float32Array | null = null,
        maxMccowan = 0,
        firstMccowan: number | null = null;
      take(sim.pulseWaveMaker(pulse));
      for (let tick = 1; tick <= observationTicks; tick++) {
        await advance(device, sim, 1);
        const phi = await sim.readCellPhi(),
          shore = plageShoreline(phi, sim.layout),
          gauge = midFlumeHeight(phi, sim, gaugeX),
          seconds = tick * quantum;
        if (seconds <= 1.2) maxH = Math.max(maxH, gauge - restGauge);
        const higher = shore.y > maxY;
        maxY = Math.max(maxY, shore.y);
        bounded ||= shore.bounded;
        let indicator = 0;
        // McCowan, On the solitary wave, Philosophical Magazine 32(194), 1891, pp.45–58,
        // https://doi.org/10.1080/14786449108621390 (accessed 2026-10-23).
        // eta/h ~ .78 is qualitative; exclude still depths below three cells.
        if (breaking)
          for (let x = toe; x < 1.17; x += dx) {
            const h = depth - slope * (x - toe);
            if (h < 3 * dx) continue;
            indicator = Math.max(indicator, Math.max(0, midFlumeHeight(phi, sim, x) - depth) / h);
          }
        const stronger = indicator > maxMccowan;
        maxMccowan = Math.max(maxMccowan, indicator);
        if (firstMccowan === null && indicator >= 0.78) firstMccowan = tick;
        const state = await sim.snapshot(),
          particles = new Float32Array(state.particles);
        for (const buffer of [state.particles, state.pressure])
          for (const value of new Float32Array(buffer)) if (!Number.isFinite(value)) nonFinite++;
        if (breaking ? stronger : higher) peak = particles;
        for (let i = 0; i < sim.count; i++) {
          const distance = fixedDistance(boxes, particles.subarray(i * stride, i * stride + 3)) * dx;
          minDistance = Math.min(minDistance, distance);
          if (distance < -1e-7) penetrations++;
        }
        if (sim.count !== count) throw new Error('Plage particle mass changed');
        samples.push({
          tick,
          seconds,
          gauge,
          indicator,
          shore: { x: shore.x, y: shore.y, bounded: shore.bounded },
        });
        if (tick % 60 === 0)
          window.__apicProgress = { scenario: breaking ? 'plage-breaking' : 'plage', pulse, tick };
      }
      const HoverD = maxH / depth,
        RoverD = (maxY - depth) / depth;
      const reference = breaking ? null : plageRunupReference(HoverD),
        error = reference === null ? null : RoverD / reference - 1;
      const swash = plageSwashSummary(samples, initialShore.y, dx);
      const row = {
        ...pulse,
        dxMetres: dx,
        quantumSeconds: quantum,
        count,
        restGauge,
        initialShore,
        HoverD,
        RoverD,
        reference,
        error,
        shorelineRiseOverD: (maxY - initialShore.y) / depth,
        swash,
        nonBreaking: HoverD < plageNonbreakingLimit,
        maxMccowan,
        firstMccowan,
        tolerance: breaking ? null : PLAGE_RUNUP_TOLERANCE,
        bounded,
        penetrations,
        nonFinite,
        minDistanceMetres: minDistance,
        samples,
        passed:
          !bounded &&
          !penetrations &&
          !nonFinite &&
          samples.length === observationTicks &&
          (breaking ||
            (HoverD > 0 &&
              HoverD < plageNonbreakingLimit &&
              error !== null &&
              Math.abs(error) <= PLAGE_RUNUP_TOLERANCE)),
      };
      results.push(row);
      if (peak) drawPeak(peak, sim, { ...pulse, HoverD, RoverD });
    } finally {
      sim.dispose();
    }
  }
  return {
    passed: results.every((row) => row.passed),
    qualitativeOnly: breaking,
    protocol: {
      settleTicks,
      observationTicks,
      quantumSeconds: quantum,
      gaugeXMetres: gaugeX,
      incidentWindowSeconds: 1.2,
      shorelineProbeCells: 0.25,
      tolerance: breaking ? null : PLAGE_RUNUP_TOLERANCE,
      nonbreakingLimit: plageNonbreakingLimit,
    },
    results,
  };
}

/** Diagnostic cross-section only; no product renderer or new user-facing control. */
function drawPeak(
  particles: Float32Array,
  sim: ApicSim3d,
  label: { strokeMetres: number; durationSeconds: number; HoverD: number; RoverD: number },
) {
  const canvas = document.createElement('canvas');
  canvas.width = 1400;
  canvas.height = 250;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f8f8f5';
  c.fillRect(0, 0, 1400, 250);
  const scale = 840,
    left = 20,
    bottom = 230,
    { toeXMetres: toe, slope, lengthMetres: length, depthMetres: depth } = PLAGE_PROFILE;
  c.fillStyle = '#ccb98b';
  c.beginPath();
  c.moveTo(left + toe * scale, bottom);
  c.lineTo(left + length * scale, bottom - slope * (length - toe) * scale);
  c.lineTo(left + length * scale, bottom);
  c.fill();
  c.strokeStyle = '#777';
  c.beginPath();
  c.moveTo(left, bottom - depth * scale);
  c.lineTo(left + length * scale, bottom - depth * scale);
  c.stroke();
  c.fillStyle = '#1686b5';
  const stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4,
    dx = sim.layout.dxMetres;
  for (let i = 0; i < sim.count; i++) {
    const x = sim.layout.originMetres[0] + particles[i * stride] * dx,
      y = sim.layout.originMetres[1] + particles[i * stride + 1] * dx;
    const z = sim.layout.originMetres[2] + particles[i * stride + 2] * dx;
    if (Math.abs(z) > dx) continue;
    c.fillRect(left + x * scale, bottom - y * scale, 1.5, 1.5);
  }
  c.fillStyle = '#222';
  c.fillText(
    `S=${label.strokeMetres}m, T=${label.durationSeconds}s, H/d=${label.HoverD.toFixed(4)}, R/d=${label.RoverD.toFixed(4)}`,
    20,
    20,
  );
  document.body.append(canvas);
}
