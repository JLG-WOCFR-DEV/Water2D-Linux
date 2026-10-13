import { describe, expect, it } from 'vitest';
import { projectFluidAndDisk2d, type JointBodyProjection2dInput } from '../src/next/mpm/jointBodyProjection2d';

function fixture(): JointBodyProjection2dInput {
  const nodeWidth = 25, nodeHeight = 25, dx = 0.05;
  const origin = [-0.6, -0.6] as const;
  const radius = 0.15;
  const nodeMass = new Float64Array(nodeWidth * nodeHeight);
  const nodeVelocity = new Float64Array(2 * nodeMass.length);
  for (let node = 0; node < nodeMass.length; node++) {
    const x = origin[0] + node % nodeWidth * dx;
    const y = origin[1] + Math.floor(node / nodeWidth) * dx;
    if (Math.hypot(x, y) < radius - 1e-10) continue;
    nodeMass[node] = 1;
    nodeVelocity[2 * node] = x < 0 ? 0.6 : -0.1;
    nodeVelocity[2 * node + 1] = 0.08 * y;
  }
  const fluidCells = new Uint8Array((nodeWidth - 1) * (nodeHeight - 1));
  for (let y = 0; y < nodeHeight - 1; y++) for (let x = 0; x < nodeWidth - 1; x++) {
    const corners = [y * nodeWidth + x, y * nodeWidth + x + 1,
      (y + 1) * nodeWidth + x, (y + 1) * nodeWidth + x + 1];
    const cx = origin[0] + (x + 0.5) * dx;
    const cy = origin[1] + (y + 0.5) * dx;
    if (Math.max(Math.abs(cx), Math.abs(cy)) < 0.35
      && Math.hypot(cx, cy) >= radius
      && corners.every(node => nodeMass[node] > 0)) fluidCells[y * (nodeWidth - 1) + x] = 1;
  }
  return { nodeWidth, nodeHeight, origin, dx, nodeMass, nodeVelocity, fluidCells,
    body: { center: [0, 0], radius, mass: 2, velocity: [0, 0] },
    contactBand: dx, tolerance: 1e-9, maxIterations: 4096 };
}

