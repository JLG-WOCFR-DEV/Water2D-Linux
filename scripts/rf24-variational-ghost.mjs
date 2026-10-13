#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { circleCellGeometry } from './rf24-cut-cell-geometry.mjs';
import { matchFaceVolumeAndMomentum } from './rf24-volume-match-remap.mjs';
import { sweptVolumeFluxRemap } from './rf24-swept-volume-flux.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/rf24-variational-ghost.mjs <output.json> [--fine]');
const rho = 1000, gravity = 9.81;
const dt = process.argv.includes('--quarter-dt') ? 1 / 480
  : process.argv.includes('--half-dt') ? 1 / 240 : 1 / 120, radius = 0.12;
const dot = (a, b) => { let value = 0; for (let i = 0; i < a.length; i++) value += a[i] * b[i]; return value; };

function solve(dx, densityRatio, phaseX, phaseY, centerY = phaseY * dx, state) {
  const nx = Math.round(0.8 / dx), ny = Math.round(0.64 / dx), count = nx * ny;
  const x0 = -0.4, y0 = -0.36, cx = state?.centerX ?? phaseX * dx, cy = centerY;
  const partial = centerY !== phaseY * dx;
  const diskArea = Math.PI * radius * radius, diskMass = rho * densityRatio * diskArea;
  const surface = y0 + ny * dx, h = Math.max(-radius, Math.min(radius, surface - cy));
  const submergedArea = partial ? radius * radius * (Math.asin(h / radius) + Math.PI / 2)
    + h * Math.sqrt(Math.max(0, radius * radius - h * h)) : diskArea;
  const faces = [], bodyX = new Float64Array(count), bodyY = new Float64Array(count);
  const bodyBefore = state?.bodyVelocity ?? [0, 0];
  const bodyPre = [bodyBefore[0], bodyBefore[1] - gravity * dt];
  let remapImpulseX = 0, remapImpulseY = 0;
  let previousFluidMomentumX = 0, previousFluidMomentumY = 0;
  let fluidAreaX = 0, fluidAreaY = 0;
  const diagonal = new Float64Array(count), rhs = new Float64Array(count);
  let solidAreaX = 0, solidAreaY = 0;
  const addFace = (axis, low, high, distance, xMin, yMin, xMax, yMax, initial) => {
    const faceIndex = faces.length;
    const width = xMax - xMin, height = yMax - yMin, fullArea = width * height;
    const solidArea = circleCellGeometry(xMin, yMin, xMax, yMax, cx, cy, radius).blockedArea;
    const fluidArea = fullArea - solidArea;
    const a = -1 / distance, b = high < 0 ? 0 : 1 / distance;
    const body = axis === 'x' ? bodyX : bodyY;
    body[low] -= solidArea * a;
    if (high >= 0) body[high] -= solidArea * b;
    if (state?.faceVelocity) {
      if (state.faceVelocity.length !== state.faceArea.length
        || faceIndex >= state.faceVelocity.length) {
        throw Error('Moving-body state lacks a MAC face');
      }
      const oldVelocity = state.faceVelocity[faceIndex];
      const oldArea = state.faceArea[faceIndex];
      if (!Number.isFinite(oldVelocity) || !Number.isFinite(oldArea)) throw Error('Non-finite moving-body state');
      if (axis === 'x') {
        remapImpulseX += rho * (fluidArea - oldArea) * oldVelocity;
        previousFluidMomentumX += rho * oldArea * oldVelocity;
      } else {
        remapImpulseY += rho * (fluidArea - oldArea) * oldVelocity;
        previousFluidMomentumY += rho * oldArea * oldVelocity;
      }
      initial = oldVelocity + (axis === 'y' ? -gravity * dt : 0);
    }
    const fluidWeight = fluidArea / rho;
    diagonal[low] += fluidWeight * a * a;
    if (high >= 0) {
      diagonal[high] += fluidWeight * b * b;
    }
    if (axis === 'x') { solidAreaX += solidArea; fluidAreaX += fluidArea; }
    else { solidAreaY += solidArea; fluidAreaY += fluidArea; }
    faces.push({ axis, low, high, a, b, fluidArea, solidArea, initial });
  };
  // Each MAC velocity owns the actual fluid/solid partition of its dual box.
  for (let y = 0; y < ny; y++) for (let x = 1; x < nx; x++) {
    const atX = x0 + x * dx, atY = y0 + (y + 0.5) * dx;
    addFace('x', y * nx + x - 1, y * nx + x, dx,
      atX - dx / 2, atY - dx / 2, atX + dx / 2, atY + dx / 2, 0);
  }
  for (let y = 1; y <= ny; y++) for (let x = 0; x < nx; x++) {
    const atX = x0 + (x + 0.5) * dx, atY = y0 + y * dx;
    const low = (y - 1) * nx + x, high = y === ny ? -1 : y * nx + x;
    addFace('y', low, high, y === ny ? dx / 2 : dx,
      atX - dx / 2, atY - dx / 2,
      atX + dx / 2, atY + (y === ny ? 0 : dx / 2), -gravity * dt);
  }
  let matchedTransport;
  if ((state?.remapMode === 'matched' || state?.remapMode === 'edge-local'
    || state?.remapMode === 'swept') && state.faceVelocity) {
    const xCount = (nx - 1) * ny;
    const newArea = Float64Array.from(faces, face => face.fluidArea);
    const faceInput = (offset, length, width, height, axis) => ({
      oldArea: state.faceArea.subarray(offset, offset + length),
      newArea: newArea.subarray(offset, offset + length),
      oldVelocity: state.faceVelocity.subarray(offset, offset + length),
      width, height, axis, origin: [x0, y0], dx, dt, radius,
      oldCenter: state.faceCenter, newCenter: [cx, cy] });
    const x = state.remapMode === 'swept'
      ? sweptVolumeFluxRemap(faceInput(0, xCount, nx - 1, ny, 'x'))
      : matchFaceVolumeAndMomentum(
        state.faceArea.subarray(0, xCount), newArea.subarray(0, xCount),
        state.faceVelocity.subarray(0, xCount), nx - 1, ny,
        { localEdges: state.remapMode === 'edge-local' });
    const y = state.remapMode === 'swept'
      ? sweptVolumeFluxRemap(faceInput(xCount, nx * ny, nx, ny, 'y'))
      : matchFaceVolumeAndMomentum(
        state.faceArea.subarray(xCount), newArea.subarray(xCount),
        state.faceVelocity.subarray(xCount), nx, ny,
        { localEdges: state.remapMode === 'edge-local' });
    matchedTransport = { x, y };
    for (let i = 0; i < faces.length; i++) {
      faces[i].initial = (i < xCount ? x.velocity[i] : y.velocity[i - xCount])
        + (faces[i].axis === 'y' ? -gravity * dt : 0);
    }
  }
  for (const face of faces) {
    rhs[face.low] += face.fluidArea * face.initial * face.a;
    if (face.high >= 0) rhs[face.high] += face.fluidArea * face.initial * face.b;
  }
  const active = new Uint8Array(count), parent = new Int32Array(count).fill(-1);
  const queue = new Int32Array(count);
  let inactivePressureCells = 0, tail = 0;
  for (let i = 0; i < count; i++) {
    const x = i % nx, y = Math.floor(i / nx);
    const fluidArea = circleCellGeometry(x0 + x * dx, y0 + y * dx,
      x0 + (x + 1) * dx, y0 + (y + 1) * dx, cx, cy, radius).fluidArea;
    active[i] = fluidArea > 1e-12 ? 1 : 0;
    rhs[i] -= bodyX[i] * bodyPre[0] + bodyY[i] * bodyPre[1];
    diagonal[i] += (bodyX[i] ** 2 + bodyY[i] ** 2) / diskMass;
    if (active[i]) { parent[i] = i; queue[tail++] = i; }
    else inactivePressureCells++;
  }
  // A multi-source Manhattan flood fill gives each fully solid pressure cell
  // one nearest wet parent. The correction is copied, not solved independently.
  for (let head = 0; head < tail; head++) {
    const cell = queue[head], x = cell % nx, y = Math.floor(cell / nx);
    const neighbors = [x > 0 ? cell - 1 : -1, x + 1 < nx ? cell + 1 : -1,
      y > 0 ? cell - nx : -1, y + 1 < ny ? cell + nx : -1];
    for (const neighbor of neighbors) if (neighbor >= 0 && parent[neighbor] < 0) {
      parent[neighbor] = parent[cell];
      queue[tail++] = neighbor;
    }
  }
  if (tail !== count) throw Error('Pressure ghost extension left an interior cell unmapped');
  const restrictedDiagonal = new Float64Array(count);
  for (let i = 0; i < count; i++) restrictedDiagonal[parent[i]] += diagonal[i];
  for (let i = 0; i < count; i++) {
    if (active[i] && !(restrictedDiagonal[i] > 0)) throw Error('Wet pressure cell has no support');
    if (!active[i]) restrictedDiagonal[i] = 1;
  }
  const restrict = (full, reduced) => {
    reduced.fill(0);
    for (let i = 0; i < count; i++) reduced[parent[i]] += full[i];
  };
  const expand = (reduced, full) => {
    for (let i = 0; i < count; i++) full[i] = reduced[parent[i]];
  };
  const applyFull = (source, target) => {
    target.fill(0);
    for (const face of faces) {
      const gradient = face.a * source[face.low] + (face.high < 0 ? 0 : face.b * source[face.high]);
      const weighted = face.fluidArea / rho * gradient;
      target[face.low] += face.a * weighted;
      if (face.high >= 0) target[face.high] += face.b * weighted;
    }
    const jx = dot(bodyX, source) / diskMass, jy = dot(bodyY, source) / diskMass;
    for (let i = 0; i < count; i++) target[i] += bodyX[i] * jx + bodyY[i] * jy;
  };
  const expanded = new Float64Array(count), fullApplied = new Float64Array(count);
  const applyCorrection = (source, target) => {
    expand(source, expanded);
    applyFull(expanded, fullApplied);
    restrict(fullApplied, target);
  };
  const pressureImpulse = Float64Array.from({ length: count }, (_, index) => {
    const y = Math.floor(index / nx);
    return rho * gravity * (y0 + ny * dx - (y0 + (y + 0.5) * dx)) * dt;
  });
  const hydrostaticPressureImpulseX = dot(bodyX, pressureImpulse);
  const hydrostaticPressureImpulseY = dot(bodyY, pressureImpulse);
  const applied = new Float64Array(count), fullResidual = new Float64Array(count);
  const reducedRhs = new Float64Array(count);
  restrict(rhs, reducedRhs);
  const rhsNorm = Math.sqrt(dot(reducedRhs, reducedRhs));
  applyFull(pressureImpulse, fullApplied);
  for (let i = 0; i < count; i++) fullResidual[i] = rhs[i] - fullApplied[i];
  const initialResidual = new Float64Array(count);
  restrict(fullResidual, initialResidual);
  const hydrostaticRelativeResidual = Math.sqrt(dot(initialResidual, initialResidual)) / rhsNorm;
  const correction = new Float64Array(count), residual = Float64Array.from(initialResidual);
  const preconditioned = Float64Array.from(residual, (value, index) => value / restrictedDiagonal[index]);
  const direction = Float64Array.from(preconditioned);
  let rz = dot(residual, preconditioned), iterations = 0;
  while (rhsNorm && Math.sqrt(dot(residual, residual)) / rhsNorm > 1e-8 && iterations < (dx <= 0.005 ? 1024 : 512)) {
    applyCorrection(direction, applied);
    const denominator = dot(direction, applied);
    if (!(denominator > 0)) throw Error('Ghost variational operator lost positive definiteness');
    const alpha = rz / denominator;
    for (let i = 0; i < count; i++) {
      correction[i] += alpha * direction[i];
      residual[i] -= alpha * applied[i];
      preconditioned[i] = residual[i] / restrictedDiagonal[i];
    }
    const nextRz = dot(residual, preconditioned), beta = nextRz / rz;
    for (let i = 0; i < count; i++) direction[i] = preconditioned[i] + beta * direction[i];
    rz = nextRz; iterations++;
  }
  expand(correction, expanded);
  const solution = Float64Array.from(pressureImpulse, (value, index) => value + expanded[index]);
  applyFull(solution, fullApplied);
  for (let i = 0; i < count; i++) fullResidual[i] = rhs[i] - fullApplied[i];
  restrict(fullResidual, applied);
  const relativeResidual = Math.sqrt(dot(applied, applied)) / rhsNorm;
  const diskVelocityX = bodyPre[0] + dot(bodyX, solution) / diskMass;
  const diskVelocityY = bodyPre[1] + dot(bodyY, solution) / diskMass;
  let fluidImpulseX = 0, fluidImpulseY = 0, fluidKineticBefore = 0, fluidKineticAfter = 0;
  let fluidMomentumX = 0, fluidMomentumY = 0;
  let hydrostaticFluidSpeed = 0, wallImpulseX = 0, wallImpulseY = 0;
  const faceVelocity = state ? new Float64Array(faces.length) : undefined;
  const faceArea = state ? new Float64Array(faces.length) : undefined;
  let faceIndex = 0;
  for (const face of faces) {
    const gradient = face.a * solution[face.low] + (face.high < 0 ? 0 : face.b * solution[face.high]);
    const velocity = face.initial - gradient / rho;
    if (state) {
      faceVelocity[faceIndex] = face.fluidArea > 1e-12 ? velocity
        : (face.axis === 'x' ? diskVelocityX : diskVelocityY);
      faceArea[faceIndex] = face.fluidArea;
      faceIndex++;
    }
    const mass = rho * face.fluidArea;
    if (face.axis === 'x') { fluidImpulseX -= face.fluidArea * gradient; fluidMomentumX += mass * velocity; }
    else { fluidImpulseY -= face.fluidArea * gradient; fluidMomentumY += mass * velocity; }
    fluidKineticBefore += 0.5 * mass * face.initial ** 2;
    fluidKineticAfter += 0.5 * mass * velocity ** 2;
    if (face.fluidArea > 1e-12) hydrostaticFluidSpeed = Math.max(hydrostaticFluidSpeed, Math.abs(velocity));
  }
  for (let y = 0; y < ny; y++) {
    wallImpulseX += dx * (solution[y * nx] - solution[y * nx + nx - 1]);
  }
  for (let x = 0; x < nx; x++) wallImpulseY += dx * solution[x];
  const bodyImpulseX = diskMass * (diskVelocityX - bodyPre[0]);
  const bodyImpulseY = diskMass * (diskVelocityY - bodyPre[1]);
  const kineticBefore = fluidKineticBefore + 0.5 * diskMass * (bodyPre[0] ** 2 + bodyPre[1] ** 2);
  const kineticAfter = fluidKineticAfter + 0.5 * diskMass * (diskVelocityX ** 2 + diskVelocityY ** 2);
  const unaccountedMomentumX = fluidMomentumX + diskMass * diskVelocityX
    - previousFluidMomentumX - diskMass * bodyBefore[0] - wallImpulseX;
  const unaccountedMomentumY = fluidMomentumY + diskMass * diskVelocityY
    - previousFluidMomentumY - diskMass * bodyBefore[1]
    + gravity * dt * (rho * fluidAreaY + diskMass) - wallImpulseY;
  return { dx, densityRatio, phaseX, phaseY, pressureCells: count, inactivePressureCells, faces: faces.length,
    solidAreaX, solidAreaY, solidAreaRelativeErrorX: (solidAreaX - submergedArea) / diskArea,
    solidAreaRelativeErrorY: (solidAreaY - submergedArea) / diskArea,
    ...(partial ? { centerY, submergedFraction: submergedArea / diskArea,
      hydrostaticBuoyancyImpulse: rho * gravity * submergedArea * dt,
      hydrostaticPressureImpulseX, hydrostaticPressureImpulseY,
      hydrostaticBuoyancyError: hydrostaticPressureImpulseY - rho * gravity * submergedArea * dt,
      hydrostaticBodyVelocityY: -gravity * dt + rho * gravity * submergedArea * dt / diskMass } : {}),
    hydrostaticRelativeResidual, relativeResidual, iterations,
    maxPressureImpulse: Math.max(...solution.map(Math.abs)),
    diskVelocityX, diskVelocityY, maximumFluidSpeed: hydrostaticFluidSpeed,
    bodyImpulseX, bodyImpulseY, fluidImpulseX, fluidImpulseY, wallImpulseX, wallImpulseY,
    horizontalMomentumResidual: bodyImpulseX + fluidImpulseX - wallImpulseX,
    verticalMomentumResidual: bodyImpulseY + fluidImpulseY - wallImpulseY,
    kineticBefore, kineticAfter,
    ...(state ? { remapImpulseX, remapImpulseY, fluidAreaX, fluidAreaY,
      unaccountedMomentumX, unaccountedMomentumY,
      fullStepResidualX: unaccountedMomentumX - (matchedTransport ? 0 : remapImpulseX),
      fullStepResidualY: unaccountedMomentumY - (matchedTransport ? 0 : remapImpulseY),
      ...(matchedTransport ? { matchedTransport: {
        x: { transferredArea: matchedTransport.x.transferredArea,
          meanDistanceCells: matchedTransport.x.meanDistanceCells,
          maximumDistanceCells: matchedTransport.x.maximumDistanceCells,
          momentumResidual: matchedTransport.x.momentumResidual,
          energyChange: matchedTransport.x.newEnergy - matchedTransport.x.oldEnergy,
          ...(matchedTransport.x.edgeCount === undefined ? {} : {
            edgeCount: matchedTransport.x.edgeCount,
            maximumOutgoingFraction: matchedTransport.x.maximumOutgoingFraction }),
          ...(matchedTransport.x.maximumEdgeSpeed === undefined ? {} : {
            maximumEdgeSpeed: matchedTransport.x.maximumEdgeSpeed,
            maximumVolumeResidual: matchedTransport.x.maximumVolumeResidual,
            maximumOutgoingFraction: matchedTransport.x.maximumOutgoingFraction,
            maximumResolvedOutgoingFraction: matchedTransport.x.maximumResolvedOutgoingFraction,
            overOneAreaFraction: matchedTransport.x.overOneAreaFraction,
            overTenAreaFraction: matchedTransport.x.overTenAreaFraction,
            components: matchedTransport.x.components,
            iterations: matchedTransport.x.iterations }) },
        y: { transferredArea: matchedTransport.y.transferredArea,
          meanDistanceCells: matchedTransport.y.meanDistanceCells,
          maximumDistanceCells: matchedTransport.y.maximumDistanceCells,
          momentumResidual: matchedTransport.y.momentumResidual,
          energyChange: matchedTransport.y.newEnergy - matchedTransport.y.oldEnergy,
          ...(matchedTransport.y.edgeCount === undefined ? {} : {
            edgeCount: matchedTransport.y.edgeCount,
            maximumOutgoingFraction: matchedTransport.y.maximumOutgoingFraction }),
          ...(matchedTransport.y.maximumEdgeSpeed === undefined ? {} : {
            maximumEdgeSpeed: matchedTransport.y.maximumEdgeSpeed,
            maximumVolumeResidual: matchedTransport.y.maximumVolumeResidual,
            maximumOutgoingFraction: matchedTransport.y.maximumOutgoingFraction,
            maximumResolvedOutgoingFraction: matchedTransport.y.maximumResolvedOutgoingFraction,
            overOneAreaFraction: matchedTransport.y.overOneAreaFraction,
            overTenAreaFraction: matchedTransport.y.overTenAreaFraction,
            components: matchedTransport.y.components,
            iterations: matchedTransport.y.iterations }) } } } : {}),
      _state: { centerX: cx + diskVelocityX * dt, centerY: cy + diskVelocityY * dt,
        bodyVelocity: [diskVelocityX, diskVelocityY], faceVelocity, faceArea,
        faceCenter: [cx, cy],
        ...(state.remapMode ? { remapMode: state.remapMode } : {}) } } : {}) };
}

