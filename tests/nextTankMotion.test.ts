import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TankMotionClock,
  encodeTankMotion,
  referenceTankAcceleration,
  rotateCoriolis,
  tickSeconds,
} from '../src/next/liquid/apic/tankMotion';
import { SIM_QUANTUM_SECONDS as Q, type LiquidStatus } from '../src/next/liquid/api';
import type { Vec3 } from '../src/next/contracts/common';
import { apicLayout, DEFAULT_TIER } from '../src/next/liquid/apic/layout';
import { productBaseScene } from '../src/next/liquid/productTank';
import { createLiquidRuntimeFake } from '../src/next/liquid/fake';
import { LiquidRuntime } from '../src/next/liquid/runtime';
import { ApicSim3d } from '../src/next/liquid/apic/ApicSim3d';
import { bucketProfile, heightSpectrum, motionSurface } from '../src/next/dev/motionMetrics';
import { sceneById } from '../src/next/content/scenes';
import { validateSceneDoc4 } from '../src/next/scene-v2/codec';
import { params } from '../src/next/params';

afterEach(() => vi.unstubAllGlobals());
const scene = productBaseScene(),
  checkedLayout = apicLayout(scene, DEFAULT_TIER);
if (!checkedLayout.ok) throw new Error(checkedLayout.detail);
const layout = checkedLayout.value;

it('does not consume queued input or a rotation change when no quantum is encoded', () => {
  const sim = Object.create(ApicSim3d.prototype) as ApicSim3d;
  const state = sim as unknown as { pendingDeltaOmega: number; pendingImpulses: unknown[]; ticks: number };
  state.pendingDeltaOmega = 3;
  state.pendingImpulses = [{}];
  state.ticks = 120;
  sim.encodeQuanta({} as GPUCommandEncoder, 0);
  expect(state.pendingDeltaOmega).toBe(3);
  expect(state.pendingImpulses).toHaveLength(1);
  expect(sim.completedTicks).toBe(120);
});

describe('tank clock and admission', () => {
  it('uses only integer ticks and fixed substeps, and freezes when display time is paused', async () => {
    expect(tickSeconds(120, 1, 2)).toBe(1 + Q / 2);
    const a = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['shake', 'rotation'] });
    const b = createLiquidRuntimeFake({ schedule: (task) => task(), capabilities: ['shake', 'rotation'] });
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    for (const runtime of [a, b]) {
      runtime.setShake({ axis: 'y', amplitudeMetres: 0.01, frequencyHz: 4 });
      runtime.setRotation(3);
    }
    for (let i = 0; i < 60; i++) a.advance(1 / 60);
    for (let i = 0; i < 30; i++) b.advance(1 / 30);
    expect(a.status().tick).toBe(120);
    expect(a.tankMotion()).toEqual(b.tankMotion());
    const pose = a.tankMotion();
    a.setTime({ paused: true });
    a.advance(50);
    expect(a.tankMotion()).toEqual(pose);
    expect(pose.angleRadians).toBe(3);
    a.dispose();
    b.dispose();
  });
  it.each(['x', 'y'] as const)(
    'starts, changes, and stops %s with C2 continuity, stops within one quantum',
    (axis) => {
      const clock = new TankMotionClock(),
        component = axis === 'x' ? 0 : 1;
      const shake = { axis, amplitudeMetres: 0.012, frequencyHz: 4.2 };
      clock.setShake(shake, 0);
      expect(clock.kinematics(0).velocity[component]).toBeCloseTo(0, 12);
      expect(clock.kinematics(0).acceleration[component]).toBeCloseTo(0, 12);
      // Arbitrary phase, far from a sine extremum: stop must not reset offset or velocity.
      const previous = clock.kinematics(91);
      clock.setShake(null, 91);
      const current = clock.kinematics(91);
      for (const key of ['offset', 'velocity', 'acceleration'] as const)
        current[key].forEach((v, i) => expect(v).toBeCloseTo(previous[key][i], 9));
      expect(clock.kinematics(92).velocity[component]).toBe(0);
      expect(clock.active(92)).toBe(false);
      expect(clock.at(500)).toEqual(clock.at(92));
      const stopped = clock.kinematics(92);
      clock.setShake({ ...shake, axis: axis === 'x' ? 'y' : 'x', frequencyHz: 8 }, 92);
      const restarted = clock.kinematics(92);
      for (const key of ['offset', 'velocity', 'acceleration'] as const)
        restarted[key].forEach((v, i) => expect(v).toBeCloseTo(stopped[key][i], 9));
    },
  );
  it('keeps the sine acceleration and presentation transform consistent after the ramp', () => {
    const clock = new TankMotionClock();
    clock.setShake({ axis: 'y', amplitudeMetres: 0.01, frequencyHz: 2 }, 0);
    const k = clock.kinematics(91),
      t = 91 * Q;
    expect(k.offset[1]).toBeCloseTo(0.01 * Math.sin(4 * Math.PI * t), 12);
    expect(k.acceleration[1]).toBeCloseTo(-0.01 * (4 * Math.PI) ** 2 * Math.sin(4 * Math.PI * t), 12);
    clock.setRotation(4, 0);
    expect(clock.at(120).angleRadians).toBe(4);
    clock.setRotation(-2, 120);
    expect(clock.at(120).angleRadians).toBe(4);
    expect(clock.at(240).angleRadians).toBe(2);
  });
  it('finishes the one-quantum stop exactly at every tested phase, despite floating-point epoch subtraction', () => {
    for (let tick = 30; tick < 270; tick++) {
      const clock = new TankMotionClock();
      clock.setShake({ axis: 'y', amplitudeMetres: 0.01, frequencyHz: 4.2 }, 0);
      clock.setShake(null, tick);
      expect(clock.active(tick + 1)).toBe(false);
      expect(clock.kinematics(tick + 1).velocity).toEqual([0, 0, 0]);
    }
  });
  it('rejects invalid commands atomically, owns the input, and restores its command epochs', () => {
    const clock = new TankMotionClock(),
      shake = { axis: 'x' as const, amplitudeMetres: 0.01, frequencyHz: 3 };
    clock.setShake(shake, 40);
    const saved = clock.save();
    shake.amplitudeMetres = 1;
    for (const omega of [NaN, Infinity, 2 * Math.PI + 1e-8])
      expect(clock.setRotation(omega, 60).ok).toBe(false);
    for (const shake of [
      { axis: 'z', amplitudeMetres: 0.01, frequencyHz: 3 },
      { axis: 'x', amplitudeMetres: 0.021, frequencyHz: 3 },
      { axis: 'y', amplitudeMetres: 0.01, frequencyHz: 20.01 },
    ])
      expect(clock.setShake(shake as never, 60).ok).toBe(false);
    expect(clock.save()).toEqual(saved);
    const copy = new TankMotionClock();
    copy.restore(saved);
    expect(copy.at(300)).toEqual(clock.at(300));
    expect(clock.setRotation(-2 * Math.PI, 60).ok).toBe(true);
  });
});