describe('RF-24 joint f64 pressure and moving disk constraints', () => {
  it('closes divergence, normal slip and reciprocal momentum in one solve', () => {
    const input = fixture();
    const first = projectFluidAndDisk2d(input);
    expect(first).toEqual(projectFluidAndDisk2d(input));
    expect(first.fluidCells).toBeGreaterThan(20);
    expect(first.contactNodes).toBeGreaterThan(8);
    expect(first.iterations).toBeGreaterThan(0);
    expect(first.relativeResidual).toBeLessThan(1e-9);
    expect(first.maximumDivergence).toBeLessThan(1e-8);
    expect(first.maximumNormalSlip).toBeLessThan(1e-8);
    expect(first.momentumResidual.every(value => Math.abs(value) < 1e-9)).toBe(true);
    expect(first.bodyVelocity[0]).toBeGreaterThan(0);
    expect(first.kineticAfter).toBeLessThanOrEqual(first.kineticBefore + 1e-9);
    expect(input.body.velocity).toEqual([0, 0]);
    let beforeX = 0, beforeY = 0, afterX = input.body.mass * first.bodyVelocity[0];
    let afterY = input.body.mass * first.bodyVelocity[1];
    for (let node = 0; node < input.nodeMass.length; node++) {
      const mass = input.nodeMass[node];
      beforeX += mass * input.nodeVelocity[2 * node];
      beforeY += mass * input.nodeVelocity[2 * node + 1];
      afterX += mass * first.nodeVelocity[2 * node];
      afterY += mass * first.nodeVelocity[2 * node + 1];
      const x = input.origin[0] + node % input.nodeWidth * input.dx;
      const y = input.origin[1] + Math.floor(node / input.nodeWidth) * input.dx;
      const distance = Math.hypot(x, y);
      if (mass > 0 && distance >= input.body.radius
        && distance <= input.body.radius + input.contactBand) {
        const slip = ((first.nodeVelocity[2 * node] - first.bodyVelocity[0]) * x
          + (first.nodeVelocity[2 * node + 1] - first.bodyVelocity[1]) * y) / distance;
        expect(Math.abs(slip)).toBeLessThan(1e-8);
      }
    }
    expect(afterX - beforeX).toBeCloseTo(0, 9);
    expect(afterY - beforeY).toBeCloseTo(0, 9);
    const cellWidth = input.nodeWidth - 1;
    for (let cell = 0; cell < input.fluidCells.length; cell++) {
      if (!input.fluidCells[cell]) continue;
      const x = cell % cellWidth, y = Math.floor(cell / cellWidth);
      const ll = y * input.nodeWidth + x, lr = ll + 1;
      const ul = ll + input.nodeWidth, ur = ul + 1;
      const v = first.nodeVelocity;
      const divergence = (v[2 * lr] + v[2 * ur] - v[2 * ll] - v[2 * ul]
        + v[2 * ul + 1] + v[2 * ur + 1] - v[2 * ll + 1] - v[2 * lr + 1])
        / (2 * input.dx);
      expect(Math.abs(divergence)).toBeLessThan(1e-8);
    }
  });

  it('counts a body-only external impulse once and refuses fluid inside the disk', () => {
    const input = fixture();
    const driven = projectFluidAndDisk2d({ ...input, externalBodyImpulse: [0.4, -0.2] });
    expect(driven.momentumResidual.every(value => Math.abs(value) < 1e-9)).toBe(true);
    expect(driven.maximumNormalSlip).toBeLessThan(1e-8);
    for (let axis = 0; axis < 2; axis++) {
      let total = input.body.mass * (driven.bodyVelocity[axis] - input.body.velocity[axis]);
      for (let node = 0; node < input.nodeMass.length; node++) {
        total += input.nodeMass[node]
          * (driven.nodeVelocity[2 * node + axis] - input.nodeVelocity[2 * node + axis]);
      }
      expect(total).toBeCloseTo(axis === 0 ? 0.4 : -0.2, 9);
    }
    const badMask = Uint8Array.from(input.fluidCells);
    const centralCell = Math.floor((input.nodeHeight - 1) / 2) * (input.nodeWidth - 1)
      + Math.floor((input.nodeWidth - 1) / 2);
    badMask[centralCell] = 1;
    expect(() => projectFluidAndDisk2d({ ...input, fluidCells: badMask })).toThrow(/occupies the rigid disk/);
  });

  it('keeps the same contact geometry after a coordinate-frame translation', () => {
    const input = fixture();
    const original = projectFluidAndDisk2d(input);
    const shifted = projectFluidAndDisk2d({ ...input,
      origin: [input.origin[0] + 1, input.origin[1] + 1],
      body: { ...input.body, center: [1, 1] } });
    expect(shifted.contactNodes).toBe(original.contactNodes);
    expect(shifted.fluidCells).toBe(original.fluidCells);
    for (let axis = 0; axis < 2; axis++) {
      expect(shifted.bodyVelocity[axis]).toBeCloseTo(original.bodyVelocity[axis], 10);
    }
  });

  it('accounts for a moving wall as an external impulse', () => {
    const input = fixture(), node = 6 * input.nodeWidth + 12;
    expect(input.nodeMass[node]).toBeGreaterThan(0);
    const result = projectFluidAndDisk2d({ ...input,
      wallConstraints: [{ node, normal: [0, 3], normalVelocity: 0.03 }] });
    expect(result.wallNodes).toBe(1);
    expect(Math.abs(result.nodeVelocity[2 * node + 1] - 0.03)).toBeLessThan(1e-8);
    expect(result.maximumWallSlip).toBeLessThan(1e-8);
    expect(result.momentumResidual.every(value => Math.abs(value) < 1e-9)).toBe(true);
    expect(result.fluidInternalImpulse[1]).toBeCloseTo(-result.bodyInternalImpulse[1], 9);
    expect(Math.abs(result.wallImpulse[1])).toBeGreaterThan(0);
    expect(() => projectFluidAndDisk2d({ ...input,
      wallConstraints: [{ node, normal: [0, 0], normalVelocity: 0 }] })).toThrow('normal');
  });

  it('couples a cut pressure cell to rigid velocity without fluid mass inside the disk', () => {
    const input = fixture(), mask = Uint8Array.from(input.fluidCells);
    let cut = -1;
    for (let cell = 0; cell < mask.length; cell++) {
      const x = cell % (input.nodeWidth - 1), y = Math.floor(cell / (input.nodeWidth - 1));
      const cx = input.origin[0] + (x + 0.5) * input.dx;
      const cy = input.origin[1] + (y + 0.5) * input.dx;
      const ll = y * input.nodeWidth + x;
      const corners = [ll, ll + 1, ll + input.nodeWidth, ll + input.nodeWidth + 1];
      if (Math.hypot(cx, cy) < input.body.radius || !corners.some(node => input.nodeMass[node] === 0)) continue;
      if (corners.every(node => input.nodeMass[node] > 0 || Math.hypot(
        input.origin[0] + node % input.nodeWidth * input.dx,
        input.origin[1] + Math.floor(node / input.nodeWidth) * input.dx) < input.body.radius - 1e-10)) {
        cut = cell; break;
      }
    }
    expect(cut).toBeGreaterThanOrEqual(0);
    mask[cut] = 1;
    const result = projectFluidAndDisk2d({ ...input, fluidCells: mask });
    expect(result.cutCells).toBe(1);
    expect(result.maximumDivergence).toBeLessThan(1e-8);
    expect(result.momentumResidual.every(value => Math.abs(value) < 1e-9)).toBe(true);
  });
});
