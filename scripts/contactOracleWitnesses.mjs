// Independent positive witnesses: raycast the FIRST visible surface, then find
// screen-space transitions across the water level. Does not consume the oracle,
// its segments, its samples, its projection function or its visibility routine.
export function contactFixtureScenes(mesh) {
  const fwd = [0, -80, -250].map(v => v / Math.hypot(80, 250));
  const base = { camera: { eye: [0, 180, 250], fwd, right: [1, 0, 0], up: [0, -fwd[2], fwd[1]] },
    width: 640, height: 360, tanF: Math.tan(25 * Math.PI / 180), waterLevel: 100 };
  const a = 25 * Math.PI / 360, b = 45 * Math.PI / 360;
  const orientations = [
    ['identity', [0, 0, 0, 1]], ['yaw90', [0, Math.SQRT1_2, 0, Math.SQRT1_2]],
    ['roll25-yaw45', [Math.sin(b) * Math.sin(a), Math.sin(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a)]],
  ];
  const scenes = [{ name: 'ball-analytic', ...base, body: { type: 'ball', radius: 30, position: [0, 108, 0], quaternion: [0, 0, 0, 1] } }];
  for (const [name, quaternion] of orientations) for (const immersion of [-0.25, 0, 0.25]) {
    scenes.push({ name: `duck-${name}-level${immersion}`, ...base, mesh,
      body: { type: 'duck', radius: 30, position: [0, 100 - immersion * 30, 0], quaternion } });
  }
  return scenes;
}

export function renderContactWitness(scene, raycastMesh) {
  const { camera, body, width, height, tanF, waterLevel } = scene;
  const [x, y, z, w] = body.quaternion;
  const rotation = [[1 - 2 * (y*y + z*z), 2 * (x*y - z*w), 2 * (x*z + y*w)],
    [2 * (x*y + z*w), 1 - 2 * (x*x + z*z), 2 * (y*z - x*w)],
    [2 * (x*z - y*w), 2 * (y*z + x*w), 1 - 2 * (x*x + y*y)]];
  const inverse = v => [0, 1, 2].map(i => rotation.reduce((sum, row, j) => sum + row[i] * v[j], 0));
  const origin = inverse(camera.eye.map((v, i) => (v - body.position[i]) / body.radius));
  const heightAt = (px, py) => {
    const ray = camera.fwd.map((v, i) => v + camera.right[i] * (px * 2 / width - 1) * tanF * width / height
      + camera.up[i] * (1 - py * 2 / height) * tanF);
    const localRay = inverse(ray.map(v => v / Math.hypot(...ray)));
    let t;
    if (body.type === 'ball') {
      const b = origin.reduce((s, v, i) => s + v * localRay[i], 0);
      const d = b*b - origin.reduce((s, v) => s + v*v, 0) + 1;
      t = d < 0 ? -1 : -b - Math.sqrt(d);
    } else t = raycastMesh(origin, localRay);
    if (t <= 0) return NaN;
    return camera.eye[1] + ray[1] / Math.hypot(...ray) * t * body.radius - waterLevel;
  };
  // A loose geometry-only bounding sphere; no mask-derived crop. Outside this
  // box the positive witness is known black. All comparator pixels still count.
  const bound = body.radius * (body.type === 'ball' ? 1 : 2);
  const projected = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const d = body.position.map((v, i) => v + [sx, sy, sz][i] * bound - camera.eye[i]);
    const dot = v => v.reduce((s, c, i) => s + c * d[i], 0);
    projected.push([width / 2 + dot(camera.right) / dot(camera.fwd) / tanF * height / 2,
      height / 2 - dot(camera.up) / dot(camera.fwd) / tanF * height / 2]);
  }
  const minX = Math.max(0, Math.floor(Math.min(...projected.map(p => p[0])) - 2));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(...projected.map(p => p[0])) + 2));
  const minY = Math.max(0, Math.floor(Math.min(...projected.map(p => p[1])) - 2));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(...projected.map(p => p[1])) + 2));
  const mask = new Uint8Array(width * height * 4), stride = (maxX - minX + 1) * 2;
  const rows = (maxY - minY + 1) * 2, values = new Float64Array(rows * stride);
  const screen = (ix, iy) => [minX + ix / 2 + 0.25, minY + iy / 2 + 0.25];
  for (let iy = 0; iy < rows; iy++) for (let ix = 0; ix < stride; ix++) values[iy * stride + ix] = heightAt(...screen(ix, iy));
  let crossings = 0;
  for (let iy = 0; iy < rows - 1; iy++) for (let ix = 0; ix < stride - 1; ix++) {
    const h = values[iy * stride + ix];
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const other = values[(iy + dy) * stride + ix + dx];
      if (!Number.isFinite(h) || !Number.isFinite(other) || h * other > 0 || h === other) continue;
      let lo = screen(ix, iy), hi = screen(ix + dx, iy + dy), midpoint, hm;
      for (let iteration = 0; iteration < 24; iteration++) {
        midpoint = lo.map((v, i) => (v + hi[i]) / 2); hm = heightAt(...midpoint);
        if (!Number.isFinite(hm)) break;
        if ((hm < 0) === (h < 0)) lo = midpoint; else hi = midpoint;
      }
      // A jump between different surfaces is not a continuous water crossing.
      if (!Number.isFinite(hm) || Math.abs(hm) > body.radius * 1e-5) continue;
      const [px, py] = midpoint.map(Math.floor);
      mask.set([255, 255, 255, 255], (py * width + px) * 4); crossings++;
    }
  }
  return { pixels: mask, crossings, method: 'first-ray-hit/water-sign-transition/bisection-24/2x' };
}

export function contactNegativeMasks(positive, oracle, width, height) {
  const shifted = new Uint8Array(positive.length), dilated = new Uint8Array(positive.length), occluded = new Uint8Array(positive.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (positive[(y * width + x) * 4]) {
    if (x + 4 < width) shifted.set([255, 255, 255, 255], (y * width + x + 4) * 4);
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) {
      if (dx*dx + dy*dy > 64 || x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      dilated.set([255, 255, 255, 255], ((y + dy) * width + x + dx) * 4);
    }
  }
  for (const s of oracle.samples) if (s.visibility === 'occluded') {
    const [x, y] = s.pixel.map(Math.floor);
    occluded.set([255, 255, 255, 255], (y * width + x) * 4);
  }
  return { empty: new Uint8Array(positive.length), white: new Uint8Array(positive.length).fill(255), shifted4: shifted, dilated8: dilated, occludedOnly: occluded };
}
