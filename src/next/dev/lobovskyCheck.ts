import { LOBOVSKY, lobovskyScene } from '../content/scenes/flowScenes';
import { ApicSim3d, QUANTUM_SECONDS } from '../liquid/apic/ApicSim3d';
import { APIC_LIMITS, PARTICLES_PER_CELL, type ApicLayout, type ApicTier } from '../liquid/apic/layout';
import { SNAPSHOT_PARTICLE_STRIDE_BYTES } from '../liquid/apic/particleLayout';
import { percentile } from '../liquid/spike/scenes';
import { take } from './timeCheck';

/**
 * Dam break against a wall, H = 300 mm: Lobovský et al. 2014 (source in content/scenes/flowScenes.ts, LOBOVSKY).
 * What Martin & Moyce cannot judge: the impact on the far wall, the run-up, the plunging breaker falling back.
 * Pressures are P* = P / (rho g H), times t* = t sqrt(g / H), t = 0 at release.
 *
 * Reference values, all for H = 300 mm, 100 runs:
 * - Table 2 p.23: peak pressure per wall sensor (median, 2.5 and 97.5 percentiles, mbar). Sensors on the centre line at
 *   3, 15, 30 and 80 mm above the bed; 2L at 15 mm, 37.5 mm off the centre line (Fig. 3 p.7). 4.2 mm sensing diameter.
 * - Table 1 p.18: mean front speed along the dry bed for t* > 1, v / sqrt(g H) = 1.56.
 * - Fig. 20 p.25 (read off the figure, not tabulated): sensor 1 rises steeply at t* = 2.40 to 2.48 for all 100 runs.
 *   Their clock starts when the gate starts rising (median removal 0.069 s = 0.39 t*); ours at an instant release.
 * - Text p.31: sensor 4 occurrence t* ~ 2.8; a mild rise at t* ~ 6 when the plunging breaker hits the underlying water
 *   (also visible on all sensors in Fig. 17 p.24, a typical run).
 *
 * Wall pressure: the export of the solver's projected pressure (Pa, f16), in the column of cells touching the impact
 * wall, bilinear in y and z over liquid cells only (as the probe). The particle budget is snapped so that the wall
 * lies on a grid plane: the cell centre is then dx/2 from the wall, where the wall-normal pressure gradient vanishes
 * (no normal velocity at a still wall), so no extrapolation is applied. One sample per quantum: the experiment's rise
 * time at sensor 1 is 1.5–4.5 ms (§5.1.2 p.26), below a 1/120 s quantum; `?quantum=480` samples every 2.1 ms.
 */
const MBAR = 100;
export const LOBOVSKY_SENSORS = [
  { id: '1', yM: 0.003, zM: 0, medianMbar: 91.44, p975Mbar: 130.98, p025Mbar: 75.06 },
  { id: '2', yM: 0.015, zM: 0, medianMbar: 57.49, p975Mbar: 63.31, p025Mbar: 53.26 },
  { id: '3', yM: 0.03, zM: 0, medianMbar: 43.76, p975Mbar: 49.62, p025Mbar: 39.79 },
  { id: '4', yM: 0.08, zM: 0, medianMbar: 30.15, p975Mbar: 36.32, p025Mbar: 24.18 },
  { id: '2L', yM: 0.015, zM: -0.0375, medianMbar: 56.3, p975Mbar: 63.0, p025Mbar: 51.23 },
] as const;
const FRONT_SPEED = 1.56;
const IMPACT_T = { min: 2.4, max: 2.48 };
const END_T = 7.5;
/** Impact and run-up, before the water falls back from the wall (Fig. 17 p.24). */
const IMPACT_WINDOW_T = 4;

