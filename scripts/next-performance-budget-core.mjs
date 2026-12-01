/** RF-13: report timestamp intervals individually; they are not additive GPU costs. */
export function percentileNearestRank(values, percentile) {
  if (
    !Array.isArray(values) ||
    values.length === 0 ||
    !Number.isFinite(percentile) ||
    percentile < 0 ||
    percentile > 1 ||
    values.some((value) => !Number.isFinite(value) || value < 0)
  ) {
    throw new Error('Invalid timing samples or percentile');
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(percentile * sorted.length) - 1)];
}

function uniqueNames(items, name) {
  const names = new Set();
  for (const item of items) {
    if (typeof item?.name !== 'string' || !item.name.trim() || names.has(item.name)) {
      throw new Error(`Invalid or duplicate ${name} name`);
    }
    names.add(item.name);
  }
}

/**
 * A report may describe a short exploratory run. It never qualifies a GPU or
 * converts overlapping timestamp intervals into an exclusive frame cost.
 */
export function reportPerformanceBudget(profile, budgets, { gate = false } = {}) {
  if (
    profile?.schemaVersion !== 1 ||
    budgets?.schemaVersion !== 1 ||
    typeof profile.deviceKey !== 'string' ||
    !profile.deviceKey.trim() ||
    typeof budgets.deviceKey !== 'string' ||
    !budgets.deviceKey.trim() ||
    !Array.isArray(profile.passes) ||
    !Array.isArray(budgets.passes)
  ) {
    throw new Error('Invalid performance profile or budget schema');
  }
  uniqueNames(profile.passes, 'profile pass');
  uniqueNames(budgets.passes, 'budget pass');
  for (const pass of profile.passes) {
    if (
      !Array.isArray(pass.samplesMs) ||
      pass.samplesMs.some((value) => !Number.isFinite(value) || value < 0)
    ) {
      throw new Error(`Invalid samples for ${pass.name}`);
    }
  }
  const compatibleDevice = profile.deviceKey === budgets.deviceKey;
  const profileByName = new Map(profile.passes.map((pass) => [pass.name, pass]));
  const rows = budgets.passes.map((budget) => {
    if (
      !Number.isFinite(budget.p95Ms) ||
      budget.p95Ms < 0 ||
      !Number.isSafeInteger(budget.minimumSamples) ||
      budget.minimumSamples < 1
    ) {
      throw new Error(`Invalid budget for ${budget.name}`);
    }
    const samples = profileByName.get(budget.name)?.samplesMs;
    const count = samples?.length ?? 0;
    const p95Ms = count ? percentileNearestRank(samples, 0.95) : null;
    const assessable = compatibleDevice && count >= budget.minimumSamples && profile.complete === true;
    return {
      name: budget.name,
      count,
      minimumSamples: budget.minimumSamples,
      p95Ms,
      budgetP95Ms: budget.p95Ms,
      status: assessable ? (p95Ms <= budget.p95Ms ? 'within-budget' : 'over-budget') : 'unassessed',
      reason: assessable
        ? null
        : !compatibleDevice
          ? 'device-mismatch'
          : profile.complete !== true
            ? 'incomplete-profile'
            : 'insufficient-samples',
    };
  });
  const unbudgetedPasses = profile.passes
    .filter((pass) => !budgets.passes.some((budget) => budget.name === pass.name))
    .map((pass) => pass.name);
  // L2 cannot silently pass after a new pass appears without an approved budget.
  const assessed =
    rows.length > 0 && unbudgetedPasses.length === 0 && rows.every((row) => row.status !== 'unassessed');
  const withinBudget = assessed && rows.every((row) => row.status === 'within-budget');
  return {
    schemaVersion: 1,
    mode: gate ? 'L2-gate' : 'report-only',
    deviceKey: profile.deviceKey,
    budgetDeviceKey: budgets.deviceKey,
    profileComplete: profile.complete === true,
    assessed,
    withinBudget,
    passed: gate ? withinBudget : null,
    rows,
    unbudgetedPasses,
    note: 'Per-pass timestamp intervals may overlap; no exclusive or total GPU cost is inferred.',
  };
}