if (process.argv.includes('--motion') || process.argv.includes('--motion-matched')
  || process.argv.includes('--motion-edge-local') || process.argv.includes('--motion-swept')) {
  const localEdges = process.argv.includes('--motion-edge-local');
  const swept = process.argv.includes('--motion-swept');
  const motionSteps = process.argv.includes('--quarter-dt') ? 96
    : process.argv.includes('--half-dt') ? 48 : 24;
  const motionDx = process.argv.includes('--motion-fine') ? 0.005 : 0.01;
  const matched = process.argv.includes('--motion-matched') || localEdges || swept;
  const scenarios = [
    { name: 'neutral-rest', densityRatio: 1, initialVelocity: [0, 0] },
    { name: 'neutral-moving', densityRatio: 1, initialVelocity: [0.06, 0.025] },
    { name: 'light-moving', densityRatio: 0.5, initialVelocity: [0.04, 0] },
    { name: 'heavy-moving', densityRatio: 2, initialVelocity: [0.04, 0] },
  ];
  const selected = process.argv.includes('--motion-two')
    ? scenarios.filter(scenario => ['neutral-rest', 'light-moving'].includes(scenario.name))
    : scenarios;
  const runs = selected.map(scenario => {
    const steps = [];
    let state = { centerX: 0, centerY: 0, bodyVelocity: scenario.initialVelocity,
      ...(matched ? { remapMode: swept ? 'swept' : localEdges ? 'edge-local' : 'matched' } : {}) };
    for (let step = 0; step < motionSteps; step++) {
      let result;
      try { result = solve(motionDx, scenario.densityRatio, 0, 0, state.centerY, state); }
      catch (error) { throw new Error(`${scenario.name} step ${step + 1}: ${error.message}`, { cause: error }); }
      const { _state, ...metrics } = result;
      assert.ok(result.relativeResidual < 1e-7);
      assert.ok(Math.abs(result.horizontalMomentumResidual) < 1e-8);
      assert.ok(Math.abs(result.verticalMomentumResidual) < 1e-8);
      assert.ok(Math.abs(result.fullStepResidualX) < 1e-8, `${scenario.name} step ${step + 1} x=${result.fullStepResidualX}`);
      assert.ok(Math.abs(result.fullStepResidualY) < 1e-8, `${scenario.name} step ${step + 1} y=${result.fullStepResidualY}, remap=${JSON.stringify(result.matchedTransport)}`);
      if (swept && result.matchedTransport) {
        for (const axis of [result.matchedTransport.x, result.matchedTransport.y]) {
          assert.ok(axis.maximumVolumeResidual < 1e-9);
          assert.ok(Math.abs(axis.momentumResidual) < 1e-11);
          assert.ok(axis.energyChange < 1e-10);
          assert.ok(Number.isFinite(axis.maximumEdgeSpeed));
        }
      }
      assert.ok(result.kineticAfter <= result.kineticBefore + 1e-8);
      assert.ok(Math.abs(result.solidAreaRelativeErrorX) < 1e-8);
      assert.ok(Math.abs(result.solidAreaRelativeErrorY) < 1e-8);
      steps.push({ step: step + 1, centerX: state.centerX, centerY: state.centerY,
        velocityX: result.diskVelocityX, velocityY: result.diskVelocityY,
        maximumFluidSpeed: result.maximumFluidSpeed,
        fluidAreaX: result.fluidAreaX, fluidAreaY: result.fluidAreaY,
        remapImpulseX: result.remapImpulseX, remapImpulseY: result.remapImpulseY,
        unaccountedMomentumX: result.unaccountedMomentumX,
        unaccountedMomentumY: result.unaccountedMomentumY,
        fullStepResidualX: result.fullStepResidualX,
        fullStepResidualY: result.fullStepResidualY, relativeResidual: result.relativeResidual,
        horizontalMomentumResidual: result.horizontalMomentumResidual,
        verticalMomentumResidual: result.verticalMomentumResidual,
        ...(matched ? { matchedTransport: result.matchedTransport ?? null } : {}) });
      state = _state;
    }
    const areaX = steps[0].fluidAreaX, areaY = steps[0].fluidAreaY;
    assert.ok(steps.every(item => Math.abs(item.fluidAreaX - areaX) < 1e-10
      && Math.abs(item.fluidAreaY - areaY) < 1e-10));
    if (scenario.name === 'neutral-rest') {
      assert.ok(Math.hypot(...state.bodyVelocity) < 1e-10);
      assert.ok(steps.every(item => item.maximumFluidSpeed < 1e-10));
    } else {
      assert.ok(steps.some(item => Math.hypot(item.remapImpulseX, item.remapImpulseY) > 1e-8));
      if (scenario.name === 'light-moving') assert.ok(state.bodyVelocity[1] > 0);
      if (scenario.name === 'heavy-moving') assert.ok(state.bodyVelocity[1] < 0);
    }
    const maximumDirectDistanceCells = matched && !swept ? Math.max(...steps.flatMap(item =>
      item.matchedTransport ? [item.matchedTransport.x.maximumDistanceCells,
        item.matchedTransport.y.maximumDistanceCells] : [0])) : 0;
    return { ...scenario, steps, finalCenter: [state.centerX, state.centerY],
      finalVelocity: state.bodyVelocity,
      ...(matched && !swept ? { maximumDirectDistanceCells,
        impliedParcelSpeedMetresPerSecond: maximumDirectDistanceCells * motionDx / dt } : {}) };
  });
  const report = { kind: swept ? 'rf24-swept-volume-flux' : localEdges ? 'rf24-local-edge-remap'
    : matched ? 'rf24-volume-match-remap' : 'rf24-variational-moving-body',
    verdict: swept ? 'bounded-swept-prototype' : localEdges ? 'bounded-local-candidate'
      : matched ? 'rejected-nonlocal-transport' : 'bounded-prototype',
    qualified: false, parameters: { rho, gravity, dt, radius, dx: motionDx }, runs,
    scope: swept
      ? 'Twenty-four semi-implicit 2D MAC pressure substeps with translating disk and fixed free surface. The exact change in cut dual volumes is routed through open neighboring cell edges by a graph Laplacian; old donor velocities are upwinded once. Aperture velocity, positivity and energy must be diagnosed before qualification. No moving free surface, particles, rotation, contact or GPU.'
      : localEdges
      ? 'Twenty-four semi-implicit 2D MAC pressure substeps with translating disk and fixed free surface. Geometric volume is routed through wet neighboring dual cells and old donor velocities carry each edge flux. Shared-edge apertures and actual particle advection are not yet verified. No moving free surface, rotation, contact or GPU.'
      : matched
      ? 'Twenty-four semi-implicit 2D MAC pressure substeps with translating disk and fixed free surface. Shrinking and growing dual face volumes are matched through wet-cell paths and donor momentum is deposited directly at the remote target. The long paths make this candidate nonphysical; it is a rejected diagnostic, not a time-resolved advection law. No moving free surface, particles, rotation, contact or GPU.'
      : 'Twenty-four semi-implicit 2D MAC pressure substeps with translating disk and fixed free surface. Eulerian face values are reused across changing cut-cell areas; remap momentum is measured but not redistributed. No volume-conserving free-surface transport, particles, rotation, contact or GPU.' };
  if (motionSteps !== 24) report.scope = report.scope.replace('Twenty-four',
    motionSteps === 48 ? 'Forty-eight' : 'Ninety-six');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(runs.map(({ name, finalCenter, finalVelocity, steps }) =>
    ({ name, finalCenter, finalVelocity,
      maximumRemapImpulse: Math.max(...steps.map(item => Math.hypot(item.remapImpulseX, item.remapImpulseY))),
      maximumMomentumResidual: Math.max(...steps.map(item => Math.hypot(item.horizontalMomentumResidual, item.verticalMomentumResidual))) }))));
  process.exit(0);
}