function halfToFloat(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1,
    exponent = (bits >> 10) & 0x1f,
    fraction = bits & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/** Budget whose dx puts the impact wall on a grid plane, nearest to the request and within the APIC limit. */
export function lobovskyBudget(requested: number): number {
  const volume = LOBOVSKY.reservoirM * LOBOVSKY.heightM * LOBOVSKY.widthM,
    budget = (cells: number) => Math.round((volume * PARTICLES_PER_CELL) / (LOBOVSKY.lengthM / cells) ** 3);
  let cells = Math.round(LOBOVSKY.lengthM / Math.cbrt((volume * PARTICLES_PER_CELL) / requested));
  while (budget(cells) > APIC_LIMITS.maxParticles) cells--;
  return budget(cells);
}

/** First time the series crosses `level` upwards, linear between samples; null if never. */
function crossing(times: number[], values: (number | null)[], level: number): number | null {
  for (let i = 1; i < times.length; i++) {
    const a = values[i - 1] ?? 0,
      b = values[i] ?? 0;
    if (a < level && b >= level) return times[i - 1] + ((level - a) / (b - a)) * (times[i] - times[i - 1]);
  }
  return null;
}
const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);
const median = (values: number[]) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Connected surge front along the bed from the reservoir (m), ignoring isolated spray droplets ahead of the bulk.
 * Takes the transverse median over interior z cells and the lowest two interior bed rows, stopping at the first dry
 * crossing (`phi >= 0`) from the left wall.
 */
export function connectedFrontFromPhi(phi: Float32Array, layout: ApicLayout): number {
  const [nx, ny, nz] = layout.dims;
  const dx = layout.dxMetres;
  const xStart = Math.ceil(layout.lo[0]);
  const xEnd = Math.min(nx - 1, Math.floor(layout.hi[0]) - 1);
  const y0 = Math.ceil(layout.lo[1]);
  const y1 = Math.min(ny - 1, y0 + 1);
  const z0 = Math.ceil(layout.lo[2]);
  const z1 = Math.min(nz - 1, Math.floor(layout.hi[2]) - 1);
  let lastX = layout.originMetres[0] + (xStart + 0.5) * dx;
  let lastPhi = -1;
  for (let i = xStart; i <= xEnd; i++) {
    const vals: number[] = [];
    for (let k = z0; k <= z1; k++) {
      const a = phi[i + nx * (y0 + ny * k)];
      const b = phi[i + nx * (y1 + ny * k)];
      vals.push(Math.min(a, b));
    }
    const v = median(vals);
    const xM = layout.originMetres[0] + (i + 0.5) * dx;
    if (i > xStart && v >= 0 && lastPhi < 0) {
      return lastX + ((xM - lastX) * -lastPhi) / (v - lastPhi);
    }
    if (i === xStart && v >= 0) return layout.tank.min[0];
    lastX = xM;
    lastPhi = v;
  }
  return layout.tank.max[0];
}

/**
 * Connected water runup height along the far impact wall (m), stopping at the first dry cell (`phi >= 0`) above the
 * bed so isolated drops splashed to the ceiling never skew the maximum runup.
 */
export function connectedWallRunupFromPhi(phi: Float32Array, layout: ApicLayout): number {
  const [nx, ny, nz] = layout.dims;
  const dx = layout.dxMetres;
  const wallCell = Math.min(nx - 1, Math.max(0, Math.round(layout.hi[0]) - 1));
  const yStart = Math.ceil(layout.lo[1]);
  const yEnd = Math.min(ny - 1, Math.floor(layout.hi[1]) - 1);
  const z0 = Math.ceil(layout.lo[2]);
  const z1 = Math.min(nz - 1, Math.floor(layout.hi[2]) - 1);
  let lastY = layout.tank.min[1];
  let lastPhi = 1;
  for (let j = yStart; j <= yEnd; j++) {
    const vals: number[] = [];
    for (let k = z0; k <= z1; k++) vals.push(phi[wallCell + nx * (j + ny * k)]);
    const v = median(vals);
    const yM = layout.originMetres[1] + (j + 0.5) * dx;
    if (j === yStart) {
      if (v >= 0) return 0;
      lastY = yM;
      lastPhi = v;
      continue;
    }
    if (v >= 0 && lastPhi < 0) {
      return lastY + ((yM - lastY) * -lastPhi) / (v - lastPhi);
    }
    lastY = yM;
    lastPhi = v;
  }
  return lastPhi < 0 ? layout.tank.max[1] : 0;
}

