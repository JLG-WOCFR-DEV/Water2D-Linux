import { describe, expect, it } from 'vitest';
import {
  distanceToWaterline, intersectTrianglesWithPlane, packMeshWaterlineBuffer,
  rasterMeshWaterlineMask, transformUnitTriangles, waterlineSegmentsForBody,
  WATERLINE_BODY_SLOTS,
} from '../src/meshWaterline3d';
import { intersectMesh } from '../src/glbMesh';
import { bodyContactIso, BODY_CONTACT_LUMINANCE } from '../src/waterContact3d';
import { buildPlaneContactOracle, comparePlaneContactOracle } from '../scripts/waterContactOracle.mjs';
import { loadContactOracleAsset } from '../scripts/contactOracleAssets.mjs';

const asset = await loadContactOracleAsset();
const unit = (a: number[]) => a.map(v => v / Math.hypot(...a));
const duckScene = () => {
  const fwd = unit([0, -80, -250]);
  return {
    camera: { eye: [0, 180, 250], fwd, right: [1, 0, 0], up: [0, -fwd[2], fwd[1]] },
    width: 640, height: 360, tanF: Math.tan(25 * Math.PI / 180), waterLevel: 100,
    mesh: asset.mesh,
    body: { type: 'duck' as const, radius: 30, position: [0, 100, 0], quaternion: [0, 0, 0, 1] },
  };
};

describe('R4b H2 — coupe mesh / plan', () => {
  it('retrouve le carré d’un cube et une distance nulle sur les arêtes', () => {
    const faces = [
      [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
      [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]],
      [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
      [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]],
      [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]],
      [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
    ];
    const triangles = faces.flatMap(f => [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]);
    const world = transformUnitTriangles(triangles, [0, 0, 0], [0, 0, 0, 1], 30);
    const segments = intersectTrianglesWithPlane(world, 0, { strict: true });
    expect(segments.length).toBeGreaterThan(0);
    expect(distanceToWaterline([30, 0, 0], segments)).toBeLessThan(1e-6);
    expect(distanceToWaterline([0, 0, 30], segments)).toBeLessThan(1e-6);
    expect(distanceToWaterline([0, 0, 0], segments)).toBeGreaterThan(20);
  });

  it('colle aux échantillons visibles de l’oracle GLB', () => {
    const scene = duckScene();
    const oracle = buildPlaneContactOracle(scene);
    const body = {
      type: 1, r: 30, x: 0, y: 100, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
    };
    const segments = waterlineSegmentsForBody(body, 100, asset.mesh.triangles);
    expect(segments.length).toBeGreaterThan(20);
    const visible = oracle.samples.filter(s => s.visibility === 'visible');
    expect(visible.length).toBeGreaterThan(30);
    for (const sample of visible) {
      expect(distanceToWaterline(sample.world, segments)).toBeLessThan(0.05);
    }
  });

  it('fait passer rappel et précision ≥ 95 % sur le masque CPU, contrairement au SDF', () => {
    const scene = duckScene();
    const oracle = buildPlaneContactOracle(scene);
    const body = { type: 1, r: 30, x: 0, y: 100, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
    const segments = waterlineSegmentsForBody(body, 100, asset.mesh.triangles);
    const bvh = asset.geometry.buildMeshBvh(asset.triangles);
    const hitBody = (eye: number[], rd: number[]) => {
      const origin = [(eye[0] - body.x) / body.r, (eye[1] - body.y) / body.r, (eye[2] - body.z) / body.r];
      const t = intersectMesh(bvh, origin, rd);
      return t < 0 ? -1 : t * body.r;
    };
    const meshMask = rasterMeshWaterlineMask(
      scene.width, scene.height, scene.camera, scene.tanF, scene.waterLevel, segments, hitBody,
    );
    const mesh = comparePlaneContactOracle(oracle, meshMask, scene.width, scene.height);
    expect(mesh.visibleCoverage).toBeGreaterThanOrEqual(0.95);
    expect(mesh.precision).toBeGreaterThanOrEqual(0.95);
    expect(mesh.passed).toBe(true);

    const packed = packMeshWaterlineBuffer([body], 100, asset.mesh.triangles);
    expect(packed[1]).toBe(segments.length);
    expect(packed[0]).toBe(WATERLINE_BODY_SLOTS);
  });

  it('reste éteint loin du contour', () => {
    const segs: [[number, number, number], [number, number, number]][] = [
      [[-10, 0, 0], [10, 0, 0]],
    ];
    expect(bodyContactIso(distanceToWaterline([0, 0, 40], segs), 1)).toBe(0);
    expect(BODY_CONTACT_LUMINANCE).toBeGreaterThan(0);
  });
});
