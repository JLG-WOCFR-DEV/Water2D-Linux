import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import { debordementScene } from '../src/next/content/scenes/debordementScene';
import type { Vec3 } from '../src/next/contracts/common';
import { spillTraceShader } from '../src/next/liquid/apic/spillObserver';
import {
  CONTACT_SKIN,
  candidateOf,
  encodeSpillGeometry,
  firstHit,
  onFreeFloor,
  packHit,
  RECORD_WORDS,
  SPILL_COUNTERS,
  SPILL_GEOMETRY_BYTES,
  spillGeometry,
  unpackHit,
} from '../src/next/liquid/spill/impacts';
import { tableSurface } from '../src/next/liquid/spill/surface';
import { random } from './spillHarness';

const DX = 0.0072;
const read = (path: string) => readFileSync(path, 'utf8');
const value = <T>(result: { ok: true; value: T } | { ok: false; detail: string }): T => {
  if (!result.ok) throw new Error(result.detail);
  return result.value;
};
const pilot = aquariumTableScene('large');
// The solver's own layout puts the tank a few cells inside its grid; any origin must do.
const grid = { originMetres: [-0.2376, -0.0216, -0.2016] as Vec3, dxMetres: DX };
const g = value(spillGeometry(pilot, grid));
const cells = (x: number, y: number, z: number): Vec3 =>
  [x, y, z].map((v, a) => (v - grid.originMetres[a]) / DX) as unknown as Vec3;
const path = (a: [number, number, number], b: [number, number, number]) =>
  firstHit(g, cells(...a), cells(...b));
const id = (surface: number) => g.boxes[surface].id;

