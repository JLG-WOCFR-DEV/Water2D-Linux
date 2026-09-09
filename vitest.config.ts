import { defineConfig } from 'vitest/config';

// Geometry fixtures compile/parse sizeable GLBs. Bound worker fan-out on
// shared workstations and CI; keep every test and its existing timeout.
export default defineConfig({
  test: { maxWorkers: 2, minWorkers: 1 },
});
