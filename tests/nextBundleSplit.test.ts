import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadRuntime } from '../src/next/liquid/loadRuntime';
import { LiquidRuntime } from '../src/next/liquid/runtime';

const source = (path: string) => readFileSync(path, 'utf8');
/** Value imports only: `import type` is erased and keeps nothing in the chunk. */
const valueImports = (text: string, module: string) =>
  [...text.matchAll(/^import (?!type )[^;]*? from '([^']+)';/gms)].filter((match) => match[1] === module);

describe('O3: the workshop chunk split', () => {
  it('fetches the engine once, through loadRuntime', async () => {
    const first = loadRuntime();
    expect(loadRuntime()).toBe(first);
    expect(await first).toBe(LiquidRuntime);
  });

  it('keeps the engine out of the workshop and the page, which only preload it', () => {
    const workshop = source('src/next/ui/LiquidWorkshop.ts'),
      app = source('src/next/ui/App.ts');
    expect(valueImports(workshop, '../liquid/runtime')).toHaveLength(0);
    expect(valueImports(app, '../liquid/runtime')).toHaveLength(0);
    expect(workshop).toContain('loadRuntime().then(');
    expect(app).toMatch(/preloadEngine\(\);\n\s+import\('\.\/LiquidWorkshop'\)\.then\(/);
    expect(app.match(/= useWorkshop\(/g)).toHaveLength(2); // the free workshop and the experiences
  });

  it('fetches the parts only some visits show when they first appear', () => {
    const workshop = source('src/next/ui/LiquidWorkshop.ts'),
      hud = source('src/next/ui/PerformanceHud.ts');
    for (const part of ['MoonHandle', 'ProbeHandle']) {
      expect(valueImports(workshop, `./${part}`)).toHaveLength(0);
      expect(workshop).toContain(`import('./${part}')`);
    }
    for (const part of ['SimulationSettings', 'EngineMeasures']) {
      expect(valueImports(hud, `./${part}`)).toHaveLength(0);
      expect(hud).toContain(`import('./${part}')`);
    }
  });

  it('shows the loading screen while the engine arrives, and a retry if it never does', () => {
    const workshop = source('src/next/ui/LiquidWorkshop.ts'),
      loading = source('src/next/ui/Loading.ts');
    expect(workshop).toContain('source: runtime ?? ENGINE_PENDING,');
    expect(workshop).toContain('fault: engineFailed,');
    expect(loading).toContain("props.fault && props.gpuAvailable\n      ? { kind: 'fault' }");
  });

  it('groups the shared code into one chunk', () => {
    expect(source('vite.config.ts')).toContain("{ name: 'common', minShareCount: 2 }");
  });
});
