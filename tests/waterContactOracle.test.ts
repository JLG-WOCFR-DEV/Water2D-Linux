import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildPlaneContactOracle, comparePlaneContactOracle, projectContactPoint, type PlaneContactScene } from '../scripts/waterContactOracle.mjs';
import { duckSurfaceDistance } from '../scripts/duckTraceAuditCore.mjs';

const unit = (a: number[]) => a.map(v => v / Math.hypot(...a));
const scene = (type: 'duck' | 'ball' = 'ball'): PlaneContactScene => {
  const fwd = unit([0, -80, -250]);
  return { camera: { eye: [0, 180, 250], fwd, right: [1, 0, 0], up: [0, -fwd[2], fwd[1]] },
    width: 640, height: 360, tanF: Math.tan(25 * Math.PI / 180), waterLevel: 100,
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

  it('extrait le canard visible, pas sa sphère de flottabilité', () => {
    const s = scene('duck');
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.visibleLength).toBeGreaterThan(30);
    expect(oracle.unresolvedLength).toBe(0);
    for (const sample of oracle.samples) {
      const local = sample.world.map((v, i) => v - s.body.position[i]);
      expect(Math.abs(duckSurfaceDistance(local, 30))).toBeLessThan(0.02);
    }
    expect(Math.max(...oracle.samples.map(p => Math.abs(p.world[2])))).toBeGreaterThan(30);
  });

  it('converge en doublant la résolution indépendamment de la largeur du masque GPU', () => {
    const s = scene('duck');
    const coarse = buildPlaneContactOracle(s, { resolution: 96 });
    const fine = buildPlaneContactOracle(s, { resolution: 192 });
    expect(Math.abs(coarse.visibleLength / fine.visibleLength - 1)).toBeLessThan(0.02);
  });

  it('ne demande pas un contour pour un objet hors de l’eau, mais ne le qualifie pas', () => {
    const s = scene(); s.body.position[1] = 160;
    const oracle = buildPlaneContactOracle(s);
    expect(oracle.samples).toHaveLength(0);
    expect(comparePlaneContactOracle(oracle, new Uint8Array(s.width * s.height * 4), s.width, s.height).passed).toBe(false);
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
    const oracle = { version: 'test', scope: 'test', resolution: 192, sampleSpacing: 0.6,
      visibleLength: 20, occludedLength: 0, unresolvedLength: 0,
      samples: Array.from({ length: 20 }, (_, x) => ({ world: [0, 0, 0], pixel: [x + 0.5, 0.5], length: 1, visibility: 'visible' as const })) };
    const mask = new Uint8Array(20 * 4).fill(255); mask.fill(0, 19 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 20, 1, { tolerancePixels: 0 })).toMatchObject({ visibleCoverage: 0.95, passed: true });
    mask.fill(0, 18 * 4);
    expect(comparePlaneContactOracle(oracle, mask, 20, 1, { tolerancePixels: 0 }).passed).toBe(false);
    expect(comparePlaneContactOracle({ ...oracle, unresolvedLength: 1 }, new Uint8Array(80).fill(255), 20, 1).passed).toBe(false);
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
