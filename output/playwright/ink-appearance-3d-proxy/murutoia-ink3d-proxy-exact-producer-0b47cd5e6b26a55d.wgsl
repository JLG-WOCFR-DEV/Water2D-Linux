
struct R3P {
  vp     : mat4x4f,
  camPos : vec4f,
  right  : vec4f,
  up     : vec4f,
  fwd    : vec4f,
};
struct SphParams {
  ptR  : f32,
  mode : f32,
  lip  : f32,
  pad  : f32,
  bmin : vec4f,
  bmax : vec4f,
  wallAdhesion : f32,
  _pad0 : f32,
  _pad1 : f32,
  _pad2 : f32,
};
@group(0) @binding(0) var<uniform> R : R3P;
@group(0) @binding(1) var<uniform> Sph : SphParams;
@group(0) @binding(2) var<storage, read> parts : array<vec4f>;
@group(0) @binding(3) var<storage, read> gdata : array<vec4f>;
@group(0) @binding(4) var<storage, read> renderIndices : array<u32>;

fn isolatedDropScale(nNbr: f32) -> f32 {
  return mix(0.42, 1.0, smoothstep(4.0, 16.0, nNbr));
}
fn isolatedDropWeight(nNbr: f32) -> f32 {
  return 1.0 - smoothstep(4.0, 16.0, nNbr);
}


struct Env {
  tap    : vec4f,
  bmin   : vec4f,
  bmax   : vec4f,
  sun    : vec4f,
  light  : vec4f,
  counts : vec4f,
  hf     : vec4f,
};
@group(0) @binding(5) var<uniform> ENV : Env;
@group(0) @binding(6) var<storage, read> waveState : array<vec2f>;

fn hfAvailable() -> bool { return ENV.hf.x > 1.5; }
fn hfEnabled() -> bool { return hfAvailable() && ENV.hf.z > 0.5; }
fn hfHeightAt(xz : vec2f) -> f32 {
  let n = u32(ENV.hf.x);
  if (n < 2u) { return 0.0; }
  let spanX = max(ENV.bmax.x - ENV.bmin.x, 1.0);
  let spanZ = max(ENV.bmax.z - ENV.bmin.z, 1.0);
  let u = clamp((xz.x - ENV.bmin.x) / spanX, 0.0, 1.0);
  let v = clamp((xz.y - ENV.bmin.z) / spanZ, 0.0, 1.0);
  let fx = u * f32(n - 1u);
  let fz = v * f32(n - 1u);
  let x0 = min(u32(fx), n - 2u);
  let z0 = min(u32(fz), n - 2u);
  let tx = clamp(fx - f32(x0), 0.0, 1.0);
  let tz = clamp(fz - f32(z0), 0.0, 1.0);
  let h00 = waveState[z0 * n + x0].x;
  let h10 = waveState[z0 * n + x0 + 1u].x;
  let h01 = waveState[(z0 + 1u) * n + x0].x;
  let h11 = waveState[(z0 + 1u) * n + x0 + 1u].x;
  return mix(mix(h00, h10, tx), mix(h01, h11, tx), tz);
}
fn hfNormalAt(xz : vec2f) -> vec3f {
  let n = max(ENV.hf.x, 2.0);
  let e = max((ENV.bmax.x - ENV.bmin.x) / (n - 1.0), 1.0);
  let hL = hfHeightAt(xz - vec2f(e, 0.0));
  let hR = hfHeightAt(xz + vec2f(e, 0.0));
  let hD = hfHeightAt(xz - vec2f(0.0, e));
  let hU = hfHeightAt(xz + vec2f(0.0, e));
  return normalize(vec3f(hL - hR, 2.0 * e, hD - hU));
}

