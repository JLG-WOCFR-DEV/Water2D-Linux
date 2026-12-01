/** Pure options and acceptance rules for the standard liquid L1 smoke. */
export function parseLiquidSmokeArgs(args, now = new Date()) {
  const options = {
    base: 'http://127.0.0.1:4186',
    routes: ['calme', 'lacher-balle', 'vagues'],
    seconds: 8,
    out: `output/liquid-smoke/${now.toISOString().replaceAll(':', '-')}`,
  };
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === '--help' && args.length === 1) return { ...options, help: true };
    if (!['--base', '--routes', '--seconds', '--out'].includes(key) || seen.has(key))
      throw new Error(`Unknown or repeated option: ${key}`);
    seen.add(key);
    const value = args[++index];
    if (!value || value.startsWith('--')) throw new Error(`Missing value: ${key}`);
    if (key === '--base') options.base = value.replace(/\/$/, '');
    if (key === '--routes') options.routes = value.split(',');
    if (key === '--seconds') options.seconds = Number(value);
    if (key === '--out') options.out = value;
  }
  const base = new URL(options.base);
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error('Invalid HTTP(S) base URL');
  if (!Number.isFinite(options.seconds) || options.seconds <= 0)
    throw new Error('seconds must be positive and finite');
  if (
    new Set(options.routes).size !== options.routes.length ||
    options.routes.some((route) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(route))
  )
    throw new Error('Invalid or repeated experience ids');
  return options;
}

export function liquidSmokeVerdict(runs, expectedRoutes) {
  return (
    expectedRoutes.length > 0 &&
    runs.length === expectedRoutes.length &&
    new Set(expectedRoutes).size === expectedRoutes.length &&
    runs.every(
      (run, index) =>
        run.route === expectedRoutes[index] &&
        run.ready === true &&
        run.readyAtEnd === true &&
        run.visibilityStart === 'visible' &&
        run.visibilityEnd === 'visible' &&
        run.hiddenDuringRun === false &&
        run.deviceCount > 0 &&
        typeof run.capture === 'string' &&
        run.capture.length > 0 &&
        !run.error &&
        run.pageErrors.length === 0 &&
        run.consoleErrors.length === 0 &&
        run.gpuErrors.length === 0,
    )
  );
}
