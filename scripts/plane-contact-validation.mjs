#!/usr/bin/env node
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { loadContactOracleAsset } from './contactOracleAssets.mjs';
import { contactFixtureScenes, renderContactWitness, contactNegativeMasks } from './contactOracleWitnesses.mjs';
import { buildPlaneContactOracle, comparePlaneContactOracle, planeContactOverlaySvg } from './waterContactOracle.mjs';

const output = resolve(process.argv[2] || 'benchmarks/contact-oracle-validation');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
// Minimal lossless RGBA PNG writer, no browser scaling or image dependency.
function png(pixels, width, height) {
  const chunk = (name, data) => {
    const type = Buffer.from(name), bytes = Buffer.concat([type, data]);
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length); bytes.copy(result, 4); result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    for (let x = 0; x < width; x++) rows[y * (width * 4 + 1) + 1 + x * 4 + 3] = 255;
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
await mkdir(output, { recursive: true });
const { mesh, triangles, geometry } = await loadContactOracleAsset();
const bvh = geometry.buildMeshBvh(triangles), fixtures = [];
for (const scene of contactFixtureScenes(mesh)) {
  const start = performance.now();
  const oracle = buildPlaneContactOracle(scene);
  const witness = renderContactWitness(scene, (origin, ray) => geometry.intersectMesh(bvh, origin, ray));
  const controls = [];
  for (const [name, pixels] of Object.entries({ positive: witness.pixels, ...contactNegativeMasks(witness.pixels, oracle, scene.width, scene.height) })) {
    const compared = comparePlaneContactOracle(oracle, pixels, scene.width, scene.height);
    const { samples, ...metrics } = compared, file = `${scene.name}-${name}.png`;
    const bytes = png(pixels, scene.width, scene.height);
    await writeFile(resolve(output, file), bytes);
    controls.push({ name, expectedPass: name === 'positive', correct: compared.passed === (name === 'positive'), file, sha256: sha256(bytes), ...metrics });
    if (name === 'positive') {
      await writeFile(resolve(output, `${scene.name}.svg`), planeContactOverlaySvg(compared, scene.width, scene.height, bytes.toString('base64')));
      await writeFile(resolve(output, `${scene.name}-samples.json`), JSON.stringify(samples) + '\n');
    }
  }
  const { mesh: _mesh, ...pose } = scene;
  const result = { scene: pose, witness: { method: witness.method, crossings: witness.crossings },
    durationMs: performance.now() - start, controls, passed: controls.every(c => c.correct) };
  fixtures.push(result);
  console.log(`${scene.name}: ${result.passed ? 'PASS' : 'FAIL'}; rappel ${(controls[0].visibleCoverage * 100).toFixed(2)} %; précision ${(controls[0].precision * 100).toFixed(2)} %`);
}
const contract = await readFile(new URL('../docs/reviews/2026-09-06-contact-contract.md', import.meta.url));
const report = { version: 1, createdAt: new Date().toISOString(), scope: 'CPU oracle qualification; no GPU quality claim',
  contract: { path: 'docs/reviews/2026-09-06-contact-contract.md', sha256: sha256(contract) },
  mesh: { id: mesh.id, sha256: mesh.sha256, triangleCount: triangles.length },
  fixtures, passed: fixtures.every(f => f.passed) };
await writeFile(resolve(output, 'REPORT.json'), JSON.stringify(report, null, 2) + '\n');
process.exitCode = report.passed ? 0 : 1;
