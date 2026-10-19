import { describe, expect, it } from 'vitest';
import { calloutPlacement, easeToward } from '../src/next/ui/callout';
import { apparentCss, cssRay, refractIntoBox } from '../src/next/liquid/apparentPosition';
import { OrbitCamera, invert, projectToCss, type V3 } from '../src/next/render/core/math';

const canvas = { width: 800, height: 600 }, size = { width: 264, height: 220 }, reserve = { top: 72, bottom: 88 };

describe('U5 callout placement', () => {
  it('sits above an object with room, centred, its tail on the object', () => {
    const placement = calloutPlacement({ centre: [400, 420], top: [400, 400], bottom: [400, 440] }, size, canvas, reserve);
    expect(placement.side).toBe('above');
    expect(placement.y + size.height).toBeLessThanOrEqual(400);
    expect(placement.x + placement.tailX).toBeCloseTo(400);
  });
  it('goes below when the header band leaves no room above', () => {
    const placement = calloutPlacement({ centre: [400, 200], top: [400, 185], bottom: [400, 215] }, size, canvas, reserve);
    expect(placement.side).toBe('below');
    expect(placement.y).toBeGreaterThanOrEqual(215);
    expect(placement.y + size.height).toBeLessThanOrEqual(canvas.height - reserve.bottom);
  });
  it('stays inside the canvas at the edges and keeps the tail inside the box', () => {
    const left = calloutPlacement({ centre: [5, 420], top: [5, 400], bottom: [5, 440] }, size, canvas, reserve);
    expect(left.x).toBeGreaterThanOrEqual(12);
    expect(left.tailX).toBeGreaterThanOrEqual(18);
    const right = calloutPlacement({ centre: [795, 420], top: [795, 400], bottom: [795, 440] }, size, canvas, reserve);
    expect(right.x + size.width).toBeLessThanOrEqual(canvas.width - 12);
    expect(right.tailX).toBeLessThanOrEqual(size.width - 18);
  });
  it('never overlaps the header or the dock when neither side fits', () => {
    const small = { width: 800, height: 380 };
    const placement = calloutPlacement({ centre: [400, 190], top: [400, 150], bottom: [400, 230] }, size, small, reserve);
    expect(placement.y).toBeGreaterThanOrEqual(reserve.top);
  });
  it('eases toward the target independently of the frame rate', () => {
    const once = easeToward(0, 100, 32), twice = easeToward(easeToward(0, 100, 16), 100, 16);
    expect(twice).toBeCloseTo(once, 9);
    expect(easeToward(Number.NaN, 7, 16)).toBe(7);
  });
});

describe('U5 apparent position of submerged objects', () => {
  const camera = new OrbitCamera(), aspect = 800 / 600, { viewProj } = camera.matrices(aspect), inv = invert(viewProj), eye = camera.eye;
  const box = { min: [-0.3, 0, -0.2] as V3, max: [0.3, 0.18, 0.2] as V3, ior: 1.333 };

  it('is the plain projection above the water', () => {
    const point: V3 = [0.05, 0.25, 0];
    expect(apparentCss(point, eye, viewProj, inv, 800, 600, box)).toEqual(projectToCss(viewProj, point, 800, 600));
  });
  it('is the pixel whose refracted ray passes through the immersed point', () => {
    const point: V3 = [0.02, 0.05, -0.05], css = apparentCss(point, eye, viewProj, inv, 800, 600, box)!;
    const bent = refractIntoBox(eye, cssRay(inv, eye, css, 800, 600), box)!;
    const toPoint = point.map((v, i) => v - bent.point[i]), along = toPoint.reduce((sum, v, i) => sum + v * bent.direction[i], 0);
    const miss = Math.hypot(...toPoint.map((v, i) => v - along * bent.direction[i]));
    expect(miss).toBeLessThan(1e-3);
    expect(Math.hypot(css[0] - projectToCss(viewProj, point, 800, 600)![0], css[1] - projectToCss(viewProj, point, 800, 600)![1])).toBeGreaterThan(2);
  });
  it('bends towards the normal entering water (Snell)', () => {
    const bent = refractIntoBox([-0.2, 0.5, 0], [Math.sin(0.5), -Math.cos(0.5), 0], box)!; // enters the top face
    expect(Math.asin(Math.hypot(bent.direction[0], bent.direction[2]))).toBeCloseTo(Math.asin(Math.sin(0.5) / 1.333), 6);
  });
});