fn bulkWallSupport(id: u32, source: vec3f, code: u32) -> bool {
  if (Sph.mode > 0.5 || !hfAvailable() || ENV.hf.y <= ENV.bmin.y + 0.02) { return false; }
  let bmin = ENV.bmin.xyz; let bmax = ENV.bmax.xyz;
  if (source.x < bmin.x || source.x > bmax.x || source.z < bmin.z || source.z > bmax.z
      || source.y <= bmin.y || source.y >= ENV.hf.y + hfHeightAt(source.xz)) { return false; }
  if (surfaceSelection()) { return (code & 0x40000000u) != 0u; }
  let slot = id * 2u + 1u;
  if (slot >= arrayLength(&gdata) || gdata[slot].w <= 20.0) { return false; }
  let wallBand = 8.0;
  return source.x-bmin.x <= wallBand || bmax.x-source.x <= wallBand
    || source.y-bmin.y <= wallBand
    || source.z-bmin.z <= wallBand || bmax.z-source.z <= wallBand;
}

const FLEX_H : f32 = 28.0;
fn sphBox(ro : vec3f, rd : vec3f, cmin : vec3f, cmax : vec3f) -> vec2f {
  let inv = 1.0 / max(abs(rd), vec3f(1e-6)) * sign(rd + vec3f(1e-9));
  let t0 = (cmin - ro) * inv;
  let t1 = (cmax - ro) * inv;
  let tmin = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  let tmax = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  if (tmax < 0.0 || tmin > tmax) { return vec2f(-1.0); }
  return vec2f(tmin, tmax);
}
fn sphCorner(i: u32) -> vec2f {
  if (i == 1u || i == 4u) { return vec2f( 1.0, -1.0); }
  if (i == 2u || i == 5u) { return vec2f(-1.0,  1.0); }
  if (i == 3u)            { return vec2f( 1.0,  1.0); }
  return vec2f(-1.0, -1.0);
}
fn surfaceSelection() -> bool { return Sph.pad < -0.5; }
fn lodStride() -> u32 { return max(1u, u32(round(abs(Sph.pad)))); }
fn renderCode(pi: u32) -> u32 {
  if (surfaceSelection()) { return renderIndices[pi]; }
  return pi * lodStride();
}
fn renderWeight(code: u32) -> u32 {
  if (!surfaceSelection()) { return lodStride(); }
  if ((code & 0x40000000u) != 0u) { return 4u; }
  if ((code & 0x80000000u) == 0u) { return lodStride(); }
  return 1u;
}
fn lodScale(weight: u32) -> f32 { return min(pow(f32(weight), 1.0 / 3.0), 1.15); }
fn wallAdheredCenter(raw : vec3f, radius : f32) -> vec3f {
  if (Sph.mode > 0.5 || Sph.wallAdhesion < 0.001 || raw.y > Sph.bmax.y + 3.0) { return raw; }
  let wallInset = max(4.0, radius * 0.30);
  let outer = max(wallInset + 1.0, radius * 1.80);
  let wx0 = (1.0 - smoothstep(radius, outer, raw.x - Sph.bmin.x)) * Sph.wallAdhesion;
  let wx1 = (1.0 - smoothstep(radius, outer, Sph.bmax.x - raw.x)) * Sph.wallAdhesion;
  let wy0 = (1.0 - smoothstep(radius, outer, raw.y - Sph.bmin.y)) * Sph.wallAdhesion;
  let wz0 = (1.0 - smoothstep(radius, outer, raw.z - Sph.bmin.z)) * Sph.wallAdhesion;
  let wz1 = (1.0 - smoothstep(radius, outer, Sph.bmax.z - raw.z)) * Sph.wallAdhesion;
  var c = raw;
  c.x = mix(c.x, Sph.bmin.x + wallInset, clamp(wx0, 0.0, 1.0));
  c.x = mix(c.x, Sph.bmax.x - wallInset, clamp(wx1, 0.0, 1.0));
  c.y = mix(c.y, Sph.bmin.y + wallInset, clamp(wy0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmin.z + wallInset, clamp(wz0, 0.0, 1.0));
  c.z = mix(c.z, Sph.bmax.z - wallInset, clamp(wz1, 0.0, 1.0));
  return c;
}
fn kernelG(i: u32) -> mat3x3f {
  let a = gdata[i * 2u + 0u];
  let b = gdata[i * 2u + 1u];
  return mat3x3f(a.x, a.y, a.z, a.y, a.w, b.x, a.z, b.x, b.y);
}
fn kernelInverse(i: u32) -> mat3x3f {
  let m = kernelG(i);
  let a = m[0][0]; let bb = m[1][0]; let c = m[2][0];
  let d = m[0][1]; let e = m[1][1]; let f = m[2][1];
  let g = m[0][2]; let h = m[1][2]; let k = m[2][2];
  let A = e * k - f * h;
  let B = f * g - d * k;
  let C = d * h - e * g;
  let det = a * A + bb * B + c * C;
  let inv = 1.0 / select(det, 1.0e-20, abs(det) < 1.0e-20);
  return mat3x3f(A * inv, B * inv, C * inv,
                 (c * h - bb * k) * inv, (a * k - c * g) * inv, (bb * g - a * h) * inv,
                 (bb * f - c * e) * inv, (c * d - a * f) * inv, (a * e - bb * d) * inv);
}
struct FlexVS {
  @builtin(position) pos : vec4f,
  @location(0) world : vec3f,
  @location(1) center : vec3f,
  @location(2) sc : f32,
  @location(3) @interpolate(flat) id : u32,
  @location(4) @interpolate(flat) surface : u32,
  @location(5) @interpolate(flat) isolation : f32,
  @location(6) @interpolate(flat) bulkWall : u32,
};
@vertex
fn vs(@builtin(vertex_index) ci: u32, @builtin(instance_index) pi: u32) -> FlexVS {
  let code = renderCode(pi);
  let id = code & 0x3fffffffu;
  let weight = renderWeight(code);
  let rawC = parts[id].xyz;
  let dropScale = isolatedDropScale(gdata[id * 2u + 1u].w);
  let recR = max(Sph.ptR * lodScale(weight) * dropScale, 1.0);
  let c = wallAdheredCenter(rawC, recR);
  let sc = FLEX_H / recR;
  var o : FlexVS;
  o.id = id;
  o.surface = select(0u, 1u, (code & 0x80000000u) != 0u);
  o.sc = sc;
  o.center = c;
  o.world = c;
  o.isolation = isolatedDropWeight(gdata[id * 2u + 1u].w);
  o.bulkWall = select(0u, 1u, bulkWallSupport(id, rawC, code));
  if (c.y < -9000.0) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    return o;
  }
  let Minv = kernelInverse(id) * (1.0 / max(sc, 1e-4));
  let e = vec3f(
    length(vec3f(Minv[0][0], Minv[1][0], Minv[2][0])),
    length(vec3f(Minv[0][1], Minv[1][1], Minv[2][1])),
    length(vec3f(Minv[0][2], Minv[1][2], Minv[2][2]))
  );
  let pad = max(max(e.x, e.y), 1.0) * 1.2;
  let q = sphCorner(ci);
  let wp = c + R.right.xyz * q.x * pad + R.up.xyz * q.y * pad;
  o.pos = R.vp * vec4f(wp, 1.0);
  o.world = wp;
  return o;
}
struct FSOut {
  @location(0) dist : vec4f,
  @builtin(frag_depth) depth : f32,
};
@fragment
fn fs(in: FlexVS) -> FSOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let G = kernelG(in.id) * in.sc;
  let oc = ro - in.center;
  let ga = G * rd;
  let gb = G * oc;
  let A = dot(ga, ga);
  let B = 2.0 * dot(ga, gb);
  let C = dot(gb, gb) - 1.0;
  let disc = B * B - 4.0 * A * C;
  var o : FSOut;
  if (disc <= 0.0 || A <= 0.0) { discard; return o; }
  let t = (-B - sqrt(disc)) / (2.0 * A);
  if (t < 0.002) { discard; return o; }
  var tHit = t;
  let bmin = Sph.bmin.xyz;
  var bmax = Sph.bmax.xyz;
  let tdx = in.center.x - Sph.bmin.w;
  let tdz = in.center.z - Sph.bmax.w;
  if (tdx * tdx + tdz * tdz < 484.0) { bmax.y += Sph.lip; }
  let p = ro + rd * t;
  let inside = p.x >= bmin.x && p.x <= bmax.x && p.y >= bmin.y && p.y <= bmax.y && p.z >= bmin.z && p.z <= bmax.z;
  if (!inside) {
    let tb = sphBox(ro, rd, bmin, bmax);
    if (tb.x < 0.002 && tb.y < 0.002) { discard; return o; }
    tHit = select(tb.x, tb.y, tb.x < 0.002);
    let pb = ro + rd * tHit;
    let gpb = G * (pb - in.center);
    if (dot(gpb, gpb) > 1.08) { discard; return o; }
  }
  let hit = ro + rd * tHit;
  let clip = R.vp * vec4f(hit, 1.0);
  let solidClip = !inside && (hit.y <= bmin.y + 0.01
    || hit.x <= bmin.x + 0.01 || hit.x >= bmax.x - 0.01
    || hit.z <= bmin.z + 0.01 || hit.z >= bmax.z - 0.01);
  let owner = select(select(0.0, 2.0, in.bulkWall != 0u), 1.0, solidClip);
  o.dist = vec4f(tHit, in.isolation, owner, 1.0);
  o.depth = clip.z / max(clip.w, 1e-6);
  return o;
}
struct BackOut { @location(0) dist : vec4f };
@fragment
fn fsBack(in: FlexVS) -> BackOut {
  if (surfaceSelection() && in.surface == 0u) { discard; }
  let ro = R.camPos.xyz;
  let rd = normalize(in.world - ro);
  let G = kernelG(in.id) * in.sc;
  let oc = ro - in.center;
  let ga = G * rd;
  let gb = G * oc;
  let A = dot(ga, ga);
  let B = 2.0 * dot(ga, gb);
  let C = dot(gb, gb) - 1.0;
  let disc = B * B - 4.0 * A * C;
  if (disc <= 0.0 || A <= 0.0) { discard; }
  let tFar = (-B + sqrt(disc)) / (2.0 * A);
  if (tFar < 0.002) { discard; }
  let bmin = Sph.bmin.xyz;
  var bmax = Sph.bmax.xyz;
  let tdx = in.center.x - Sph.bmin.w;
  let tdz = in.center.z - Sph.bmax.w;
  if (tdx * tdx + tdz * tdz < 484.0) { bmax.y += Sph.lip; }
  let tb = sphBox(ro, rd, bmin, bmax);
  if (tb.y < 0.002) { discard; }
  let tHit = min(tFar, tb.y);
  let pb = ro + rd * tHit;
  let gpb = G * (pb - in.center);
  if (dot(gpb, gpb) > 1.08) { discard; }
  return BackOut(vec4f(tHit, 0.0, 0.0, 1.0));
}
fn proxyDet(i: u32) -> f32 {
  let m = kernelG(i);
  let a = m[0][0]; let bb = m[1][0]; let c = m[2][0];
  let d = m[0][1]; let e = m[1][1]; let f = m[2][1];
  let g = m[0][2]; let h = m[1][2]; let k = m[2][2];
  let A = e * k - f * h;
  let B = f * g - d * k;
  let C = d * h - e * g;
  let det = a * A + bb * B + c * C;
  return det;
}

