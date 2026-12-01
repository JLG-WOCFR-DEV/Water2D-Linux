import { describe, expect, it } from 'vitest';
import {
  applyFluidRendererState3D,
  fluidRendererKind3D,
  snapshotFluidRendererState3D,
  type FluidRenderer3D,
} from '../src/fluidRenderer3d';
import { billboardFluidProgram } from '../src/billboardRender3d';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';
import {
  HEIGHTFIELD_RESOLUTION_3D,
  bodyHeightfieldImpulse3D,
  heightfieldWaveProgram,
  normalizeHeightfieldDisturbance3D,
} from '../src/heightfieldSurface3d';
import { SSFR_DEFAULTS } from '../src/ssfr';
import { ssfrParticleLod } from '../src/render3d';

function rendererState(overrides: Partial<FluidRenderer3D> = {}): FluidRenderer3D {
  return {
    kind: 'ssfr', canvas: {} as HTMLCanvasElement, device: {} as GPUDevice,
    lastErr: null, ptR: 15, wallAdhesion: 1, blurIterations: 2, cfIterations: 3,
    ssfr: { ...SSFR_DEFAULTS }, yaw: 0.7, pitch: -0.45, dist: 900,
    target: [0, 110, 0], flyEye: null, cssW: 960, cssH: 540, bw: 960, bh: 540,
    resolutionLimited: false, ssfrFullResolutionPixelBudget: 500_000,
    particleLodStrideOverride: 0, lastParticleLod: ssfrParticleLod(0), bloomAmt: 0.6,
    bloomOk: true, indirectBuf: null, headlessSet: false, frameColorTex: null, _renderPassCount: 0,
    gpuTimestampSupported: false,
    resize() {}, attachParticles() {}, attachBodies() {}, attachWhitewater() {}, attachSolids() {},
    attachRocks() {}, attachAniso() {}, attachSurfaceSelection() {}, setSurfaceSelectionCounts() {},
    async setHeadless() {}, setLights() {}, frame() {}, async readGpuProfile() { return null; },
    _camBasis() { return { eye: [0, 0, 0], fwd: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] }; },
    destroy() {},
    ...overrides,
  };
}

