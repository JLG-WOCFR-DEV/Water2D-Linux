import { describe, expect, it } from 'vitest';
import { WATER_SHADER, WATER_SHADER_SECTIONS, waterShaderLocation } from '../src/next/render/core/water';

describe('O2 water shader sections', () => {
  it('joins the sections in order, each whole and headed by its banner', () => {
    expect(WATER_SHADER).toBe(WATER_SHADER_SECTIONS.map(([, source]) => source).join(''));
    for (const [file, source] of WATER_SHADER_SECTIONS) {
      expect(source.endsWith('\n'), file).toBe(true);
      if (file !== '00-bindings.wgsl') expect(source.startsWith('// ----------'), file).toBe(true);
    }
    for (const entry of [
      'fullscreenVs',
      'compositeFs',
      'spriteFs',
      'dropletVs',
      'dropletListVs',
      'dropletFs',
      'diffuseVs',
    ])
      expect(WATER_SHADER).toContain(`fn ${entry}(`);
  });
  it('maps a line of the joined shader back to its section file', () => {
    const lines = WATER_SHADER.split('\n');
    let first = 1;
    for (const [file, source] of WATER_SHADER_SECTIONS) {
      const count = source.split('\n').length - 1;
      expect(waterShaderLocation(first)).toEqual({ file, line: 1 });
      expect(lines[first - 1]).toBe(source.split('\n')[0]);
      expect(waterShaderLocation(first + count - 1)).toEqual({ file, line: count });
      first += count;
    }
    expect(waterShaderLocation(first)).toBeNull();
    expect(waterShaderLocation(0)).toBeNull();
  });
  // WGSL compilers copy a function at each call: with the table and the room looked up at each of the tracers' exits, the
  // composite took twice as long to compile, and four times as long again once water could lie on the table.
  it('looks outside the tank from one place', () => {
    const source = WATER_SHADER.replace(/\/\/[^\n]*/g, '');
    for (const name of ['outside', 'tableColour', 'deskWaterAt', 'boxPlaneOcclusion'])
      expect(source.match(new RegExp(`\\b${name}\\(`, 'g')), name).toHaveLength(2); // its definition and one call
  });
});

/** Bindings a fragment entry point reaches through its calls: what an automatic layout keeps. */
function reachedBindings(shader: string, entry: string): Set<number> {
  const source = shader.replace(/\/\/[^\n]*/g, ''); // a word in a comment reaches nothing
  const bodies = new Map<string, string>();
  for (const match of source.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
    let i = source.indexOf('{', match.index);
    const start = i;
    for (let depth = 0; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}' && --depth === 0) break;
    }
    bodies.set(match[1], source.slice(start, i + 1));
  }
  const globals = new Map(
    [...source.matchAll(/@binding\((\d+)\)\s*var(?:<[^>]*>)?\s+(\w+)/g)].map((m) => [m[2], Number(m[1])]),
  );
  const seen = new Set<string>(),
    queue = [entry],
    bindings = new Set<number>();
  while (queue.length) {
    const name = queue.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const word of bodies.get(name)?.match(/\b\w+\b/g) ?? []) {
      if (bodies.has(word)) queue.push(word);
      if (globals.has(word)) bindings.add(globals.get(word)!);
    }
  }
  return bindings;
}

describe('water composite bind groups', () => {
  it('gives each composite pipeline only bindings its shader reaches (several liquids stopped from 10 to 12 December)', async () => {
    const { readFileSync } = await import('node:fs');
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    const block = renderer.slice(
      renderer.indexOf('const composite = (pipeline'),
      renderer.indexOf('pass.drawIndirect'),
    );
    const common = [...block.slice(0, block.indexOf('...((oil')).matchAll(/^\s*\[(\d+),/gm)].map((m) =>
      Number(m[1]),
    );
    expect(common.length).toBeGreaterThan(20);
    const plain = reachedBindings(WATER_SHADER, 'compositeFs'),
      oil = reachedBindings(WATER_SHADER, 'oilCompositeFs');
    for (const binding of common) {
      expect(plain.has(binding), `compositeFs reaches binding ${binding}`).toBe(true);
      expect(oil.has(binding), `oilCompositeFs reaches binding ${binding}`).toBe(true);
    }
    // The pressure view only in the plain pipeline, the oil columns only in the oil one.
    expect([plain.has(57), oil.has(57)]).toEqual([true, false]);
    expect([plain.has(24), oil.has(24)]).toEqual([false, true]);
  });
});

describe('water drop bind groups', () => {
  it('gives the drop pipelines exactly the bindings their shaders reach (R19: lone drops seen as lenses)', async () => {
    const { readFileSync } = await import('node:fs');
    const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');
    const block = renderer.slice(
      renderer.indexOf('const droplets = dropParticles'),
      renderer.indexOf('if (dropParticles) sprites.drawIndexedIndirect'),
    );
    const listed = (text: string) => [...text.matchAll(/\[(\d+),/g)].map((m) => Number(m[1]));
    const list = listed(block.replace(/: \[\s*\[1,[\s\S]*?\]\)/, '')),
      plain = listed(block.replace(/\? \[\[41,[^\n]*\n/, '?\n'));
    const reach = (...entries: string[]) =>
      [...new Set(entries.flatMap((entry) => [...reachedBindings(WATER_SHADER, entry)]))].sort(
        (a, b) => a - b,
      );
    expect(list.sort((a, b) => a - b)).toEqual(reach('dropletListVs', 'dropletFs'));
    expect(plain.sort((a, b) => a - b)).toEqual(reach('dropletVs', 'dropletFs'));
  });
});
