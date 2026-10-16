import currentShader from '../water.wgsl?raw';
import prototype from './world.wgsl?raw';
function section(start: string, end: string): string {
  const a = currentShader.indexOf(start), b = currentShader.indexOf(end, a);
  if (a < 0 || b < a) throw new Error('The M13 prototype needs the current shared scene functions');
  return currentShader.slice(a, b);
}
/** Exact M5 environment, glass Fresnel, tiles and tone map, with the same scene uniforms. No forked material constants. */
const waterIor = /let refracted = refract\(direction, normal, 1\.0 \/ ([\d.]+)\)/.exec(currentShader)?.[1];
if (!waterIor) throw new Error('Current renderer water IOR unavailable');
export const worldShader = prototype.replace('// @shared-body', section('struct Body {', '@group(0) @binding(7)'))
  .replace('@water-ior', waterIor).replace('// @shared-scene', section('fn areaSource(', '// Background seen outside the tank'))
  .replace('// @shared-tonemap', section('fn tonemap(', '@fragment'));
