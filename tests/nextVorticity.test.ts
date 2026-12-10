import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { DEFAULT_TIER, TIERS } from '../src/next/liquid/apic/layout';
import { VORTICITY } from '../src/next/liquid/apic/VorticityConfinement';

const shader = readFileSync('src/next/liquid/apic/vorticity.wgsl', 'utf8');
const solver = readFileSync('src/next/liquid/apic/ApicSim3d.ts', 'utf8');

it('confines vorticity in every product tier, with the eps measured on the vortex bench (Lot 1)', () => {
  expect(DEFAULT_TIER.vorticityConfinement).toBe(1);
  for (const tier of Object.values(TIERS)) expect(tier.vorticityConfinement).toBe(1);
  // Under 0.25 /s nothing is forced: water at rest keeps the same particles, bit for bit.
  expect(VORTICITY.minimumPerSecond).toBe(0.25);
});

it('computes the curl, the confinement force and the face update in three dispatches between faces and cells', () => {
  for (const entry of ['fn curl(', 'fn force(', 'fn confine(']) expect(shader).toContain(entry);
  expect(shader).toContain('cross(gradient / size, here.xyz)'); // eps (N x w), Fedkiw et al. 2001
  const faces = solver.indexOf("run('faces', 'faces', faceGroups);"),
    confine = solver.indexOf('this.vorticity?.encode(dispatch);'),
    cells = solver.indexOf("run('cells', 'cells', cellGroups);", confine);
  expect(faces).toBeGreaterThan(0);
  expect(confine).toBeGreaterThan(faces);
  expect(cells).toBeGreaterThan(confine);
});

it('keeps the force off the free surface, the walls and the narrow band', () => {
  expect(shader).toContain('clamp(-phi[index(c)] - 0.5, 0.0, 1.0)'); // depth fade
  expect(shader).toContain('weights[face(f)][a] > 0.0'); // no difference across a closed face
  expect(shader).toContain('weights[id.x][a] < 1.0'); // cut faces untouched
  expect(shader).toContain('(band & (1u << (a + 3u))) != 0u'); // held narrow-band interior
});

it('leaves rotating tanks and salt water unconfined, where the shear is the measured physics', () => {
  expect(solver).toContain(
    'if ((scene.tankMotion?.rotationRadiansPerSecond ?? 0) !== 0 || matterConfig(scene).salinity)',
  );
  expect(solver).toContain('tier = { ...tier, vorticityConfinement: 0 };');
  // Nor a tank set spinning, or salted, after it was loaded; nor calming water (O3, calm.ts).
  // Nor at eps 0 (O3 expert mode, tuning.ts).
  expect(solver).toMatch(
    /this\.motion\.omega === 0 &&\s+!this\.matter\.salinity &&\s+calm\[q\]\.amount === 0 &&\s+this\.tuning\.vorticity > 0/,
  );
  expect(solver).toContain('this.vorticity?.encode(dispatch);');
});
