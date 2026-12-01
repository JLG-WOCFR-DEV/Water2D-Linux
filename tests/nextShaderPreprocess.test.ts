import { expect, it } from 'vitest';
import { prepareShader, shaderLocation } from '../src/next/shaders/preprocess';
const config = { DIM: 2 as const, WORKGROUP: 256, HAS_SUBGROUPS: false };

it('expands relative includes and maps the compiler line back to the included source', () => {
  const shader = prepareShader(
    'scan/main.wgsl',
    { 'scan/main.wgsl': '#include "../common.wgsl"\nfn main() {}', 'common.wgsl': 'const X = 7u;' },
    config,
  );
  expect(shader.code).toContain('const DIM: u32 = 2u;');
  expect(shaderLocation(shader, 4)).toEqual({ file: 'common.wgsl', line: 1 });
  expect(shaderLocation(shader, 5)).toEqual({ file: 'scan/main.wgsl', line: 2 });
  expect(shaderLocation(shader, 0)).toBeNull();
  expect(shader.dependencies).toEqual(['scan/main.wgsl', 'common.wgsl']);
});
it('preserves directives inside nested WGSL comments without trying to load them', () => {
  const shader = prepareShader(
    'main',
    { main: '/* outer\n/* nested */\n#include "absent"\n*/\n// /* ignored\nfn main() {}' },
    config,
  );
  expect(shader.dependencies).toEqual(['main']);
  expect(shader.code).toContain('#include "absent"');
});
it('reports cycles with the exact dependency chain', () => {
  expect(() => prepareShader('a', { a: '#include "b"', b: '#include "a"' }, config)).toThrow('a -> b -> a');
});
it('refuses escape paths, malformed directives and missing files', () => {
  expect(() => prepareShader('main', { main: '#include "../secret"' }, config)).toThrow('escapes');
  expect(() => prepareShader('main', { main: '#define X 1' }, config)).toThrow('main:1');
  expect(() => prepareShader('absent', {}, config)).toThrow('Missing');
});
it('refuses unclosed comments and bounded recursion exhaustion', () => {
  expect(() => prepareShader('main', { main: '/* never closed' }, config)).toThrow('Unclosed');
  const sources = Object.fromEntries(
    Array.from({ length: 33 }, (_, i) => [String(i), `#include "${i + 1}"`]),
  );
  expect(() => prepareShader('0', sources, config)).toThrow('depth');
});
it('requires a supported dimension and power-of-two workgroup before shader creation', () => {
  expect(() => prepareShader('main', { main: '' }, { ...config, WORKGROUP: 17 })).toThrow('constants');
  expect(() => prepareShader('main', { main: '' }, { ...config, DIM: 4 as 2 })).toThrow('constants');
});
