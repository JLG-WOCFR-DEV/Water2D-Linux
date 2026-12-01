/** Convert actual GpuPassProfiler.read() packets into the RF-13 budget schema. */
export function exportPassProfile(report, expectedPasses) {
  if (
    !report ||
    typeof report !== 'object' ||
    !Array.isArray(report.rounds) ||
    !report.rounds.length ||
    !Array.isArray(expectedPasses) ||
    !expectedPasses.length ||
    expectedPasses.some((name) => typeof name !== 'string' || !name.trim()) ||
    new Set(expectedPasses).size !== expectedPasses.length ||
    typeof report.device?.vendor !== 'string' ||
    !report.device.vendor.trim() ||
    typeof report.device?.architecture !== 'string' ||
    !report.device.architecture.trim()
  ) {
    throw Error('Invalid profiled GPU report or expected pass set');
  }
  const passes = expectedPasses.map((name) => ({ name, samplesMs: [] }));
  const rejectedFrames = [];
  let acceptedFrames = 0;
  for (const [index, round] of report.rounds.entries()) {
    const timings = round?.profile?.timings;
    if (
      round?.profile?.status !== 'measured' ||
      !Array.isArray(timings) ||
      timings.length !== expectedPasses.length ||
      timings.some(
        (timing, pass) =>
          timing?.name !== expectedPasses[pass] ||
          typeof timing.ms !== 'number' ||
          !Number.isFinite(timing.ms) ||
          timing.ms < 0,
      )
    ) {
      rejectedFrames.push(index);
      continue;
    }
    for (const [pass, timing] of timings.entries()) passes[pass].samplesMs.push(timing.ms);
    acceptedFrames++;
  }
  const pageErrors = report.pageErrors,
    consoleErrors = report.consoleErrors,
    gpuErrors = report.gpuErrors;
  const complete =
    report.passed === true &&
    report.device.fallback === false &&
    acceptedFrames === report.rounds.length &&
    Array.isArray(pageErrors) &&
    !pageErrors.length &&
    Array.isArray(consoleErrors) &&
    !consoleErrors.length &&
    Array.isArray(gpuErrors) &&
    !gpuErrors.length;
  return {
    schemaVersion: 1,
    deviceKey: report.device.vendor + '/' + report.device.architecture,
    complete,
    requestedFrames: report.rounds.length,
    acceptedFrames,
    rejectedFrames,
    passes,
    source: 'GpuPassProfiler.read / FrameGraphExecutor smoke',
    note: 'Intervals may overlap; sums are not exclusive GPU frame costs.',
  };
}
