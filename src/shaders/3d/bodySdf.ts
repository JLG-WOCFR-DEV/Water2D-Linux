/**
 * Géométrie visible commune SSFR / heightfield. La simulation continue
 * d'utiliser son proxy composé indépendant ; seul le rendu emploie cette union SDF
 * lissée, dans le repère local orienté par le quaternion du corps.
 */
export const DUCK_EYE_CENTER_SCALE = 0.985;
export const DUCK_EYE_RADIUS_SCALE = 0.12;
const DUCK_EYE_DIRECTION = [0.34, 0.16, 0.58] as const;
export const duckEyeDirection = (side: number): number[] => {
  const direction = [DUCK_EYE_DIRECTION[0] * side, DUCK_EYE_DIRECTION[1], DUCK_EYE_DIRECTION[2]];
  const length = Math.hypot(...direction);
  return direction.map(value => value / length);
};

export const BODY_SDF_WGSL = /* wgsl */`
fn bodySmoothMin(a: f32, b: f32, radius: f32) -> f32 {
  let k = max(radius, 1e-4);
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

fn bodyEllipsoidSd(q: vec3f, radii: vec3f) -> f32 {
  let safeRadii = max(radii, vec3f(1e-3));
  return (length(q / safeRadii) - 1.0) * min(safeRadii.x, min(safeRadii.y, safeRadii.z));
}

fn duckBodySd(q: vec3f, r: f32) -> f32 {
  return bodyEllipsoidSd(q - vec3f(0.0, -0.06, -0.08) * r, vec3f(0.78, 0.56, 1.08) * r);
}
fn duckHeadSd(q: vec3f, r: f32) -> f32 {
  return length(q - vec3f(0.0, 0.62, 0.42) * r) - 0.42 * r;
}
fn duckNeckSd(q: vec3f, r: f32) -> f32 {
  return length(q - vec3f(0.0, 0.4112, 0.13) * r) - 0.20 * r;
}
fn duckBillSd(q: vec3f, r: f32) -> f32 {
  return bodyEllipsoidSd(
    q - vec3f(0.0, 0.55268, 0.8484) * r,
    vec3f(0.126, 0.0672, 0.2604) * r
  );
}
fn duckWingSd(q: vec3f, r: f32) -> f32 {
  let radii = vec3f(0.40, 0.16, 0.52) * r;
  let left = bodyEllipsoidSd(q - vec3f(-0.70, -0.02, -0.14) * r, radii);
  let right = bodyEllipsoidSd(q - vec3f(0.70, -0.02, -0.14) * r, radii);
  return min(left, right);
}
fn duckTailSd(q: vec3f, r: f32) -> f32 {
  return bodyEllipsoidSd(
    q - vec3f(0.0, 0.14, -1.06) * r,
    vec3f(0.10, 0.22, 0.36) * r
  );
}

fn duckSdLocal(q: vec3f, r: f32) -> f32 {
  var d = bodySmoothMin(duckBodySd(q, r), duckNeckSd(q, r), 0.13 * r);
  d = bodySmoothMin(d, duckHeadSd(q, r), 0.12 * r);
  d = bodySmoothMin(d, duckWingSd(q, r), 0.075 * r);
  d = bodySmoothMin(d, duckTailSd(q, r), 0.085 * r);
  return bodySmoothMin(d, duckBillSd(q, r), 0.045 * r);
}

/** Distance visible commune aux deux renderers. Une balle reste une sphère
 * exacte ; le canard utilise la même union lissée que son raymarch. */
fn bodyVisualSdLocal(q: vec3f, r: f32, duck: bool) -> f32 {
  return select(length(q) - r, duckSdLocal(q, r), duck);
}

/** Mouillage et ligne de contact sont exprimés relativement à la taille du
 * corps. Les deux renderers obtiennent ainsi la même transition, quelle que
 * soit la hauteur locale de la nappe. */
fn bodyWetMask(surfaceY: f32, waterY: f32, r: f32) -> f32 {
  return 1.0 - smoothstep(waterY - r * 0.23, waterY + r * 0.36, surfaceY);
}
fn bodyWaterlineBand(surfaceY: f32, waterY: f32, r: f32) -> f32 {
  let halfWidth = max(0.8, r * 0.045);
  return 1.0 - smoothstep(halfWidth, halfWidth * 2.8, abs(surfaceY - waterY));
}

/** Sillage en V aligné sur la vitesse horizontale. La direction propre du
 * corps n'est qu'un repli lorsque la vitesse est presque nulle ; motion
 * garantit alors l'absence totale d'écume statique. */
fn bodyDirectedWake(
  world: vec3f, center: vec3f, r: f32,
  velocity: vec3f, forward: vec3f, waterY: f32,
) -> f32 {
  let horizontalVelocity = velocity.xz;
  let speed = length(horizontalVelocity);
  var direction = forward.xz;
  if (dot(direction, direction) < 1e-6) { direction = vec2f(0.0, 1.0); }
  direction = normalize(direction);
  if (speed > 1e-3) { direction = horizontalVelocity / speed; }

  let motion = smoothstep(4.0, 55.0, speed);
  let delta = world.xz - center.xz;
  let longitudinal = dot(delta, direction);
  let lateral = abs(dot(delta, vec2f(-direction.y, direction.x)));
  let behind = max(-longitudinal, 0.0);
  let wakeLength = r * mix(1.8, 4.8, motion);
  let longitudinalFade = 1.0 - smoothstep(wakeLength * 0.72, wakeLength, behind);

  let wakeUndulation = sin(behind / max(r * 0.18, 1.0) + lateral * 0.055) * r * 0.028;
  let armCenter = r * 0.34 + behind * 0.34 + wakeUndulation;
  let armWidth = max(1.2, r * 0.065) * (1.0 + behind / max(r * 4.0, 1.0));
  let arms = (1.0 - smoothstep(armWidth, armWidth * 2.35, abs(lateral - armCenter)))
    * smoothstep(r * 0.10, r * 0.34, behind) * longitudinalFade;
  let centerTrail = (1.0 - smoothstep(r * 0.10, r * 0.34, lateral))
    * smoothstep(r * 0.08, r * 0.28, behind) * longitudinalFade * 0.30;

  let bowRadius = length(vec2f(lateral * 0.92, longitudinal));
  let bow = (1.0 - smoothstep(r * 0.055, r * 0.15, abs(bowRadius - r * 0.86)))
    * smoothstep(-r * 0.08, r * 0.52, longitudinal)
    * (1.0 - smoothstep(r * 0.68, r * 0.96, lateral));
  // Le heightfield tombe exactement sur waterY ; la peau SSFR inclut le rayon
  // de reconstruction au-dessus des centres. Cette largeur couvre cette peau
  // sans projeter le sillage sur les flancs profonds du volume.
  let surfaceWidth = max(3.0, r * 0.46);
  let surfaceBand = 1.0 - smoothstep(surfaceWidth, surfaceWidth * 2.2, abs(world.y - waterY));
  let breakup = 0.78 + 0.22 * sin(behind * 0.17 + lateral * 0.09);
  return clamp(max(bow, max(arms, centerTrail)) * motion * surfaceBand * breakup, 0.0, 1.0);
}

fn duckNormalLocal(q: vec3f, r: f32) -> vec3f {
  let e = max(r * 0.0045, 0.055);
  let ex = vec3f(e, 0.0, 0.0);
  let ey = vec3f(0.0, e, 0.0);
  let ez = vec3f(0.0, 0.0, e);
  return normalize(vec3f(
    duckSdLocal(q + ex, r) - duckSdLocal(q - ex, r),
    duckSdLocal(q + ey, r) - duckSdLocal(q - ey, r),
    duckSdLocal(q + ez, r) - duckSdLocal(q - ez, r)
  ));
}

/** Retourne le t monde ; le repère local est une rotation, donc il conserve
 * les distances. Le proxy sphérique borne le raymarch aux pixels du canard. */
fn duckTraceLocal(ro: vec3f, rd: vec3f, r: f32) -> f32 {
  let proxyR = r * 1.56;
  let b = dot(ro, rd);
  let discriminant = b * b - dot(ro, ro) + proxyR * proxyR;
  if (discriminant < 0.0) { return -1.0; }
  let root = sqrt(discriminant);
  var t = max(-b - root, 0.02);
  let tEnd = -b + root;
  let epsilon = max(r * 0.0055, 0.075);
  // La distance aux ellipsoïdes fins est volontairement conservative. Près
  // des ailes/du bec, 40 pas abandonnaient encore avant la surface, laissant
  // des trous. Les rayons convergés sortent immédiatement ; le budget étendu
  // sert seulement aux incidences difficiles et reste borné par tEnd.
  for (var step = 0u; step < 128u; step++) {
    if (t > tEnd) { break; }
    let distance = duckSdLocal(ro + rd * t, r);
    if (abs(distance) <= epsilon) { return t; }
    t += max(abs(distance) * 0.72, epsilon * 0.48);
  }
  return -1.0;
}

/** 0 jaune principal, 1 bec, 2 aile, 3 queue. La matière suit la pièce la
 * plus proche tandis que la surface elle-même reste une union lissée. */
fn duckPartLocal(q: vec3f, r: f32) -> u32 {
  var part = 0u;
  var best = min(duckBodySd(q, r), min(duckHeadSd(q, r), duckNeckSd(q, r)));
  let wing = duckWingSd(q, r);
  if (wing < best + r * 0.018) { best = wing; part = 2u; }
  let tail = duckTailSd(q, r);
  if (tail < best + r * 0.014) { best = tail; part = 3u; }
  let bill = duckBillSd(q, r);
  if (bill < best + r * 0.012) { part = 1u; }
  return part;
}

/** Le corps primaire et son reflet partagent exactement géométrie, détails
 * et albédo local. La sphère n'est qu'une borne du raymarch du canard. */
fn bodySphereTraceLocal(ro: vec3f, rd: vec3f, center: vec3f, r: f32) -> f32 {
  let oc = ro - center;
  let b = dot(oc, rd);
  let discriminant = b * b - dot(oc, oc) + r * r;
  if (discriminant < 0.0) { return -1.0; }
  let root = sqrt(discriminant);
  let front = -b - root;
  let back = -b + root;
  return select(back, front, front > 0.002);
}
fn duckEyeCenterLocal(side: f32, r: f32) -> vec3f {
  let headC = vec3f(0.0, 0.62, 0.42) * r;
  // Les anciens offsets avaient une norme 0,69 : même le bord de l'œil
  // restait sous la surface de la tête. Son centre suit maintenant la peau.
  return headC + normalize(vec3f(${DUCK_EYE_DIRECTION[0]} * side, ${DUCK_EYE_DIRECTION[1]}, ${DUCK_EYE_DIRECTION[2]})) * (r * 0.42 * ${DUCK_EYE_CENTER_SCALE});
}
fn bodyAlbedoLocal(q: vec3f, r: f32, duck: bool) -> vec3f {
  if (!duck) {
    let stripe = step(0.0, sin(atan2(q.z, q.x) * 3.0 + q.y * 0.15));
    return mix(vec3f(0.82, 0.22, 0.18), vec3f(0.96, 0.93, 0.88), stripe * 0.42);
  }
  let part = duckPartLocal(q, r);
  if (part == 1u) { return vec3f(0.93, 0.48, 0.12); }
  if (part == 2u) { return vec3f(0.90, 0.74, 0.16); }
  if (part == 3u) { return vec3f(0.88, 0.62, 0.14); }
  return vec3f(0.94, 0.82, 0.22);
}
struct BodySurfaceHit { distance: f32, normal: vec3f, albedo: vec3f }
fn bodySurfaceLocal(ro: vec3f, rd: vec3f, r: f32, duck: bool) -> BodySurfaceHit {
  var t = bodySphereTraceLocal(ro, rd, vec3f(0.0), r);
  if (duck) { t = duckTraceLocal(ro, rd, r); }
  var normal = vec3f(0.0, 1.0, 0.0);
  var albedo = vec3f(0.0);
  if (t > 0.002) {
    let point = ro + rd * t;
    normal = normalize(point);
    if (duck) { normal = duckNormalLocal(point, r); }
    albedo = bodyAlbedoLocal(point, r, duck);
  }
  if (duck) {
    for (var eye = 0u; eye < 2u; eye++) {
      let center = duckEyeCenterLocal(select(-1.0, 1.0, eye == 1u), r);
      let eyeT = bodySphereTraceLocal(ro, rd, center, r * 0.42 * ${DUCK_EYE_RADIUS_SCALE});
      if (eyeT > 0.002 && (t < 0.002 || eyeT < t)) {
        t = eyeT;
        normal = normalize(ro + rd * t - center);
        albedo = vec3f(0.025, 0.022, 0.020);
      }
    }
  }
  return BodySurfaceHit(t, normal, albedo);
}
`;