const cases = process.argv.includes('--partial-sweep')
  ? Array.from({ length: 51 }, (_, i) => 0.16 + i * 0.005)
    .flatMap(centerY => [0.5, 1, 2].map(ratio => solve(process.argv.includes('--fine') ? 0.005 : 0.01, ratio, 0, 0, centerY)))
  : process.argv.includes('--partial')
  ? [0.01, 0.005].flatMap(dx => [0.16, 0.22, 0.28, 0.34, 0.41]
    .flatMap(centerY => [0, 0.25].flatMap(phaseX => [0.5, 1, 2]
      .map(ratio => solve(dx, ratio, phaseX, 0, centerY)))))
  : process.argv.includes('--sweep')
  ? [0, 0.25, 0.5, 0.75].flatMap(phaseX => [0, 0.25, 0.5, 0.75]
    .flatMap(phaseY => [0.5, 1, 2].map(ratio => solve(process.argv.includes('--fine') ? 0.005 : 0.01, ratio, phaseX, phaseY))))
  : process.argv.includes('--fine')
    ? [0, 0.25].flatMap(phaseY => [0.5, 1, 2].map(ratio => solve(0.005, ratio, 0, phaseY)))
    : [0.02, 0.01].flatMap(dx => [[0, 0], [0, 0.25], [0.25, 0.25]]
      .flatMap(([phaseX, phaseY]) => [0.5, 1, 2].map(ratio => solve(dx, ratio, phaseX, phaseY))));
