import { describe, expect, it } from 'vitest';
import { OrbitCamera } from '../src/next/render/core/math';
import { FRAME_PADDING, fitOrbit, freeArea, projectedBox } from '../src/next/render/core/scene/framing';

const productTank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] } as const;
const channel = { min: [0, 0, -0.02], max: [0.9, 0.12, 0.02] } as const;

function framed(
  box: typeof productTank | typeof channel,
  width: number,
  height: number,
  free = { left: 0, top: 0, right: width, bottom: height },
  yaw = 0.62,
  pitch = 0.42,
) {
  const camera = new OrbitCamera([0, 0.12, 0], 1.05, yaw, pitch);
  const fit = fitOrbit(camera, box, width, height, free);
  camera.distance = fit.distance;
  camera.target = fit.target;
  return { camera, seen: projectedBox(camera, box, width, height)!, fit };
}

describe('A1 framing', () => {
  it('fills the limiting side of the free area, centred, on a wide screen', () => {
    const { seen } = framed(productTank, 1280, 800);
    const fillX = (seen.right - seen.left) / 1280,
      fillY = (seen.bottom - seen.top) / 800;
    expect(Math.max(fillX, fillY)).toBeCloseTo(1 - 2 * FRAME_PADDING, 2);
    expect((seen.left + seen.right) / 2).toBeCloseTo(640, 0);
    expect((seen.top + seen.bottom) / 2).toBeCloseTo(400, 0);
  });

  it('keeps a long channel whole in portrait and centres it between the panels', () => {
    const free = { left: 0, top: 240, right: 390, bottom: 660 };
    const { seen } = framed(channel, 390, 844, free, 0.18, 0.22);
    expect(seen.left).toBeGreaterThanOrEqual(0);
    expect(seen.right).toBeLessThanOrEqual(390);
    expect(seen.top).toBeGreaterThanOrEqual(240);
    expect(seen.bottom).toBeLessThanOrEqual(660);
    expect((seen.right - seen.left) / 390).toBeGreaterThan(0.8);
    expect((seen.top + seen.bottom) / 2).toBeCloseTo(450, 0);
  });

  it('keeps the angle: yaw and pitch are unchanged, only distance and target move', () => {
    const { camera } = framed(productTank, 800, 600, undefined, 0.3, 0.7);
    expect(camera.yaw).toBe(0.3);
    expect(camera.pitch).toBe(0.7);
  });

  it('takes out wide bands, ignores corner cards and never leaves less than a third', () => {
    expect(
      freeArea(390, 844, [
        { left: 8, top: 60, right: 382, bottom: 240 },
        { left: 10, top: 660, right: 380, bottom: 812 },
      ]),
    ).toEqual({ left: 0, top: 240, right: 390, bottom: 660 });
    expect(freeArea(1280, 800, [{ left: 1000, top: 60, right: 1270, bottom: 200 }])).toEqual({
      left: 0,
      top: 0,
      right: 1280,
      bottom: 800,
    });
    const squeezed = freeArea(400, 600, [
      { left: 0, top: 0, right: 400, bottom: 350 },
      { left: 0, top: 400, right: 400, bottom: 600 },
    ]);
    expect(squeezed.bottom - squeezed.top).toBeCloseTo(200, 6);
  });
});
