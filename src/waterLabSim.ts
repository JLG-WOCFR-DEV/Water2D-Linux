/**
 * Pure simulation constants, experiment definitions, material optics, and
 * CPU reference oracles for the WebGPU 3D Water Lab (`labo.html`).
 *
 * Keeps the 5 interactive real-time experiments (glass pipes, multi-tier
 * fountain, dynamic waterwheel, anti-gravity helix, and acoustic levitation)
 * unit-testable and cleanly synchronized with the WGSL compute/shade kernels.
 */

export type LabExperimentId = 'pipes' | 'fountain' | 'wheel' | 'antigrav' | 'levitation';
export type LabMaterialId = 'crystal' | 'lagoon' | 'mercury' | 'biolum';
export type LabLightingId = 'studio' | 'sunset' | 'night';

export interface LabExperimentSpec {
  id: LabExperimentId;
  index: number;
  label: string;
  badge: string;
  description: string;
  defaultYaw: number;
  defaultPitch: number;
  defaultDist: number;
  defaultTarget: readonly [number, number, number];
  defaultFlow: number;
  defaultGravity: number;
  defaultMaterial: LabMaterialId;
  defaultLighting: LabLightingId;
  exoticPhysics: boolean;
}

export interface LabMaterialProfile {
  id: LabMaterialId;
  index: number;
  label: string;
  ior: number;
  f0: number;
  sigmaRgb: readonly [number, number, number];
  scatterRgb: readonly [number, number, number];
  metallic: number;
  glowGain: number;
}

export const LAB_PARTICLE_COUNT = 5632;
export const LAB_GRID_DIM = 32;
export const LAB_GRID_CELLS = LAB_GRID_DIM * LAB_GRID_DIM * LAB_GRID_DIM;
export const LAB_CELL_CAP = 20;

export const LAB_BOUNDS_MIN = [-2.2, 0.0, -2.2] as const;
export const LAB_BOUNDS_MAX = [2.2, 3.6, 2.2] as const;

export const LAB_EXPERIMENTS: readonly LabExperimentSpec[] = [
  {
    id: 'pipes',
    index: 0,
    label: 'Tuyaux de verre',
    badge: 'Hydraulique',
    description: 'L’eau descend dans une rampe et un siphon de verre transparent puis chute dans le bassin.',
    defaultYaw: 0.42,
    defaultPitch: -0.24,
    defaultDist: 5.5,
    defaultTarget: [0.0, 1.38, 0.0],
    defaultFlow: 1.0,
    defaultGravity: 1.0,
    defaultMaterial: 'crystal',
    defaultLighting: 'studio',
    exoticPhysics: false,
  },
  {
    id: 'fountain',
    index: 1,
    label: 'Fontaine cascades',
    badge: 'Hydraulique',
    description: 'Jet central laminaire retombant sur deux vasques à débordement et un bassin miroir.',
    defaultYaw: 0.62,
    defaultPitch: -0.32,
    defaultDist: 5.4,
    defaultTarget: [0.0, 1.25, 0.0],
    defaultFlow: 1.0,
    defaultGravity: 1.0,
    defaultMaterial: 'lagoon',
    defaultLighting: 'studio',
    exoticPhysics: false,
  },
  {
    id: 'wheel',
    index: 2,
    label: 'Roue à aubes',
    badge: 'Eau + objet',
    description: 'Une goulotte alimente une roue dynamique couplée en temps réel au couple des particules.',
    defaultYaw: 0.34,
    defaultPitch: -0.20,
    defaultDist: 5.3,
    defaultTarget: [0.05, 1.35, 0.0],
    defaultFlow: 1.0,
    defaultGravity: 1.0,
    defaultMaterial: 'crystal',
    defaultLighting: 'sunset',
    exoticPhysics: false,
  },
  {
    id: 'antigrav',
    index: 3,
    label: 'Hélice anti-gravité',
    badge: 'Hors-physique',
    description: 'L’eau remonte en double hélice lumineuse contre la gravité autour d’un noyau orbital.',
    defaultYaw: 0.50,
    defaultPitch: -0.18,
    defaultDist: 5.2,
    defaultTarget: [0.0, 1.55, 0.0],
    defaultFlow: 1.0,
    defaultGravity: -0.5,
    defaultMaterial: 'biolum',
    defaultLighting: 'night',
    exoticPhysics: true,
  },
  {
    id: 'levitation',
    index: 4,
    label: 'Lévitation 0g',
    badge: 'Hors-physique',
    description: 'Ondes acoustiques stationnaires en apesanteur : gouttes liquides en lévitation à découper.',
    defaultYaw: 0.45,
    defaultPitch: -0.22,
    defaultDist: 4.9,
    defaultTarget: [0.0, 1.50, 0.0],
    defaultFlow: 0.7,
    defaultGravity: 0.0,
    defaultMaterial: 'mercury',
    defaultLighting: 'studio',
    exoticPhysics: true,
  },
];