describe('G8 camera stays above the table', () => {
  it('clamps orbit and zoom so the eye never goes under the table top', () => {
    const camera = new OrbitCamera();
    camera.floorY = 0.012;
    camera.orbit(0, -5);
    expect(camera.eye[1]).toBeGreaterThanOrEqual(0.012 - 1e-9);
    camera.zoom(3);
    expect(camera.eye[1]).toBeGreaterThanOrEqual(0.012 - 1e-9);
    camera.orbit(0, 5);
    expect(camera.pitch).toBeCloseTo(1.45);
  });
});

describe('P4 shake and spin controls', async () => {
  const { sloshFrequencyHz, visibleTools } = await import('../src/next/ui/LiquidWorkshop');
  it('drives side to side at the first sloshing mode of the tank', () => {
    // 60 cm tank, 18 cm of water: T = 1.02 s (the slosh scenario measures 1.048 s on the solver).
    expect(1 / sloshFrequencyHz(0.6, 0.18)).toBeCloseTo(1.017, 2);
  });
  it('shows shake and spin only when the experience lists them and the runtime supports them', () => {
    expect(visibleTools(['shake', 'rotation'], ['shake', 'spin'])).toEqual(expect.arrayContaining(['shake', 'spin']));
    expect(visibleTools([], ['shake', 'spin'])).not.toEqual(expect.arrayContaining(['shake']));
    expect(visibleTools(['shake', 'rotation'], ['stir'])).not.toEqual(expect.arrayContaining(['spin']));
  });
});

