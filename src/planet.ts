import { WaterBallSpray, DROP_LIMIT, type Vec3 } from './waterBallSpray';
import { PLANET_GRID_N, PLANET_OCT_WGSL } from './planetWaves';

interface Impulse {
  spray?: boolean;
  tsunami?: boolean;
  dir: [number, number, number];
  radius: number;
  strength: number;
}

// Positive relief is dry land. The solver and visible shoreline use the same mask.
const ISLAND_WGSL = `
fn islandRelief(dir: vec3f) -> f32 {
  let axis = normalize(vec3f(.43,.53,.74));
  let east = normalize(cross(vec3f(0.,1.,0.),axis));
  let north = cross(axis,east);
  let uv = vec2f(dot(dir,east)*4.0,dot(dir,north)*5.8);
  let radius = length(uv) + .085*sin(7.*uv.x)*cos(5.*uv.y);
  return select(-1., .15*(1.-radius), dot(dir,axis)>.8);
}
`;
const COMPUTE_WGSL = /* wgsl */`
${PLANET_OCT_WGSL}
${ISLAND_WGSL}

struct StepUniforms {
  dtSpeedDampMode : vec4f, // dt, c2, damping, reserved
  gravity     : vec4f, // direction.xyz, load
  impulseDir      : vec4f, // dir.xyz, radius
  secondSource : vec4f, // xyz, strength (shares first source radius)
  impulseStrength : vec4f, // strength, clearFlag, time, reserved
  orb : vec4f, // local position, physical radius
};

@group(0) @binding(0) var<uniform> U : StepUniforms;
@group(0) @binding(1) var<storage, read> stateIn : array<vec2f>;
@group(0) @binding(2) var<storage, read_write> stateOut : array<vec2f>;

fn readWave(ix : i32, iy : i32, center: vec2f) -> vec2f {
  let c = octWrap(ix, iy);
  if (U.dtSpeedDampMode.w > 0.5 && islandRelief(octToDir((vec2f(c)+0.5)/f32(OCT_N)))>0.) {
    return center;
  }
  return stateIn[c.y * OCT_N + c.x];
}

@compute @workgroup_size(8, 8)
fn step(@builtin(global_invocation_id) gid : vec3u) {
  if (gid.x >= OCT_N || gid.y >= OCT_N) { return; }
  let idx = gid.y * OCT_N + gid.x;
  if (U.impulseStrength.y > 0.5) {
    stateOut[idx] = vec2f(0.0);
    return;
  }

  let uv = (vec2f(f32(gid.x), f32(gid.y)) + 0.5) / f32(OCT_N);
  let dir = octToDir(uv);
  if (U.dtSpeedDampMode.w > 0.5 && islandRelief(dir)>0.) {
    stateOut[idx]=vec2f(0.); return;
  }
  let ix = i32(gid.x);
  let iy = i32(gid.y);
  let cur = stateIn[idx];

  let hSum = readWave(ix-1, iy, cur).x + readWave(ix+1, iy, cur).x
           + readWave(ix, iy-1, cur).x + readWave(ix, iy+1, cur).x;
  let lap = hSum - 4.0 * cur.x;

  let dt = U.dtSpeedDampMode.x;
  let damp = U.dtSpeedDampMode.z;
  // A tethered surface with elastic restoration under a directional gravity load.
  let load = dot(dir, U.gravity.xyz) * U.gravity.w;
  var vel = cur.y + (U.dtSpeedDampMode.y * lap + load - 4.0 * cur.x) * dt;
  vel *= exp(-damp * dt);

  // Interactive wave/tsunami impulse injection.
  if (abs(U.impulseStrength.x) > 1e-4) {
    let impDir = normalize(U.impulseDir.xyz);
    let ang = acos(clamp(dot(dir, impDir), -1.0, 1.0));
    let rad = max(U.impulseDir.w, 0.03);
    let g = exp(-(ang * ang) / (rad * rad));
    var profile = g * (1. - ang*ang/(rad*rad));
    if (U.impulseStrength.w > 0.5) {
      let along = dot(dir,normalize(cross(vec3f(0.,1.,0.),impDir)));
      let across = dot(dir,normalize(cross(impDir,normalize(cross(vec3f(0.,1.,0.),impDir)))));
      profile = select(0., exp(-along*along/(rad*rad) - across*across/0.24), dot(dir,impDir)>0.);
    }
    vel += U.impulseStrength.x * profile;
  }

  if (abs(U.secondSource.w) > 0.0) {
    let angle = acos(clamp(dot(dir, U.secondSource.xyz), -1.0, 1.0));
    let q = pow(angle / U.impulseDir.w, 2.0);
    vel += U.secondSource.w * (1.-q) * exp(-q);
  }
  if (U.orb.w > 0.) {
    let offset = dir*(1. + 0.135*cur.x) - U.orb.xyz;
    let dist = max(length(offset), 0.001);
    let pressure = max(0., 1. - dist/(U.orb.w + 0.24));
    vel += dt*65.*pressure*dot(dir,offset/dist);
  }
  let nextH = clamp(cur.x + vel * dt, -1.6, 1.6);
  stateOut[idx] = vec2f(nextH, clamp(vel, -8.0, 8.0));
}
`;

