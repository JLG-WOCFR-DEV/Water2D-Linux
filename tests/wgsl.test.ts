import { describe, it, expect } from 'vitest';
import { kAliveScan, kBodyAccum, kBodiesInt, kBodyPush as kBodyPush2, kDeltaCalc as kDeltaCalc2, kFinalize as kFinalize2, kGridScan, kGridScatter, kPredict as kPredict2, kRockAccum2, kRockInt2, kRenderPack, kWwEmit, kWwStep, kWwBody2, kWwRock2, kWwCluster2, kXsphCalc } from '../src/wgslComp';
import { brightProgram, FX_SIZE, FX_SLOT, GI_DIRS, GI_STEPS, giProgram, particlesProgram, shadeProgram } from '../src/wgsl';
import {
  blurDProgram,
  CORNERS_PER_PARTICLE,
  kAliveScan as kAliveScan3,
  kBodyAccum as kBodyAccum3,
  kBodyInt,
  kBodyPack,
  kBodyPush,
  kCompactB,
  kFillIndirect,
  kFillRenderIndirect,
  kFinalize,
  kGridCount as kGridCount3,
  kGridScan as kGridScan3,
  kGridScatter as kGridScatter3,
  kLambda as kLambda3,
  kDensityAudit,
  kPredict as kPredict3,
  kVCCCalc,
  kVCCApply,
  kAniso,
  kRenderSelect,
  ellipsoidProgram,
  kWwEmit3,
  kWwStep3,
  kRockAccum,
  kRockInt,
  kWwCluster,
  kWwBody3,
  kWwRock3,
  bloomBright3Program,
  bloomComp3Program,
  curvatureFlowProgram,
  gaussProgram,
  shade3Program,
  sphereProgram,
  thickProgram,
  temporalResolve3Program,
  wwBillboardProgram
} from '../src/wgsl3d';

