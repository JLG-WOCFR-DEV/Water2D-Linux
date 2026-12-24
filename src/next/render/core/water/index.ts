import bindings from './00-bindings.wgsl?raw';
import density from './01-density.wgsl?raw';
import environment from './02-environment.wgsl?raw';
import geometry from './03-geometry.wgsl?raw';
import bodies from './04-bodies.wgsl?raw';
import field from './05-field.wgsl?raw';
import shading from './06-shading.wgsl?raw';
import ripples from './07-ripples.wgsl?raw';
import splashes from './08-splashes.wgsl?raw';
import foam from './09-foam.wgsl?raw';
import cloud from './10-cloud.wgsl?raw';
import jets from './11-jets.wgsl?raw';
import tap from './12-tap.wgsl?raw';
import wetness from './13-wetness.wgsl?raw';
import deskWater from './14-desk-water.wgsl?raw';
import light from './15-light.wgsl?raw';

/**
 * O2: the water renderer's shader, one file per section (bindings and constants first, then one effect each). They are
 * joined in this order into one module, exactly the former `water.wgsl`; WGSL needs no declaration order, the order only
 * keeps diagnostic line numbers readable (`waterShaderLocation`).
 */
export const WATER_SHADER_SECTIONS = Object.freeze([
  ['00-bindings.wgsl', bindings],
  ['01-density.wgsl', density],
  ['02-environment.wgsl', environment],
  ['03-geometry.wgsl', geometry],
  ['04-bodies.wgsl', bodies],
  ['05-field.wgsl', field],
  ['06-shading.wgsl', shading],
  ['07-ripples.wgsl', ripples],
  ['08-splashes.wgsl', splashes],
  ['09-foam.wgsl', foam],
  ['10-cloud.wgsl', cloud],
  ['11-jets.wgsl', jets],
  ['12-tap.wgsl', tap],
  ['13-wetness.wgsl', wetness],
  ['14-desk-water.wgsl', deskWater],
  ['15-light.wgsl', light],
] as const);

export const WATER_SHADER = WATER_SHADER_SECTIONS.map(([, source]) => source).join('');

export type TankShape = 'box' | 'sphere' | 'cylinder';
const SHAPE_LINE = 'const TANK_SHAPE = 0u;';
/** The same shader for a tank of this shape. Lines keep their numbers (`waterShaderLocation`). */
export function waterShader(shape: TankShape): string {
  if (!WATER_SHADER.includes(SHAPE_LINE)) throw new Error('TANK_SHAPE is missing from the water shader');
  return WATER_SHADER.replace(
    SHAPE_LINE,
    `const TANK_SHAPE = ${['box', 'sphere', 'cylinder'].indexOf(shape)}u;`,
  );
}

/** A one-based line of the joined shader (a WebGPU diagnostic) as its section file and line, or null. */
export function waterShaderLocation(line: number): { file: string; line: number } | null {
  if (!Number.isInteger(line) || line < 1) return null;
  let first = 1;
  for (const [file, source] of WATER_SHADER_SECTIONS) {
    const count = source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
    if (line < first + count) return { file, line: line - first + 1 };
    first += count;
  }
  return null;
}