export const LAB_MATERIALS: readonly LabMaterialProfile[] = [
  {
    id: 'crystal',
    index: 0,
    label: 'Eau cristalline',
    ior: 1.333,
    f0: 0.02,
    sigmaRgb: [0.95, 0.24, 0.12],
    scatterRgb: [0.05, 0.40, 0.56],
    metallic: 0.0,
    glowGain: 0.0,
  },
  {
    id: 'lagoon',
    index: 1,
    label: 'Lagon turquoise',
    ior: 1.333,
    f0: 0.022,
    sigmaRgb: [1.35, 0.20, 0.18],
    scatterRgb: [0.04, 0.62, 0.66],
    metallic: 0.0,
    glowGain: 0.0,
  },
  {
    id: 'mercury',
    index: 2,
    label: 'Mercure liquide',
    ior: 1.65,
    f0: 0.90,
    sigmaRgb: [2.5, 2.4, 2.3],
    scatterRgb: [0.55, 0.60, 0.66],
    metallic: 0.96,
    glowGain: 0.0,
  },
  {
    id: 'biolum',
    index: 3,
    label: 'Bioluminescent',
    ior: 1.34,
    f0: 0.03,
    sigmaRgb: [1.55, 0.42, 0.16],
    scatterRgb: [0.04, 0.48, 0.88],
    metallic: 0.0,
    glowGain: 0.38,
  },
];

export function getExperimentSpec(id: string | null | undefined): LabExperimentSpec {
  const found = LAB_EXPERIMENTS.find((e) => e.id === id);
  return found ?? LAB_EXPERIMENTS[0];
}

export function getMaterialProfile(id: string | null | undefined): LabMaterialProfile {
  const found = LAB_MATERIALS.find((m) => m.id === id);
  return found ?? LAB_MATERIALS[0];
}

/** CPU reference: distance to a 3D capsule segment (matches WGSL `sdCapsule`). */
export function sdCapsule3(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  radius: number,
): number {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const ba2 = bax * bax + bay * bay + baz * baz;
  const h = ba2 > 1e-10 ? Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / ba2)) : 0;
  const dx = pax - bax * h;
  const dy = pay - bay * h;
  const dz = paz - baz * h;
  return Math.hypot(dx, dy, dz) - radius;
}

/**
 * CPU reference for the glass-pipe S-chute centerline height at parameter `s` in [0, 1].
 * Guaranteed strictly monotonic downward so gravity drives water continuously.
 */
export function pipeCenterlinePoint(s: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, s));
  const x = -1.35 + 2.45 * t;
  const y = 2.75 - 1.75 * t + 0.10 * Math.sin(t * Math.PI * 2.0);
  const z = 0.58 * Math.sin(t * Math.PI * 1.65);
  return [x, y, z];
}

/**
 * CPU reference for acoustic levitation nodal pressure potential.
 * Returns force vector pulling water droplets smoothly toward discrete 3D standing-wave orbs.
 */