// Final render WGSL with exact viewport passed in uniform R.viewport.
const PLANET_RENDER_WGSL = /* wgsl */`
${PLANET_OCT_WGSL}
${ISLAND_WGSL}

struct RenderUniforms {
  viewport   : vec4f, // width, height, tanHalfFov, time
  camPos     : vec4f, // eye position
  camRight   : vec4f, // xyz, aspect
  camUp      : vec4f, // xyz, lightMode (0=day, 1=sunset, 2=studio)
  camFwd     : vec4f, // camera forward
  sunDir     : vec4f, // light direction
  optics     : vec4f, // absorption, bubble count, IOR, dispersion
  detail     : vec4f, // micro-ripple amplitude, center.xyz
  sprayInfo : vec4f, // active drops
  orb : vec4f, // world position, radius or zero when off
  orbTint : vec4f,
  drops : array<vec4f, ${DROP_LIMIT}>,
};

@group(0) @binding(0) var<uniform> R : RenderUniforms;
@group(0) @binding(1) var<storage, read> waveBuf : array<vec2f>;

@vertex
fn vs(@builtin(vertex_index) i : u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

fn sampleWaveH(dir : vec3f) -> f32 {
  let uv = dirToOct(normalize(dir)) * f32(OCT_N) - 0.5;
  let b = vec2i(floor(uv));
  let f = fract(uv);
  let c00 = octWrap(b.x, b.y);
  let c10 = octWrap(b.x + 1, b.y);
  let c01 = octWrap(b.x, b.y + 1);
  let c11 = octWrap(b.x + 1, b.y + 1);
  let h00 = waveBuf[c00.y * OCT_N + c00.x].x;
  let h10 = waveBuf[c10.y * OCT_N + c10.x].x;
  let h01 = waveBuf[c01.y * OCT_N + c01.x].x;
  let h11 = waveBuf[c11.y * OCT_N + c11.x].x;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}

fn capillaryDisp(dir : vec3f, t : f32) -> f32 {
  let w1 = sin(dot(dir, vec3f(25.0, 17.0, -19.0)) + t * 2.2);
  let w2 = sin(dot(dir, vec3f(-19.0, 29.0, 15.0)) - t * 2.7);
  let w3 = sin(dot(dir, vec3f(12.0, -33.0, 26.0)) + t * 3.4);
  return (w1 * 0.45 + w2 * 0.35 + w3 * 0.20) * 0.007;
}

fn waterRadiusAt(dir : vec3f) -> f32 {
  let h = sampleWaveH(dir);
  if (R.camFwd.w > 0.5 && islandRelief(dir)>0.) { return 1.+islandRelief(dir); }
  let gain = 0.135;
  return 1.0 + h * gain + capillaryDisp(dir, R.viewport.w) * R.detail.x;
}

fn perturbedNormal(dir : vec3f) -> vec3f {
  let up = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(dir.y) > 0.92);
  let t1 = normalize(cross(up, dir));
  let t2 = cross(dir, t1);
  let eps = 0.016;
  let hc = waterRadiusAt(dir);
  let h1 = waterRadiusAt(normalize(dir + t1 * eps));
  let h2 = waterRadiusAt(normalize(dir + t2 * eps));
  let slopeScale = 2.3;
  return normalize(dir - t1 * ((h1 - hc) / eps * slopeScale) - t2 * ((h2 - hc) / eps * slopeScale));
}

fn fresnelSchlick(cosI : f32, f0 : f32) -> f32 {
  return f0 + (1.0 - f0) * pow(clamp(1.0 - cosI, 0.0, 1.0), 5.0);
}

fn agxMap(xIn : vec3f) -> vec3f {
  // Filmic ACES tonemap + single sRGB transfer (avoids double-gamma washout).
  let x = max(xIn, vec3f(0.0));
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  let mapped = clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
  return pow(mapped, vec3f(1.0 / 2.2));
}

fn envSky(rd : vec3f) -> vec3f {
  let L = normalize(R.sunDir.xyz);
  let lm = R.camUp.w;

    let y = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    var sky = mix(vec3f(0.08, 0.15, 0.24), vec3f(0.32, 0.58, 0.86), smoothstep(0.08, 0.92, y));
    if (lm > 1.5) {
      sky = mix(vec3f(0.005, 0.013, 0.024), vec3f(0.059, 0.103, 0.16), smoothstep(0.05, 0.92, y));
    } else if (lm > 0.5) {
      sky = mix(vec3f(0.14, 0.07, 0.15), vec3f(0.92, 0.42, 0.20), smoothstep(0.12, 0.86, y));
    }
    let softbox = smoothstep(0.56, 0.86, rd.y) * (1.0 - smoothstep(0.10, 0.38, abs(rd.x)));
    let sunDisc = pow(max(dot(rd, L), 0.0), 180.0) * 5.0 + pow(max(dot(rd, L), 0.0), 14.0) * 0.32;
    let rimL = pow(max(dot(rd, normalize(vec3f(-L.x, 0.22, -L.z))), 0.0), 9.0) * 0.40;
    return sky + vec3f(1.0, 0.98, 0.95) * (softbox * 0.72 + sunDisc) + vec3f(0.35, 0.78, 1.0) * rimL;

}

fn raySphere(ro : vec3f, rd : vec3f, c : vec3f, rad : f32) -> vec2f {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - dot(oc, oc) + rad * rad;
  if (h < 0.0) { return vec2f(-1.0); }
  let s = sqrt(h);
  return vec2f(-b - s, -b + s);
}

fn intersectWaterSphere(ro : vec3f, rd : vec3f) -> f32 {
  let maxR = 1.26;
  let bound = raySphere(ro, rd, vec3f(0.0), maxR);
  if (bound.y < 0.0) { return -1.0; }
  var t = max(bound.x, 0.01);
  let tEnd = bound.y;
  for (var i = 0; i < 40; i++) {
    let p = ro + rd * t;
    let r = length(p);
    let dir = p / max(r, 1e-5);
    var surfR = waterRadiusAt(dir);
    let d = r - surfR;
    if (abs(d) < 0.0016) { return t; }
    t += d * 0.62;
    if (t > tEnd) { break; }
  }
  return -1.0;
}

fn waterballBubbles(ro : vec3f, rd : vec3f, maxDist : f32, tNow : f32) -> vec4f {
  var accCol = vec3f(0.0);
  var accA = 0.0;
  let L = normalize(R.sunDir.xyz);
  for (var i = 0; i < i32(R.optics.y); i++) {
    let fi = f32(i);
    let ang = tNow * (0.36 + 0.07 * (fi % 5.0)) + fi * 2.39996;
    let elev = sin(tNow * (0.48 + 0.08 * (fi % 4.0)) + fi * 1.7) * 0.62;
    let radOrbit = 0.16 + 0.62 * fract(sin(fi * 43.17) * 43758.5);
    var c = vec3f(cos(ang) * cos(elev), sin(elev), sin(ang) * cos(elev)) * radOrbit;
    let bRad = 0.020 + 0.036 * fract(sin(fi * 91.73) * 19381.3);
    if (R.orb.w > 0.) {
      let delta = c + R.detail.yzw - R.orb.xyz;
      let distance = length(delta);
      c += delta/max(distance,0.001)*max(0., R.orb.w + bRad + 0.08 - distance);
    }
    let hit = raySphere(ro, rd, c, bRad);
    if (hit.x > 0.01 && hit.x < maxDist) {
      let hp = ro + rd * hit.x;
      let bn = normalize(hp - c);
      let rim = pow(1.0 - max(dot(bn, -rd), 0.0), 2.4);
      let spec = pow(max(dot(reflect(rd, bn), L), 0.0), 72.0);
      let bCol = mix(vec3f(0.60, 0.92, 1.0), vec3f(1.0), clamp(rim + spec, 0.0, 1.0));
      let a = clamp(0.16 + 0.76 * rim + spec, 0.0, 0.92);
      accCol += bCol * a * (1.0 - accA);
      accA = clamp(accA + a * (1.0 - accA), 0.0, 0.95);
    }
  }
  return vec4f(accCol, accA);
}



fn orbLighting(point: vec3f, normal: vec3f) -> vec3f {
  if (R.orb.w == 0.) { return vec3f(0.); }
  let toLight = R.orb.xyz - point;
  let d2 = max(dot(toLight,toLight), 0.001);
  return R.orbTint.rgb * (0.09 + 0.91*max(dot(normal,toLight*inverseSqrt(d2)),0.)) * 0.60/(0.09+d2);
}

fn shadeStudioFloor(ro : vec3f, rd : vec3f) -> vec3f {
  let floorY = -1.38;
  if (rd.y >= -1e-4) { return envSky(rd); }
  let t = (floorY - ro.y) / rd.y;
  if (t < 0.0 || t > 26.0) { return envSky(rd); }
  let hp = ro + rd * t;
  let L = normalize(R.sunDir.xyz);
  let lm = R.camUp.w;
  var bgBase = vec3f(0.16, 0.22, 0.28);
  if (lm > 1.5) { bgBase = vec3f(0.013, 0.024, 0.036); }
  else if (lm > 0.5) { bgBase = vec3f(0.24, 0.17, 0.22); }
  let tile = smoothstep(0.025, 0.055, min(abs(fract(hp.x * 0.7) - 0.5), abs(fract(hp.z * 0.7) - 0.5)));
  var col = bgBase * mix(0.92, 1.0, tile);
  let proj = hp.xz - R.detail.yw + L.xz * ((R.detail.z-floorY) / max(L.y, 0.25));
  let d = length(proj);
  col *= mix(0.46, 1.0, smoothstep(0.55, 1.38, d));
  if (d < 1.32) {
    let dirSample = normalize(vec3f(proj.x, -0.78, proj.y));
    let h = sampleWaveH(dirSample);
    let n = perturbedNormal(dirSample);
    let focus = clamp(1.0 + (1.0 - d / 1.15) * 1.5 + dot(n.xz, proj) * 2.2 + h * 2.8, 0.0, 3.6);
    let ring = exp(-pow(d - 0.38, 2.0) * 7.0) * 0.95 + exp(-d * d * 4.2) * 1.15;
    let disp = vec3f(1.0 + h * 0.45, 1.0, 1.0 - h * 0.45);
    col += vec3f(0.48, 0.90, 1.0) * disp * ring * focus * 0.82;
  }
  col += orbLighting(hp,vec3f(0.,1.,0.));
  let fog = 1.0 - exp(-t * 0.045);
  return mix(col, envSky(rd), clamp(fog, 0.0, 1.0));
}

@fragment
fn fs(@builtin(position) pos : vec4f) -> @location(0) vec4f {
  let ndc = vec2f(pos.x / R.viewport.x * 2.0 - 1.0, 1.0 - pos.y / R.viewport.y * 2.0);
  let tanF = R.viewport.z;
  let aspect = R.camRight.w;
  let ro = R.camPos.xyz;
  let rd = normalize(R.camFwd.xyz + R.camRight.xyz * ndc.x * tanF * aspect + R.camUp.xyz * ndc.y * tanF);

  let L = normalize(R.sunDir.xyz);
  let sunCol = select(vec3f(1.0, 0.96, 0.88), vec3f(1.0, 0.58, 0.30), R.camUp.w > 0.5 && R.camUp.w < 1.5);
  let tNow = R.viewport.w;

  var col = shadeStudioFloor(ro, rd);
  var tBest = 1e6;
  if (rd.y < -1e-4 && ro.y > -1.38) { tBest = (-1.38-ro.y)/rd.y; }

  let tHit = intersectWaterSphere(ro - R.detail.yzw, rd);
  if (tHit > 0.0 && tHit < tBest) {
    tBest = tHit;
    let hp = ro + rd * tHit - R.detail.yzw;
    let dir = normalize(hp);
    let V = -rd;

      // Crystal Water Ball: double refraction (air->water->air), Cauchy RGB dispersion,
      // internal rising bubbles, TIR grazing glow & crisp Fresnel reflections!
      let n = perturbedNormal(dir);
      let cosI = clamp(dot(n, V), 0.0, 1.0);
      let F = fresnelSchlick(cosI, pow((R.optics.z - 1.0)/(R.optics.z + 1.0), 2.0));
      let refl = envSky(reflect(rd, n));

      let etaR = 1.0 / (R.optics.z - R.optics.w);
      let etaG = 1.0 / R.optics.z;
      let etaB = 1.0 / (R.optics.z + R.optics.w);
      let tG = refract(rd, n, etaG);
      let tR = refract(rd, n, etaR);
      let tB = refract(rd, n, etaB);

      // Trace refracted ray through the interior to the back wall of the sphere.
      let backHit = raySphere(hp + tG * 0.01, tG, vec3f(0.0), 1.02);
      let pathLen = max(backHit.y, 0.2);
      let exitP = hp + tG * pathLen;
      let exitDir = normalize(exitP);
      let nBack = -perturbedNormal(exitDir);

      // Second refraction (water -> air) with Total Internal Reflection (TIR) fallback.
      let exitR = refract(tR, nBack, (R.optics.z - R.optics.w));
      let exitG = refract(tG, nBack, R.optics.z);
      let exitB = refract(tB, nBack, (R.optics.z + R.optics.w));
      let tirMask = select(0.0, 1.0, dot(exitG, exitG) < 1e-4);
      let outDirG = select(normalize(exitG), reflect(tG, nBack), tirMask > 0.5);
      let outDirR = select(normalize(exitR), outDirG, dot(exitR, exitR) < 1e-4);
      let outDirB = select(normalize(exitB), outDirG, dot(exitB, exitB) < 1e-4);

      let bgR = shadeStudioFloor(exitP + R.detail.yzw, outDirR).r;
      let bgG = shadeStudioFloor(exitP + R.detail.yzw, outDirG).g;
      let bgB = shadeStudioFloor(exitP + R.detail.yzw, outDirB).b;
      var refrCol = vec3f(bgR, bgG, bgB);

      // Beer-Lambert pure turquoise crystal absorption.
      let beer = exp(-vec3f(0.86, 0.24, 0.085) * pathLen * R.optics.x);
      refrCol = refrCol * beer + vec3f(0.04, 0.24, 0.36) * (1.0 - beer) * 0.45;

      // Internal rising/swirling air bubbles visible through the crystal ball!
      let bub = waterballBubbles(hp, tG, pathLen, tNow);
      refrCol = mix(refrCol, bub.rgb, bub.a * 0.85);

      if (R.orb.w > 0.) {
        let origin = hp + R.detail.yzw;
        let toOrb = R.orb.xyz - origin;
        let along = clamp(dot(toOrb,tG),0.,pathLen);
        let miss = length(toOrb-along*tG);
        refrCol += R.orbTint.rgb*exp(-7.*miss)*exp(-0.5*along);
        let inner = raySphere(origin,tG,R.orb.xyz,R.orb.w);
        let outer = raySphere(exitP+R.detail.yzw,outDirG,R.orb.xyz,R.orb.w);
        if (inner.x > 0. && inner.x < pathLen) {
          refrCol = 5.*R.orbTint.rgb*exp(-inner.x*vec3f(.45,.25,.12));
        } else if (outer.x > 0.) {
          refrCol = 4.*R.orbTint.rgb*beer;
        }
      }
      // Internal back-wall caustic shimmer.
      let backWave = sampleWaveH(exitDir);
      refrCol += vec3f(0.32, 0.78, 0.95) * max(backWave, 0.0) * 0.45 * (0.4 + 0.6 * max(dot(exitDir, L), 0.0));

      let H = normalize(L + V);
      let spec = pow(max(dot(n, H), 0.0), 220.0) * 2.8 + pow(max(dot(n, H), 0.0), 24.0) * 0.18;
      let rimGlow = pow(1.0 - cosI, 4.0) * vec3f(0.35, 0.82, 1.0) * 0.45;
      col = mix(refrCol, refl, clamp(F + tirMask * 0.22, 0.0, 0.94)) + sunCol * spec + rimGlow + orbLighting(hp+R.detail.yzw,n)*0.42;
  }

  if (R.camFwd.w > 0.5 && tHit > 0. && tBest == tHit) {
    let landPos = ro+rd*tHit;
    let dir = normalize(landPos-R.detail.yzw);
    let relief = islandRelief(dir);
    if (relief>0.) {
      let normal = perturbedNormal(dir);
      let grain = noise3(dir*145.);
      let albedo = mix(vec3f(.62,.44,.24), vec3f(.12,.22,.10), smoothstep(.016,.075,relief));
      col = albedo*(.48+.52*grain)*(.26+1.3*max(dot(normal,L),0.)) + albedo*orbLighting(landPos,normal);
    }
  }
  // Resolve only the closest visible droplet before evaluating its optics.
  if (R.orb.w > 0.) {
    let hit = raySphere(ro,rd,R.orb.xyz,R.orb.w);
    if (hit.x > 0. && hit.x < tBest) {
      tBest = hit.x;
      col = R.orbTint.rgb*5.;
    }
  }
  var winner = vec4f(0.);
  for (var i=0u; i<u32(R.sprayInfo.x); i++) {
    let drop = R.drops[i];
    let t = raySphere(ro, rd, drop.xyz, drop.w).x;
    if (t > 0.001 && t < tBest) { tBest = t; winner = drop; }
  }
  if (winner.w > 0.) {
    let point = ro + rd*tBest;
    let normal = normalize(point - winner.xyz);
    let inside = refract(rd, normal, 1./R.optics.z);
    let chord = -2.*winner.w*dot(inside,normal);
    let exitNormal = -normalize(point + chord*inside - winner.xyz);
    let outgoing = refract(inside, exitNormal, R.optics.z);
    let fresnel = fresnelSchlick(max(dot(-rd, normal),0.), 0.022);
    col = mix(shadeStudioFloor(point+inside*chord,outgoing), envSky(reflect(rd,normal)), fresnel);
    col += orbLighting(point,normal)*0.6;
    col += vec3f(.24,.72,1.)*pow(1.-max(dot(-rd,normal),0.),2.) + vec3f(2.)*pow(max(dot(reflect(rd,normal),L),0.),80.);
  }
  return vec4f(agxMap(col), 1.0);
}
`;

