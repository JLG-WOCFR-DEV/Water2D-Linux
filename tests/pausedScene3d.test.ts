import { describe, expect, it } from 'vitest';
import { Sim3D } from '../src/sim3d';
import { CORNERS_PER_PARTICLE, MAX_BODIES_3 } from '../src/wgsl3d';

describe('publish a 3D scene edit while paused', () => {
  it('shows reset particles immediately with the exact positions written to physics, without a tick', () => {
    const writes = new Map<GPUBuffer, number[]>();
    const device = { queue: { writeBuffer: (buffer: GPUBuffer, _offset: number, data: Float32Array | Uint32Array) => {
      writes.set(buffer, [...data]);
    } } } as unknown as GPUDevice;
    const buffer = () => ({}) as GPUBuffer;
    const sim = Object.assign(Object.create(Sim3D.prototype) as Sim3D, {
      device, _bodyDirty: false, _rockDirty: false, flex: false,
      CAP: 32, maxN: 20, boxMin: [-50, 0, -50], boxMax: [50, 100, 50],
      _spawnData: new Float32Array(128), _spawnAlive: new Uint32Array(32),
      _zeroVel: new Float32Array(128), _gen: 0,
      pvBuf: buffer(), velBuf: buffer(), aliveBuf: buffer(), outBuf: buffer(), indirectBuf: buffer(),
      statsBuf: buffer(), surfaceColumnsBuf: buffer(),
      tap: { on: true, rate: 600, acc: 0.5, x: 0.3, z: 0.5 },
    });
    sim.spawn(0.5);
    const positions = writes.get(sim.pvBuf);
    const state = { N: sim.N, generation: sim._gen, emitted: sim.emittedTotal };
    writes.clear();
    sim.syncSceneForRender();
    expect(writes.get(sim.outBuf)).toEqual(positions);
    expect(writes.get(sim.indirectBuf)).toEqual([CORNERS_PER_PARTICLE, 10, 0, 0]);
    expect(writes.has(sim.pvBuf)).toBe(false);
    expect(writes.has(sim.velBuf)).toBe(false);
    expect({ N: sim.N, generation: sim._gen, emitted: sim.emittedTotal }).toEqual(state);
    writes.clear();
    sim.syncSceneForRender();
    expect(writes.size).toBe(0);
  });

  it('uploads an edited body and rock, clears deleted body slots, and never dispatches physics', () => {
    const writes = new Map<GPUBuffer, number[]>();
    // Deliberately no encoder, submit or physics API: a render refresh may only upload edits.
    const device = { queue: { writeBuffer: (buffer: GPUBuffer, _offset: number, data: Float32Array) => {
      writes.set(buffer, [...data]);
    } } } as unknown as GPUDevice;
    const buffer = () => ({}) as GPUBuffer;
    const body = { type: 0, x: 12, y: 80, z: -20, r: 24, ratio: 0.8,
      vx: 1, vy: 2, vz: 3, wx: 0, wy: 0, wz: 0, yaw: 0,
      qx: 0, qy: 0, qz: 0, qw: 1, tx: null, ty: null, tz: null,
    } as Sim3D['bodies'][number];
    const sim = Object.assign(Object.create(Sim3D.prototype) as Sim3D, {
      device, bodies: [body], _bodyDirty: true, _rockDirty: true, flex: false,
      bStateBuf: buffer(), bCtlBuf: buffer(), bOutBuf: buffer(), obstBuf: buffer(),
      _bdArr: new Float32Array(MAX_BODIES_3 * 16), _ctlArr: new Float32Array(MAX_BODIES_3 * 4),
      rocks: new Float32Array([1, 2, 3, 4]), N: 6000, emittedTotal: 10,
      tap: { on: true, rate: 600, acc: 0.5, x: 0.3, z: 0.5 },
    });
    const before = JSON.stringify({ body, tap: sim.tap, N: sim.N, emitted: sim.emittedTotal });
    sim.syncSceneForRender();
    expect(writes.get(sim.bOutBuf)?.slice(0, 4)).toEqual([12, 80, -20, -24]);
    expect(writes.get(sim.bOutBuf)?.slice(16, 32)).toEqual([0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(writes.get(sim.obstBuf)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify({ body, tap: sim.tap, N: sim.N, emitted: sim.emittedTotal })).toBe(before);
    writes.clear();
    sim.syncSceneForRender();
    expect(writes.size).toBe(0);
  });
});