export async function lobovskyCheck(device: GPUDevice, requestedTier: ApicTier) {
  const scene = lobovskyScene(),
    tier = { ...requestedTier, targetParticles: lobovskyBudget(requestedTier.targetParticles) },
    sim = take(await ApicSim3d.create(device, scene, tier)),
    initialCount = sim.count;
  const g = 9.81,
    H = LOBOVSKY.heightM,
    rho = scene.fluidMaterials[0].densityKgPerM3,
    rhoGH = rho * g * H,
    tStar = (seconds: number) => seconds * Math.sqrt(g / H),
    quantum = tier.quantumSeconds ?? QUANTUM_SECONDS,
    quanta = Math.ceil(END_T / tStar(quantum));
  const { dxMetres: dx, originMetres: origin, hi } = sim.layout,
    view = sim.pressureView(),
    [, ny, nz] = view.dims,
    wallCell = Math.round(hi[0]) - 1,
    wallOffGridCells = Math.abs(hi[0] - Math.round(hi[0])),
    rows = Math.min(ny, Math.ceil((0.1 - origin[1]) / dx) + 2),
    slabBytes = 256 * rows * nz;
  // Bilinear weights of each sensor over the copied (y, z) slab of the wall column.
  const taps = LOBOVSKY_SENSORS.map((sensor) => {
    const u = [(sensor.yM - origin[1]) / dx - 0.5, (sensor.zM - origin[2]) / dx - 0.5],
      j = Math.floor(u[0]),
      k = Math.floor(u[1]),
      ty = u[0] - j,
      tz = u[1] - k;
    return [
      [j, k, (1 - ty) * (1 - tz)],
      [j + 1, k, ty * (1 - tz)],
      [j, k + 1, (1 - ty) * tz],
      [j + 1, k + 1, ty * tz],
    ].filter(([jj, kk, w]) => w > 0 && jj >= 0 && jj < rows && kk >= 0 && kk < nz) as [number, number, number][];
  });
  const times: number[] = [],
    pressures: (number | null)[][] = LOBOVSKY_SENSORS.map(() => []),
    front: { tStar: number; xM: number; connectedXM: number }[] = [],
    wallRunup: { tStar: number; heightM: number; heightOverH: number }[] = [];
  let nonFinite = 0,
    q = 0;
  const readFrontAndWall = async () => {
    const [snap, cellPhi] = await Promise.all([sim.snapshot(), sim.readCellPhi()]);
    const p = new Float32Array(snap.particles),
      stride = SNAPSHOT_PARTICLE_STRIDE_BYTES / 4,
      xs = new Float32Array(sim.count);
    for (let i = 0; i < sim.count; i++) xs[i] = origin[0] + p[i * stride] * dx;
    const t = tStar(q * quantum);
    front.push({ tStar: t, xM: percentile(xs, 0.999), connectedXM: connectedFrontFromPhi(cellPhi, sim.layout) });
    const heightM = connectedWallRunupFromPhi(cellPhi, sim.layout);
    wallRunup.push({ tStar: t, heightM, heightOverH: heightM / H });
  };
  const readWallRunup = async () => {
    const cellPhi = await sim.readCellPhi();
    const heightM = connectedWallRunupFromPhi(cellPhi, sim.layout);
    wallRunup.push({ tStar: tStar(q * quantum), heightM, heightOverH: heightM / H });
  };
  try {
    await readFrontAndWall();
    while (q < quanta) {
      // Front every 3 quanta until it reaches the wall, then wall pressure + connected runup every 15 quanta.
      const frontPhase = !front.length || front[front.length - 1].xM < LOBOVSKY.lengthM - 2 * dx,
        batch = Math.min(frontPhase ? 3 : 15, quanta - q),
        staging = device.createBuffer({
          label: 'lobovsky wall pressure',
          size: slabBytes * batch,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
      for (let b = 0; b < batch; b++) {
        const encoder = device.createCommandEncoder();
        sim.encodeQuanta(encoder, 1);
        sim.encodePressureExport(encoder);
        encoder.copyTextureToBuffer(
          { texture: view.texture, origin: [wallCell, 0, 0] },
          { buffer: staging, offset: slabBytes * b, bytesPerRow: 256, rowsPerImage: rows },
          [1, rows, nz],
        );
        device.queue.submit([encoder.finish()]);
      }
      await staging.mapAsync(GPUMapMode.READ);
      const texels = new Uint16Array(staging.getMappedRange().slice(0));
      staging.unmap();
      staging.destroy();
      for (let b = 0; b < batch; b++) {
        times.push(tStar((q + b + 1) * quantum));
        taps.forEach((tap, s) => {
          let pressure = 0,
            liquid = 0;
          for (const [j, k, w] of tap) {
            const at = (slabBytes * b + 256 * (j + rows * k)) / 2,
              pa = halfToFloat(texels[at]),
              share = halfToFloat(texels[at + 1]);
            if (!Number.isFinite(pa)) nonFinite++;
            pressure += w * share * pa;
            liquid += w * share;
          }
          pressures[s].push(liquid > 0.5 ? pressure / liquid / rhoGH : null);
        });
      }
      q += batch;
      if (frontPhase) await readFrontAndWall();
      else await readWallRunup();
    }
    const sensors = LOBOVSKY_SENSORS.map((sensor, s) => {
      const series = pressures[s],
        peakIndex = series.reduce<number>((best, v, i) => ((v ?? -Infinity) > (series[best] ?? -Infinity) ? i : best), 0),
        peak = series[peakIndex] ?? 0,
        median = (sensor.medianMbar * MBAR) / rhoGH,
        low = (sensor.p025Mbar * MBAR) / rhoGH,
        high = (sensor.p975Mbar * MBAR) / rhoGH,
        window = (a: number, b: number) =>
          mean(series.filter((v, i) => times[i] >= a && times[i] <= b).map((v) => v ?? 0)),
        impactWindow = series.map((v, i) => (times[i] <= IMPACT_WINDOW_T ? (v ?? 0) : 0)),
        impactIndex = impactWindow.reduce((best, v, i) => (v > impactWindow[best] ? i : best), 0),
        breaker = series.map((v, i) => (times[i] >= 5.5 && times[i] <= 7 ? (v ?? 0) : -Infinity)),
        breakerIndex = breaker.reduce((best, v, i) => (v > breaker[best] ? i : best), 0),
        plateau = window(3.5, 5.5),
        breakerMean = window(5.8, 6.6);
      return {
        id: sensor.id,
        heightMm: sensor.yM * 1000,
        offCentreMm: sensor.zM * 1000,
        peak,
        peakTStar: times[peakIndex],
        reference: { median, p025: low, p975: high },
        peakOverMedian: peak / median,
        withinExperimentalBand: peak >= low && peak <= high,
        impactPeak: impactWindow[impactIndex],
        impactPeakTStar: times[impactIndex],
        onsetTStar: crossing(times, series, 0.25),
        plateau35to55: plateau,
        breaker58to66: breakerMean,
        breakerMax: breaker[breakerIndex],
        breakerMaxTStar: times[breakerIndex],
        breakerRise: plateau && breakerMean !== null ? breakerMean / plateau : null,
      };
    });
    // Occurrence: sensor 1 starts its steep rise (P* >= .25) before t* = 4. Front speed for 1 <= t* <= impact - .4
    // (Table 1 uses t* > 1, up to the wall).
    const impactTStar = crossing(
        times.filter((t) => t <= IMPACT_WINDOW_T),
        pressures[0].filter((_, i) => times[i] <= IMPACT_WINDOW_T),
        0.25,
      ),
      fit = front.filter((f) => f.tStar >= 1 && f.tStar <= (impactTStar ?? END_T) - 0.4),
      speed =
        fit.length >= 3
          ? (() => {
              const mt = mean(fit.map((f) => f.tStar))!,
                mx = mean(fit.map((f) => f.xM))!,
                slope =
                  fit.reduce((s, f) => s + (f.tStar - mt) * (f.xM - mx), 0) /
                  fit.reduce((s, f) => s + (f.tStar - mt) ** 2, 0);
              return slope / H; // x/H per t*, that is v / sqrt(g H)
            })()
          : null;
    const maxRunup = wallRunup.reduce<(typeof wallRunup)[number] | null>(
      (best, row) => (row.heightM > (best?.heightM ?? 0) ? row : best),
      null,
    );
    const s1 = sensors[0];
    const events = {
      samplingQuantumSeconds: quantum,
      arrival:
        impactTStar === null
          ? null
          : {
              tStar: impactTStar,
              sensor: '1' as const,
              note: '3 mm sensor lies below one cell at Standard/High; release is instantaneous (no 0.39 t* gate lift)',
            },
      maxRunup:
        maxRunup && maxRunup.heightM > 0
          ? { tStar: maxRunup.tStar, heightM: maxRunup.heightM, heightOverH: maxRunup.heightOverH }
          : null,
      secondaryImpact:
        s1 && s1.breakerRise !== null && s1.breakerRise > 1.05
          ? {
              tStar: s1.breakerMaxTStar,
              sensor: '1' as const,
              peakPStar: s1.breakerMax,
              riseOverPlateau: s1.breakerRise,
            }
          : null,
    };
    const massConserved = sim.count === initialCount;
    return {
      passed: massConserved && nonFinite === 0 && impactTStar !== null && wallOffGridCells < 1e-3,
      massConserved,
      nonFinite,
      particles: sim.count,
      requestedParticles: requestedTier.targetParticles,
      dxMetres: dx,
      dims: sim.layout.dims,
      quantumSeconds: quantum,
      substepsPerQuantum: tier.substepsPerQuantum,
      wallOffGridCells,
      rhoGHPa: rhoGH,
      events,
      impact: {
        tStar: impactTStar,
        // The bulk of the wave, not a thin precursor tongue on the bed: sensor 2 (15 mm) reaches P* = 1.
        bulkTStar: crossing(
          times.filter((t) => t <= IMPACT_WINDOW_T),
          pressures[1].filter((_, i) => times[i] <= IMPACT_WINDOW_T),
          1,
        ),
        reference: IMPACT_T,
        referenceNote:
          'Fig. 20 read off the figure; experiment clock starts at gate motion (median removal 0.39 t*), ours at release',
      },
      frontSpeed: { measured: speed, reference: FRONT_SPEED, points: fit.length },
      frontAt: [1, 2].map((t) => ({
        tStar: t,
        xOverH: (() => {
          const near = front.reduce((best, f) => (Math.abs(f.tStar - t) < Math.abs(best.tStar - t) ? f : best));
          return Math.abs(near.tStar - t) < 0.1 ? (near.xM - LOBOVSKY.reservoirM) / H : null; // from the gate, as Fig. 12
        })(),
      })),
      sensors,
      protocol:
        'Lobovsky et al. 2014 H=300mm; wall column of cells, bilinear (y,z) over liquid cells, f16 export; peak = max per quantum over t*<=7.5, impactPeak over t*<=4; onset P*>=.25; impact = sensor 1 onset before t*=4; breakerRise = mean P* 5.8-6.6 / 3.5-5.5; no time shift',
      front,
      wallRunup,
      samples: times.map((t, i) => ({ tStar: t, p: pressures.map((series) => series[i]) })),
    };
  } finally {
    sim.dispose();
  }
}
