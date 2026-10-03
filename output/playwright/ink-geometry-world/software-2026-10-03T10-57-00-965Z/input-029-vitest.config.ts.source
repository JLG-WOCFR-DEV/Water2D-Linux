import { defineConfig } from 'vitest/config';

// Geometry fixtures compile/parse sizeable GLBs. Validate serially on
// shared workstations and CI; keep every test and its existing timeout.
export default defineConfig({
  test: { maxWorkers: 1, fileParallelism: false, dir: 'tests' },
});