describe('Where spilled water lands (lot 2)', () => {
  it('reads the container, the tray and its rims from the scene', () => {
    const metres = (v: readonly number[], axes: number[]) =>
      v.map((c, i) => +(grid.originMetres[axes[i]] + c * DX).toFixed(4));
    expect(metres(g.outerLo, [0, 1, 2])).toEqual([-0.1226, 0, -0.0866]);
    expect(metres(g.outerHi, [0, 1, 2])).toEqual([0.1226, 0.1082, 0.0866]);
    expect(metres(g.trayLo, [0, 2])).toEqual([-0.1942, -0.1582]);
    expect(metres(g.trayHi, [0, 2])).toEqual([0.1942, 0.1582]);
    expect(metres([g.trayTop], [1])).toEqual([0.029]);
    expect(g.boxes.map((box) => box.kind).sort()).toEqual([
      ...Array(4).fill('glass'),
      ...Array(4).fill('rim'),
    ]);
    expect(value(spillGeometry(debordementScene, grid)).boxes).toHaveLength(8);
    expect(encodeSpillGeometry(g, grid).byteLength).toBe(SPILL_GEOMETRY_BYTES);
  });

  it('lands a falling drop, not one that rises through the same band', () => {
    expect(path([0.15, 0.01, 0.03], [0.152, -0.002, 0.03])).toMatchObject({
      kind: 'table',
      resting: false,
      face: 'top',
    });
    expect(path([0.15, 0.001, 0.03], [0.15, 0.006, 0.03]).kind).toBe('none');
    const skin = CONTACT_SKIN * DX;
    expect(path([0.15, skin, 0.03], [0.15, -0.0001, 0.03])).toMatchObject({ kind: 'table', resting: true });
    expect(path([0.15, skin, 0.03], [0.151, skin, 0.03])).toMatchObject({ kind: 'table', resting: true });
    expect(path([0.15, skin, 0.03], [0.15, 0.001, 0.03]).kind).toBe('none');
  });

  it('stops at the pane what would have reached the table behind it', () => {
    const blocked = path([0.124, 0.004, 0], [0.115, -0.004, 0]);
    expect(blocked).toMatchObject({ kind: 'pane', face: 'side' });
    expect(blocked.fraction).toBeLessThan(0.5);
    // From the inside: never outside, however fast.
    expect(path([0.1, 0.05, 0], [0.16, -0.01, 0])).toMatchObject({ kind: 'pane', face: 'inner' });
    expect(path([0, 0.002, 0], [0, -0.004, 0]).kind).toBe('none'); // the floor of the aquarium
  });

  it('leaves in the solver what passes over the rim and falls back, or stays above it', () => {
    expect(path([0.1, 0.12, 0], [0.13, 0.125, 0]).kind).toBe('none');
    expect(path([0.11, 0.111, 0], [0.1, 0.1075, 0]).kind).toBe('none');
    expect(path([0.115, 0.11, 0], [0.115, 0.104, 0])).toMatchObject({ kind: 'pane', face: 'top' });
  });

  it('gives a drop at the foot of the pane to the table, once', () => {
    const hit = path([0.1228, 0.002, 0.01], [0.1204, -0.02, 0.01]);
    // Both surfaces met at the same time: aimed so that the two shares of the path are equal.
    const a = cells(0.1226 + 0.002, 0.002, 0.01),
      aimed: Vec3 = [
        a[0] - 2 * (a[0] - g.outerHi[0] - CONTACT_SKIN),
        a[1] - 2 * (a[1] - g.domainLo[1] - CONTACT_SKIN),
        a[2],
      ];
    expect(firstHit(g, a, aimed)).toMatchObject({ kind: 'table' });
    expect(firstHit(g, a, aimed).fraction).toBeCloseTo(0.5, 6);
    expect(hit.kind).toMatch(/table|pane/);
  });

  it('settles a hit on two panes at once by the order of the scene, in the four corners', () => {
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        // Uneven offsets: which pane comes first follows the path, and mirrors with the corner.
        const x = (d: number) => sx * (0.1226 + d),
          z = (d: number) => sz * (0.0866 + d);
        // Seen from above, an upright corner belongs to one pane's end or the other's side: both are outer glass.
        const hit = path([x(0.001), 0.05, z(-0.004)], [x(-0.004), 0.05, z(-0.005)]);
        expect(hit).toMatchObject({ kind: 'pane', face: 'side' });
        const mirror = path([0.1236, 0.05, 0.0826], [0.1186, 0.05, 0.0816]);
        expect(hit.fraction).toBeCloseTo(mirror.fraction, 9);
        const corner = path([x(0.003), 0.05, z(0.003)], [x(-0.003), 0.05, z(-0.003)]);
        expect(corner).toMatchObject({ kind: 'pane', face: 'side' });
        expect(path([x(0.003), 0.05, z(0.003)], [x(-0.003), 0.05, z(-0.003)])).toEqual(corner);
        // Past the corner, a drop that only grazes it lands on the tray.
        expect(path([x(0.002), 0.004, z(0.002)], [x(0.003), -0.004, z(0.001)]).kind).toBe('table');
      }
  });

  it('tells the top of the tray rim, the flight over it and the edge of the simulation apart', () => {
    expect(path([0.2, 0.031, 0], [0.2, 0.027, 0])).toMatchObject({ kind: 'rim', face: 'top' });
    expect(path([0.193, 0.02, 0], [0.196, 0.02, 0])).toMatchObject({ kind: 'rim', face: 'side' });
    const gone = path([0.203, 0.06, 0.01], [0.212, 0.058, 0.01]);
    expect(gone).toMatchObject({ kind: 'exit', surface: 1 });
    // Already past the exit, held by the wall of the domain: a limit, not a second exit.
    expect(path([0.2085, 0.06, 0.01], [0.212, 0.058, 0.01])).toMatchObject({ kind: 'limit', surface: 1 });
    expect(path([0.2, 0.06, 0], [0.203, 0.06, 0]).kind).toBe('none'); // near the side, and no hit
    expect(path([0, 0.06, -0.165], [0, 0.06, -0.175])).toMatchObject({ kind: 'exit', surface: 2 });
    expect(path([0, 0.28, 0], [0, 0.3, 0])).toMatchObject({ kind: 'limit', surface: 4, face: 'top' });
    expect(path([0.203, 0.06, 0], [Number.NaN, 0, 0]).kind).toBe('rejected');
  });

  it('mirrors: any path gives the same hit on the other side, along either axis', () => {
    const next = random(20);
    let met = 0;
    for (let i = 0; i < 20_000; i++) {
      const a = [(next() - 0.5) * 0.41, next() * 0.13, (next() - 0.5) * 0.34] as [number, number, number];
      const b = a.map((v) => v + (next() - 0.5) * 0.02) as [number, number, number];
      const hit = path(a, b);
      const across = path([-a[0], a[1], a[2]], [-b[0], b[1], b[2]]);
      const along = path([a[0], a[1], -a[2]], [b[0], b[1], -b[2]]);
      for (const other of [across, along]) {
        expect([other.kind, other.face, other.resting]).toEqual([hit.kind, hit.face, hit.resting]);
        expect(other.fraction).toBeCloseTo(hit.fraction, 6);
      }
      if (hit.kind === 'table') {
        met++;
        const at = cells(...a).map((v, k) => v + (cells(...b)[k] - v) * hit.fraction);
        expect(onFreeFloor(g, at[0], at[2])).toBe(true);
      }
    }
    expect(met).toBeGreaterThan(100);
  });

  it('loses no strip of floor to the grid of the puddle', () => {
    // Every box face lies 0.2 mm past a grid plane: cells blocked by their centre cover the boxes to within 0.2 mm.
    const surface = value(tableSurface(pilot, { cellMetres: DX / 2 }));
    const free = surface.blocked.reduce((sum, b) => sum + 1 - b, 0) * surface.cellMetres ** 2;
    const exact =
      (g.trayHi[0] - g.trayLo[0]) * (g.trayHi[1] - g.trayLo[1]) * DX * DX -
      (g.outerHi[0] - g.outerLo[0]) * (g.outerHi[2] - g.outerLo[2]) * DX * DX;
    expect(Math.abs(free / exact - 1)).toBeLessThan(0.006);
  });

  it('keeps a record the same once packed, and gives metres to the outside', () => {
    const hit = path([0.203, 0.06, 0.01], [0.212, 0.058, 0.01]);
    expect(unpackHit(packHit(hit), hit.fraction)).toEqual(hit);
    const at = { tick: 12, substep: 1, particle: 7 };
    expect(candidateOf(at, hit, g, [0.205, 0.06, 0.01], [1, 0, 0])).toMatchObject({
      ...at,
      contact: 'exit',
      surfaceId: null,
    });
    const pane = path([0.124, 0.004, 0], [0.115, -0.004, 0]);
    expect(candidateOf(at, pane, g, [0.1226, 0.003, 0], [0, 0, 0])?.surfaceId).toBe(id(pane.surface));
    expect(candidateOf(at, path([0, 0.05, 0], [0, 0.05, 0.001]), g, [0, 0, 0], [0, 0, 0])).toBeNull();
  });

  it('replays the solver from its own text, and leaves its kernels alone', () => {
    const solver = read('src/next/liquid/apic/apic3d.wgsl');
    const traced = spillTraceShader(solver);
    expect(traced.startsWith(solver)).toBe(true);
    const added = traced.slice(solver.length);
    expect(added).toContain('fn spillTraceParticle(index: u32)');
    expect(added).not.toContain('clampInside');
    expect(added).not.toContain('fixedContact');
    expect(added.match(/storeParticle\(/g)).toHaveLength(1);
    expect(() => spillTraceShader(solver.replace('[spill trace]', ''))).toThrow(/marker/);
    const observer = read('src/next/liquid/apic/spillObserver.wgsl');
    expect(observer).toContain('@binding(2) var<storage, read> particles');
    expect(observer).toContain(`i * ${RECORD_WORDS}u`);
    expect(observer.match(/const C_[A-Z_]+ = \d+u/g)).toHaveLength(SPILL_COUNTERS.length);
  });
});