export function acousticLevitationForce(
  px: number, py: number, pz: number,
  time: number,
): [number, number, number] {
  const cy = 1.55;
  const orbCenters: readonly [number, number, number][] = [
    [0.0, cy + 0.18 * Math.sin(time * 1.4), 0.0],
    [0.98 * Math.cos(time * 0.55), cy + 0.35 + 0.14 * Math.cos(time * 1.7), 0.98 * Math.sin(time * 0.55)],
    [-0.98 * Math.cos(time * 0.55), cy - 0.30 + 0.14 * Math.sin(time * 1.6), -0.98 * Math.sin(time * 0.55)],
  ];
  let bestIdx = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < orbCenters.length; i++) {
    const [cx, cyi, cz] = orbCenters[i];
    const d2 = (px - cx) ** 2 + (py - cyi) ** 2 + (pz - cz) ** 2;
    if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
  }
  const [tx, ty, tz] = orbCenters[bestIdx];
  const dx = tx - px, dy = ty - py, dz = tz - pz;
  const dist = Math.hypot(dx, dy, dz) + 1e-4;
  const pull = Math.min(14.0, 7.5 * dist);
  return [(dx / dist) * pull, (dy / dist) * pull, (dz / dist) * pull];
}

/**
 * Shared WGSL signed-distance geometry helpers for all 5 scenes.
 * Used identically by both the GPU fluid collision solver and the raymarched
 * glass/marble/wheel shader so particles NEVER visibly clip through glass walls!
 */