describe('motion ABI and physical oracles', () => {
  it('encodes SI to cells and the exact substep velocity integral, including 20 Hz and emergency stop', () => {
    const clock = new TankMotionClock();
    clock.setRotation(-6, 0);
    clock.setShake({ axis: 'x', amplitudeMetres: 0.02, frequencyHz: 20 }, 0);
    for (const tick of [0, 45]) {
      const data = encodeTankMotion(clock, layout, tick, 1, 2, -2);
      const a = clock.kinematics(tick, 1, 2),
        b = clock.kinematics(tick, 2, 2);
      expect(data.byteLength).toBe(64);
      expect(data[3]).toBe(36);
      expect(data[7]).toBe(-2);
      expect(data[12]).toBe(-6);
      const angle = -6 * tickSeconds(tick, 1.5, 2);
      expect((data[0] * layout.dxMetres * Q) / 2).toBeCloseTo(
        Math.cos(angle) * (a.velocity[0] - b.velocity[0]),
        7,
      );
      expect((data[2] * layout.dxMetres * Q) / 2).toBeCloseTo(
        Math.sin(angle) * (a.velocity[0] - b.velocity[0]),
        7,
      );
      expect(data[4]).toBeCloseTo((layout.lo[0] + layout.hi[0]) / 2, 5);
      expect(data[8]).toBeCloseTo(Math.cos((-12 * Q) / 2), 7);
      expect(data[9]).toBeCloseTo(Math.sin((-12 * Q) / 2), 7);
    }
    clock.setRotation(0, 0);
    const v = clock.kinematics(45).velocity[0];
    clock.setShake(null, 45);
    const impulses = [0, 1].map(
      (s) => (encodeTankMotion(clock, layout, 45, s, 2)[0] * layout.dxMetres * Q) / 2,
    );
    expect(impulses[0] + impulses[1]).toBeCloseTo(v, 6);
    const stopped = encodeTankMotion(new TankMotionClock(), layout, 0, 0, 2);
    expect([...stopped.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    expect(stopped[10]).toBe(0);
  });
  it('has the correct centrifugal/Coriolis signs and exact Coriolis conserves speed at the API maximum', () => {
    expect(referenceTankAcceleration([2, 4, 3], [1, 0, 1], [3, 2, -1], 2, [1, -2, 3])).toEqual([7, 2, 17]);
    const initial: Vec3 = [0.4, 0.1, -0.7],
      omega = 2 * Math.PI;
    let v = initial;
    for (let i = 0; i < 24000; i++) v = rotateCoriolis(v, omega, Q / 2);
    expect(Math.hypot(...v)).toBeCloseTo(Math.hypot(...initial), 11);
    // Explicit Euler would multiply kinetic energy by (1 + (2 omega dt)^2)^24000 ≈ exp(65.8).
    expect((1 + ((2 * omega * Q) / 2) ** 2) ** 24000).toBeGreaterThan(1e28);
  });
  it('extracts a phi-zero paraboloid and detects a 6% slope error independently of the volume intercept', () => {
    const [nx, ny, nz] = layout.dims,
      dx = layout.dxMetres,
      o = layout.originMetres;
    const make = (scale: number) => {
      const phi = new Float32Array(nx * ny * nz);
      for (let z = 0; z < nz; z++)
        for (let y = 0; y < ny; y++)
          for (let x = 0; x < nx; x++) {
            const r2 = (o[0] + (x + 0.5) * dx) ** 2 + (o[2] + (z + 0.5) * dx) ** 2;
            phi[x + nx * (y + ny * z)] = (o[1] + (y + 0.5) * dx - 0.11 - (scale * 16 * r2) / 19.62) / dx;
          }
      return bucketProfile(motionSurface(phi, layout), 4, [0, 0, 0]);
    };
    expect(make(1).slopeRelativeError).toBeLessThan(1e-6);
    expect(make(1).shapeRelativeError).toBeLessThan(1e-6);
    expect(make(1.06).slopeRelativeError).toBeCloseTo(0.06, 6);
  });
  it('finds the signed subharmonic in an independently generated height signal', () => {
    const values = Array.from({ length: 1200 }, (_, i) => [
      0.003 * Math.sin((2 * Math.PI * 2.1 * i) / 60),
      0.0002 * Math.sin((2 * Math.PI * 4.2 * i) / 60),
    ]);
    expect(heightSpectrum(values, 60, 7).dominantHz).toBeCloseTo(2.1, 6);
  });
  it('distinguishes a radial paraboloid from its angular surface roughness without dropping either diagnostic', () => {
    const columns = Array.from({ length: 32 * 32 }, (_, i) => {
      const r = 0.03 + (0.26 * (Math.floor(i / 32) + 0.5)) / 32,
        angle = (2 * Math.PI * (i % 32)) / 32;
      return {
        x: r * Math.cos(angle),
        z: r * Math.sin(angle),
        height: 0.11 + (16 * r * r) / 19.62 + 0.006 * Math.sin(4 * angle),
      };
    });
    const result = bucketProfile(columns, 4, [0, 0, 0]);
    expect(result.slopeRelativeError).toBeLessThan(1e-12);
    expect(result.shapeRelativeError).toBeGreaterThan(0.05);
    expect(result.radialMaxRelativeError).toBeLessThan(1e-12);
  });
});

it('delegates runtime movement only when ready and preserves solver refusals', () => {
  const runtime = new LiquidRuntime({ canvas: {} as HTMLCanvasElement, scene });
  const internal = runtime as unknown as { current: LiquidStatus; sim: unknown };
  const clock = new TankMotionClock();
  internal.sim = {
    dispose: vi.fn(),
    setShake: (s: never) => clock.setShake(s, 0),
    setRotation: (o: number) => clock.setRotation(o, 0),
    tankMotion: () => clock.at(120),
  };
  expect(runtime.setShake(null)).toMatchObject({ ok: false, code: 'busy' });
  internal.current = { ...runtime.status(), phase: 'ready' };
  expect(runtime.setRotation(7)).toMatchObject({ ok: false, code: 'invalid-input' });
  expect(runtime.setRotation(4).ok).toBe(true);
  expect(runtime.tankMotion().angleRadians).toBe(4);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  runtime.dispose();
  expect(runtime.setRotation(0)).toMatchObject({ ok: false, code: 'disposed' });
});

it('validates authored motion and rejects out-of-contract scene settings', () => {
  for (const id of ['ondes-faraday', 'seau-newton']) {
    const scene = sceneById(id)!;
    expect(validateSceneDoc4(scene, params).ok).toBe(true);
    expect(
      validateSceneDoc4({ ...scene, tankMotion: { shake: null, rotationRadiansPerSecond: 7 } }, params).ok,
    ).toBe(false);
  }
});
