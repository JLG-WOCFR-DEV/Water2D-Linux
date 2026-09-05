/**
 * Validate the contract returned by a browser GPU self-test.
 * Kept dependency-free so it can be unit-tested without launching Chromium.
 */
export function validateGpuSelftestResult(result) {
  const reasons = [];
  if (!result || typeof result !== 'object') {
    reasons.push('résultat absent');
    return { ok: false, reasons };
  }

  if (result.ok !== true) reasons.push('ok !== true');
  for (const key of ['error', 'devErr', 'simErr', 'lost']) {
    if (result[key]) reasons.push(`${key}: ${String(result[key])}`);
  }
  if (result.bodiesY === 'timeout') reasons.push('bodiesY: timeout');
  else if (result.bodiesY && !Array.isArray(result.bodiesY) &&
           typeof result.bodiesY === 'object' && result.bodiesY.err) {
    reasons.push(`bodiesY: ${String(result.bodiesY.err)}`);
  }
  const pixels = result.pixelStats;
  if (pixels && typeof pixels === 'object') {
    const blackByCoverage = Number(pixels.nonBlackPct) <= 0;
    const avg = pixels.avg;
    const blackByAverage = Array.isArray(avg) && avg.length >= 3 &&
      avg.slice(0, 3).every(channel => Number(channel) <= 0);
    if (blackByCoverage || blackByAverage) reasons.push('rendu noir (pixelStats)');
  }
  if ('avgSpeed' in result &&
      (!Number.isFinite(result.avgSpeed) || result.avgSpeed <= 0)) {
    reasons.push(`avgSpeed invalide (${String(result.avgSpeed)})`);
  }
  if (result.dim === 3) {
    if (!Array.isArray(result.bodyStates)) {
      reasons.push('bodyStates 3D absents');
    } else {
      for (const [index, body] of result.bodyStates.entries()) {
        const vectors = [body?.position, body?.velocity, body?.angularVelocity, body?.quaternion];
        const finiteVectors = vectors.every(vector => Array.isArray(vector)
          && vector.length >= 3 && vector.every(Number.isFinite));
        if (!finiteVectors || !Number.isFinite(body?.floorClearance)) {
          reasons.push(`bodyStates[${index}]: état non fini`);
          continue;
        }
        if (body.position.length !== 3 || body.velocity.length !== 3
            || body.angularVelocity.length !== 3 || body.quaternion.length !== 4) {
          reasons.push(`bodyStates[${index}]: dimensions invalides`);
        }
        if (body.floorClearance < -0.5) reasons.push(`bodyStates[${index}]: sous le plancher`);
        if (!Number.isFinite(body.quaternionNorm)
            || Math.abs(body.quaternionNorm - 1) > 0.02) {
          reasons.push(`bodyStates[${index}]: quaternion non normalisé`);
        }
      }
    }
  }
  const transition = result.capacityTransition;
  if (transition && typeof transition === 'object') {
    const before = transition.before;
    const after = transition.after;
    const validCounts = before && after &&
      Number.isFinite(before.particleCount) && Number.isFinite(after.particleCount) &&
      before.particleCount === after.particleCount &&
      before.particleCount === transition.preservedCount;
    const validVolume = before && after &&
      Number.isFinite(before.totalVolume) && Number.isFinite(after.totalVolume) &&
      before.totalVolume === after.totalVolume;
    if (transition.changed !== true ||
        !Number.isFinite(transition.previousCapacity) ||
        !Number.isFinite(transition.capacity) ||
        transition.capacity <= transition.previousCapacity) {
      reasons.push('capacityTransition: croissance invalide');
    }
    if (!validCounts) reasons.push('capacityTransition: compte non conservé');
    if (!validVolume) reasons.push('capacityTransition: volume non conservé');
    if (!Number.isFinite(transition.spawnedCount) || transition.spawnedCount > transition.capacity) {
      reasons.push('capacityTransition: population finale invalide');
    }
  }
  const longrun = result.gpuLongrun;
  if (longrun && typeof longrun === 'object') {
    const initial = longrun.initial;
    const final = longrun.final;
    const drift = longrun.drift?.totalVolume?.relativeDelta;
    const failures = longrun.failures;
    const validCounts = initial && final &&
      Number.isFinite(initial.particleCount) && initial.particleCount > 0 &&
      final.particleCount === initial.particleCount &&
      longrun.countConserved === true;
    const validFinite = longrun.finite === true &&
      initial?.finitePositions === true && initial?.finiteVelocities === true &&
      initial?.finiteBodies === true &&
      final?.finitePositions === true && final?.finiteVelocities === true && final?.finiteBodies === true &&
      Number(final?.outsideDomain) === 0;
    const densityMax = longrun.densityPostProjectionMaximumRelativeError;
    const densityMean = longrun.densityPostProjectionMeanAbsoluteRelativeError;
    const densityInteriorMax = longrun.densityPostProjectionInteriorMaximumRelativeError;
    const densityInteriorMean = longrun.densityPostProjectionInteriorMeanAbsoluteRelativeError;
    if (!Array.isArray(failures) || failures.length > 0) {
      reasons.push(`gpuLongrun: échecs (${Array.isArray(failures) ? failures.join(' | ') : 'absents'})`);
    }
    if (!validCounts) reasons.push('gpuLongrun: compte non conservé');
    if (!validFinite) reasons.push('gpuLongrun: état physique invalide');
    if (!Number.isFinite(drift) || Math.abs(drift) > 0.01) reasons.push('gpuLongrun: dérive de volume > 1 %');
    if (!Array.isArray(longrun.samples) || longrun.samples.length === 0) reasons.push('gpuLongrun: checkpoints absents');
    if (longrun.scene !== 'rest' && longrun.motionObserved !== true) reasons.push('gpuLongrun: dynamique non observée');
    if (!densityMax || densityMax.count < 1 || !Number.isFinite(densityMax.p95) ||
        !densityMean || densityMean.count < 1 || !Number.isFinite(densityMean.p95)) {
      reasons.push('gpuLongrun: diagnostic de densité invalide');
    }
    if (!densityInteriorMax || densityInteriorMax.count < 1 || !Number.isFinite(densityInteriorMax.p95) ||
        !densityInteriorMean || densityInteriorMean.count < 1 || !Number.isFinite(densityInteriorMean.p95)) {
      reasons.push('gpuLongrun: diagnostic de densité intérieure invalide');
    }
  }
  const traction = result.gpuTraction;
  if (traction && typeof traction === 'object') {
    const failures = traction.failures;
    const curve = traction.curve;
    const initial = traction.initial;
    const final = traction.final;
    if (!Array.isArray(failures) || failures.length > 0) {
      reasons.push(`gpuTraction: échecs (${Array.isArray(failures) ? failures.join(' | ') : 'absents'})`);
    }
    if (!Number.isFinite(traction.particles) || traction.particles <= 0 ||
        initial?.particleCount !== traction.particles || final?.particleCount !== traction.particles ||
        curve?.countConserved !== true) {
      reasons.push('gpuTraction: compte non conservé');
    }
    if (curve?.finite !== true || curve?.domainConserved !== true ||
        initial?.finitePositions !== true || initial?.finiteVelocities !== true ||
        final?.finitePositions !== true || final?.finiteVelocities !== true) {
      reasons.push('gpuTraction: état physique invalide');
    }
    if (!Array.isArray(traction.samples) || traction.samples.length < 12 ||
        !Array.isArray(curve?.points) || curve.points.length !== traction.samples.length) {
      reasons.push('gpuTraction: courbe force–déplacement incomplète');
    }
    if (!Number.isFinite(curve?.effectiveSpecificStiffness) ||
        !Number.isFinite(curve?.peakKineticEnergyPerParticle) ||
        !Number.isFinite(curve?.maximumSevereClumpRatio)) {
      reasons.push('gpuTraction: métriques invalides');
    }
  }
  return { ok: reasons.length === 0, reasons };
}