export const LAB_SCENE_SDF_WGSL = /* wgsl */`
struct SceneHit {
  dist : f32,
  mat  : u32, // 0 = none, 1 = glass pipe/basin, 2 = stone/marble fountain, 3 = brass/wood wheel, 4 = emitter chrome
};

fn sdCapsule(p : vec3f, a : vec3f, b : vec3f, r : f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

fn sdCappedCylinder(p : vec3f, h : f32, r : f32) -> f32 {
  let d = abs(vec2f(length(p.xz), p.y)) - vec2f(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, vec2f(0.0)));
}

fn sdBox3(p : vec3f, b : vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}

fn sdTorus(p : vec3f, t : vec2f) -> f32 {
  let q = vec2f(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

/** Smooth hollow open-top bowl centered at c with radius R, height H, wall thickness th. */
fn sdBowl(p : vec3f, c : vec3f, rad : f32, rimH : f32, th : f32) -> f32 {
  let q = p - c;
  let r = length(q.xz);
  // Dish floor
  let disk = max(abs(q.y) - th, r - rad);
  // Rim wall
  let rim = max(abs(r - rad) - th, abs(q.y - rimH * 0.5) - rimH * 0.5);
  return min(disk, rim);
}

/** Smooth hollow glass tube along piecewise smooth S-curve (5 segments). */
fn pipeTubeCenter(idx : u32) -> vec3f {
  if (idx == 0u) { return vec3f(-1.45, 2.80, -0.15); }
  if (idx == 1u) { return vec3f(-0.78, 2.38,  0.52); }
  if (idx == 2u) { return vec3f( 0.02, 1.92,  0.40); }
  if (idx == 3u) { return vec3f( 0.72, 1.48, -0.35); }
  if (idx == 4u) { return vec3f( 1.24, 1.08, -0.12); }
  return vec3f(1.24, 0.90, -0.12);
}

fn sdPipeInner(p : vec3f) -> f32 {
  var d = 1e5;
  let rad = 0.25;
  for (var k = 0u; k < 4u; k++) {
    let a = pipeTubeCenter(k);
    let b = pipeTubeCenter(k + 1u);
    d = min(d, sdCapsule(p, a, b, rad));
  }
  // Upper glass funnel mouth
  let fTop = vec3f(-1.45, 3.08, -0.15);
  let fBot = vec3f(-1.45, 2.75, -0.15);
  let tF = clamp((p.y - fBot.y) / (fTop.y - fBot.y), 0.0, 1.0);
  let fRad = mix(0.25, 0.48, tF);
  let dFunnel = max(length(p.xz - fTop.xz) - fRad, max(fBot.y - p.y, p.y - fTop.y));
  return min(d, dFunnel);
}

/** Glass pipe shell SDF (hollow inside, open ONLY above y=3.04 and right of x=1.22). */
fn sdPipeGlassShell(p : vec3f) -> f32 {
  let inner = sdPipeInner(p);
  let shell = abs(inner) - 0.034;
  // Carve open ONLY the top inlet (y > 3.04) and right exit spout (x > 1.22)
  let topCut = p.y - 3.04;
  let outCut = p.x - 1.22;
  return max(shell, max(topCut, outCut));
}

/** Lower rectangular glass catch basin (open top). */
fn sdGlassBasin(p : vec3f, hx : f32, hz : f32, h : f32) -> f32 {
  let outer = sdBox3(p - vec3f(0.0, h * 0.5, 0.0), vec3f(hx + 0.04, h * 0.5, hz + 0.04));
  let inner = sdBox3(p - vec3f(0.0, h * 0.5 + 0.06, 0.0), vec3f(hx, h * 0.5 + 0.04, hz));
  return max(outer, -inner);
}

/** Rotating 8-blade waterwheel SDF centered at (0.12, 1.15, 0.0), rotating around Z axis. */
fn sdWaterWheel(p : vec3f, angle : f32) -> f32 {
  let c = vec3f(0.12, 1.18, 0.0);
  let q0 = p - c;
  let ca = cos(-angle);
  let sa = sin(-angle);
  let q = vec3f(ca * q0.x - sa * q0.y, sa * q0.x + ca * q0.y, q0.z);
  // Central axle + hub
  let axle = max(length(q.xy) - 0.14, abs(q.z) - 0.52);
  // Twin side rims
  let rimL = sdTorus(vec3f(q.x, q.z - 0.36, q.y), vec2f(0.68, 0.038));
  let rimR = sdTorus(vec3f(q.x, q.z + 0.36, q.y), vec2f(0.68, 0.038));
  var d = min(axle, min(rimL, rimR));
  // 8 radial paddles folded by octant symmetry (exact, super fast!)
  let ang = atan2(q.y, q.x);
  let sector = 6.2831853 / 8.0;
  let aFold = ((ang % sector) + sector * 1.5) % sector - sector * 0.5;
  let r = length(q.xy);
  let qp = vec3f(cos(aFold) * r - 0.45, sin(aFold) * r, q.z);
  let paddle = sdBox3(qp, vec3f(0.32, 0.032, 0.35));
  d = min(d, paddle);
  return d;
}

/** Inclined glass aqueduct trough feeding the waterwheel from top-left. */
fn sdWheelChute(p : vec3f) -> f32 {
  let a = vec3f(-1.55, 2.55, 0.0);
  let b = vec3f(-0.36, 2.02, 0.0);
  let ba = b - a;
  let len = length(ba);
  let dir = ba / len;
  let nUp = normalize(vec3f(-dir.y, dir.x, 0.0));
  let rel = p - a;
  let along = dot(rel, dir);
  let up = dot(rel, nUp);
  // U-shaped open-top trough
  let floorD = sdBox3(vec3f(along - len * 0.5, up + 0.04, rel.z), vec3f(len * 0.5, 0.032, 0.30));
  let wallL  = sdBox3(vec3f(along - len * 0.5, up - 0.11, rel.z - 0.28), vec3f(len * 0.5, 0.15, 0.028));
  let wallR  = sdBox3(vec3f(along - len * 0.5, up - 0.11, rel.z + 0.28), vec3f(len * 0.5, 0.15, 0.028));
  return min(floorD, min(wallL, wallR));
}

/** Unified scene SDF for both particle collision and raymarch rendering. */
fn evalSceneSdf(p : vec3f, expId : u32, wheelAngle : f32) -> SceneHit {
  var hit = SceneHit(1e5, 0u);
  if (expId == 0u) {
    // 0: Glass Pipes & Siphon + Glass Catch Basin
    let dPipe = sdPipeGlassShell(p);
    if (dPipe < hit.dist) { hit = SceneHit(dPipe, 1u); }
    let dBasin = sdGlassBasin(p, 1.72, 1.12, 0.62);
    if (dBasin < hit.dist) { hit = SceneHit(dBasin, 1u); }
    // Chrome faucet nozzle above funnel
    let dNoz = sdCappedCylinder(p - vec3f(-1.45, 3.24, -0.15), 0.14, 0.10);
    if (dNoz < hit.dist) { hit = SceneHit(dNoz, 4u); }
  } else if (expId == 1u) {
    // 1: Multi-tier Overflow Cascade Fountain
    let dStem = sdCappedCylinder(p - vec3f(0.0, 1.05, 0.0), 1.05, 0.16);
    let dBowlTop = sdBowl(p, vec3f(0.0, 1.78, 0.0), 0.58, 0.18, 0.045);
    let dBowlMid = sdBowl(p, vec3f(0.0, 1.08, 0.0), 1.08, 0.20, 0.05);
    let dPool = sdBowl(p, vec3f(0.0, 0.05, 0.0), 1.78, 0.42, 0.06);
    let dF = min(min(dStem, dBowlTop), min(dBowlMid, dPool));
    if (dF < hit.dist) { hit = SceneHit(dF, 2u); }
    let dSpout = sdCappedCylinder(p - vec3f(0.0, 2.02, 0.0), 0.12, 0.075);
    if (dSpout < hit.dist) { hit = SceneHit(dSpout, 4u); }
  } else if (expId == 2u) {
    // 2: Dynamic Waterwheel + Aqueduct Chute + Glass Basin
    let dWheel = sdWaterWheel(p, wheelAngle);
    if (dWheel < hit.dist) { hit = SceneHit(dWheel, 3u); }
    let dChute = sdWheelChute(p);
    if (dChute < hit.dist) { hit = SceneHit(dChute, 1u); }
    let dBasin = sdGlassBasin(p, 1.78, 1.05, 0.52);
    if (dBasin < hit.dist) { hit = SceneHit(dBasin, 1u); }
    // Support stands for wheel axle
    let dStandL = sdBox3(p - vec3f(0.12, 0.62, 0.54), vec3f(0.06, 0.62, 0.05));
    let dStandR = sdBox3(p - vec3f(0.12, 0.62, -0.54), vec3f(0.06, 0.62, 0.05));
    let dStand = min(dStandL, dStandR);
    if (dStand < hit.dist) { hit = SceneHit(dStand, 2u); }
  } else if (expId == 3u) {
    // 3: Anti-Gravity Helix / Floating Core + Mirror Ring Pool
    let dPool = sdBowl(p, vec3f(0.0, 0.04, 0.0), 1.65, 0.24, 0.05);
    if (dPool < hit.dist) { hit = SceneHit(dPool, 2u); }
    // Floating glowing ring core in mid-air
    let dRing = sdTorus(p - vec3f(0.0, 2.45, 0.0), vec2f(0.55, 0.035));
    if (dRing < hit.dist) { hit = SceneHit(dRing, 4u); }
  } else {
    // 4: Acoustic Levitation 0g (twin ultrasonic emitter dishes top & bottom)
    let dBot = sdCappedCylinder(p - vec3f(0.0, 0.12, 0.0), 0.10, 1.15);
    let dTop = sdCappedCylinder(p - vec3f(0.0, 3.08, 0.0), 0.10, 1.15);
    let dEmit = min(dBot, dTop);
    if (dEmit < hit.dist) { hit = SceneHit(dEmit, 4u); }
  }
  return hit;
}

fn sceneSdfNormal(p : vec3f, expId : u32, wheelAngle : f32) -> vec3f {
  let e = 0.004;
  let d0 = evalSceneSdf(p + vec3f(e, 0.0, 0.0), expId, wheelAngle).dist
         - evalSceneSdf(p - vec3f(e, 0.0, 0.0), expId, wheelAngle).dist;
  let d1 = evalSceneSdf(p + vec3f(0.0, e, 0.0), expId, wheelAngle).dist
         - evalSceneSdf(p - vec3f(0.0, e, 0.0), expId, wheelAngle).dist;
  let d2 = evalSceneSdf(p + vec3f(0.0, 0.0, e), expId, wheelAngle).dist
         - evalSceneSdf(p - vec3f(0.0, 0.0, e), expId, wheelAngle).dist;
  let g = vec3f(d0, d1, d2);
  let l = length(g);
  return select(vec3f(0.0, 1.0, 0.0), g / l, l > 1e-6);
}
`;
