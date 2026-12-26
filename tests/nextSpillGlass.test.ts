import { describe, expect, it } from 'vitest';
import { aquariumTableScene } from '../src/next/content/scenes/aquariumTableScene';
import {
  createGlassState,
  glassCellOf,
  glassDeposit,
  glassLaw,
  glassStep,
  glassSurface,
  glassUnits,
  restoreGlass,
  saveGlass,
} from '../src/next/liquid/spill/glass';
import { createLedger, residualOf } from '../src/next/liquid/spill/ledger';
import { createSurfaceState, surfaceUnits, tableSurface } from '../src/next/liquid/spill/surface';
import { CELL_MAX_UNITS, UNITS_PER_PARTICLE } from '../src/next/liquid/spill/units';

const DX = 0.0072;
const CELL = DX / 2;
const DT = 1 / 240;

function makeSetup(gravityY = -9.81) {
  const scene = aquariumTableScene('large');
  const deskRes = tableSurface(scene, { cellMetres: CELL, marginMetres: 0.25, edge: 'open' });
  if (!deskRes.ok) throw new Error(deskRes.detail);
  const desk = deskRes.value;
  const glass = glassSurface(scene, desk);
  if (!glass) throw new Error('Expected four-pane glass surface on aquarium-table');
  const law = glassLaw({ dxMetres: DX, cellMetres: CELL, stepSeconds: DT, gravityY });
  return { desk, glass, law };
}