describe('P4 tank drawn in its own frame', async () => {
  const { tankToRoom } = await import('../src/next/render/core/WaterRenderer');
  const { transformPoint } = await import('../src/next/render/core/math');
  const tank = { min: [-0.3, 0, -0.2] as const, max: [0.3, 0.4, 0.2] as const };
  it('is the identity for a still tank', () => {
    expect(Array.from(tankToRoom(tank, { offsetMetres: [0, 0, 0], angleRadians: 0 }))).toEqual([1, 0, -0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });
  it('turns about the tank centre line, as rotateYaw in the shader, then offsets', () => {
    const m = tankToRoom({ min: [0.1, 0, 0.1], max: [0.5, 0.4, 0.3] }, { offsetMetres: [0, 0.01, 0], angleRadians: Math.PI / 2 });
    const centre = transformPoint(m, [0.3, 0.2, 0.2]);
    expect(centre[0]).toBeCloseTo(0.3); expect(centre[1]).toBeCloseTo(0.21); expect(centre[2]).toBeCloseTo(0.2);
    const edge = transformPoint(m, [0.4, 0, 0.2]); // +x of the centre by 0.1 → (cos, -sin) = (0, -1) × 0.1
    expect(edge[0]).toBeCloseTo(0.3); expect(edge[2]).toBeCloseTo(0.1);
  });
});

describe('P4 shake presets follow the scene', async () => {
  const { shakeSpecFor } = await import('../src/next/ui/LiquidWorkshop');
  it('drives Faraday waves at 4.2 Hz on 6 cm of water in the 60 cm tank (journal/P4.md)', () => {
    const spec = shakeSpecFor('vertical', 0.6, 0.06)!;
    expect(spec.axis).toBe('y'); expect(spec.frequencyHz).toBeCloseTo(4.2, 1); expect(spec.amplitudeMetres).toBe(0.003);
    expect(shakeSpecFor('off', 0.6, 0.06)).toBeNull();
  });
});

describe('U3 drag and drop from the tray', async () => {
  const { dropPointAt } = await import('../src/next/ui/LiquidWorkshop');
  const tank = { min: [-0.3, 0, -0.2], max: [0.3, 0.4, 0.2] };
  it('drops from the rim above the picked point', () => {
    expect(dropPointAt(tank, 0.03, [0.1, 0.15, -0.05])).toEqual([0.1, 0.4 - 0.045, -0.05]);
  });
  it('keeps the object off the walls', () => {
    const [x, , z] = dropPointAt(tank, 0.03, [0.31, 0.1, -0.25]);
    expect(x).toBeCloseTo(0.3 - 0.036); expect(z).toBeCloseTo(-0.2 + 0.036);
  });
});

describe('P6 movable sun', async () => {
  const { sunDirection, blackbodyLinear } = await import('../src/next/liquid/runtime');
  it('points towards the far wall at azimuth 0 and straight up at elevation 90', () => {
    const d = sunDirection(0, 30);
    expect(d[2]).toBeLessThan(0); expect(d[0]).toBeCloseTo(0); expect(d[1]).toBeCloseTo(0.5);
    expect(sunDirection(0, 90)[1]).toBeCloseTo(1);
  });
  it('tints warm below 5600 K and is white at 5600 K', () => {
    expect(blackbodyLinear(5600)).toEqual([1, 1, 1]);
    const warm = blackbodyLinear(3200);
    expect(warm[0]).toBeGreaterThan(warm[2]); expect(warm[2]).toBeLessThan(0.6);
    const cool = blackbodyLinear(9000);
    expect(cool[2]).toBeGreaterThanOrEqual(cool[0]);
  });
});

describe('P6 layered scenes', async () => {
  const { layeredScene } = await import('../src/next/ui/LiquidWorkshop');
  const { T3_SCENES } = await import('../src/next/content/scenes');
  const rayleigh = T3_SCENES['doigts-rayleigh'];
  it('puts the salt water below for the stable order and drops the interface perturbation', () => {
    const stable = layeredScene(rayleigh, false), regions = stable.initialFluidRegions!;
    const salt = regions.find(r => r.fluidMaterialId === 'eau-salee')!, fresh = regions.find(r => r.fluidMaterialId === 'eau')!;
    expect(salt.bounds.min[1]).toBe(0); expect(salt.bounds.max[1]).toBeCloseTo(0.03);
    expect(fresh.bounds.min[1]).toBeCloseTo(0.03); expect(fresh.bounds.max[1]).toBeCloseTo(0.18);
    expect(regions.every(r => r.interfacePerturbation === undefined)).toBe(true);
  });
  it('restores the authored unstable order, perturbation on the heavy layer', () => {
    const regions = layeredScene(rayleigh, true).initialFluidRegions!;
    const salt = regions.find(r => r.fluidMaterialId === 'eau-salee')!;
    expect(salt.bounds.min[1]).toBeCloseTo(0.15); expect(salt.interfacePerturbation).toBeDefined();
  });
  it('leaves single-liquid scenes alone', async () => {
    const { T1_SCENES } = await import('../src/next/content/scenes');
    expect(layeredScene(T1_SCENES.calme, false)).toBe(T1_SCENES.calme);
  });
});

describe('P7 bubble sound', async () => {
  const { minnaertHz } = await import('../src/next/ui/bubbleSound');
  it('rings a 1 mm bubble near 3.3 kHz and a 3 mm one an octave and a half lower', () => {
    expect(minnaertHz(0.001)).toBeCloseTo(3260, -1);
    expect(minnaertHz(0.003)).toBeCloseTo(1087, -1);
    expect(Number.isFinite(minnaertHz(0))).toBe(true);
  });
});
