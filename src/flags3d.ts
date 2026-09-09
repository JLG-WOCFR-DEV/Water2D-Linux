import type { FluidRendererKind3D } from './fluidRenderer3d';
import { parseLightingAmbiance3D, type LightingAmbiance3D } from './lightingAmbiance3d';

function rendererKind(value: unknown): FluidRendererKind3D {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'heightfield' || normalized === 'waves' || normalized === 'water') return 'heightfield';
  if (normalized === 'hybrid' || normalized === 'compose') return 'hybrid';
  return normalized === 'billboard' || normalized === 'particles' ? 'billboard' : 'ssfr';
}

export type CutawayMode3D = 'closed' | 'open';
export type CameraAngle3D = 'default' | 'front' | 'oblique' | 'close' | 'medium' | 'grazing' | 'far' | 'outside' | 'underwater';

/**
 * Feature flags 3D typés. Une URL `?cutaway` vs `?opencutaway` ne se
 * reproduisent plus : `cutaway` est un enum, pas un tas de `qs.has`.
 */
export interface Flags3D {
  selftest: string | null;
  visualSequence: number;
  pcount: number;
  resize: number;
  gpuLongrun: string | null;
  gpuTraction: boolean;
  renderStride: number;
  rhoScale: number;
  iterations: number;
  renderer: FluidRendererKind3D;
  rendererSwitch: FluidRendererKind3D | null;
  ipbf: boolean;
  ipbfInterior: boolean;
  ipbfNoDamping: boolean;
  fast: boolean;
  force: boolean;
  benchmark: boolean;
  prof: boolean;
  debug: boolean;
  subgroups: boolean;
  ssfrFull: boolean;
  pingpongJacobi: boolean;
  legacyJacobiApply: boolean;
  adaptiveIters: boolean;
  heightfieldImpact: boolean;
  visible: boolean;
  heightfieldClose: boolean;
  cameraAngle: CameraAngle3D;
  duck: boolean;
  ball: boolean;
  tap: boolean;
  drain: boolean;
  rock: boolean;
  cutaway: CutawayMode3D;
  ssfrView: string | null;
  preset: string | null;
  bisect: boolean;
  steps: number | null;
  warmup: number;
  heightfieldLateBody: boolean;
  fps: number;
  ambiance: LightingAmbiance3D | null;
}

function intParam(qs: URLSearchParams, key: string, fallback = NaN): number {
  const raw = qs.get(key);
  if (raw === null || raw === '') return fallback;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

function floatParam(qs: URLSearchParams, key: string, fallback = NaN): number {
  const raw = qs.get(key);
  if (raw === null || raw === '') return fallback;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function parseCutaway3D(qs: URLSearchParams): CutawayMode3D {
  const cut = qs.get('cutaway');
  if (cut === '0' || cut === 'open' || qs.has('opencutaway')) return 'open';
  return 'closed';
}

export function parseCameraAngle3D(qs: URLSearchParams): CameraAngle3D {
  const angle = qs.get('cameraangle');
  if (angle === 'front' || angle === 'oblique' || angle === 'close'
      || angle === 'medium' || angle === 'grazing'
      || angle === 'far' || angle === 'outside' || angle === 'underwater') return angle;
  return 'default';
}

export function parseFlags3D(search: string | URLSearchParams): Flags3D {
  const qs = typeof search === 'string'
    ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
    : search;
  const switchRaw = qs.get('rendererswitch');
  return {
    selftest: qs.get('selftest'),
    visualSequence: Math.min(Math.max(intParam(qs, 'visualsequence', 0) || 0, 0), 64),
    pcount: intParam(qs, 'pcount'),
    resize: intParam(qs, 'resize'),
    gpuLongrun: qs.get('gpulongrun'),
    gpuTraction: qs.has('gputraction'),
    renderStride: intParam(qs, 'renderstride', 0) || 0,
    rhoScale: floatParam(qs, 'rhoscale'),
    iterations: intParam(qs, 'iterations'),
    renderer: qs.has('renderer') ? rendererKind(qs.get('renderer')) : 'hybrid',
    rendererSwitch: qs.has('rendererswitch') ? rendererKind(switchRaw) : null,
    ipbf: qs.has('ipbf'),
    ipbfInterior: qs.has('ipbfinterior'),
    ipbfNoDamping: qs.has('ipbfnodamping'),
    fast: qs.has('fast'),
    force: qs.has('force'),
    benchmark: qs.has('benchmark'),
    prof: qs.has('prof'),
    debug: qs.has('debug') || qs.has('debuggpu'),
    subgroups: qs.has('subgroups'),
    ssfrFull: qs.has('ssfrfull'),
    pingpongJacobi: qs.has('pingpongjacobi'),
    legacyJacobiApply: qs.has('legacyjacobiapply'),
    adaptiveIters: qs.has('adaptiveiters'),
    heightfieldImpact: qs.has('heightfieldimpact'),
    visible: qs.has('visible'),
    heightfieldClose: qs.has('heightfieldclose'),
    cameraAngle: parseCameraAngle3D(qs),
    duck: qs.has('duck'),
    ball: qs.has('ball'),
    tap: qs.has('tap'),
    drain: qs.has('drain'),
    rock: qs.has('rock'),
    cutaway: parseCutaway3D(qs),
    ssfrView: qs.get('ssfrview'),
    preset: qs.get('preset'),
    bisect: qs.has('bisect'),
    steps: (() => {
      if (!qs.has('steps')) return null;
      const n = intParam(qs, 'steps');
      return Number.isFinite(n) ? n : null;
    })(),
    warmup: Math.min(Math.max(intParam(qs, 'warmup', 0) || 0, 0), 300),
    heightfieldLateBody: qs.has('heightfieldlatebody'),
    fps: floatParam(qs, 'fps'),
    ambiance: parseLightingAmbiance3D(qs),
  };
}

/** Une scène déclarée dans l'URL doit rester indépendante de la scène locale. */
export function hasExplicitScene3D(flags: Pick<Flags3D, 'duck' | 'ball' | 'rock'>): boolean {
  return flags.duck || flags.ball || flags.rock;
}