struct ProxyControl {token:vec4u,directDraw:vec4u,options:vec4u,reserved:vec4u,};
@group(1) @binding(0) var<uniform> PC:ProxyControl;
@group(1) @binding(1) var<storage,read> proxyAlive:array<u32>;
@group(1) @binding(2) var<storage,read> proxyMaterialState:array<u32>;
@group(1) @binding(3) var<storage,read> proxyDraw:array<u32>;
@group(1) @binding(4) var<storage,read_write> proxyPackage:array<atomic<u32>>;
fn proxyFinite(v:f32)->bool{return (bitcast<u32>(v)&0x7f800000u)!=0x7f800000u;}
fn proxyFail(bits:u32){atomicOr(&proxyPackage[1],bits);}
fn proxyFloat(at:u32,v:f32){atomicStore(&proxyPackage[at],bitcast<u32>(v));}
@compute @workgroup_size(64) fn proxyClear(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;
 if(i<16u&&i!=1u){atomicStore(&proxyPackage[i],0u);}
 if(i>=32u&&i<64u){atomicStore(&proxyPackage[i],0u);}
 storageBarrier();workgroupBarrier();
 if(i==0u){
  var args=PC.directDraw;if(PC.options.x!=0u){args=vec4u(proxyDraw[0],proxyDraw[1],proxyDraw[2],proxyDraw[3]);}
  for(var j=0u;j<4u;j++){atomicStore(&proxyPackage[16u+j],args[j]);}
  atomicStore(&proxyPackage[0],1u);atomicStore(&proxyPackage[2],PC.token.y);atomicStore(&proxyPackage[3],args.y);
  atomicStore(&proxyPackage[11],PC.token.x);atomicStore(&proxyPackage[12],PC.token.z);atomicStore(&proxyPackage[13],PC.token.w);atomicStore(&proxyPackage[14],PC.options.y);
  if(args.x!=6u||args.z!=0u||args.w!=0u||args.y>PC.token.x){proxyFail(4096u);}
  if(proxyMaterialState[1]!=0u||proxyMaterialState[2]!=PC.token.z||proxyMaterialState[3]!=PC.token.w){proxyFail(2048u);}
 }
 if(i<PC.token.x){for(var j=0u;j<20u;j++){atomicStore(&proxyPackage[64u+20u*i+j],0u);}}
}
@compute @workgroup_size(64) fn proxyExtract(@builtin(global_invocation_id) gid:vec3u){
 let pi=gid.x;if(pi>=PC.token.x){return;}let at=64u+20u*pi;
 atomicStore(&proxyPackage[at+19u],pi);
 if(pi>=atomicLoad(&proxyPackage[3])){atomicAdd(&proxyPackage[7],1u);return;}
 var invalid=0u;
 if(atomicLoad(&proxyPackage[3])>PC.token.x){invalid=4096u;}
 if(surfaceSelection()&&pi>=arrayLength(&renderIndices)){invalid|=256u;}
 if(invalid!=0u){atomicStore(&proxyPackage[at+17u],3u|invalid);atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);return;}
 let sourceCode=renderCode(pi);let sourceSlot=sourceCode&0x3fffffffu;
 atomicStore(&proxyPackage[at+15u],sourceCode);atomicStore(&proxyPackage[at+18u],sourceSlot);
 if(sourceSlot>=PC.token.x||sourceSlot>=arrayLength(&parts)||sourceSlot>=arrayLength(&proxyAlive)||sourceSlot*2u+1u>=arrayLength(&gdata)){
  atomicStore(&proxyPackage[at+17u],3u|256u);atomicAdd(&proxyPackage[6],1u);proxyFail(256u);return;
 }
 let raw=parts[sourceSlot];let g0=gdata[sourceSlot*2u];let g1=gdata[sourceSlot*2u+1u];
 if(!all(vec4<bool>(proxyFinite(raw.x),proxyFinite(raw.y),proxyFinite(raw.z),proxyFinite(raw.w)))
   ||!all(vec4<bool>(proxyFinite(g0.x),proxyFinite(g0.y),proxyFinite(g0.z),proxyFinite(g0.w)))
   ||!all(vec4<bool>(proxyFinite(g1.x),proxyFinite(g1.y),proxyFinite(g1.z),proxyFinite(g1.w)))){invalid|=512u;}
 if(invalid!=0u){atomicStore(&proxyPackage[at+17u],3u|invalid);atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);return;}
  let code = renderCode(pi);
  let id = code & 0x3fffffffu;
  let weight = renderWeight(code);
  let rawC = parts[id].xyz;
  let dropScale = isolatedDropScale(gdata[id * 2u + 1u].w);
  let recR = max(Sph.ptR * lodScale(weight) * dropScale, 1.0);
  let c = wallAdheredCenter(rawC, recR);
  let sc = FLEX_H / recR;
  let Minv = kernelInverse(id) * (1.0 / max(sc, 1e-4));
  let e = vec3f(
    length(vec3f(Minv[0][0], Minv[1][0], Minv[2][0])),
    length(vec3f(Minv[0][1], Minv[1][1], Minv[2][1])),
    length(vec3f(Minv[0][2], Minv[1][2], Minv[2][2]))
  );

 let isolation=isolatedDropWeight(gdata[id*2u+1u].w);
 let bulk=bulkWallSupport(id,rawC,code);
 var flags=select(0u,4u,(code&0x80000000u)!=0u)|select(0u,8u,(code&0x40000000u)!=0u)|select(0u,16u,bulk);
 let absentSelection=surfaceSelection()&&(code&0x80000000u)==0u;let absentSentinel=c.y< -9000.0;
 let det=proxyDet(id);if(abs(det)<1.0e-20||!proxyFinite(det)){flags|=128u;atomicAdd(&proxyPackage[10],1u);}
 if(!all(vec3<bool>(proxyFinite(c.x),proxyFinite(c.y),proxyFinite(c.z)))||!proxyFinite(sc)||!proxyFinite(isolation)
   ||!all(vec3<bool>(proxyFinite(e.x),proxyFinite(e.y),proxyFinite(e.z)))){invalid|=512u;}
 if(!absentSelection&&!absentSentinel&&proxyAlive[id]!=1u){invalid|=1024u;}
 if(proxyAlive[id]>1u){invalid|=1024u;}
 proxyFloat(at,c.x);proxyFloat(at+1u,c.y);proxyFloat(at+2u,c.z);proxyFloat(at+3u,sc);
 proxyFloat(at+4u,g0.x);proxyFloat(at+5u,g0.y);proxyFloat(at+6u,g0.z);proxyFloat(at+7u,g0.w);proxyFloat(at+8u,g1.x);proxyFloat(at+9u,g1.y);
 proxyFloat(at+10u,g1.w);proxyFloat(at+11u,isolation);proxyFloat(at+12u,e.x);proxyFloat(at+13u,e.y);proxyFloat(at+14u,e.z);
 atomicStore(&proxyPackage[at+16u],weight);
 if(invalid!=0u){flags|=3u|invalid;atomicAdd(&proxyPackage[6],1u);proxyFail(invalid);}
 else if(absentSelection||absentSentinel){flags|=1u|select(0u,32u,absentSelection)|select(0u,64u,absentSentinel);atomicAdd(&proxyPackage[5],1u);}
 else{flags|=2u;atomicAdd(&proxyPackage[4],1u);}
 if((flags&4u)!=0u){atomicAdd(&proxyPackage[8],1u);}if(bulk){atomicAdd(&proxyPackage[9],1u);}
 atomicStore(&proxyPackage[at+17u],flags);
}
@compute @workgroup_size(1) fn proxyFinalize(){
 if(atomicLoad(&proxyPackage[4])+atomicLoad(&proxyPackage[5])+atomicLoad(&proxyPackage[6])+atomicLoad(&proxyPackage[7])!=PC.token.x){proxyFail(4096u);}
}