describe('fluid renderer 3D contract', () => {
  it('normalise SSFR, billboards, heightfield et les noms de compatibilité', () => {
    expect(fluidRendererKind3D('ssfr')).toBe('ssfr');
    expect(fluidRendererKind3D('billboard')).toBe('billboard');
    expect(fluidRendererKind3D('particles')).toBe('billboard');
    expect(fluidRendererKind3D('heightfield')).toBe('heightfield');
    expect(fluidRendererKind3D('waves')).toBe('heightfield');
    expect(fluidRendererKind3D('hybrid')).toBe('hybrid');
    expect(fluidRendererKind3D('unknown')).toBe('ssfr');
  });

  it('transfère caméra et qualité sans partager les tableaux mutables', () => {
    const source = rendererState({
      yaw: 1.2, pitch: -0.2, dist: 420, target: [4, 5, 6], flyEye: [7, 8, 9],
      ptR: 11, wallAdhesion: 0.65, particleLodStrideOverride: 4, temporalWeight: 0.74,
      ssfr: { ...SSFR_DEFAULTS, wFresnel: 1.7 },
    });
    const target = rendererState({ kind: 'billboard' });
    applyFluidRendererState3D(target, snapshotFluidRendererState3D(source));
    expect(target).toMatchObject({ yaw: 1.2, pitch: -0.2, dist: 420, ptR: 11, wallAdhesion: 0.65, particleLodStrideOverride: 4, temporalWeight: 0.74 });
    expect(target.target).toEqual([4, 5, 6]);
    expect(target.flyEye).toEqual([7, 8, 9]);
    expect(target.ssfr.wFresnel).toBe(1.7);
    expect(target.target).not.toBe(source.target);
    expect(target.ssfr).not.toBe(source.ssfr);
  });

  it('le shader indexe les mêmes buffers, avec LOD uniforme ou sélection de surface', () => {
    expect(billboardFluidProgram).toContain('particles: array<vec4f>');
    expect(billboardFluidProgram).toContain('selectedIndices: array<u32>');
    expect(billboardFluidProgram).toContain('instanceIndex * stride');
    expect(billboardFluidProgram).toContain('selectedIndices[instanceIndex]');
  });

  it('conserve les filtres SSFR après un détour par les billboards', () => {
    const source = rendererState({ depthRadiusScale: 0.7, depthMaxRadiusPx: 8, thicknessBlurIterations: 0 });
    const billboard = rendererState({ kind: 'billboard' });
    applyFluidRendererState3D(billboard, snapshotFluidRendererState3D(source));
    const restored = rendererState({ kind: 'hybrid' });
    applyFluidRendererState3D(restored, snapshotFluidRendererState3D(billboard));
    expect(restored).toMatchObject({ depthRadiusScale: 0.7, depthMaxRadiusPx: 8, thicknessBlurIterations: 0 });
    expect(snapshotFluidRendererState3D(rendererState())).toMatchObject({
      depthRadiusScale: 1, depthMaxRadiusPx: 16, thicknessBlurIterations: 1,
    });
  });

  it('le heightfield est une vraie grille GPU 256² avec propagation et optique', () => {
    expect(HEIGHTFIELD_RESOLUTION_3D).toBe(256);
    expect(heightfieldWaveProgram).toContain('@compute @workgroup_size(8, 8)');
    expect(heightfieldWaveProgram).toContain('laplacian');
    expect(heightfieldWaveProgram).toContain('disturbances[i]');
    expect(heightfieldSurfaceProgram).toContain('waveState: array<vec2f>');
    expect(heightfieldSurfaceProgram).toContain('refract(incident');
    expect(heightfieldSurfaceProgram).toContain('envSkyRough(reflect');
    expect(heightfieldSurfaceProgram).toContain('reflectionRoughness');
    expect(heightfieldSurfaceProgram).toContain('fn microWaterNormal');
    expect(heightfieldSurfaceProgram).toContain('microWaterNormal(water.world, water.normal)');
    expect(heightfieldSurfaceProgram).toContain('let underwater = heightfieldCameraUnderwater()');
    expect(heightfieldSurfaceProgram).toContain('let immersion = heightfieldCameraImmersion()');
    expect(heightfieldSurfaceProgram).not.toContain('params.grid.y - 0.25');
    expect(heightfieldSurfaceProgram).toContain('totalInternalReflection');
    expect(heightfieldSurfaceProgram).toContain('waterToAirTir(cosI, params.optics.x)');
    expect(heightfieldSurfaceProgram).toContain('in.world - faceN * 0.08, normalize(exitDir), 1e6, throughSurface, false');
    expect(heightfieldSurfaceProgram).toContain('let waterPath = heightfieldCameraWaterPath(in.world)');
    expect(heightfieldSurfaceProgram).toContain('let primaryF0 = mix(0.04, 0.0036, immersion)');
    expect(heightfieldSurfaceProgram).toContain('let secondaryF0 = mix(select(0.04, 0.0036, wetPane), 0.04, immersion)');
    expect(heightfieldSurfaceProgram).toContain('let secondaryF = secondaryF0 + (1.0 - secondaryF0)');
    expect(heightfieldSurfaceProgram).toContain('let paneAlpha = mix(clamp(0.07 + F * 0.62');
    expect(heightfieldSurfaceProgram).toContain('let underwaterGrade = mix(');
    expect(heightfieldSurfaceProgram).toContain('fn transmittedStudio');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldWaterAttenuation');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldUnderwaterComposite');
    expect(heightfieldSurfaceProgram).toContain('textureSampleLevel(scenePbrColor, scenePbrSampler, uv, material, lod)');
    expect(heightfieldSurfaceProgram).toContain('let reflectedFloorAverage = vec3f(0.48, 0.55, 0.56)');
    expect(heightfieldSurfaceProgram).toContain('smoothstep(0.28, 0.72, 1.0 - cosI)');
    expect(heightfieldSurfaceProgram).toContain('let transmittedLimit = vec3f(0.22, 0.42, 0.62)');
    expect(heightfieldSurfaceProgram).toContain('let transmittedRipple = 0.96 + 0.10');
    expect(heightfieldSurfaceProgram).toContain('let immersedGlassLimit = vec3f(0.16, 0.34, 0.54)');
    expect(heightfieldSurfaceProgram).toContain('let paneEdge = 1.0 - smoothstep(0.006, 0.025');
    expect(heightfieldSurfaceProgram).toContain('transmittedStudio(in.world + exitDir * 2.0');
    expect(heightfieldSurfaceProgram).toContain('sceneTex: texture_2d<f32>');
    expect(heightfieldSurfaceProgram).toContain('let refractedScene = textureSampleLevel(sceneTex');
    expect(heightfieldSurfaceProgram).toContain('let refraction = refractedScene;');
    expect(heightfieldSurfaceProgram).toContain('fn sheetBodyShade');
    expect(heightfieldSurfaceProgram).toContain('color *= 1.0 - sheetBodyShade(in.world) * 0.30');
    expect(heightfieldSurfaceProgram).not.toContain('vec3f(0.0080, 0.0036, 0.0015)');
    expect(heightfieldSurfaceProgram).toContain('return heightfieldWaterRadiance(color, distance);');
    expect(heightfieldSurfaceProgram).toContain('fn bodyAxesHf');
    expect(heightfieldSurfaceProgram).toContain('bodySurfaceLocal(localRo, localRd, abs(body.w), body.w > 0.0, bodies[index * 4u + 1u].w < 0.0)');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldBodyWake');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldBodyContact');
    expect(heightfieldSurfaceProgram).toContain('bodies[i * 4u + 1u].xyz');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldPlanarContact');
    expect(heightfieldSurfaceProgram).toContain('meshWaterlineDistance(world, index)');
    expect(heightfieldSurfaceProgram).not.toContain('sdfWidth * 2.6');
    expect(heightfieldSurfaceProgram).toContain('bodyDirectedWake(');
    expect(heightfieldSurfaceProgram).toContain('bodyVisualSdLocal(local, r, false)');
    expect(heightfieldSurfaceProgram).toContain('key * (0.16 + 0.78 * max(dot(normal, sunDir()), 0.0))');
    expect(heightfieldSurfaceProgram).toContain('key * (0.18 + 0.62 * nSun)');
    expect(heightfieldSurfaceProgram).toContain('let wet = bodyWetMask(hit.y, waterY, r)');
    expect(heightfieldSurfaceProgram).toContain('let scale = select(1.0, 1.62');
    expect(heightfieldSurfaceProgram).toContain('fn bodyEllipsoidHit');
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldWaterAt');
    expect(heightfieldSurfaceProgram).toContain('@builtin(frag_depth) depth');
    expect(heightfieldSurfaceProgram).toContain('fn waterVert');
    expect(heightfieldSurfaceProgram).toContain('vsCaustic');
    expect(heightfieldSurfaceProgram).toContain('oldArea / max(newArea, 1e-8)');
    expect(heightfieldSurfaceProgram).toContain('vsWall');
    expect(heightfieldSurfaceProgram).toContain('envFilmic');
    // Same AgX display transform as SSFR/hybrid filmicOut.
    expect(heightfieldSurfaceProgram).toContain('fn agxTonemap');
    expect(heightfieldSurfaceProgram).toMatch(/fn envFilmic\(hdr : vec3f\) -> vec3f \{\s*return agxTonemap\(hdr\);/);
    expect(heightfieldSurfaceProgram).toContain('sampleCaustic');
  });

  it('intègre les trajets immergés des objets et de leurs reflets avant tonemapping', () => {
    expect(heightfieldSurfaceProgram).toContain('fn heightfieldWaterRadiance');
    expect(heightfieldSurfaceProgram).toContain('max(distance, 0.0) * params.optics.y');
    expect(heightfieldSurfaceProgram).toContain('fn immersedPathLength');
    expect(heightfieldSurfaceProgram).toContain('return immersedPathLength(eye, hit, bmin, params.grid.y, bmax)');
    expect(heightfieldSurfaceProgram).toContain('if (underwater) { return heightfieldWaterRadiance(color, nearest); }');
    expect(heightfieldSurfaceProgram).toContain('reflected, tBottom, reflectedFloor, true');
    expect(heightfieldSurfaceProgram).toContain('colorUnder = heightfieldWaterRadiance(colorUnder, waterPath)');
    expect(heightfieldSurfaceProgram).toContain('envFilmic(heightfieldWaterRadiance(color, heightfieldCameraWaterPath(hit)))');
  });

  it('applique AgX aux couleurs de scène échantillonnées et à la sortie directe', () => {
    expect(heightfieldSurfaceProgram).toMatch(/fn envFilmic\(hdr : vec3f\) -> vec3f \{\s*return agxTonemap\(hdr\);/);
    expect(heightfieldSurfaceProgram).not.toContain('envAces');
    expect(heightfieldSurfaceProgram).toContain('let refraction = refractedScene;');
    expect(heightfieldSurfaceProgram).toContain('let reflectedDisplay = envFilmic(reflection + solar + localSpecular);');
    expect(heightfieldSurfaceProgram).toContain('mix(refraction, reflectedDisplay, fresnel)');
  });

  it('normalise les impacts monde dans le domaine sans laisser passer NaN', () => {
    expect(normalizeHeightfieldDisturbance3D({
      x: 0, z: 220, radius: 22, strength: Number.NaN, source: 'body',
    })).toEqual({ x: 0.5, z: 1, radius: 0.05, strength: 0, source: 'body' });
  });

  it('transmet le mouvement du flotteur sans entretenir une bosse au repos', () => {
    expect(bodyHeightfieldImpulse3D(0)).toBe(0);
    expect(bodyHeightfieldImpulse3D(2.9)).toBe(0);
    expect(bodyHeightfieldImpulse3D(-20)).toBeLessThan(0);
    expect(bodyHeightfieldImpulse3D(20)).toBeGreaterThan(0);
    expect(bodyHeightfieldImpulse3D(1_000)).toBe(22);
    expect(bodyHeightfieldImpulse3D(Number.NaN)).toBe(0);
  });
});
