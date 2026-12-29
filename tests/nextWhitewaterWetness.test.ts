import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { WATER_SHADER, WATER_SHADER_SECTIONS } from '../src/next/render/core/water';

const renderer = readFileSync('src/next/render/core/WaterRenderer.ts', 'utf8');

it('draws only the live whitewater slots of a 131 k ring, foam and the rest in two lists (Lot 2)', () => {
  expect(renderer).toContain('const DIFFUSE_CAPACITY = 131_072;');
  expect(renderer).not.toContain('drawIndexed(6, DIFFUSE_CAPACITY)');
  // Foam list at offset 0 (foam layer, or sprites when foam is not its own layer); the rest at 20 (bubble cloud, sprites).
  expect(renderer.match(/drawIndexedIndirect\(this\.diffuseDraw, 0\)/g)).toHaveLength(2);
  expect(renderer.match(/drawIndexedIndirect\(this\.diffuseDraw, 20\)/g)).toHaveLength(2);
  // The lists are rebuilt on simulated frames with splashes only: a paused frame keeps drawing the last ones.
  expect(renderer).toContain('if (this.stepSeconds > 0 && this.splashes) {');
  expect(renderer).toContain('encoder.clearBuffer(this.diffuseDraw, 24, 4);');
  expect(WATER_SHADER).toContain('if (kind == 1.0) { diffuseLive[atomicAdd(&diffuseDraw[1], 1u)] = id.x; }');
  expect(WATER_SHADER).toContain('else { diffuseLiveOther[atomicAdd(&diffuseDraw[6], 1u)] = id.x; }');
  expect(WATER_SHADER).toContain('let d = diffuseShown(diffuseLiveRead[live]);');
});

it('does not move the whitewater ring when splashes are off (Lot 2)', () => {
  const step = renderer.indexOf('compute.setPipeline(this.pipelines.update);');
  expect(renderer.lastIndexOf('if (this.splashes) {', step)).toBeGreaterThan(
    renderer.lastIndexOf('compute.dispatchWorkgroups', step),
  );
});

it('tears fast spray into mist and draws eddy bubbles under the surface (Lot 2)', () => {
  expect(WATER_SHADER).toContain('const MIST_RATE = 2.5;');
  expect(WATER_SHADER).toContain('vec4f(v * 0.3, 4.0 + bornTag('); // kind 4: mist, with its tag (R15)
  expect(WATER_SHADER).toContain('if (kind == 4.0) {');
  expect(WATER_SHADER).toContain('smoothstep(EDDY_CURL.x, EDDY_CURL.y, flowCurl(p))');
});

it('keeps a drying film on objects the water has left (Lot 3)', () => {
  expect(WATER_SHADER_SECTIONS.map(([file]) => file)).toContain('13-wetness.wgsl');
  expect(WATER_SHADER).toContain('const WET_DRY_SECONDS = 9.0;');
  expect(WATER_SHADER).toContain('let film = select(wetnessAt(index, q), 1.0, inWater');
  // Any object glistens wet; only a porous one darkens.
  expect(WATER_SHADER).toContain('let soaked = look.porosity * film;');
  expect(WATER_SHADER).toContain('select(film, 0.0, inWater)');
  expect(renderer).toContain("compute('updateWetness')");
  expect(renderer).toContain('encoder.clearBuffer(this.wetMap);');
});
