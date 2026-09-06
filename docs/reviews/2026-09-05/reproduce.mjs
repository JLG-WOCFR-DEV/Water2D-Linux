// Run from the repository root: node docs/reviews/2026-09-05/reproduce.mjs
// Read-only probes against the current revision; original 5 September results
// remain in probes.json. R4a replaced the historical SDF reference with the GLB.
import fs from 'node:fs';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { buildPlaneContactOracle, comparePlaneContactOracle } from '../../../scripts/waterContactOracle.mjs';
import { duckSurfaceDistance } from '../../../scripts/duckTraceAuditCore.mjs';

const unit = a => a.map(v => v / Math.hypot(...a));
const fwd = unit([0, -80, -250]);
const scene = {
  camera: { eye: [0, 180, 250], fwd, right: [1, 0, 0], up: [0, -fwd[2], fwd[1]] },
  width: 640, height: 360, tanF: Math.tan(25 * Math.PI / 180), waterLevel: 100,
  body: { type: 'duck', radius: 30, position: [0, 100, 0], quaternion: [0, 0, 0, 1] },
};

// Transpile this self-contained CPU module only. This deliberately does not
// bypass or claim success for the separate, failing application typecheck.
const js = ts.transpileModule(fs.readFileSync(new URL('../../../src/glbMesh.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseGlb } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const bytes = fs.readFileSync(new URL('../../../public/assets/canard/canard_vinyle.glb', import.meta.url));
const triangles = parseGlb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const oracle = buildPlaneContactOracle({ ...scene, mesh: {
  id: 'assets/canard/canard_vinyle.glb', sha256: createHash('sha256').update(bytes).digest('hex'),
  triangles: triangles.map(t => t.positions),
} });
const white = comparePlaneContactOracle(oracle, new Uint8Array(640 * 360 * 4).fill(255), 640, 360);
const residuals = [];
for (const triangle of triangles) {
  const crossings = [];
  for (let i = 0; i < 3; i++) {
    const a = triangle.positions[i], b = triangle.positions[(i + 1) % 3];
    if (a[1] * b[1] < 0) {
      const w = -a[1] / (b[1] - a[1]);
      crossings.push(a.map((v, k) => v + w * (b[k] - v)));
    }
  }
  if (crossings.length === 2) {
    const mid = crossings[0].map((v, k) => (v + crossings[1][k]) / 2);
    residuals.push(Math.abs(duckSurfaceDistance(mid, 1)));
  }
}
residuals.sort((a, b) => a - b);
console.log(JSON.stringify({
  whiteMask: { passed: white.passed, precision: white.precision, visibleCoverage: white.visibleCoverage, visibleLength: white.visibleLength },
  meshPlaneVsOldSdf: {
    triangleCount: triangles.length, intersectingTriangles: residuals.length,
    medianAbsoluteResidualPerRadius: residuals[Math.floor(residuals.length / 2)],
    maxAbsoluteResidualPerRadius: residuals.at(-1),
    note: 'Résidu du SDF historique approximatif aux milieux des segments triangle/plan y=0 ; ni distance de Hausdorff, ni erreur en pixels, ni contour extérieur filtré.',
  },
}, null, 2));
