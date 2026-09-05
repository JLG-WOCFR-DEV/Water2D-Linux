import { describe, expect, it } from 'vitest';
import { BODY_SDF_WGSL, DUCK_EYE_CENTER_SCALE, DUCK_EYE_RADIUS_SCALE, duckEyeDirection } from '../src/shaders/3d/bodySdf';
import { heightfieldSurfaceProgram } from '../src/heightfieldRender3d';
import { shade3Program } from '../src/wgsl3d';
import { duckSurfaceDistance, traceDuckSurface } from '../scripts/duckTraceAuditCore.mjs';

describe('géométrie visible lissée des flotteurs', () => {
  it('sépare proxy physique et union SDF visible', () => {
    expect(BODY_SDF_WGSL).toContain('fn bodySmoothMin');
    expect(BODY_SDF_WGSL).toContain('fn duckSdLocal');
    expect(BODY_SDF_WGSL).toContain('fn duckTraceLocal');
    expect(BODY_SDF_WGSL).toContain('let proxyR = r * 1.56');
    expect(BODY_SDF_WGSL).toContain('step < 128u');
  });

  it('conserve les pièces visuelles sans réintroduire leurs sphères comme surface finale', () => {
    expect(BODY_SDF_WGSL).toContain('duckWingSd');
    expect(BODY_SDF_WGSL).toContain('duckBillSd');
    expect(BODY_SDF_WGSL).toContain('duckTailSd');
    expect(BODY_SDF_WGSL).toContain('fn duckPartLocal');
  });

  it('partage mouillage, ligne d’eau SDF et sillage directionnel sans écume au repos', () => {
    expect(BODY_SDF_WGSL).toContain('fn bodyVisualSdLocal');
    expect(BODY_SDF_WGSL).toContain('fn bodyWetMask');
    expect(BODY_SDF_WGSL).toContain('fn bodyWaterlineBand');
    expect(BODY_SDF_WGSL).toContain('fn bodyDirectedWake');
    expect(BODY_SDF_WGSL).toContain('let motion = smoothstep(4.0, 55.0, speed)');
    expect(BODY_SDF_WGSL).toContain('let behind = max(-longitudinal, 0.0)');
    expect(BODY_SDF_WGSL).toContain('* motion * surfaceBand');
  });

  it('ne perd plus les intersections rasantes réellement observées dans la vue proche', () => {
    // Coordonnées locales issues du readback contact-visible-sequence,
    // pixels (596,365) et (582,366), viewport 1280×720, rayon 30.
    const origin = [139.06245074807197, 82.63160841760192, 255.0955185674246];
    const directions = [
      [-0.42964825588115824, -0.22083714603477966, -0.8755759985416547],
      [-0.44575597012791074, -0.22141748163586417, -0.8673384068475648],
    ];
    const traceSource = BODY_SDF_WGSL.slice(BODY_SDF_WGSL.indexOf('fn duckTraceLocal'));
    const budget = Number(traceSource.match(/step < (\d+)u/)?.[1]);
    for (const direction of directions) {
      expect(traceDuckSurface(origin, direction, 30, 40)).toBeNull();
      const hit = traceDuckSurface(origin, direction, 30, budget);
      const reference = traceDuckSurface(origin, direction, 30, 512);
      expect(hit).not.toBeNull();
      expect(hit?.distance).toBeCloseTo(reference!.distance, 8);
      const point = origin.map((value, axis) => value + direction[axis] * hit!.distance);
      expect(Math.abs(duckSurfaceDistance(point, 30))).toBeLessThanOrEqual(30 * 0.0055);
    }
  });

  it('conserve une sortie immédiate lorsque le rayon manque le volume bornant', () => {
    expect(traceDuckSurface([100, 0, 100], [0, 0, 1], 30, 128)).toBeNull();
  });

  it('place les yeux sur la tête et non entièrement à l’intérieur', () => {
    for (const side of [-1, 1]) {
      const direction = duckEyeDirection(side);
      expect(Math.hypot(...direction)).toBeCloseTo(1, 10);
      const centerDistance = Math.hypot(...direction.map(v => v * DUCK_EYE_CENTER_SCALE));
      expect(centerDistance + DUCK_EYE_RADIUS_SCALE).toBeGreaterThan(1);
      expect(centerDistance - DUCK_EYE_RADIUS_SCALE).toBeLessThan(1);
      expect(direction[0] * side).toBeGreaterThan(0);
      expect(direction[2]).toBeGreaterThan(0);
    }
    // Régression documentée : auparavant toute la sphère noire était cachée.
    expect(Math.hypot(0.34, 0.16, 0.58) + 0.12).toBeLessThan(1);
  });

  it('trace la même géométrie locale dans les vues directes et réfléchies', () => {
    expect(shade3Program.match(/bodySurfaceWorld\(ro, rd, i, r\)/g)).toHaveLength(2);
    expect(heightfieldSurfaceProgram.match(/bodySurfaceWorldHf\(ro, rd, i\)/g)).toHaveLength(2);
    expect(shade3Program).not.toContain('r0 * select(1.0, 1.08, duck)');
    expect(shade3Program).toContain('pbrMaterialView(hp, n, albedo, bodyRoughness, 0.02, -rd)');
    expect(shade3Program).not.toContain('let spin = bodyOm(i).y');
    expect(heightfieldSurfaceProgram).toContain('heightfieldSceneReflection');
  });

  it.each([0, 0.7, 1.8])('retrouve le même point SDF depuis le rayon réfléchi et la caméra miroir (yaw=%s)', yaw => {
    // Oracle géométrique sur eau plane : aucune lecture de masque de rendu.
    // Un rayon issu de la caméra réfléchie dans y=0 doit poursuivre exactement
    // le trajet caméra → eau → objet, quelle que soit la pose locale du canard.
    const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
    const subtract = (a: number[], b: number[]) => a.map((v, i) => v - b[i]);
    const scale = (a: number[], s: number) => a.map(v => v * s);
    const unit = (a: number[]) => scale(a, 1 / Math.hypot(...a));
    const rotate = (p: number[], angle: number) => [
      Math.cos(angle) * p[0] + Math.sin(angle) * p[2], p[1],
      -Math.sin(angle) * p[0] + Math.cos(angle) * p[2],
    ];
    const radius = 30;
    const center = [8, 6, -12];
    const camera = [125, 90, 230];
    const mirrorCamera = [camera[0], -camera[1], camera[2]];
    const headTarget = add(center, rotate(scale([0, 0.62, 0.42], radius), yaw));
    const mirrorRay = unit(subtract(headTarget, mirrorCamera));
    const distanceToWater = -mirrorCamera[1] / mirrorRay[1];
    const waterHit = add(mirrorCamera, scale(mirrorRay, distanceToWater));
    const incidentRay = unit(subtract(waterHit, camera));
    const reflectedRay = [incidentRay[0], -incidentRay[1], incidentRay[2]];
    reflectedRay.forEach((v, i) => expect(v).toBeCloseTo(mirrorRay[i], 10));

    const local = (p: number[]) => rotate(subtract(p, center), -yaw);
    const directHit = traceDuckSurface(local(mirrorCamera), rotate(mirrorRay, -yaw), radius, 512);
    const reflectedHit = traceDuckSurface(local(waterHit), rotate(reflectedRay, -yaw), radius, 128);
    expect(directHit).not.toBeNull();
    expect(reflectedHit).not.toBeNull();
    // Deux raymarches démarrant à des points différents ont leur propre erreur
    // de convergence ; on compare les points, pas un hash de pixels.
    const expected = add(mirrorCamera, scale(mirrorRay, directHit!.distance));
    const actual = add(waterHit, scale(reflectedRay, reflectedHit!.distance));
    expect(Math.hypot(...subtract(expected, actual))).toBeLessThan(radius * 0.011);
    expect(actual[1]).toBeGreaterThan(0);
    expect(Math.abs(duckSurfaceDistance(local(actual), radius))).toBeLessThanOrEqual(radius * 0.0055);
  });
});
