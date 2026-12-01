import inventory from './legacy-controls.json';
import type { LegacyControl } from './extractLegacy';
import type { ParamDef } from '../types';

export const legacyControls: readonly LegacyControl[] = inventory as LegacyControl[];
const english: Record<string, string> = {
  tapOn: 'Enable tap',
  preset: 'Visual quality',
  auto: 'Adapt automatically',
  fps: 'Target frame rate',
  ambiance3: 'Ambiance',
  audioVol: 'Volume',
  water: 'Water level',
  box3: '3D tank size',
  tankW: 'Width',
  tankH: 'Height',
  tankX: 'Center X',
  holeW: 'Drain width',
  holeX: 'Drain position',
  liquidSurface: 'Continuous surface',
  blur: 'Field smoothing passes',
  cf: 'Curvature flow',
  res: 'Internal resolution',
  qual: 'Sharpness',
  tapR: 'Flow rate',
  tapX: 'Position',
  tapZ: 'Depth Z',
  caustics: 'Caustics',
  bloom: 'Bloom',
  refr: 'Refraction',
  foamT: 'Foam threshold',
  foamG: 'Foam intensity',
  foamD: 'Foam at depth',
  ww: 'Spray and bubbles',
  scatt: '2D indirect light',
  depthAbs: 'Depth absorption',
  renderer3d: 'Renderer',
  ssfrSpec: 'Specular',
  ssfrF: 'Reflections by angle',
  ssfrBeer: 'Attenuation by thickness',
  ssfrRefr: 'Refraction',
  ssfrAbs: 'Volume color',
  ssfrFoam: 'Surface foam',
  ssfrTh: 'Optical thickness',
  ssfrSigR: 'Red absorption',
  ssfrSigG: 'Green absorption',
  ssfrSigB: 'Blue absorption',
  ssfrIor: 'Index of refraction',
  ssfrRadius: 'Visual surface radius',
  ssfrRange: 'Depth tolerance',
  depthRadiusScale: 'Depth smoothing radius',
  depthMaxRadiusPx: 'Maximum smoothing radius',
  thicknessBlur: 'Thickness smoothing',
  taa3: 'Temporal stability',
  ssfrWall: 'Water to wall connection',
  sunAz3: 'Sun azimuth',
  sunEl3: 'Sun elevation',
  keyI3: 'Sun intensity',
  fillI3: 'Studio fill',
  cutaway: 'Closed tank',
  lightModel: 'Lighting model',
  giQual: 'Indirect light quality',
  spec: 'Specular',
  sun: 'Sun disk',
  glitter: 'Glitter',
  lightI: 'Direct sunlight',
  skyI: 'Sky and indirect light',
  skyDay: 'Night to day',
  skyWarm: 'Sky warmth',
  spotI: 'Lamp intensity',
  lightAz: 'Azimuth',
  lightEl: 'Elevation',
  lightKind: 'Light type',
  lightSolo: 'Only light source',
  spotCone: 'Cone opening',
  iso: 'Surface threshold',
  ptR: '2D outline radius',
  smth: 'Bilateral smoothing',
  pcount: 'Particles',
  sub: 'Physics substeps',
  coh: 'Cohesion',
  grav: 'Gravity',
  mR: 'Push radius',
  shapeK: 'Solid stiffness',
  solidPts: 'Cluster sprites',
  view: 'Debug view',
};
const enumEnglish: Record<string, readonly string[]> = {
  preset: ['Smooth', 'Balanced', 'Detail', 'Maximum detail'],
  fps: ['30 frames/s', '60 frames/s'],
  ambiance3: ['Noon', 'Night'],
  qual: ['Low', 'Medium', 'High', 'Native (HiDPI)'],
  renderer3d: ['Hybrid sheet and volume', 'SSFR surface', 'Particle billboards', 'Heightfield 256²'],
  lightModel: ['Classic', '2D indirect light'],
  giQual: ['Low', 'Medium', 'High'],
  lightKind: ['Directional', 'Point', 'Spot'],
  view: ['Liquid', 'Particles', 'Velocity', 'Pressure λ', 'Vorticity', 'Neighbors per particle'],
};
const groups: Record<string, string> = {};
for (const [group, ids] of Object.entries({
  quality: 'preset auto fps res qual',
  audio: 'audioVol',
  tank: 'water box3 tankW tankH tankX holeW holeX cutaway',
  emitter: 'tapOn tapR tapX tapZ',
  simulation: 'pcount sub coh grav shapeK',
  tools: 'mR',
  lighting:
    'ambiance3 sunAz3 sunEl3 keyI3 fillI3 lightModel giQual spec sun glitter lightI skyI skyDay skyWarm spotI lightAz lightEl lightKind lightSolo spotCone',
  debug: 'view solidPts cf',
}))
  for (const id of ids.split(' ')) groups[id] = group;
export const legacyParamId = (id: string) => `${groups[id.slice(2)] ?? 'render'}.${id.slice(2)}`;
const percent = new Set('audioVol water box3 tankW tankH tankX holeX res tapX tapZ'.split(' '));
const degrees = new Set('sunAz3 sunEl3 lightAz lightEl spotCone'.split(' '));
const simple = new Set('tapOn preset ambiance3 audioVol water pcount'.split(' '));

export const legacyMigration = Object.freeze(
  legacyControls.map((control) =>
    Object.freeze(
      control.kind === 'command'
        ? {
            legacyId: control.id,
            decision: 'command' as const,
            reason: 'Action, not persistent parameter; RF-42/RF-44/RF-49.',
          }
        : { legacyId: control.id, decision: 'parameter' as const, paramId: legacyParamId(control.id) },
    ),
  ),
);

/** The source values/units are migration data, not a new solver's calibrated SI settings (RF-15). */
export const legacyParamDefs: readonly ParamDef[] = legacyControls
  .filter((control) => control.kind !== 'command')
  .map((control) => {
    const name = control.id.slice(2),
      group = groups[name] ?? 'render';
    if (!english[name]) throw new Error(`Missing English translation: ${name}`);
    const unit = percent.has(name)
      ? '%'
      : degrees.has(name)
        ? '°'
        : name === 'pcount'
          ? 'particles'
          : name === 'depthMaxRadiusPx'
            ? 'px'
            : '';
    const base = {
      id: legacyParamId(control.id),
      label: { fr: control.label, en: english[name] },
      unit,
      group,
      owner: group,
      tier:
        control.hidden || group === 'debug' || name === 'auto'
          ? ('debug' as const)
          : simple.has(name)
            ? ('simple' as const)
            : ('lab' as const),
      urlFlag: `p.${legacyParamId(control.id)}`,
      help: {
        fr: `${control.label}. La valeur appliquée est affichée après validation.`,
        en: `${english[name]}. The applied value is displayed after validation.`,
      },
      ...(name === 'auto' ? { requires: 'legacy-quality-adaptation' } : {}),
    };
    switch (control.kind) {
      case 'number':
        return {
          ...base,
          kind: 'number',
          min: control.min!,
          max: control.max!,
          step: control.step!,
          default: control.default as number,
        };
      case 'bool':
        return { ...base, kind: 'bool', default: control.default as boolean };
      case 'enum':
        if (enumEnglish[name]?.length !== control.options!.length)
          throw new Error(`Missing option translation: ${name}`);
        return {
          ...base,
          kind: 'enum',
          default: control.default as string,
          options: control.options!.map((option, index) => ({
            value: option.value,
            label: { fr: option.label, en: enumEnglish[name][index] },
          })),
        };
      default:
        throw new Error('Command cannot be a parameter');
    }
  });
