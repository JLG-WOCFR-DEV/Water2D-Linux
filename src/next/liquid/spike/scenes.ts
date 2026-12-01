/** V2-04 spike scenes and physical metrics. Pure CPU code, SI units unless stated. */

export const GRAVITY = 9.81;
export const PARTICLES_PER_CELL = 8;
export const GUARD_CELLS = 3;

export interface Box {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}
export interface SpikeScene {
  readonly id: 'rest' | 'slosh' | 'dam';
  readonly tank: readonly [number, number, number]; // interior size, metres
  /** Fluid occupancy test in metres, tank-relative. */
  readonly fluid: (x: number, y: number, z: number) => boolean;
  readonly fluidVolumeM3: number;
  readonly seconds: number;
  readonly sampleEveryQuanta: number;
}

const TANK: readonly [number, number, number] = [0.4, 0.3, 0.1];
export const SLOSH = { depth: 0.1, amplitude: 0.01 } as const;
export const DAM = { width: 0.1, height: 0.2 } as const;

export function spikeScene(id: SpikeScene['id'], restSeconds = 60): SpikeScene {
  const [L, , W] = TANK;
  if (id === 'rest')
    return {
      id,
      tank: TANK,
      fluid: (_x, y) => y < 0.1,
      fluidVolumeM3: L * 0.1 * W,
      seconds: restSeconds,
      sampleEveryQuanta: 60,
    };
  if (id === 'slosh')
    return {
      id,
      tank: TANK,
      seconds: 5,
      sampleEveryQuanta: 2,
      fluid: (x, y) => y < SLOSH.depth + SLOSH.amplitude * Math.cos((Math.PI * x) / L),
      fluidVolumeM3: L * SLOSH.depth * W, // the cosine integrates to zero over the tank length
    };
  return {
    id,
    tank: TANK,
    seconds: 0.4,
    sampleEveryQuanta: 1,
    fluid: (x, y) => x < DAM.width && y < DAM.height,
    fluidVolumeM3: DAM.width * DAM.height * W,
  };
}

/** Cell size giving PARTICLES_PER_CELL particles per cell for the requested particle budget. */
export function cellSizeFor(scene: SpikeScene, particles: number): number {
  return Math.cbrt((scene.fluidVolumeM3 * PARTICLES_PER_CELL) / particles);
}

export interface GridLayout {
  readonly dx: number;
  readonly dims: readonly [number, number, number];
  readonly lo: readonly [number, number, number];
  readonly hi: readonly [number, number, number];
}
export function gridLayout(scene: SpikeScene, dx: number): GridLayout {
  const cells = scene.tank.map((size) => size / dx) as [number, number, number];
  const dims = cells.map((c) => Math.ceil(c) + 2 * GUARD_CELLS) as [number, number, number];
  const lo = [GUARD_CELLS, GUARD_CELLS, GUARD_CELLS] as const;
  const hi = cells.map((c) => GUARD_CELLS + c) as [number, number, number];
  return { dx, dims, lo, hi };
}

/** Deterministic stratified seeding: 2×2×2 jittered samples per cell. Positions in cells. */
export function seedParticles(scene: SpikeScene, layout: GridLayout): Float32Array {
  const out: number[] = [];
  let state = 0x9e3779b9;
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 1_000_000) / 1_000_000;
  };
  // cover partial cells at the far walls too: the tank is rarely a whole number of cells wide
  const cells = layout.hi.map((h, a) => Math.ceil(h - layout.lo[a]));
  for (let k = 0; k < cells[2]; k++)
    for (let j = 0; j < cells[1]; j++)
      for (let i = 0; i < cells[0]; i++) {
        for (let s = 0; s < 8; s++) {
          const local = [
            (s & 1) * 0.5 + 0.1 + 0.3 * random(),
            ((s >> 1) & 1) * 0.5 + 0.1 + 0.3 * random(),
            ((s >> 2) & 1) * 0.5 + 0.1 + 0.3 * random(),
          ];
          const x = (i + local[0]) * layout.dx,
            y = (j + local[1]) * layout.dx,
            z = (k + local[2]) * layout.dx;
          if (x >= scene.tank[0] || y >= scene.tank[1] || z >= scene.tank[2] || !scene.fluid(x, y, z))
            continue;
          out.push(layout.lo[0] + i + local[0], layout.lo[1] + j + local[1], layout.lo[2] + k + local[2]);
        }
      }
  return new Float32Array(out);
}

/** First sloshing mode of a rectangular tank, linear theory: ω² = g k tanh(k h), k = π/L. */
export function sloshPeriod(lengthM: number, depthM: number, g = GRAVITY): number {
  const k = Math.PI / lengthM;
  return (2 * Math.PI) / Math.sqrt(g * k * Math.tanh(k * depthM));
}

/** Mean period from linear-interpolated zero crossings of a signal with its mean removed. */
export function zeroCrossingPeriod(times: readonly number[], values: readonly number[]): number | null {
  if (times.length !== values.length || times.length < 3) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const crossings: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1] - mean,
      b = values[i] - mean;
    if (a * b < 0 || (a === 0 && b !== 0))
      crossings.push(times[i - 1] + (times[i] - times[i - 1]) * (a / (a - b)));
  }
  if (crossings.length < 3) return null;
  return (2 * (crossings.at(-1)! - crossings[0])) / (crossings.length - 1);
}

/**
 * Martin & Moyce (1952), square-section column n² = 2: dimensionless front Z = z/a against
 * T = t·sqrt(2g/a). Transcribed from secondary tables (e.g. Koshizuka & Oka 1996); verify before
 * quoting outside this spike.
 */
export const MARTIN_MOYCE: readonly (readonly [number, number])[] = [
  [0.41, 1.11],
  [0.84, 1.22],
  [1.19, 1.44],
  [1.43, 1.67],
  [1.63, 1.89],
  [1.83, 2.11],
  [1.98, 2.33],
  [2.2, 2.56],
  [2.32, 2.78],
  [2.51, 3.0],
  [2.65, 3.22],
  [2.83, 3.44],
  [2.98, 3.67],
  [3.11, 3.89],
];

export function interpolate(table: readonly (readonly [number, number])[], x: number): number | null {
  if (x < table[0][0] || x > table.at(-1)![0]) return null;
  for (let i = 1; i < table.length; i++) {
    const [x0, y0] = table[i - 1],
      [x1, y1] = table[i];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return null;
}

/** Maximum relative error of the simulated front against Martin & Moyce for T ≤ maxT. */
export function damBreakError(
  times: readonly number[],
  frontsM: readonly number[],
  a = DAM.width,
  maxT = 2.5,
  g = GRAVITY,
): { maxRelativeError: number | null; points: number } {
  let worst: number | null = null,
    points = 0;
  for (let i = 0; i < times.length; i++) {
    const T = times[i] * Math.sqrt((2 * g) / a);
    if (T > maxT) continue;
    const reference = interpolate(MARTIN_MOYCE, T);
    if (reference === null) continue;
    const error = Math.abs(frontsM[i] / a - reference) / reference;
    worst = worst === null ? error : Math.max(worst, error);
    points++;
  }
  return { maxRelativeError: worst, points };
}

export function percentile(values: ArrayLike<number>, q: number): number {
  const sorted = Float64Array.from(values).sort();
  if (!sorted.length) return Number.NaN;
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position),
    high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}