describe('A5 glass surface physics and conservation', () => {
  it('unfolds all four outer panes with open, disjoint desk foot cells', () => {
    const { desk, glass } = makeSetup();
    expect(glass.nuZ).toBeGreaterThan(20);
    expect(glass.nuX).toBeGreaterThan(30);
    expect(glass.nv).toBeGreaterThan(20);
    expect(glass.nuTotal).toBe(2 * glass.nuZ + 2 * glass.nuX);
    const seen = new Set<number>();
    for (let col = 0; col < glass.nuTotal; col++) {
      const foot = glass.footCells[col];
      expect(foot).toBeGreaterThanOrEqual(0);
      expect(desk.blocked[foot]).toBe(0);
      expect(seen.has(foot)).toBe(false);
      seen.add(foot);
    }
  });

  it('pins a small droplet below threshold, then slides and drains into the desk once water is added', () => {
    const { desk, glass, law } = makeSetup(-9.81);
    let a = createGlassState(glass);
    let b = createGlassState(glass);
    const deskState = createSurfaceState(desk);
    const total = 80 + UNITS_PER_PARTICLE;
    const ledger = { ...createLedger(total), active: 0, pending: total };

    // Small droplet (80 units < pin ~156) placed near mid-height stays pinned.
    expect(glassDeposit(glass, a, ledger, { face: 3, uLocal: 20, v: 20, units: 80 })).toBe(true);
    const pinCell = glassCellOf(glass, 3, 20, 20);
    for (let s = 0; s < 240; s++) {
      const toDesk = glassStep(glass, a, b, deskState, law, ledger);
      [a, b] = [b, a];
      expect(toDesk).toBe(0);
      expect(residualOf(ledger)).toBe(0);
    }
    expect(a.volume[pinCell]).toBe(80);
    expect(surfaceUnits(deskState)).toBe(0);

    // Add 1 particle (1024 units) on top: drop breaks loose, slides down, and joins the desk puddle.
    expect(glassDeposit(glass, a, ledger, { face: 3, uLocal: 20, v: 20, units: UNITS_PER_PARTICLE })).toBe(true);
    let movedToDesk = 0;
    for (let s = 0; s < 1200; s++) {
      movedToDesk += glassStep(glass, a, b, deskState, law, ledger);
      [a, b] = [b, a];
      expect(residualOf(ledger)).toBe(0);
      expect(glassUnits(a)).toBe(ledger.films);
      expect(surfaceUnits(deskState)).toBe(ledger.table);
    }
    expect(movedToDesk).toBeGreaterThan(UNITS_PER_PARTICLE * 0.9);
    expect(surfaceUnits(deskState)).toBe(movedToDesk);
    expect(glassUnits(a) + surfaceUnits(deskState)).toBe(total);
  }, 15_000); // 1,440 full-grid steps with conservation checks can take over 5 s under load.

  it('reverses motion under inverted gravity and stops under zero gravity', () => {
    const { desk, glass, law: upLaw } = makeSetup(+9.81);
    let a = createGlassState(glass);
    let b = createGlassState(glass);
    const deskState = createSurfaceState(desk);
    const units = 2 * UNITS_PER_PARTICLE;
    const ledger = { ...createLedger(units), active: 0, pending: units };

    // Start low on the glass (v = 4); inverted gravity pulls water UP toward the rim (v = nv - 1).
    expect(glassDeposit(glass, a, ledger, { face: 1, uLocal: 15, v: 4, units })).toBe(true);
    for (let s = 0; s < 600; s++) {
      glassStep(glass, a, b, deskState, upLaw, ledger);
      [a, b] = [b, a];
      expect(residualOf(ledger)).toBe(0);
    }
    expect(surfaceUnits(deskState)).toBe(0);
    let weightedV = 0;
    for (let v = 0; v < glass.nv; v++)
      for (let col = 0; col < glass.nuTotal; col++) weightedV += a.volume[v * glass.nuTotal + col] * v;
    const meanV = weightedV / units;
    expect(meanV).toBeGreaterThan(glass.nv - 6);

    // Zero gravity keeps a motionless drop stationary.
    const { law: zeroLaw } = makeSetup(0);
    const z0 = createGlassState(glass);
    const z1 = createGlassState(glass);
    const zDesk = createSurfaceState(desk);
    const zLedger = { ...createLedger(500), active: 0, pending: 500 };
    expect(glassDeposit(glass, z0, zLedger, { face: 0, uLocal: 10, v: 12, units: 500 })).toBe(true);
    let cur = z0,
      nxt = z1;
    for (let s = 0; s < 240; s++) {
      glassStep(glass, cur, nxt, zDesk, zeroLaw, zLedger);
      [cur, nxt] = [nxt, cur];
      expect(residualOf(zLedger)).toBe(0);
    }
    expect(surfaceUnits(zDesk)).toBe(0);
    expect(glassUnits(cur)).toBe(500);
  });

  it('refuses overflow into a full desk foot cell without losing a unit and replays identically after restore', () => {
    const { desk, glass, law } = makeSetup(-9.81);
    let a = createGlassState(glass);
    let b = createGlassState(glass);
    const deskState = createSurfaceState(desk);
    const col = glass.faceOffset[2] + 12;
    const foot = glass.footCells[col];
    let deskInitial = 0;
    for (let u = 0; u < glass.faceWidth[2]; u++) {
      const f = glass.footCells[glass.faceOffset[2] + u];
      const fill = u === 12 ? CELL_MAX_UNITS - 50 : CELL_MAX_UNITS;
      deskState.volume[f] = fill;
      deskInitial += fill;
    }
    const ledger = {
      ...createLedger(deskInitial + UNITS_PER_PARTICLE),
      active: 0,
      table: deskInitial,
      pending: UNITS_PER_PARTICLE,
    };
    expect(glassDeposit(glass, a, ledger, { face: 2, uLocal: 12, v: 0, units: UNITS_PER_PARTICLE })).toBe(true);

    const savedGlass = saveGlass(a);
    const savedDeskVol = new Uint32Array(deskState.volume);
    const savedDeskMu = new Int32Array(deskState.momentumU);
    const savedDeskMv = new Int32Array(deskState.momentumV);
    const savedLedger = { ...ledger };

    for (let s = 0; s < 120; s++) {
      glassStep(glass, a, b, deskState, law, ledger);
      [a, b] = [b, a];
      expect(residualOf(ledger)).toBe(0);
    }
    expect(deskState.volume[foot]).toBe(CELL_MAX_UNITS);
    expect(glassUnits(a)).toBe(UNITS_PER_PARTICLE - 50);

    // Restore and replay: bit-for-bit identical.
    const firstVol = new Uint32Array(a.volume);
    const firstMu = new Int32Array(a.momentumU);
    const firstMv = new Int32Array(a.momentumV);
    restoreGlass(a, savedGlass);
    deskState.volume.set(savedDeskVol);
    deskState.momentumU.set(savedDeskMu);
    deskState.momentumV.set(savedDeskMv);
    const replayLedger = { ...savedLedger };
    for (let s = 0; s < 120; s++) {
      glassStep(glass, a, b, deskState, law, replayLedger);
      [a, b] = [b, a];
    }
    expect(a.volume).toEqual(firstVol);
    expect(a.momentumU).toEqual(firstMu);
    expect(a.momentumV).toEqual(firstMv);
  });
});
