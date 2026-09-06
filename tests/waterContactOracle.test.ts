import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildPlaneContactOracle, comparePlaneContactOracle, projectContactPoint, intersectTrianglesWithPlane, type PlaneContactScene } from '../scripts/waterContactOracle.mjs';
import { loadContactOracleAsset } from '../scripts/contactOracleAssets.mjs';
import { contactFixtureScenes, renderContactWitness, contactNegativeMasks } from '../scripts/contactOracleWitnesses.mjs';
const asset = await loadContactOracleAsset();
const bvh = asset.geometry.buildMeshBvh(asset.triangles);

const unit = (a: number[]) => a.map(v => v / Math.hypot(...a));
const scene = (type: 'duck' | 'ball' = 'ball'): PlaneContactScene => {
  const fwd = unit([0, -80, -250]);
  return { camera: { eye: [0, 180, 250], fwd, right: [1, 0, 0], up: [0, -fwd[2], fwd[1]] },
    width: 640, height: 360, tanF: Math.tan(25 * Math.PI / 180), waterLevel: 100,
    mesh: type === 'duck' ? asset.mesh : undefined,
    body: { type, radius: 30, position: [0, 100, 0], quaternion: [0, 0, 0, 1] } };
};

describe('contour attendu indépendant sur plan contrôlé', () => {
  it('projette le centre optique au centre des pixels natifs et exclut le derrière caméra', () => {
    const s = scene();
    const center = s.camera.eye.map((v, i) => v + s.camera.fwd[i] * 100);
    const projected = projectContactPoint(center, s.camera, s.width, s.height, s.tanF);
    expect(projected).not.toBeNull();
    // Round-off from the orthonormal basis is not an error of one pixel.
    expect(projected![0]).toBeCloseTo(320, 10);
    expect(projected![1]).toBeCloseTo(180, 10);
    expect(projectContactPoint(s.camera.eye, s.camera, s.width, s.height, s.tanF)).toBeNull();
  });

  it('retrouve le cercle analytique sphère/plan et son occlusion sans lire le masque', () => {
    const s = scene();
    s.body.position[1] = 108;
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.samples.length).toBeGreaterThan(100);
    expect(oracle.unresolvedLength).toBe(0);
    expect(oracle.visibleLength).toBeGreaterThan(10);
    expect(oracle.occludedLength).toBeGreaterThan(10);
    for (const sample of oracle.samples) {
      expect(sample.world[1]).toBe(100);
      expect(Math.hypot(sample.world[0], sample.world[2])).toBeCloseTo(Math.sqrt(30 ** 2 - 8 ** 2), 2);
      const normal = sample.world.map((v, i) => (v - s.body.position[i]) / 30);
      const cosine = normal.reduce((sum, v, i) => sum + v * (s.camera.eye[i] - sample.world[i]), 0);
      if (Math.abs(cosine) > 8) expect(sample.visibility).toBe(cosine > 0 ? 'visible' : 'occluded');
    }
  });

  it('exige le GLB visible et refuse le repli implicite sur le SDF', () => {
    const s = scene('duck');
    expect(() => buildPlaneContactOracle({ ...s, mesh: undefined })).toThrow(/triangles/);
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.geometry).toBe(asset.mesh.id);
    expect(oracle.meshSha256).toBe(asset.mesh.sha256);
    expect(oracle.visibleLength).toBeGreaterThan(30);
  });

  it('coupe les triangles, déduplique les arêtes partagées et refuse une face coplanaire', () => {
    const triangles = [[[0, 0, 0], [2, 0, 0], [0, 2, 0]], [[2, 0, 0], [0, 0, 0], [0, -2, 0]]];
    expect(intersectTrianglesWithPlane(triangles, 0)).toEqual([[[0, 0, 0], [2, 0, 0]]]);
    expect(intersectTrianglesWithPlane([triangles[0]], 1)).toEqual([[[0, 1, 0], [1, 1, 0]]]);
    expect(() => intersectTrianglesWithPlane([[[0, 0, 0], [2, 0, 0], [0, 0, 2]]], 0)).toThrow(/coplanaire/);
  });

  it('retrouve la coupe carrée d’un cube et sa seule face avant visible', () => {
    const s = scene('duck');
    const faces = [
      [[-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1]],
      [[-1,-1,-1], [-1,1,-1], [1,1,-1], [1,-1,-1]],
      [[-1,-1,-1], [-1,-1,1], [-1,1,1], [-1,1,-1]],
      [[1,-1,-1], [1,1,-1], [1,1,1], [1,-1,1]],
      [[-1,1,-1], [-1,1,1], [1,1,1], [1,1,-1]],
      [[-1,-1,-1], [1,-1,-1], [1,-1,1], [-1,-1,1]],
    ];
    s.mesh = { id: 'analytic-cube', sha256: 'test', triangles: faces.flatMap(f => [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]) };
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.visibleLength).toBeGreaterThan(50);
    for (const sample of oracle.samples) {
      expect(sample.world[1]).toBe(100);
      expect(Math.max(Math.abs(sample.world[0]), Math.abs(sample.world[2]))).toBeCloseTo(30, 8);
      expect(sample.visibility).toBe(sample.world[2] > 29.999 ? 'visible' : 'occluded');
    }
  });

  it('tient compte des occluders fournis en coordonnées monde', () => {
    const s = scene();
    s.occluders = [[[-100, 50, 80], [100, 50, 80], [100, 200, 80]],
      [[-100, 50, 80], [100, 200, 80], [-100, 200, 80]]];
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.visibleLength).toBe(0);
    expect(oracle.occludedLength).toBeGreaterThan(100);
    expect(oracle.scope).toContain('supplied-occluders');
  });

  it('converge en doublant la finesse sans changer les seuils', () => {
    const s = scene('duck');
    const coarse = buildPlaneContactOracle(s);
    const fine = buildPlaneContactOracle(s, { sampleSpacing: 0.3 });
    expect(Math.abs(coarse.visibleLength / fine.visibleLength - 1)).toBeLessThan(0.02);
  });

  for (const fixture of contactFixtureScenes(asset.mesh)) it(`témoins indépendants et cinq attaques : ${fixture.name}`, () => {
    const oracle = buildPlaneContactOracle(fixture);
    const witness = renderContactWitness(fixture, (origin, ray) => asset.geometry.intersectMesh(bvh, origin, ray));
    const compare = (pixels: Uint8Array) => comparePlaneContactOracle(oracle, pixels, fixture.width, fixture.height);
    expect(witness.crossings).toBeGreaterThan(20);
    expect(compare(witness.pixels).passed).toBe(true);
    for (const [name, pixels] of Object.entries(contactNegativeMasks(witness.pixels, oracle, fixture.width, fixture.height))) {
      expect(compare(pixels).passed, name).toBe(false);
    }
  });

  it('ne demande pas un contour pour un objet hors de l’eau, mais ne le qualifie pas', () => {
    const s = scene(); s.body.position[1] = 160;
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.samples).toHaveLength(0);
    expect(comparePlaneContactOracle(oracle, new Uint8Array(s.width * s.height * 4), s.width, s.height).passed).toBe(false);
    const tiny = buildPlaneContactOracle({ ...scene(), body: { ...scene().body, radius: 0.1 } });
    expect(tiny.visibleLength).toBeGreaterThan(0);
    expect(comparePlaneContactOracle(tiny, new Uint8Array(s.width * s.height * 4).fill(255), s.width, s.height).reasons).toContain('visible-contour-too-small');
  });

  it('détecte un segment visible manquant sans pénaliser la moitié occultée', () => {
    const s = scene(); const oracle = buildPlaneContactOracle(s);
    const mask = new Uint8Array(s.width * s.height * 4);
    for (const sample of oracle.samples.filter(p => p.visibility === 'visible')) {
      const x = Math.floor(sample.pixel[0]), y = Math.floor(sample.pixel[1]);
      mask.set([255, 255, 255, 255], (y * s.width + x) * 4);
    }
    expect(comparePlaneContactOracle(oracle, mask, s.width, s.height).visibleCoverage).toBe(1);
    const broken = mask.slice();
    for (let y = 0; y < s.height; y++) for (let x = 300; x < 340; x++) broken.fill(0, (y * s.width + x) * 4, (y * s.width + x + 1) * 4);
    expect(comparePlaneContactOracle(oracle, broken, s.width, s.height).passed).toBe(false);
    expect(comparePlaneContactOracle(oracle, new Uint8Array(mask.length), s.width, s.height).visibleCoverage).toBe(0);
  });

  it('conserve le seuil de 95 % et échoue en présence d’une visibilité indéterminée', () => {
    const oracle = { version: 'test', scope: 'test', width: 20, height: 1, geometry: 'test', meshSha256: null, resolution: 192, sampleSpacing: 0.6,
      visibleLength: 20, occludedLength: 0, unresolvedLength: 0,
      samples: Array.from({ length: 20 }, (_, x) => ({ world: [0, 0, 0], pixel: [x + 0.5, 0.5], length: 1, visibility: 'visible' as const })) };
    const mask = new Uint8Array(20 * 4).fill(255); mask.fill(0, 19 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 20, 1, { tolerancePixels: 0 })).toMatchObject({ visibleCoverage: 0.95, passed: true });
    mask.fill(0, 18 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 20, 1, { tolerancePixels: 0 }).passed).toBe(false);
    expect(comparePlaneContactOracle({ ...oracle, visibleLength: 19, unresolvedLength: 1,
      samples: oracle.samples.map((s, i) => ({ ...s, visibility: i === 19 ? 'unresolved' as const : s.visibility })) }, new Uint8Array(80).fill(255), 20, 1).passed).toBe(false);
    expect(() => comparePlaneContactOracle(oracle, new Uint8Array(80), 10, 2)).toThrow(/incompatible/);
    expect(() => comparePlaneContactOracle({ ...oracle, visibleLength: 1 }, new Uint8Array(80), 20, 1)).toThrow(/incohérentes/);
  });

  it('applique également la frontière de précision à 95 % et compte les pixels éloignés', () => {
    const oracle = { version: 'test', scope: 'test', width: 40, height: 1, geometry: 'test', meshSha256: null,
      resolution: 192, sampleSpacing: 0.6, visibleLength: 20, occludedLength: 0, unresolvedLength: 0,
      samples: Array.from({ length: 20 }, (_, x) => ({ world: [0, 0, 0], pixel: [x + 0.5, 0.5], length: 1, visibility: 'visible' as const })) };
    const mask = new Uint8Array(160); mask.fill(255, 0, 19 * 4); mask.fill(255, 39 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 40, 1, { tolerancePixels: 0 })).toMatchObject({
      visibleCoverage: 0.95, precision: 0.95, falsePositivePixels: 1, passed: true });
    mask.fill(255, 38 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 40, 1, { tolerancePixels: 0 }).passed).toBe(false);
  });

  it('refuse les états invalides et les vues immergées hors contrat', () => {
    const s = scene();
    expect(() => buildPlaneContactOracle({ ...s, waterLevel: NaN })).toThrow(/invalide/);
    expect(() => buildPlaneContactOracle({ ...s, body: { ...s.body, quaternion: [0, 0, 0, 0] } })).toThrow(/nul/);
    s.camera.eye[1] = 80;
    expect(() => buildPlaneContactOracle(s)).toThrow(/émergée/);
  });

  it('interdit de présenter la surface SSFR agitée comme un plan de référence', () => {
    const result = spawnSync(process.execPath, ['scripts/water-realism-audit.mjs', '--renderer', 'ssfr',
      '--angle', 'close', '--objects', 'duck', '--ssfr-view', 'bodyContact', '--plane-contact-oracle'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--plane-contact-oracle nécessite heightfield');
    expect(result.stderr).not.toContain('listen');
  });

  it('sauvegarde/restaure la nappe et ne fait aucun pas de simulation dans le hook de contrôle', () => {
    const source = readFileSync(new URL('../src/main3d.ts', import.meta.url), 'utf8');
    const hook = source.slice(source.indexOf('window.__renderPlaneContactAudit = async'), source.indexOf('window.__advanceWaterAudit = async'));
    expect(hook).toContain('window.__done !== true || gpuFramePending');
    expect(hook).toContain('encoder.copyBufferToBuffer(surface.stateBuffer, 0, backup, 0, bytes)');
    expect(hook).toContain('encoder.clearBuffer(surface.stateBuffer)');
    expect(hook).toContain('frameOnce(99, 99, FRAME_DT, false)');
    expect(hook).toContain('} finally {');
    expect(hook).toContain('encoder.copyBufferToBuffer(backup, 0, surface.stateBuffer, 0, bytes)');
    expect(hook).not.toContain('sim.step');
  });
});
