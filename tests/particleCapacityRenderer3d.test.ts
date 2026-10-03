import { describe, expect, it, vi } from 'vitest';
import { prepareFluidRendererParticleCapacity3D, type FluidRenderer3D } from '../src/fluidRenderer3d';
import { Render3D } from '../src/render3d';
import { BillboardRenderer3D } from '../src/billboardRender3d';

function buffer(name: string): GPUBuffer { return { label: name } as GPUBuffer; }

describe('particle capacity renderer publication', () => {
  it('prepares real SSFR attachment groups without publishing or writing body history', () => {
    const oldParticles = buffer('old'), nextParticles = buffer('next');
    const oldGroup = {};
    const createBindGroup = vi.fn((descriptor: GPUBindGroupDescriptor) => ({ descriptor }));
    const writeBuffer = vi.fn();
    const renderer = Object.create(Render3D.prototype) as Render3D;
    Object.assign(renderer, {
      device: { createBindGroup, queue: { writeBuffer } }, particleBuf: oldParticles,
      bgSph: oldGroup, L_cam: {}, r3pBuf: buffer('camera'), sphBuf: buffer('sphere'),
      icoBuf: buffer('fallback'), envBuf: buffer('environment'), dummyHfBuf: buffer('heightfield'),
      previousBodyBuf: buffer('body-history'), temporalValid: true,
    });
    const anisotropy = buffer('anisotropy'), indices = buffer('indices'), indirect = buffer('indirect');
    const commit = prepareFluidRendererParticleCapacity3D(renderer, {
      particles: nextParticles, anisotropy, surfaceIndices: indices, surfaceIndirect: indirect,
    });
    expect(renderer.particleBuf).toBe(oldParticles);
    expect(renderer.bgSph).toBe(oldGroup);
    expect(renderer.temporalValid).toBe(true);
    expect(writeBuffer).not.toHaveBeenCalled();
    const preparedCount = createBindGroup.mock.calls.length;
    commit();
    expect(renderer.particleBuf).toBe(nextParticles);
    expect(renderer.gBuf).toBe(anisotropy);
    expect(renderer.surfaceIndexBuf).toBe(indices);
    expect(renderer.surfaceIndirectBuf).toBe(indirect);
    expect(renderer.bgSph).not.toBe(oldGroup);
    expect(createBindGroup).toHaveBeenCalledTimes(preparedCount);
    expect(writeBuffer).not.toHaveBeenCalled();
  });

  it('preserves every current binding if a later candidate group throws', () => {
    const renderer = Object.create(Render3D.prototype) as Render3D;
    const oldParticles = buffer('old'), oldAnisotropy = buffer('old-anisotropy'), oldGroup = {};
    let calls = 0;
    Object.assign(renderer, {
      device: { createBindGroup() { if (++calls === 2) throw new Error('binding refused'); return {}; } },
      particleBuf: oldParticles, gBuf: oldAnisotropy, bgSph: oldGroup,
      L_cam: {}, r3pBuf: buffer('camera'), sphBuf: buffer('sphere'), icoBuf: buffer('fallback'),
      envBuf: buffer('environment'), dummyHfBuf: buffer('heightfield'),
    });
    expect(() => prepareFluidRendererParticleCapacity3D(renderer, {
      particles: buffer('candidate'), anisotropy: buffer('candidate-anisotropy'),
    })).toThrow('binding refused');
    expect(renderer.particleBuf).toBe(oldParticles);
    expect(renderer.gBuf).toBe(oldAnisotropy);
    expect(renderer.bgSph).toBe(oldGroup);
  });

  it('stages the billboard binding against the candidate surface selection', () => {
    const renderer = Object.create(BillboardRenderer3D.prototype) as BillboardRenderer3D;
    const old = buffer('old'), group = {};
    Object.assign(renderer, {
      particleBuffer: old, bindGroup: group, layout: {}, cameraBuffer: buffer('camera'),
      paramsBuffer: buffer('params'), dummyParticleBuffer: buffer('fallback'),
      device: { createBindGroup: (descriptor: GPUBindGroupDescriptor) => ({ descriptor }) },
    });
    const candidate = buffer('candidate'), indices = buffer('selection');
    const commit = prepareFluidRendererParticleCapacity3D(renderer as unknown as FluidRenderer3D,
      { particles: candidate, surfaceIndices: indices, surfaceIndirect: buffer('indirect') });
    expect(Reflect.get(renderer, 'particleBuffer')).toBe(old);
    expect(Reflect.get(renderer, 'bindGroup')).toBe(group);
    commit();
    expect(Reflect.get(renderer, 'particleBuffer')).toBe(candidate);
    expect(Reflect.get(renderer, 'surfaceIndexBuffer')).toBe(indices);
  });
});