describe('kernels WGSL (garde-fous de structure)', () => {
  it('XSPH 2D spécialisé conserve la somme de vitesse sans dépendre de curl', () => {
    expect(kXsphCalc).toContain('XSPH / RHO0 * ax');
    expect(kXsphCalc).toContain('velOld[j].x - velOld[i].x');
    expect(kXsphCalc).not.toContain('var<storage, read>       curl');
    expect(kXsphCalc).not.toContain('P.vortEps');
    expect(kXsphCalc).not.toContain('P.cohK');
  });

  it('accumulation des corps : atomique et plafonnée', () => {
    expect(kBodyAccum).toContain('atomicAdd');
    expect(kBodyAccum).toContain('2048');
  });

  it('intégration 2D : plus de boucle particules séquentielle', () => {
    expect(kBodiesInt).not.toContain('i < P.N');
    expect(kBodiesInt).toContain('bacc');
    expect(kBodyAccum).toContain('BODY_SAMPLE_PAD');
    expect(kBodyAccum).toContain('d2 >= inner * inner && d2 < R * R');
    expect(kBodiesInt).toContain('shellArea');
    expect(kBodiesInt).toContain('min(fc * S2C / shellArea, 1.0)');
    expect(kBodiesInt).toContain('exp(-8.0 * sub * P.dt)');
    expect(kBodiesInt).toContain('FLEX_MU');
    expect(kBodiesInt).toContain('0.52');
    expect(kBodiesInt).toContain('c = b + 1u');
    expect(kBodyPush2).toContain('FLEX_MU');
    expect(kBodyPush2).toContain('max(vn, 0.0)');
    expect(kRockAccum2).toContain('atomicAdd');
    expect(kRockInt2).toContain('FLEX_MU');
    expect(kRockInt2).toContain('0.52');
    expect(kFinalize2).toContain('vt * FLEX_MU');
  });

  it('projection 2D : une correction large ne peut pas traverser une paroi', () => {
    for (const shader of [kPredict2, kDeltaCalc2]) {
      expect(shader).toContain('x = clamp(x, P.tankL + MARGIN, P.tankR - MARGIN)');
      expect(shader).not.toContain('x >= P.tankL - MARGIN && x < P.tankL + MARGIN');
    }
  });

  it('finalisation 2D : referme côté et fond après les additions Float32 sans fermer le plafond', () => {
    expect(kFinalize2).toContain('var pos = qq[i].xy');
    expect(kFinalize2).toContain('if (pos.y > P.tankTop)');
    expect(kFinalize2).toContain('pos.x = clamp(pos.x, P.tankL + MARGIN, P.tankR - MARGIN)');
    expect(kFinalize2).toContain('pos.y = P.tankFloor - MARGIN');
    expect(kFinalize2).not.toContain('pos.y = P.tankTop');
  });

  it('vue voisins GPU : même définition que le CPU (/40, distance réelle)', () => {
    expect(kRenderPack).toContain('sidx');
    expect(kRenderPack).toContain('/ 40.0');
    expect(kRenderPack).toContain('HR2');
  });

  it('corps 3D : accumulation parallèle + intégration légère', () => {
    expect(kBodyAccum3).toContain('atomicAdd');
    expect(kBodyInt).not.toContain('i < P.N');
    expect(kBodyInt).toContain('bitcast<i32>');
    expect(kBodyInt).toContain('BODY_G');
    expect(kBodyInt).toContain('S3VOL');
    expect(kBodyInt).toContain('bm.y += P.grav * BODY_G * (sub / ratio)');
    expect(kBodyInt).toContain('shellVolume');
    expect(kBodyInt).toContain('BODY_SAMPLE_PAD');
    expect(kBodyInt).toContain('sub = min(fc * S3VOL / shellVolume, 1.0)');
    expect(kBodyInt).toContain('integrateQuatWorld');
    expect(kBodyInt).toContain('speedXZ > 1e-3');
    expect(kBodyInt).toContain('atan2(bm.x, bm.z)');
    expect(kBodyInt).toContain('righting');
    expect(kBodyInt).toContain('bState[b * 4u + 3u] = bq');
    expect(kBodyInt).not.toContain('bm.y * 0.86');
    expect(kBodyInt).toContain('exp(-7.0 * sub * P.dt)');
    expect(kBodyAccum3).toContain('Racc');
    expect(kBodyAccum3).toContain('d2 >= inner * inner && d2 < Racc * Racc');
    expect(kBodyAccum3).not.toContain('abs(dxyz.y) <');
    expect(kBodyInt).not.toMatch(/(?:bm\.y|sub|ratio)[^;\n]*\*\s*0\.55\b/);
    expect(shade3Program).toContain('fn envMap');
    expect(shade3Program).toContain('fn occluderShadow');
    expect(shade3Program).toContain('let bodyShade = occluderShadow(world)');
    expect(shade3Program).toContain('wcol *= 1.0 - bodyShade * 0.30');
    expect(shade3Program).toContain('vec3f(0.045, 0.16, 0.145)');
    expect(shade3Program).toContain('fn bodyWakeFoam');
    expect(shade3Program).toContain('fn bodyWaterContact');
    expect(shade3Program).toContain('let contour = bodyContactIsoPx(distance, pixelWorld)');
    expect(shade3Program).toContain('var contact = bodyContactIsoPx(gap, pixelWorld)');
    expect(shade3Program).not.toContain('sdfWidth * 2.6');
    expect(shade3Program).toContain('bodyDirectedWake(world, b.xyz, r, bodyVel(i).xyz, axes[2], waterY)');
    expect(shade3Program).toContain('bodyVisualSdLocal(local, r, b.w > 0.0)');
    expect(shade3Program).toContain('fn sunDir');
    expect(shade3Program).toContain('fn wallMeniscus');
    expect(shade3Program).toContain('fn bodyCount');
    expect(kBodyPack).toContain('outB[b * 4u + 1u]');
    expect(kBodyPack).toContain('outB[b * 4u + 2u]');
    expect(kBodyPack).toContain('outB[b * 4u + 3u]');
    expect(kBodyPush).toContain('P.dt * 4.5');
    expect(kBodyPush).toContain('FLEX_MU');
    expect(kBodyPush).toContain('cross(om, pos - bd.xyz)');
    expect(kBodyPush).toContain('duckProxyProject');
    expect(kBodyInt).toContain('duckProxyDisplacement');
    expect(kBodyInt).toContain('bState[b * 4u + 2u]');
    expect(kBodyInt).not.toContain('bState[b * 3u');
    expect(shade3Program).toContain('ENV.counts.x');
    expect(shade3Program).toContain('ENV.counts.y');
    expect(shade3Program).toContain('ENV.counts.z');
    expect(shade3Program).toContain('ENV.counts.w');
    expect(shade3Program).not.toContain('arrayLength(&rocks)');
    expect(shade3Program).not.toContain('let nS = min(96u, arrayLength(&solids))');
    expect(shade3Program).toContain('fn bodyOm');
    expect(shade3Program).toContain('fn bodyQuat');
    expect(shade3Program).toContain('fn bodyAxes');
    expect(shade3Program).not.toContain('length(face) > 32.0');
    expect(shade3Program).toContain('@binding(13)');
    expect(shade3Program).toContain('ENV.light.z');
    expect(shade3Program).toContain('ENV.light.w');
    expect(shade3Program).toContain('lamps[i * 3u]');
    expect(shade3Program).not.toContain('1.2 + lamps');
    expect(shade3Program).not.toContain('raySphere(ro, rd, a.xyz, 8.0)');
    expect(kBodyInt).not.toContain('lamps[');
    expect(kBodyPush).toContain('bv.y < -55.0');
    expect(shade3Program).toContain('wet');
    expect(shade3Program).toContain('stripe');
  });

  it('rendu 3D : billboard sphère analytique, sans multiplication N²', () => {
    expect(CORNERS_PER_PARTICLE).toBe(6);
    expect(kFillIndirect).toContain(`ind[0] = ${CORNERS_PER_PARTICLE}u`);
    expect(kFillIndirect).toContain('ind[1] = t');
    expect(kFillIndirect).not.toContain(`${CORNERS_PER_PARTICLE}u * t`);
    expect(sphereProgram).toContain('@builtin(instance_index) pi');
    expect(sphereProgram).toContain('@builtin(frag_depth)');
    expect(sphereProgram).toContain('fn sphHit');
    expect(kRenderSelect).toContain('gdata[i * 2u + 1u].w');
    expect(kRenderSelect).toContain('p.x - P.minX <= wallBand');
    expect(kRenderSelect).toContain('0x80000000u');
    expect(kRenderSelect).toContain('0x40000000u');
    expect(kRenderSelect).toContain('atomicAdd(&counts[0], 1u)');
    expect(kRenderSelect).toContain('renderHash');
    expect(kFillRenderIndirect).toContain('ind[1] = selected');
    expect(sphereProgram).toContain('renderIndices[pi]');
    expect(sphereProgram).toContain('in.surface == 0u');
  });

  it('grille 3D : convertit les positions depuis les bornes négatives du bac', () => {
    expect(kGridCount3).toContain('p.x - P.minX');
    expect(kGridCount3).toContain('p.y - P.minY');
    expect(kGridCount3).toContain('p.z - P.minZ');
  });

  it('scans : aucun index tid - 1 évalué via select', () => {
    for (const shader of [kGridScan, kAliveScan, kGridScan3, kAliveScan3]) {
      expect(shader).not.toMatch(/select\(0u,\s*\w+\[tid - 1u\]/);
      expect(shader).toContain('if (tid > 0u)');
    }
  });

  it('compaction : publie le total final incluant les émissions', () => {
    for (const shader of [kAliveScan, kAliveScan3]) {
      expect(shader).toContain('atomicStore(&counters[5], live)');
      expect(shader).toContain('min(live + P.emitN, CAPC)');
    }
  });

  it('voisinage : borne le travail même si une cellule est surchargée', () => {
    for (const shader of [kRenderPack, kLambda3]) {
      expect(shader).toContain('gstart[c] + MAX_CELL_CANDIDATES');
    }
  });

  it('densité 3D : expose maximum et moyenne absolue sans débordement', () => {
    expect(kLambda3).toContain('atomicMax(&counters[4]');
    expect(kLambda3).toContain('clamp(densityRelativeError, 0.0, 1.0) * 4096.0');
    expect(kLambda3).toContain('atomicAdd(&counters[6]');
    expect(kLambda3).toContain('atomicAdd(&counters[7], 1u)');
    expect(kDensityAudit).toContain('neighborCount >= 18u');
    expect(kDensityAudit).toContain('atomicAdd(&counters[13], 1u)');
    expect(kDensityAudit).toContain('atomicAdd(&counters[14]');
    expect(kDensityAudit).toContain('atomicAdd(&counters[15]');
    expect(kLambda3).toContain('let rho0 = rhoTarget()');
  });

  it('scans de grille : ne parcourent jamais plus de GRID_MAX cellules', () => {
    expect(kGridScan).toContain('min(GRID_MAX, arrayLength(&gcount))');
    expect(kGridScan3).toContain('min(GRID_MAX, arrayLength(&gcount))');
  });

  it('scatter : refuse d\'écrire sidx hors du tampon', () => {
    expect(kGridScatter).toContain('slot < min(CAPC, arrayLength(&sidx))');
    expect(kGridScatter3).toContain('slot < min(CAPC, arrayLength(&sidx))');
  });

  it('vue 2D : le pan est appliqué aux particules et à toSim', () => {
    expect(shadeProgram).toContain('P.panX');
    expect(particlesProgram).toContain('P.panX');
  });

  it('rendu 2D : speculaire et soleil sont des intensités d\'uniforme', () => {
    expect(shadeProgram).toContain('FX.spec');
    expect(shadeProgram).toContain('FX.sun');
    expect(shadeProgram).toContain('FX.glitter');
    expect(shadeProgram).toContain('lightDir');
    expect(FX_SIZE % 16).toBe(0);
    expect(Object.keys(FX_SLOT).length).toBeLessThanOrEqual(FX_SIZE / 4);
    expect(FX_SLOT.solidPts).toBe(28);
    expect(FX_SLOT.skyIntensity).toBe(29);
    expect(FX_SLOT.skyDay).toBe(30);
    expect(FX_SLOT.skyWarmth).toBe(31);
    expect(shadeProgram).toContain('@binding(14)');
    expect(shadeProgram).toContain('FX.solidPts');
    expect(shadeProgram).toContain('rawBi >= u32(max(P.bodyN, 0.0))');
  });

  it('caustiques 2D : motif sur les carreaux, pas une lueur de volume', () => {
    expect(shadeProgram).toContain('underC *= floorMul');
    expect(shadeProgram).not.toContain('vec3f(0.10, 0.18, 0.20)');
    expect(brightProgram).not.toContain('pow(max(dot(n, Hv), 0.0), 120.0)');
  });

  it('bloom 2D : UV Y inversé et luminance, pas de ghost du robinet', () => {
    expect(shadeProgram).toContain('1.0 - in.uv.y');
    expect(shadeProgram).toContain('bloomL');
    expect(shadeProgram).toContain('tapMask');
  });

  it('éclairage 2D : ciel GI réglable et rebonds bornés', () => {
    expect(shadeProgram).toContain('fn tileFloor');
    expect(shade3Program).toContain('fn vnoise');
    expect(shadeProgram).not.toContain('vec3f(1.0, 0.98, 0.92)');
    expect(shadeProgram).not.toContain('vec3f(1.0, 0.95, 0.85)');
    expect(shadeProgram).toContain('textureSampleLevel(gtex');
    expect(shadeProgram).toContain('FX.skyIntensity');
    expect(shadeProgram).toContain('FX.skyDay');
    expect(shadeProgram).toContain('FX.skyWarmth');
    expect(shadeProgram).toContain('fn skyTemperature');
    expect(shadeProgram).toContain('let waterScatterTint = vec3f(0.32, 0.70, 0.86)');
    expect(giProgram).toContain('max(FX.skyIntensity, 0.0)');
    expect(giProgram).toContain('clamp(FX.skyDay, 0.0, 1.0)');
    expect(giProgram).toContain('FX.skyWarmth');
    expect(giProgram).toContain('max(FX.lightInt, 0.0) * 0.12');
    expect(giProgram).toContain('i < GI_DIRS_MAX');
    expect(giProgram).toContain('s < GI_STEPS_MAX');
    expect(giProgram).toContain('FX.giDirs');
    expect(shadeProgram).toContain('FX.giMode');
    expect(GI_DIRS).toBe(12);
    expect(GI_STEPS).toBe(12);
  });

  it('éclairage 2D : spot/point posable et option seule source', () => {
    expect(shadeProgram).toContain('FX.lightSolo');
    expect(shadeProgram).toContain('fn lightAtt');
    expect(shadeProgram).toContain('FX.spotCone');
    expect(FX_SLOT.lightSolo).toBe(23);
    expect(FX_SLOT.spotCone).toBe(24);
  });

  it('éclairage 2D : intensité globale séparée des lampes', () => {
    expect(shadeProgram).toContain('FX.spotInt');
    expect(shadeProgram).toContain('fn globalAmt');
    expect(shadeProgram).toContain('fn spotAmt');
    expect(shadeProgram).toContain('fn fillAmt');
    expect(shadeProgram).toContain('fn lightRgb');
    expect(shadeProgram).toContain('lights[i * 3u]');
    expect(FX_SLOT.spotInt).toBe(27);
    expect(FX_SLOT.lightInt).toBe(16);
    expect(FX_SLOT.skyIntensity).not.toBe(FX_SLOT.lightInt);
  });

  it('whitewater : spawn borné, classification spray/foam/bulles', () => {
    expect(kWwEmit).toContain('MAX_WW_SPAWN');
    expect(kWwEmit).toContain('I_ta');
    expect(kWwEmit).toContain('I_wc');
    expect(kWwStep).toContain('typ = 1.0');
    expect(kWwStep).toContain('typ = 3.0');
    expect(kWwStep).toContain('vel.y *= 0.22');
    expect(kWwEmit).toContain('ww[slot * 2u].w > 0.02');
    expect(kWwEmit3).toContain('MAX_WW_SPAWN');
    expect(kWwEmit3).toContain('I_tap');
    expect(kWwEmit3).toContain('spd < 48.0');
    expect(wwBillboardProgram).toContain('vec3f(q.x, 0.04, q.y)');
    expect(shade3Program).toContain('fn interiorHitCol');
    expect(shade3Program).toContain('fn wallCausticCol');
    expect(shade3Program).toContain('fn tapSplashFoam');
    expect(kWwStep3).toContain('bubbleRiseSpeedReal(2.0 * size, gRatio)');
    expect(kWwStep3).toContain('bubbleJetHeight(popRadius)');
    expect(wwBillboardProgram).toContain('ww[ii * 2u]');
    expect(shadeProgram).toContain('wtex');
    expect(shadeProgram).toContain('var<storage, read> lights');
    expect(shadeProgram).toContain('fn lightAim');
    expect(shadeProgram).toContain('i * 3u');
    expect(FX_SLOT.wwAmt).toBe(25);
    expect(FX_SLOT.lightN).toBe(26);
  });

  it('SSFR 3D : UV framebuffer, sol du bac, parois, pas de plan fantôme', () => {
    expect(shade3Program).toContain('1.0 - in.uv.y');
    expect(blurDProgram(6)).toContain('1.0 - in.uv.y');
    expect(shade3Program).toContain('tankWall');
    expect(shade3Program).toContain('fn cutaway');
    expect(shade3Program).toContain('(bmin.y - ro.y) / rd.y');
    expect(shade3Program).not.toContain('camPos.y + 60.0');
    expect(shade3Program).toContain('var<storage, read> bodies');
    expect(shade3Program).not.toContain('vec3f(1.0, 0.98, 0.92)');
  });

  it('SSFR 3D : verre composite après l’eau (bac fermé laisse voir le liquide)', () => {
    expect(shade3Program).toContain('fn applyGlass');
    const water = shade3Program.indexOf('let isWater');
    const call = shade3Program.lastIndexOf('applyGlass(');
    expect(water).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(water);
  });

  it('SSFR 3D : opaques avant l’eau, émergence, liseré, lèvre cutaway', () => {
    expect(shade3Program).toContain('fn cutPlaneFoam');
    expect(shade3Program).toContain('fn selRim');
    expect(shade3Program).toContain('let tOpaque');
    expect(shade3Program).toContain('let poke');
    const bodies = shade3Program.lastIndexOf('let nBody = bodyCount()');
    const water = shade3Program.lastIndexOf('let isWater');
    expect(bodies).toBeGreaterThan(0);
    expect(water).toBeGreaterThan(bodies);
  });

  it('3D : l’eau reste dans le bac (plafond + clip SSFR)', () => {
    expect(kPredict3).toContain('fn confineBox');
    expect(kPredict3).toContain('P.maxY - MARGIN');
    expect(kPredict3).toContain('(P.mode & MODE_TAP_APERTURE) != 0u');
    expect(kBodyPush).toContain('confineBox(pos)');
    expect(sphereProgram).toContain('fn clipTank');
    expect(thickProgram).toContain('tankClipMax');
    expect(ellipsoidProgram).toContain('Sph.bmax');
    expect(sphereProgram).toContain('fn wallAdheredCenter');
    expect(ellipsoidProgram).toContain('Sph.wallAdhesion');
    expect(shade3Program).toContain('fn inTankLiquid');
  });

  it('SSFR 3D : studio, cadre d’aquarium, robinet en bec', () => {
    expect(shade3Program).toContain('fn studioHit');
    expect(shade3Program).toContain('fn tankAssetSurface');
    expect(shade3Program).toContain('fn plasterCol');
    expect(shade3Program).toContain('fn frameCol');
    expect(shade3Program).toContain('fn tapSurface');
    expect(kCompactB).toContain('(h1 - 0.5) * 6.0');
  });

  it('SSFR 3D : optique bac (Fresnel IOR, TIR, AgX, crêtes)', () => {
    expect(shade3Program).toContain('fn F0FromIor');
    expect(shade3Program).toContain('fn termFresnelSide');
    expect(shade3Program).toContain('fn filterNormal');
    expect(shade3Program).toContain('fwidth(n)');
    expect(shade3Program).toContain('let nWater = filterNormal');
    expect(shade3Program.indexOf('let nWater = filterNormal')).toBeLessThan(
      shade3Program.indexOf('if (isWater)')
    );
    expect(shade3Program).toContain('fn termCrest');
    expect(shade3Program).toContain('fn filmicOut');
    expect(shade3Program).toContain('return agxTonemap(hdr');
    expect(shade3Program).not.toContain('fn ACES');
    expect(shade3Program).toContain('spec2 * Fcl');
    expect(shade3Program).toContain('fn sheetSolarSpecFrom');
  });

  it('SSFR 3D : IBL studio (clé+fill) et lampes posables', () => {
    expect(shade3Program).toContain('fn fillDir');
    expect(shade3Program).toContain('fn envSky');
    expect(shade3Program).toContain('fn hdrEnv');
    expect(shade3Program).toContain('fn hfAvailable');
    expect(shade3Program).toContain('fn hfEnabled');
    expect(shade3Program).toContain('foamUnion(foamSilhouette');
    expect(shade3Program).toContain('ENV.sun.z < 0.5');
    expect(shade3Program).toContain('fn lampDiffuse');
    expect(shade3Program).toContain('fn lampSpec');
    expect(shade3Program).toContain('var<storage, read> lamps');
    expect(shade3Program).toContain('ENV.light');
    expect(shade3Program).toContain('fn selLamp');
  });

  it('SSFR 3D : hybride nappe = hit heightfield, splash = particules', () => {
    expect(shade3Program).toContain('fn hybridOnSheetBand');
    expect(shade3Program).toContain('fn hybridSheetWeight');
    expect(shade3Program).toContain('fn hybridFoamSilhouette');
    expect(shade3Program).toContain('fn hybridParticleInFront');
    expect(shade3Program).toContain('fn hfRayHit');
    expect(shade3Program).toContain('fn hybridAirborneSplash');
    expect(shade3Program).toContain('hybridAirborneSplash(depth,sheet.w,point.y,sheetY,S.ptR)');
    expect(shade3Program).toContain('hybridFoamSilhouette(termFoam(depthRaw, depthSm, rawField.z, smoothField.z), sheetWeight, wallSheet)');
    expect(shade3Program).toContain('if (hfAvailable() && !hfEnabled() && sheetWeight < 0.5)');
    expect(shade3Program).toContain('inTankXZ(sheet.xyz,bmin,bmax)');
    expect(shade3Program).toContain('smoothstep(0.5,10.0,wallDistance)');
    expect(shade3Program).toContain('hybridFoamAlbedoMix(sheetWeight)');
  });

  it('SSFR 3D : termes nommés, vues debug, pas de normales d icosphère', () => {
    expect(shade3Program).toContain('fn termFresnel');
    expect(shade3Program).toContain('fn termBeer');
    expect(shade3Program).toContain('fn termSpecular');
    expect(shade3Program).toContain('fn termFoam');
    expect(shade3Program).toContain('fn termRefract');
    expect(shade3Program).toContain('fn termAbsorb');
    expect(shade3Program).toContain('fn depthNormal');
    expect(shade3Program).toContain('fn isolateView');
    expect(shade3Program).toContain('let foamSilhouette');
    expect(shade3Program).toContain('let foamCrest');
    expect(shade3Program).toContain('let foamWake');
    expect(shade3Program).toContain('let foamMeniscus');
    expect(shade3Program).toContain('let wallSheet');
    expect(shade3Program).toContain('let opaqueOverlap');
    expect(shade3Program).toContain('S.view == 20u');
    expect(shade3Program).toContain('S.wFresnel');
    expect(shade3Program).toContain('S.view');
    expect(shade3Program).not.toContain('sSm.gba * 2.0 - 1.0');
    expect(shade3Program).toContain('vec3f(1.0) - beer');
    expect(shade3Program).toContain('let exactPath = scaled * 0.18');
    expect(shade3Program).toContain('log(1.0 + scaled / max(S.ptR, 1.0))');
    expect(shade3Program).toContain('@binding(18) var texBack');
    expect(shade3Program).toContain('let pairThickness = max(depthBack - surfaceDepth, 0.0)');
    expect(shade3Program).toContain('let pairValid = depthBack > surfaceDepth + 0.5');
    expect(shade3Program).toContain('let f0 = mix(0.04, 0.0036, cameraWetBlend)');
    expect(shade3Program).toContain('let secondaryF0 = mix(select(0.04, 0.0036, wetPane), 0.04, cameraWetBlend)');
    expect(sphereProgram).toContain('fn fsBack');
    expect(sphereProgram).toContain('fn clipTankBack');
    expect(ellipsoidProgram).toContain('let tFar = (-B + sqrt(disc))');
    expect(thickProgram).toContain('max(t1 - t0, 0.0)');
    expect(blurDProgram(12)).toContain('var lower = c.r - threshold');
    expect(blurDProgram(12)).toContain('exp(-distPx * distPx * invTwoSigma2)');
    expect(blurDProgram(16)).toContain('k <= 16');
    expect(sphereProgram).toContain('o.dist  = vec4f(tHit, in.isolation, owner, 1.0)');
    expect(ellipsoidProgram).toContain('o.dist = vec4f(tHit, in.isolation, owner, 1.0)');
    expect(blurDProgram(12)).toContain('mix(filtered, c.r, isolation)');
    expect(curvatureFlowProgram).toContain('mix(c.r + k, c.r, isolation)');
    expect(shade3Program).not.toContain('mix(n, -rd, isolation)');
    expect(shade3Program).toContain('max(boundaryUse, raw.y)');
    expect(blurDProgram(12)).toContain('D.focal * max(D.ptR, 1.0) / max(c.r, 1.0)');
    expect(curvatureFlowProgram).toContain('clamp(rPx * 0.28, 2.2, 4.0)');
    expect(gaussProgram(8)).toContain('D.gaussStep');
    expect(gaussProgram(8)).toContain('1.0 - in.uv.y');
    expect(gaussProgram(8)).toContain('exp(-fk * fk * 0.08)');
    expect(shade3Program).toContain('fn termCaustics');
    expect(shade3Program).toContain('return tankCaustics(hp)');
    expect(shade3Program).not.toContain('hp.xz * 0.038 + w');
    expect(shade3Program).not.toContain('fn projectedCaustics');
    expect(shade3Program).toContain('scenePbrColor: texture_2d_array<f32>');
    expect(shade3Program).toContain('scenePbrNormal: texture_2d_array<f32>');
    expect(shadeProgram).toContain('tilePBRTex');
    expect(shade3Program).toContain('fn ggxD');
    expect(shade3Program).toContain('fromBelow');
    expect(shade3Program).toContain('waterToAir');
    expect(shade3Program).toContain('inTankXZ(cam, bmin, bmax)');
    expect(shade3Program).not.toContain('fn perturbNormal');
    expect(kCompactB).toContain('0.32');
    expect(kFinalize).toContain('var bulk = pv[i].w');
    expect(kFinalize).not.toContain('let bulk');
    // Sommeil/amortissement dépendants de dt (C1) : plus de seuil fixe 16 px/s,
    // et un seul amortissement par sous-pas (kFinalize), pas dans kVCCApply.
    expect(kFinalize).toContain('settleVelocity(vel, pos)');
    expect(kFinalize).not.toContain('sp < 16.0');
    expect(kFinalize).toContain('0.35 * abs(P.grav) * P.dt');
    expect(kVCCCalc).toContain('vGate');
    expect(kVCCCalc).toContain('P.tension');
    expect(kVCCCalc).toContain('if (P.vortEps > 0.0)');
    expect(kPredict3).toContain('Mouse.force');
    expect(kVCCApply).not.toContain('sp < 16.0');
    // settleVelocity est défini dans HEAD (partagé) ; seul kFinalize doit l'appeler.
    expect(kVCCApply.slice(kVCCApply.lastIndexOf('fn main'))).not.toContain('settleVelocity(');
    expect(kVCCApply).toContain('MAXSPD');
    expect(sphereProgram).toContain('clamp(parts[id].w, 0.28, 1.0)');
    expect(sphereProgram).toContain('return pi * lodStride()');
    expect(sphereProgram).toContain('lodScale(weight)');
    expect(thickProgram).toContain('th * lodThicknessScale(in.weight)');
    expect(shadeProgram).toContain('fn tilePBR');
    expect(curvatureFlowProgram).toContain('let metricD = zx * zx + zy * zy + cz2');
    expect(curvatureFlowProgram).toContain('max(meanCurvature * cz2, 0.0)');
    expect(curvatureFlowProgram).toContain('D.ptR');
    expect(giProgram).toContain('fn tankWallSd');
    expect(giProgram).toContain('fn inTankAir');
    expect(giProgram).toContain('tr *= 0.38');
    expect(shadeProgram).toContain('fn tankOccludes');
    expect(shadeProgram).toContain('fn objectCaustic2');
    expect(shadeProgram).toContain('fn sunShafts2');
    expect(shadeProgram).toContain('occDisk');
    expect(shadeProgram).toContain('fn wakeFoam2');
    expect(shadeProgram).toContain('bd.z * 0.92');
    expect(shadeProgram).toContain('fn tankCavity');
    expect(shadeProgram).toContain('fn lightOccluded');
    expect(shadeProgram).toContain('gAmt < 0.02');
    expect(kAniso).toContain('fn jacobi');
    expect(kAniso).toContain('storeG');
    expect(kAniso).toContain('P.tension');
    expect(kAniso).toContain('smoothPos[i] = vec4f(xi + dbar * AN_LAMBDA, pv[i].w)');
    expect(curvatureFlowProgram).toContain('* 0.45');
    expect(shade3Program).toContain('fn solveFermatEntry');
    expect(shade3Program).toContain('fn jacobianFocus2d');
    expect(shade3Program).toContain('fn tankCausticsChroma');
    expect(shade3Program).toContain('fn agxTonemap');
    expect(shade3Program).toContain('fn glassSlabTransmittance');
    expect(ellipsoidProgram).toContain('fn kernelG');
    expect(ellipsoidProgram).toContain('gdata');
    expect(shade3Program).toContain('fn sampleBilateralR');
    expect(shade3Program).toContain('textureGather(0, tex, samp, uv)');
    expect(shade3Program).toContain('S.renderLod > 0.5');
    expect(shade3Program).toContain('headC');
    expect(shade3Program).toContain('fn duckBillSd');
    expect(shade3Program).toContain('fn rayEllipsoid');
    expect(shade3Program).toContain('bodySurfaceLocal(localRo, localRd, r, b.w > 0.0, bodyVel(index).w < 0.0)');
    expect(shade3Program).toContain('fn duckWingSd');
    expect(shade3Program).toContain('BodySurfaceHit(hit.distance, hit.normal, hit.color, hit.roughness)');
    expect(shade3Program).toContain('bodyScreenContact(hp, n, uv, rd, r, i, under)');
    expect(shade3Program).toContain('bodyContactIsoPx(distancePx, 1.0)');
    expect(shade3Program).toContain('abs(visibleDepth - closestDepth) > sdfWidth * 2.0');
    expect(shade3Program).toContain('bodyScreenContact(visible, worldNormal, closestUv, closestRay, r, i, false).y');
    expect(shade3Program).toContain('let contactLine = screenContact.y');
    expect(shade3Program).toContain('pbrMaterial(hp, n, albedo, bodyRoughness, 0.02)');
    expect(kBodyInt).toContain('abs(bd.w)');
    expect(kPredict3).toContain('step(1.0, P.tension)');
    expect(shade3Program).toContain('fn camUnderwater');
    expect(shade3Program).toContain('fn cameraWaterBlend');
    expect(shade3Program).toContain('fn viewBeer');
    expect(shade3Program).toContain('fn underwaterScatter');
    expect(shade3Program).toContain('fn underwaterVolumeVariation');
    expect(shade3Program).toContain('fn waterRadianceLinear');
    // Geometry and single incident extinction are exercised on the real GPU
    // by probe-surface-r30, including nonzero back thickness and an oracle.
    expect(shade3Program).toContain('waterRadianceLinear(wcol, pathW)');
    expect(shade3Program).toContain('rayAabbInterval(ro, rd, ENV.bmin.xyz, ENV.bmax.xyz)');
    // The transmission window is closed for every k <= 0 (physical TIR).
    // Direction/medium behavior is exercised by the 30 September GPU probe.
    expect(shade3Program).toContain('if (optical.k <= 0.0) { return vec3f(0.0); }');
    expect(shade3Program).toContain('return 0.5 * (rs * rs + rp * rp)');
    expect(shade3Program).toContain('let totalInternalReflection = waterToAir && kSnell <= 0.0');
    expect(shade3Program).toContain('* S.wFresnel, 1.0, totalInternalReflection)');
    expect(shade3Program).toContain('if (surface.simpleSheet || totalInternalReflection) { wcol = mix(refr2, ssr, Fcl) + spec2 * Fcl; }');
    expect(shade3Program).toContain('fn sheetCaustics');
    expect(shade3Program).toContain('lit *= tankCaustics(p)');
    expect(shade3Program).toContain('lit *= lampCaustics(p)');
    expect(shade3Program).toContain('bodySurfaceWorld(world, rdir, i, r)');
    expect(shade3Program).toContain('for (var i = 1u; i <= 16u; i++)');
    expect(shade3Program).toContain('abs(f) <= refinedTolerance');
    expect(wwBillboardProgram).toContain('texSm');
    expect(wwBillboardProgram).toContain('in.dist > wd + 6.0');
    expect(wwBillboardProgram).not.toContain('@builtin(frag_depth)');
  });

  it('mousse 3D : rotation et cellules Worley dérivées de graines entières', () => {
    expect(wwBillboardProgram).toContain('fn wwHash32(seed : u32) -> u32');
    expect(wwBillboardProgram).toContain('wwHash32(seed) >> 8u');
    expect(wwBillboardProgram).toContain('o.seed = wwHashUnit(ii)');
    expect(wwBillboardProgram).toContain('fn wwHash22(cell : vec2i)');
    expect(wwBillboardProgram).toContain('bitcast<vec2u>(cell)');
    expect(wwBillboardProgram).toContain('wwHash22(ip + g)');
    expect(wwBillboardProgram).not.toContain('fract(sin(');
  });

  it('Flex : rochers dynamiques, WW cluster, caustiques objets, bloom 3D', () => {
    expect(kRockAccum).toContain('atomicAdd');
    expect(kRockAccum).toContain('2048');
    expect(kRockInt).toContain('FLEX_MU');
    expect(kRockInt).toContain('r * 0.55');
    expect(kRockInt).toContain('0.52');
    expect(kRockInt).toContain('rCtl[k]');
    expect(kBodyInt).not.toMatch(/(?:bm\.y|sub|ratio)[^;\n]*\*\s*0\.55\b/);
    expect(kWwCluster).toContain('MAX_SOLID');
    expect(kWwCluster).toContain('MAX_WW_SPAWN');
    expect(kWwCluster).toContain('strain');
    expect(kWwCluster).toContain('rest[i]');
    expect(kWwCluster).toContain('qRotate');
    expect(kWwBody3).toContain('P.bodyN3');
    expect(kWwBody3).toContain('MAX_WW_SPAWN');
    expect(kWwBody2).toContain('P.bodyN');
    expect(kWwBody2).toContain('MAX_WW_SPAWN');
    expect(kWwRock2).toContain('o.w');
    expect(kWwRock2).toContain('MAX_WW_SPAWN');
    expect(kWwRock3).toContain('rVel');
    expect(kWwRock3).toContain('MAX_WW_SPAWN');
    expect(kWwCluster2).toContain('MAX_SOLID2');
    expect(kWwCluster2).toContain('MAX_WW_SPAWN');
    expect(kWwCluster2).toContain('strain');
    expect(shadeProgram).toContain('0.70710678');
    expect(shade3Program).toContain('fn clusterScale');
    expect(kFinalize).toContain('vt * FLEX_MU');
    expect(shade3Program).toContain('fn objectCaustic');
    expect(shade3Program).toContain('objectCaustic(p)');
    expect(shade3Program).toContain('fn lampCaustics');
    expect(shade3Program).toContain('projectToFloor(sp.xyz');
    expect(shade3Program).toContain('fn envLatlong');
    expect(shade3Program).toContain('fn envSkyRough');
    expect(shade3Program).toContain('fn tankContactAo');
    expect(shade3Program).toContain('lit *= tankContactAo(p)');
    expect(shade3Program).toContain('fn pbrMaterial');
    expect(shade3Program).toContain('envSkyRough(reflect(-V, n), r)');
    expect(shade3Program).toContain('let outsideTank');
    expect(shade3Program).toContain('fn sunShafts');
    expect(shade3Program).toContain('fn lampShafts');
    expect(shade3Program).toContain('if (under && S.view == 0u && !surfaceComposed)');
    expect(shade3Program).toContain('min(lampN(), 2u)');
    expect(shade3Program).toContain('fn lampBlocked');
    expect(shadeProgram).toContain('fn wallMeniscus2');
    expect(shade3Program).toContain('iblSpec');
    expect(shade3Program).toContain('@binding(16)');
    expect(bloomBright3Program).toContain('lum - 0.72');
    expect(bloomComp3Program).toContain('D.amt');
    expect(temporalResolve3Program).toContain('T.prevVp * vec4f(world, 1.0)');
    expect(temporalResolve3Program).toContain('let prevUv = vec2f');
    expect(temporalResolve3Program).toContain('let sameSurface = bothWater && abs(expectedPrevDist - hd) < depthGate');
    expect(temporalResolve3Program).toContain('@binding(6) var<uniform> R');
    expect(temporalResolve3Program).toContain('let hClamped = clamp(h.rgb');
    expect(temporalResolve3Program).toContain('fn temporalBodyReactive');
    expect(temporalResolve3Program).toContain('@binding(7) var<storage, read> currentBodies');
    expect(temporalResolve3Program).toContain('@binding(8) var<storage, read> previousBodies');
    expect(temporalResolve3Program).toContain('let orientationDelta');
    expect(temporalResolve3Program).toContain('* (1.0 - bodyReactive)');
    expect(shade3Program).toContain('fn taaJitterNdc');
    expect(shade3Program).toContain('let rd = rdOf(ndc);');
  });
});
