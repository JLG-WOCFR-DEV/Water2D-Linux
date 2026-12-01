import { legacyParamId } from './legacy-controls';
import type { ParamDef } from '../types';

export const legacyFlagAliases = Object.freeze({
  pcount: legacyParamId('o_pcount'),
  preset: legacyParamId('o_preset'),
  fps: legacyParamId('o_fps'),
  renderer: legacyParamId('o_renderer3d'),
  ambiance: legacyParamId('o_ambiance3'),
  tap: legacyParamId('o_tapOn'),
  cutaway: legacyParamId('o_cutaway'),
});
export function decodeLegacyFlag(
  flag: keyof typeof legacyFlagAliases,
  raw: string,
  decode: (def: ParamDef, raw: string) => unknown,
  def: ParamDef,
): unknown {
  if (flag === 'tap')
    return raw === '' || raw === '1' || raw === 'true'
      ? true
      : raw === '0' || raw === 'false'
        ? false
        : decode(def, raw);
  if (flag === 'cutaway')
    return raw === '0' || raw === 'open'
      ? false
      : raw === '' || raw === '1' || raw === 'closed'
        ? true
        : decode(def, raw);
  if (flag === 'ambiance') return raw === 'night' ? 'nuit' : raw === 'day' ? 'midi' : decode(def, raw);
  if (flag === 'renderer') {
    const alias: Record<string, string> = {
      waves: 'heightfield',
      water: 'heightfield',
      compose: 'hybrid',
      particles: 'billboard',
    };
    return decode(def, alias[raw] ?? raw);
  }
  return decode(def, raw);
}

/** Parsed legacy flags with no ParamDef: explicit disposition, never silently discarded from a URL. */
export const legacyFlagDecisions = Object.freeze([
  ...Object.keys(legacyFlagAliases).map((flag) => ({
    flag,
    decision: 'parameter',
    target: legacyFlagAliases[flag as keyof typeof legacyFlagAliases],
  })),
  ...'mode experience scene cameraangle zoom zx zy duck ball rock drain opencutaway'
    .split(' ')
    .map((flag) => ({ flag, decision: 'scene/command', target: 'RF-14/RF-41/RF-44/RF-54' })),
  ...'selftest visualsequence resize gpulongrun gputraction rendererswitch visible heightfieldclose ssfrview bisect steps warmup heightfieldlatebody benchmark prof debug debuggpu force cpu subgroups passiveInk passiveInkRender passiveInk3d passiveInkRender3d'
    .split(' ')
    .map((flag) => ({
      flag,
      decision: 'development/capability',
      target: 'RF-12/RF-13/RF-54; frozen legacy ink',
    })),
  ...'renderstride rhoscale iterations ipbf ipbfinterior ipbfnodamping fast ssfrfull pingpongjacobi legacyjacobiapply adaptiveiters heightfieldimpact novort nocoh vort legacy2dpasses'
    .split(' ')
    .map((flag) => ({
      flag,
      decision: 'unused by next',
      target: 'RF-54: remove after G-SWITCH; retained in legacy until then',
    })),
]);