for (const item of cases) {
  assert.ok(Math.abs(item.solidAreaRelativeErrorX) < 1e-8 && Math.abs(item.solidAreaRelativeErrorY) < 1e-8);
  assert.ok(item.relativeResidual < 1e-7 && item.iterations < (item.dx <= 0.005 ? 1024 : 512));
  assert.ok(Math.abs(item.horizontalMomentumResidual) < 1e-8 && Math.abs(item.verticalMomentumResidual) < 1e-8);
  assert.ok(item.kineticAfter <= item.kineticBefore + 1e-8);
  if (process.argv.includes('--partial')) {
    assert.ok(Math.abs(item.hydrostaticBuoyancyError) < 1e-8);
    assert.ok(Math.abs(item.hydrostaticPressureImpulseX) < 1e-8);
    if (item.submergedFraction < 1e-12) {
      assert.ok(Math.abs(item.diskVelocityY + gravity * dt) < 1e-8);
      assert.ok(item.maximumFluidSpeed < 1e-8);
    } else if (item.densityRatio >= 1 && item.submergedFraction < 1 - 1e-12) {
      assert.ok(item.diskVelocityY < 0);
    } else if (item.densityRatio === 0.5 && item.submergedFraction > 0.5 + 1e-6) {
      assert.ok(item.diskVelocityY > 0);
    } else if (item.densityRatio === 0.5 && item.submergedFraction < 0.5 - 1e-6) {
      assert.ok(item.diskVelocityY < 0);
    }
  } else if (item.densityRatio === 1) {
    assert.ok(Math.abs(item.diskVelocityX) < 1e-8 && Math.abs(item.diskVelocityY) < 1e-8);
    assert.ok(item.maximumFluidSpeed < 1e-8);
  } else if (item.densityRatio < 1) assert.ok(item.diskVelocityY > 0);
  else assert.ok(item.diskVelocityY < 0);
}
const report = { kind: process.argv.includes('--partial') ? 'rf24-variational-partial' : 'rf24-variational-ghost',
  verdict: 'bounded-prototype', qualified: false,
  parameters: { rho, gravity, dt, radius }, cases,
  scope: process.argv.includes('--partial')
    ? 'One f64 2D pressure projection for a disk intersecting or leaving a fixed free surface, with geometric submerged area and a full dry-plus-wet body mass. No surface motion, advection, contact, rotation, particles or GPU.'
    : 'One f64 2D pressure projection with exact fluid/solid MAC dual areas, dry top, fixed sides/bottom and a freely moving disk. Fully solid cell pressure corrections copy their nearest wet-cell correction around a hydrostatic extension; no advection, rotation, contact, particles or GPU.' };
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(cases.map(({ dx, phaseX, phaseY, densityRatio, diskVelocityY,
  maximumFluidSpeed, relativeResidual, verticalMomentumResidual, iterations }) =>
  ({ dx, phaseX, phaseY, densityRatio, diskVelocityY, maximumFluidSpeed,
    relativeResidual, verticalMomentumResidual, iterations }))));