async function start(): Promise<void> {
  const canvas = document.querySelector('canvas')!;
  const statusEl = document.querySelector<HTMLElement>('#status')!;
  const spinBtn = document.querySelector<HTMLButtonElement>('#spinToggle')!;
  const lightSel = document.querySelector<HTMLSelectElement>('#lightingMode')!;
  const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!;
  const value = (id: string) => input(id).valueAsNumber;
  const source = document.querySelector<HTMLSelectElement>('#source')!;
  for (const output of document.querySelectorAll<HTMLOutputElement>('output[for]')) {
    const slider = input(output.htmlFor.value);
    slider.oninput = () => { output.value = slider.value; };
  }

  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw new Error('WebGPU est nécessaire pour afficher la sphère.');
  const device = await adapter.requestDevice();
  const ctx = canvas.getContext('webgpu')!;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format });

  const cellCount = PLANET_GRID_N * PLANET_GRID_N;
  const waveBytes = cellCount * 8;
  const waveA = device.createBuffer({
    size: waveBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const waveB = device.createBuffer({
    size: waveBytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const stepUniformBuf0 = device.createBuffer({
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const stepUniformBuf1 = device.createBuffer({
    size: 96,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const spray = new WaterBallSpray();
  const renderData = new Float32Array(44 + 4*DROP_LIMIT);
  const renderUniformBuf = device.createBuffer({
    size: renderData.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const computeMod = device.createShaderModule({ label: 'planet.wavePde', code: COMPUTE_WGSL });
  const renderMod = device.createShaderModule({ label: 'planet.render', code: PLANET_RENDER_WGSL });

  for (const [label, mod] of [['compute', computeMod], ['render', renderMod]] as const) {
    const info = await mod.getCompilationInfo();
    for (const msg of info.messages) {
      if (msg.type === 'error') throw new Error(`${label} ${msg.lineNum}:${msg.linePos} ${msg.message}`);
    }
  }

  const computePipe = await device.createComputePipelineAsync({
    layout: 'auto',
    compute: { module: computeMod, entryPoint: 'step' },
  });
  const renderPipe = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module: renderMod, entryPoint: 'vs' },
    fragment: { module: renderMod, entryPoint: 'fs', targets: [{ format }] },
  });

  const bgCompAB0 = device.createBindGroup({
    layout: computePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: stepUniformBuf0 } },
      { binding: 1, resource: { buffer: waveA } },
      { binding: 2, resource: { buffer: waveB } },
    ],
  });
  const bgCompBA0 = device.createBindGroup({
    layout: computePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: stepUniformBuf0 } },
      { binding: 1, resource: { buffer: waveB } },
      { binding: 2, resource: { buffer: waveA } },
    ],
  });
  const bgCompAB1 = device.createBindGroup({
    layout: computePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: stepUniformBuf1 } },
      { binding: 1, resource: { buffer: waveA } },
      { binding: 2, resource: { buffer: waveB } },
    ],
  });
  const bgCompBA1 = device.createBindGroup({
    layout: computePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: stepUniformBuf1 } },
      { binding: 1, resource: { buffer: waveB } },
      { binding: 2, resource: { buffer: waveA } },
    ],
  });
  const bgRenderA = device.createBindGroup({
    layout: renderPipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: renderUniformBuf } },
      { binding: 1, resource: { buffer: waveA } },
    ],
  });
  const bgRenderB = device.createBindGroup({
    layout: renderPipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: renderUniformBuf } },
      { binding: 1, resource: { buffer: waveB } },
    ],
  });

  // Scene & camera state
  let autoSpin = false;
  let lightMode: 'day' | 'sunset' | 'studio' = 'studio';
  lightSel.value = lightMode;

  let camYaw = 0.55;
  let camPitch = -0.28;
  let camDist = 3.28;
  let ping = 0; // 0 => waveA is current, 1 => waveB is current
  let clearPending = false;
  const impulses: Impulse[] = [];
  let pairPending = false;
  let oscillator = 0;
  let paused = false;
  let time = 0;
  const orbToggle = input('lightOrb');
  let orbPhase = 0;
  orbToggle.onchange = () => { orbPhase = 0; };
  statusEl.textContent = 'Cliquez pour une onde · Glissez pour tracer · Clic droit pour tourner';
  const camBasis = () => {
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    const cy = Math.cos(camYaw), sy = Math.sin(camYaw);
    const eye: [number, number, number] = [camDist * cp * sy, -camDist * sp, camDist * cp * cy];
    const fwd: [number, number, number] = [-cp * sy, sp, -cp * cy];
    const rLen = Math.hypot(cy, -sy) || 1;
    const right: [number, number, number] = [cy / rLen, 0, -sy / rLen];
    const up: [number, number, number] = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    return { eye, fwd, right, up };
  };

  const hitSphereAtClient = (clientX: number, clientY: number): [number, number, number] | null => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const ndcX = ((clientX - rect.left) / w) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / h) * 2;
    const tanF = Math.tan(24 * Math.PI / 180);
    const aspect = w / h;
    const basis = camBasis();
    const {fwd, right, up} = basis;
    const eye = basis.eye.map((x, i) => x - spray.center[i]);
    let rdx = fwd[0] + right[0] * ndcX * tanF * aspect + up[0] * ndcY * tanF;
    let rdy = fwd[1] + right[1] * ndcX * tanF * aspect + up[1] * ndcY * tanF;
    let rdz = fwd[2] + right[2] * ndcX * tanF * aspect + up[2] * ndcY * tanF;
    const rl = Math.hypot(rdx, rdy, rdz) || 1;
    rdx /= rl; rdy /= rl; rdz /= rl;
    const b = eye[0] * rdx + eye[1] * rdy + eye[2] * rdz;
    const c = eye[0] * eye[0] + eye[1] * eye[1] + eye[2] * eye[2] - 1.04 * 1.04;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t <= 0) return null;
    const hx = eye[0] + rdx * t;
    const hy = eye[1] + rdy * t;
    const hz = eye[2] + rdz * t;
    const hl = Math.hypot(hx, hy, hz) || 1;
    return [hx / hl, hy / hl, hz / hl];
  };

  // Seed a gentle welcoming ripple on load so the surface immediately looks alive.
  impulses.push({ dir: [0.35, 0.42, 0.84], radius: 0.16, strength: 1.8 });

  const pilot = document.querySelector<HTMLSelectElement>('#pilot')!;
  let dragMode: 'none' | 'orbit' | 'wave' | 'orb' = 'none';
  let lastX = 0, lastY = 0;

  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    lastX = e.clientX;
    lastY = e.clientY;
    if (e.altKey && e.button === 0 && orbToggle.checked && pilot.value === 'manual') {
      dragMode = 'orb';
      return;
    }
    if (e.button === 2 || e.shiftKey) {
      dragMode = 'orbit';
      return;
    }
    const hit = hitSphereAtClient(e.clientX, e.clientY);
    if (hit) {
      dragMode = 'wave';
      impulses.push({ dir: hit, radius: value('radius'), strength: value('strength') });
    } else {
      dragMode = 'orbit';
    }
  });

  canvas.addEventListener('pointermove', e => {
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (dragMode === 'orb') {
      const {right, up} = camBasis();
      const scale = 2*camDist*Math.tan(24*Math.PI/180)/canvas.clientHeight;
      for (const [i,id] of ['orbX','orbY','orbZ'].entries()) {
        const field = input(id);
        field.valueAsNumber = value(id) + (dx*right[i]-dy*up[i])*scale;
        field.dispatchEvent(new Event('input'));
      }
    } else if (dragMode === 'orbit') {
      camYaw -= dx * 0.0075;
      camPitch = Math.max(-1.38, Math.min(1.38, camPitch - dy * 0.0065));

    } else if (dragMode === 'wave' && Math.hypot(dx, dy) > 2) {
      const hit = hitSphereAtClient(e.clientX, e.clientY);
      if (hit && impulses.length < 8) {
        impulses.push({ dir: hit, radius: value('radius'), strength: value('strength') * 0.45 });
      }
    }
  });

  const endDrag = () => { dragMode = 'none'; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    camDist = Math.max(1.75, Math.min(6.0, camDist * Math.exp(e.deltaY * 0.0011)));
  }, { passive: false });

  spinBtn.onclick = () => {
    autoSpin = !autoSpin;
    spinBtn.setAttribute('aria-pressed', String(autoSpin));
  };
  const pauseBtn = document.querySelector<HTMLButtonElement>('#pause')!;
  pauseBtn.onclick = () => {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Reprendre' : 'Pause';
  };
  let emitterBasis = camBasis();
  source.onchange = () => { oscillator = 0; emitterBasis = camBasis(); };
  document.querySelector<HTMLButtonElement>('#pair')!.onclick = () => { pairPending = true; };
  lightSel.onchange = () => {
    const v = lightSel.value;
    lightMode = v === 'sunset' || v === 'studio' ? v : 'day';
  };
  document.querySelector<HTMLButtonElement>('#wave')!.onclick = () => {
    const { fwd } = camBasis();
    const dir: [number, number, number] = [-fwd[0], -fwd[1], -fwd[2]];
    impulses.push({dir, radius: value('radius'), strength: value('strength')});
  };
  document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => {
    clearPending = true;
    spray.clear();
    impulses.length = 0;
    pairPending = false;
    source.value = 'off';
    oscillator = 0;
  };
  document.querySelector<HTMLButtonElement>('#jet')!.onclick = () => {
    const {fwd, up, right} = camBasis();
    const dir = right.map((x,i) => 0.72*x + 0.27*up[i] - 0.639*fwd[i]) as [number, number, number];
    impulses.push({dir, radius: value('radius'), spray: true, strength: value('strength')+4});
  };
  document.querySelector<HTMLButtonElement>('#tsunami')!.onclick = () => {
    const {fwd, right} = camBasis();
    const dir = right.map((x,i) => -.82*x - .572*fwd[i]) as Vec3;
    impulses.push({dir, radius: .22, strength: 7.5, tsunami: true});
  };
  pilot.onchange = () => { orbToggle.checked = true; };
  const preset = document.querySelector<HTMLSelectElement>('#preset')!;
  preset.onchange = () => {
    const recipes: Record<string, [string, number, number, number, number, number]> = {
      ripple: ['off', 2, .10, .7, 0, 0],
      standing: ['sync', 3, .15, .4, 0, 0],
      cancellation: ['opposed', 3, .15, .4, 0, 0],
      tilted: ['off', 4, .22, .8, 3, 65],
    };
    const recipe = recipes[preset.value];
    if (!recipe) return;
    clearPending = true;
    spray.clear();
    impulses.length = 0;
    source.value = recipe[0];
    emitterBasis = camBasis();
    oscillator = 0;
    for (const [i, id] of ['strength','radius','damping','gravity','tilt'].entries()) {
      input(id).value = String(recipe[i+1]);
      input(id).dispatchEvent(new Event('input'));
    }
    pairPending = true;
  };

  const stepData = new Float32Array(24);

  let lastNow = performance.now();
  const wg = Math.ceil(PLANET_GRID_N / 8);

  const frame = (now: number) => {
    const dtFrame = Math.min(0.033, Math.max(0.004, (now - lastNow) / 1000));
    lastNow = now;
    const delta = paused ? 0 : dtFrame * value('rate');
    time += delta;
    const tSec = time;
    if (autoSpin && dragMode !== 'orbit') camYaw += dtFrame * 0.28;

    const scale = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.max(1, Math.round(canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const enc = device.createCommandEncoder();

    // 2 PDE substeps per frame using distinct uniform buffers so impulses never get clobbered.
    const substeps = clearPending ? 1 : 2;
    const { right: horizontal, fwd: forward } = pairPending ? camBasis() : emitterBasis;
    const separation = value('spacing') * Math.PI / 360;
    const sourceDir = (side: number): [number, number, number] =>
      forward.map((axis, i) => -axis*Math.cos(separation) + side*horizontal[i]*Math.sin(separation)) as [number, number, number];
    const dt = delta / substeps;
    oscillator += delta * value('frequency');
    const repeating = source.value !== 'off' && oscillator >= 1;
    if (oscillator >= 1) oscillator %= 1;
    const paired = !clearPending && !paused && (pairPending || repeating);
    const imp: Impulse | undefined = paired ? { dir: sourceDir(-1), radius: value('radius'), strength: value('strength') }
                       : paused || clearPending ? undefined : impulses.shift();
    stepData.fill(0);
    stepData[0] = dt;
    const radiusScale = value('worldRadius');
    stepData[1] = value('speed') / (radiusScale*radiusScale);
    stepData[3] = Number(input('island').checked);
    stepData[2] = value('damping');
    const tilt = value('tilt') * Math.PI / 180;
    stepData.set([Math.sin(tilt), -Math.cos(tilt), 0, value('gravity')], 4);
    if (imp) {
      stepData.set(imp.dir, 8);
      stepData[11] = Math.max(.038, imp.radius/radiusScale);
      stepData[19] = Number(!!imp.tsunami);
      stepData[16] = imp.strength;
    }
    if (paired) {
      stepData.set(sourceDir(1), 12);
      stepData[15] = value('strength') * (source.value === 'opposed' ? -1 : 1);
      pairPending = false;
    }
    if (imp?.spray) spray.emit(imp.dir, imp.strength);
    if (orbToggle.checked && pilot.value === 'auto') orbPhase += delta * 1.1;
    const orb: Vec3 = pilot.value === 'manual' ? [value('orbX'),value('orbY'),value('orbZ')] : [-1.6*Math.cos(orbPhase), 0.18*Math.sin(2*orbPhase), 0.16*Math.sin(orbPhase)];
    const orbRadius = orbToggle.checked ? 0.145 : 0;
    spray.advance(delta, value('gravity'), tilt, orb, orbRadius);
    renderData.set([...orb, orbRadius],36);
    const rgb = parseInt(input('orbColor').value.slice(1),16);
    for (let i=0; i<3; i++) {
      const channel = ((rgb >> (16-8*i)) & 255)/255;
      renderData[40+i] = Math.pow(channel,2.2)*value('orbPower');
    }
    stepData.set([orb[0]-spray.center[0], orb[1]-spray.center[1], orb[2]-spray.center[2], orbRadius],20);
    renderData.set(spray.center,29);
    renderData[32] = spray.drops.length;
    spray.drops.forEach((drop,i) => {
      renderData.set(drop.position,44+4*i);
      renderData[47+4*i] = drop.radius;
    });
    stepData[17] = clearPending ? 1 : 0;
    device.queue.writeBuffer(stepUniformBuf0, 0, stepData);
    clearPending = false;

    if (substeps > 1) {
      stepData[15] = 0;
      stepData[16] = 0;
      stepData[17] = 0;
      device.queue.writeBuffer(stepUniformBuf1, 0, stepData);
    }

    for (let s = 0; s < substeps; s++) {
      const cPass = enc.beginComputePass();
      cPass.setPipeline(computePipe);
      const bg = s === 0
        ? (ping === 0 ? bgCompAB0 : bgCompBA0)
        : (ping === 0 ? bgCompAB1 : bgCompBA1);
      cPass.setBindGroup(0, bg);
      cPass.dispatchWorkgroups(wg, wg);
      cPass.end();
      ping = 1 - ping;
    }

    const { eye, fwd, right, up } = camBasis();
    const sunRaw: [number, number, number] = lightMode === 'sunset'
      ? [-0.88, 0.18, 0.44]
      : lightMode === 'studio'
        ? [0.45, 0.82, 0.52]
        : [-0.55, 0.52, 0.65];
    const sLen = Math.hypot(...sunRaw) || 1;

    renderData[0] = w;
    renderData[1] = h;
    renderData[2] = Math.tan(24 * Math.PI / 180);
    renderData[3] = tSec;
    renderData[4] = eye[0];
    renderData[5] = eye[1];
    renderData[6] = eye[2];
    renderData[7] = 1;
    renderData[8] = right[0];
    renderData[9] = right[1];
    renderData[10] = right[2];
    renderData[11] = w / h;
    renderData[12] = up[0];
    renderData[13] = up[1];
    renderData[14] = up[2];
    renderData[15] = lightMode === 'studio' ? 2 : lightMode === 'sunset' ? 1 : 0;
    renderData[16] = fwd[0];
    renderData[17] = fwd[1];
    renderData[18] = fwd[2];
    renderData[19] = stepData[3];
    renderData[20] = sunRaw[0] / sLen;
    renderData[21] = sunRaw[1] / sLen;
    renderData[22] = sunRaw[2] / sLen;
    renderData[23] = 0;
    renderData[24] = value('tint');
    renderData[25] = value('bubbles');
    renderData[26] = value('ior');
    renderData[27] = value('dispersion');
    renderData[28] = value('micro');
    const azimuth = value('azimuth') * Math.PI / 180;
    renderData[20] = (sunRaw[0]*Math.cos(azimuth) + sunRaw[2]*Math.sin(azimuth)) / sLen;
    renderData[22] = (sunRaw[2]*Math.cos(azimuth) - sunRaw[0]*Math.sin(azimuth)) / sLen;
    device.queue.writeBuffer(renderUniformBuf, 0, renderData);

    const rPass = enc.beginRenderPass({
      colorAttachments: [{
        view: ctx.getCurrentTexture().createView(),
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: [0.01, 0.02, 0.04, 1],
      }],
    });
    rPass.setPipeline(renderPipe);
    rPass.setBindGroup(0, ping === 0 ? bgRenderA : bgRenderB);
    rPass.draw(3);
    rPass.end();
    device.queue.submit([enc.finish()]);
    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

start().catch(e => {
  const status = document.querySelector('#status');
  if (status) status.textContent = String(e instanceof Error ? e.message : e);
});
