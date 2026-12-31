// P18 immutable OBB geometry; compiled away when USE_FIXED_OBSTACLES=false.
override USE_FIXED_OBSTACLES: bool = false;
// Fontaine: in a recirculating scene the density correction also removes excess density next to the fixed boxes (never a
// deficit: the kernel sum is short there). Its basins are only a few cells wide, all of them within two cells of a box.
override CORRECT_DENSITY_AT_FIXED: bool = false;
// Bocal rond: the fixed obstacle is the spherical wall around the water; the density correction then works right up
// to it, in both signs (densityRhs).
override FIXED_CAVITY: bool = false;
// La crique: a rock stands in the water, its cells cut anyhow (underRock, apic3d.wgsl).
override HAS_ROCK: bool = false;
struct FixedBox { center: vec4f, extent: vec4f, a0: vec4f, a1: vec4f, a2: vec4f }
struct FixedBoxes { counts: vec4u, items: array<FixedBox,8> }
@group(0) @binding(41) var<uniform> F: FixedBoxes;
@group(0) @binding(42) var fixedCuts: texture_3d<f32>;
fn fixedLocal(b: FixedBox, x: vec3f) -> vec3f { let d=x-b.center.xyz; return vec3f(dot(d,b.a0.xyz),dot(d,b.a1.xyz),dot(d,b.a2.xyz)); }
fn fixedWorld(b: FixedBox, x: vec3f) -> vec3f { return b.a0.xyz*x.x+b.a1.xyz*x.y+b.a2.xyz*x.z; }
// Bocal rond: extent.w = 1 marks the outside of a sphere (centre, radius extent.x): the water is inside it.
// K4, K5: extent.w = 2 marks a round vessel's wall: outside an upright cylinder (axis through the centre, radius extent.x)
// and under its rim, extent.y above the centre. vesselDistance, fixedObstacles.ts. x: to the glass, inwards; y: above the rim.
fn roundVessel(b: FixedBox) -> bool { return b.extent.w>1.5 && b.extent.w<2.5; }
// La crique: extent.w = 3 is a rock of any shape, its distance in cells at every half cell of the grid (rockField.ts).
// xyz: its slope there, unscaled; w: the distance, linear between the nodes, so that slope is exact for it.
@group(0) @binding(52) var rockField: texture_3d<f32>;
fn rocky(b: FixedBox) -> bool { return b.extent.w>2.5; }
fn rockAt(x: vec3f) -> vec4f {
  let last=vec3f(textureDimensions(rockField))-1.0; let g=clamp(2.0*x,vec3f(0.0),last);
  let base=min(floor(g),last-1.0); let f=g-base; let n=vec3i(base);
  let a=vec4f(textureLoad(rockField,n,0).r,textureLoad(rockField,n+vec3i(1,0,0),0).r,textureLoad(rockField,n+vec3i(0,1,0),0).r,textureLoad(rockField,n+vec3i(1,1,0),0).r);
  let b=vec4f(textureLoad(rockField,n+vec3i(0,0,1),0).r,textureLoad(rockField,n+vec3i(1,0,1),0).r,textureLoad(rockField,n+vec3i(0,1,1),0).r,textureLoad(rockField,n+vec3i(1,1,1),0).r);
  let c=mix(a,b,f.z); let d=mix(c.xy,c.zw,f.y); let e=b-a; let k=mix(e.xy,e.zw,f.y);
  return vec4f(2.0*(d.y-d.x),2.0*mix(c.z-c.x,c.w-c.y,f.x),2.0*mix(k.x,k.y,f.x),mix(d.x,d.y,f.x));
}
fn rockNormal(x: vec3f) -> vec3f { let g=rockAt(x).xyz; let l=length(g); return select(vec3f(0.0,1.0,0.0),g/l,l>1e-6); }
fn vesselPlace(b: FixedBox, x: vec3f) -> vec2f { return vec2f(b.extent.x-length(x.xz-b.center.xz),x.y-b.center.y-b.extent.y); }
fn vesselDistance(place: vec2f) -> f32 {
  if(place.y<=0.0) { return select(max(place.x,place.y),place.x,place.x>=0.0); }
  return select(place.y,length(place),place.x>0.0);
}
// Towards the axis, or up over the lip, or away from the edge between the two.
fn vesselNormal(b: FixedBox, x: vec3f) -> vec3f {
  let d=b.center.xz-x.xz; let l=length(d); let inward=select(vec3f(1.0,0.0,0.0),vec3f(d.x,0.0,d.y)/l,l>1e-6);
  let place=vesselPlace(b,x);
  if(place.y<=0.0) { return select(vec3f(0.0,1.0,0.0),inward,place.x>=place.y); }
  if(place.x<=0.0) { return vec3f(0.0,1.0,0.0); }
  return (place.x*inward+vec3f(0.0,place.y,0.0))/length(place);
}
fn fixedBoxDistance(b: FixedBox, x: vec3f) -> f32 {
  if(rocky(b)) { return rockAt(x).w; }
  if(roundVessel(b)) { return vesselDistance(vesselPlace(b,x)); }
  if(b.extent.w>0.5) { return b.extent.x-length(x-b.center.xyz); }
  let q=abs(fixedLocal(b,x))-b.extent.xyz;
  return length(max(q,vec3f(0.0)))+min(max(q.x,max(q.y,q.z)),0.0);
}
fn fixedBoxNormal(b: FixedBox, x: vec3f) -> vec3f {
  if(rocky(b)) { return rockNormal(x); }
  if(roundVessel(b)) { return vesselNormal(b,x); }
  if(b.extent.w>0.5) { let d=b.center.xyz-x; let l=length(d); return select(vec3f(0.0,1.0,0.0),d/l,l>1e-6); }
  let local=fixedLocal(b,x); let q=abs(local)-b.extent.xyz;
  let outside=max(q,vec3f(0.0));
  if (dot(outside,outside)>1e-12) { return fixedWorld(b,normalize(outside)*select(vec3f(-1.0),vec3f(1.0),local>=vec3f(0.0))); }
  var a=0; if(q.y>q.x) { a=1; } if(q.z>q[a]) { a=2; }
  return fixedWorld(b,axisUnit(a)*select(-1.0,1.0,local[a]>=0.0));
}
fn nearestFixed(x: vec3f) -> vec2f {
  var best=vec2f(-1.0,1e30);
  for(var i=0u;i<F.counts.x;i++) { let d=fixedBoxDistance(F.items[i],x); if(d<best.y) { best=vec2f(f32(i),d); } }
  return best;
}
// O2: nearestFixed at every MAC face position, computed once by fixedNearInit with the same function (the boxes and
// the grid never move). Per face node: signed distances for axes x, y, z, then the three box indices packed 3 bits each
// (eight boxes at most).
@group(0) @binding(43) var fixedNear: texture_3d<f32>;
@group(0) @binding(44) var fixedNearOut: texture_storage_3d<rgba32float, write>;
fn fixedNodeNear(n: vec3i, a: i32) -> vec2f {
  let t=textureLoad(fixedNear,n,0); return vec2f(f32((u32(t.w)>>(3u*u32(a)))&7u),t[a]);
}
@compute @workgroup_size(4,4,4)
fn fixedNearInit(@builtin(global_invocation_id) id: vec3u) {
  let n=vec3i(id); if(!insideFace(n)) { return; }
  var out=vec4f(0.0); var packed=0u;
  for(var a=0;a<3;a++) { let near=nearestFixed(vec3f(n)+0.5-0.5*axisUnit(a)); out[a]=near.y; packed|=u32(near.x)<<(3u*u32(a)); }
  out.w=f32(packed); textureStore(fixedNearOut,n,out);
}
struct FixedContact { position: vec3f, normal: vec3f }
// K5: a step that meets the round wall under its rim ends inside the glass; one that comes down on the lip stays on it.
fn vesselContact(b: FixedBox, start: vec3f, end: vec3f, reach: f32) -> FixedContact {
  let begun=vesselPlace(b,start); let to=vesselPlace(b,end);
  var crossing=to.y; if(begun.x>0.0 && to.x<0.0) { crossing=mix(begun.y,to.y,begun.x/(begun.x-to.x)); }
  if(begun.x>=0.0 && crossing<=0.0) {
    if(to.x>=reach+0.001) { return FixedContact(end,vec3f(0.0)); }
    let d=b.center.xz-end.xz; let inward=vec3f(d.x,0.0,d.y)/max(length(d),1e-6);
    return FixedContact(end+inward*(reach+0.001-to.x),inward);
  }
  let gap=vesselDistance(to);
  if(gap>=reach+0.001) { return FixedContact(end,vec3f(0.0)); }
  let normal=vesselNormal(b,end);
  return FixedContact(end+normal*(reach+0.001-gap),normal);
}
// La crique: walked in strides the distance allows (half a cell at least), so that no step crosses a ridge. What is left of
// it past the stone slides along; then the point is brought back out to `reach`.
fn rockContact(start: vec3f, end: vec3f, reach: f32) -> FixedContact {
  let delta=end-start; let far=length(delta); var at=end; var normal=vec3f(0.0);
  if(far>0.5) {
    var t=0.0;
    for(var k=0;k<12;k++) {
      let here=rockAt(start+t*delta);
      if(here.w<reach && dot(here.xyz,delta)<0.0) {
        let n=here.xyz/max(length(here.xyz),1e-6); let left=(1.0-t)*delta;
        at=start+t*delta+left-n*min(dot(left,n),0.0); normal=n; break;
      }
      t+=max(here.w-reach,0.5)/far; if(t>=1.0) { break; }
    }
  }
  for(var k=0;k<4;k++) {
    let here=rockAt(at); if(here.w>=reach+0.001) { break; }
    normal=here.xyz/max(length(here.xyz),1e-6); at+=normal*(reach+0.0015-here.w);
  }
  return FixedContact(at,normal);
}
// Continuous slab contact, followed by endpoint projection. Expanding each local extent-extent by reach is a
// conservative sphere proxy for bodies (and exact point-vs-box for particles). Fixed order, no float atomics.
fn fixedContact(start: vec3f, end: vec3f, reach: f32) -> FixedContact {
  var result=FixedContact(end,vec3f(0.0));
  // O2: each box is expanded by reach+0.001 per local axis, so its corners lie sqrt(3)(reach+0.001) from the true box.
  // A segment farther than its own length plus that from every box enters no expanded box and ends beyond reach:
  // the sweeps below would return it unchanged.
  if(nearestFixed(start).y>length(end-start)+1.75*(reach+0.001)+0.005) { return result; }
  if(roundVessel(F.items[0])) { return vesselContact(F.items[0],start,end,reach); } // it stands alone (vesselGeometry)
  if(rocky(F.items[0]) && F.counts.x==1u) { // the walk again only after a slide, which may meet another face
    let met=rockContact(start,end,reach); if(dot(met.normal,met.normal)<0.5) { return met; }
    let again=rockContact(start,met.position,reach); if(dot(again.normal,again.normal)<0.5) { return met; }
    return again;
  }
  for(var sweep=0;sweep<4;sweep++) { for(var i=0u;i<F.counts.x;i++) {
    let b=F.items[i];
    if(rocky(b)) {
      let met=rockContact(start,result.position,reach);
      if(dot(met.normal,met.normal)>0.5) { result=met; }
      continue;
    }
    if(b.extent.w>0.5) { // a convex cavity cannot be tunnelled out of: the end point is brought back inside
      let d=result.position-b.center.xyz; let r=length(d); let limit=max(b.extent.x-reach-0.001,0.0);
      if(r>limit) { result.normal=-d/r; result.position=b.center.xyz+d*(limit/r); }
      continue;
    }
    let extent=b.extent.xyz+reach+0.001;
    let localStart=fixedLocal(b,start); var to=fixedLocal(b,result.position); let delta=to-localStart;
    var enter=0.0; var leave=1.0; var hit=true; var normal=vec3f(0.0);
    for(var a=0;a<3;a++) {
      if(abs(delta[a])<1e-10) { if(abs(localStart[a])>extent[a]) { hit=false; } continue; }
      let t0=(-extent[a]-localStart[a])/delta[a]; let t1=(extent[a]-localStart[a])/delta[a];
      let near=min(t0,t1); if(near>=enter) { enter=near; normal=axisUnit(a)*select(1.0,-1.0,delta[a]>0.0); }
      leave=min(leave,max(t0,t1));
    }
    // A particle can start in the numerical skin while still outside the true box. An inward segment must then
    // collide at t=0; an outward segment remains free. This also handles an exact contact at the previous endpoint.
    if(dot(normal,normal)<0.5 && all(abs(localStart)<=extent)) {
      let gap=abs(localStart)-extent; var a=0; if(gap.y>gap.x) { a=1; } if(gap.z>gap[a]) { a=2; }
      let outward=axisUnit(a)*select(-1.0,1.0,localStart[a]>=0.0);
      if(dot(delta,outward)<0.0) { normal=outward; }
    }
    if(hit && enter<=leave && leave>=0.0 && enter<=1.0 && dot(normal,normal)>0.5) {
      let remaining=(1.0-enter)*delta;
      to=localStart+enter*delta+remaining-normal*min(0.0,dot(remaining,normal))+0.001*normal;
      result.position=b.center.xyz+fixedWorld(b,to); result.normal=fixedWorld(b,normal);
    }
    if(all(abs(to)<extent)) {
      let q=abs(to)-extent; var a=0; if(q.y>q.x) { a=1; } if(q.z>q[a]) { a=2; }
      normal=axisUnit(a)*select(-1.0,1.0,to[a]>=0.0); to[a]=normal[a]*extent[a];
      result.position=b.center.xyz+fixedWorld(b,to); result.normal=fixedWorld(b,normal);
    }
  } }
  if(nearestFixed(result.position).y<reach-1e-5 && nearestFixed(start).y>=reach-1e-5) {
    let delta=start-end;
    result=FixedContact(start,select(vec3f(0.0),normalize(delta),dot(delta,delta)>1e-12));
  }
  return result;
}
fn solveFixedBodies() {
  for(var i=0u;i<P.flags.z;i++) {
    if(bodies[i].velocity.w<0.5) { continue; }
    let x=bodies[i].posRadius.xyz; let r=bodies[i].posRadius.w;
    let contact=fixedContact(x,x,select(r,SHAPE_BOUND*r,shapeOf(i)!=0u));
    bodies[i].posRadius=vec4f(contact.position,r);
    let v=bodies[i].velocity.xyz; let inward=dot(v,contact.normal);
    if(inward<0.0) { bodies[i].velocity=vec4f(v-inward*contact.normal,1.0); }
  }
}

// E1b (17 December): with shape dynamics, a body meets the fixed boxes by its surface samples, as it meets the tank's
// walls (solveShapeWalls), instead of the conservative proxy above (each box grown by 1.8 radii along each axis): a
// pebble let go over the aquarium hung 2.8 cm above the glass's rim, or was pushed back towards the middle.
// How far, and which way, the surface point `to` has to move for the body around `centre` to clear box b: (normal, depth),
// depth 0 when nothing stands between the two. The way out is always towards the centre's side, whatever part of the body
// has passed the pane: judged from the point alone, by the nearest face, a pebble across a pane was pushed out on both
// sides at once and stayed there, and one that fell on the rim sank into it. Beside an edge it is slanted: wedged between
// the glass and the tray's rim, where it does not fit, a pebble climbs out.
fn fixedClearance(b: FixedBox, centre: vec3f, to: vec3f) -> vec4f {
  let c=fixedLocal(b,centre); let out=c-clamp(c,-b.extent.xyz,b.extent.xyz);
  if(b.extent.w>0.5 || dot(out,out)<1e-12) { return vec4f(fixedBoxNormal(b,to),max(-fixedBoxDistance(b,to),0.0)); }
  let e=fixedLocal(b,to); let delta=e-c; let n=normalize(out);
  var enter=0.0; var leave=1.0; var depth=1e30;
  for(var a=0;a<3;a++) {
    if(abs(delta[a])<1e-10) { if(out[a]!=0.0) { return vec4f(0.0); } continue; }
    let t0=(-b.extent[a]-c[a])/delta[a]; let t1=(b.extent[a]-c[a])/delta[a];
    enter=max(enter,min(t0,t1)); leave=min(leave,max(t0,t1));
    if(abs(n[a])>1e-3) { depth=min(depth,(b.extent[a]-sign(n[a])*e[a])/abs(n[a])); }
  }
  if(enter>leave || depth<=0.0 || depth>1e29) { return vec4f(0.0); }
  return vec4f(fixedWorld(b,n),depth);
}
// The surface sample of body i that clears fixed box k by the longest way: (depth, sample), depth 0 when none. Every lane
// must call it.
fn deepestInFixed(lane: u32, i: u32, q: vec4f, x: vec3f, r: f32, k: u32) -> vec2f {
  if (lane == 0u) { atomicStore(&contactKey, 0u); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = 0.0;
  var mineK = 0u;
  for (var s = lane; s < SHAPE_SAMPLES; s += BODY_LANES) {
    let penetration = fixedClearance(F.items[k], x, x + contactOffset(i, q, s, r)).w;
    if (penetration > mine) { mine = penetration; mineK = s; }
  }
  if (mine > 0.0) { atomicMax(&contactKey, bitcast<u32>(mine)); }
  workgroupBarrier();
  if (mine > 0.0 && bitcast<u32>(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineK); }
  workgroupBarrier();
  let hit = vec2f(bitcast<f32>(atomicLoad(&contactKey)), f32(atomicLoad(&contactIndex)));
  workgroupBarrier();
  return hit;
}
// What else of the body rests on box k, as nextPastWall: (speed to take off, sample).
fn boxNormalSeen(k: u32, x: vec3f, to: vec3f) -> vec4f { // normal, gap (0 when it stands in the box)
  let clearance = fixedClearance(F.items[k], x, to);
  if (clearance.w > 0.0) { return vec4f(clearance.xyz, 0.0); }
  return vec4f(fixedBoxNormal(F.items[k], to), max(fixedBoxDistance(F.items[k], to), 0.0));
}
fn nextInFixed(lane: u32, i: u32, q: vec4f, x: vec3f, v: vec3f, w: vec3f, r: f32, k: u32) -> vec2f {
  if (lane == 0u) { atomicStore(&contactKey, 0u); atomicStore(&contactIndex, 0xffffffffu); }
  workgroupBarrier();
  var mine = 0.0;
  var mineK = 0u;
  for (var s = lane; s < SHAPE_SAMPLES; s += BODY_LANES) {
    let arm = contactOffset(i, q, s, r);
    if (fixedBoxDistance(F.items[k], x + arm) * P.hi.w > CONTACT_SKIN) { continue; }
    let seen = boxNormalSeen(k, x, x + arm);
    let closing = -dot(v + cross(w, arm), seen.xyz) - seen.w / P.sim.x;
    if (closing > mine) { mine = closing; mineK = s; }
  }
  if (mine > 0.0) { atomicMax(&contactKey, bitcast<u32>(mine)); }
  workgroupBarrier();
  if (mine > 0.0 && bitcast<u32>(mine) == atomicLoad(&contactKey)) { atomicMin(&contactIndex, mineK); }
  workgroupBarrier();
  let hit = vec2f(bitcast<f32>(atomicLoad(&contactKey)), f32(atomicLoad(&contactIndex)));
  workgroupBarrier();
  return hit;
}
// The deepest sample is pushed out on the centre's side (fixedClearance). A held body, restitution, friction: as at a wall.
fn solveShapeFixed(i: u32, lane: u32) {
  if (uniformGate(isPinnedWheel(i), lane)) { return; }
  var b = bodies[i]; var pose = poses[i];
  let movable = !(b.velocity.w < 0.5); let held = b.props.z > 0.5; let soft = shapeOf(i) == SOFT_SHAPE;
  let r = b.posRadius.w; let q = pose.orientation;
  let inverseInertia = inverseInertiaWorld(pose, r);
  var x = b.posRadius.xyz; var v = b.velocity.xyz; var w = pose.angular.xyz;
  for (var k = 0u; k < F.counts.x; k++) {
    if (!uniformGate(movable && fixedBoxDistance(F.items[k], x) < SHAPE_BOUND * r, lane)) { continue; }
    let hit = deepestInFixed(lane, i, q, x, r, k);
    if (hit.x > 0.0) {
      let arm = contactOffset(i, q, u32(hit.y), r);
      let n = fixedClearance(F.items[k], x, x + arm).xyz;
      x += n * hit.x;
      if (held) {
        v -= n * min(dot(v, n), 0.0);
        if (soft) { pose = squeeze(pose, n, 0.0, dot(x - b.grabTarget.xyz, n) / r, r); }
      } else {
        w -= n * dot(w, n) * min(1.0, PIVOT_DAMPING * P.sim.x / 8.0);
        let normalSpeed = dot(v + cross(w, arm), n);
        if (normalSpeed < 0.0) {
          let restitution = select(0.0, b.props.y, -normalSpeed * P.hi.w > 0.2);
          if (soft) { pose = squeeze(pose, n, -normalSpeed * P.hi.w, 0.0, r); }
          let impulse = -(1.0 + restitution) * normalSpeed / (1.0 + dot(n, cross(inverseInertia * cross(arm, n), arm)));
          v += impulse * n; w += inverseInertia * cross(arm, impulse * n);
          let slip = v + cross(w, arm) - n * dot(v + cross(w, arm), n);
          let speed = length(slip);
          if (speed > 1e-6) {
            let t = slip / speed;
            let friction = min(speed / (1.0 + dot(t, cross(inverseInertia * cross(arm, t), arm))), CONTACT_FRICTION * impulse);
            v -= friction * t; w -= inverseInertia * cross(arm, friction * t);
          }
          w = rolled(w, inverseInertia, rollingArm(i) * r * impulse);
        }
      }
    }
    if (!uniformGate(!held, lane)) { continue; }
    let next = nextInFixed(lane, i, q, x, v, w, r, k);
    if (next.x > 0.0 && next.x * P.hi.w < 0.2) {
      let arm = contactOffset(i, q, u32(next.y), r);
      let still = restedOn(i, v, w, arm, boxNormalSeen(k, x, x + arm).xyz, next.x, inverseInertia, r);
      v = still[0]; w = still[1];
    }
  }
  b.posRadius = vec4f(x, r); b.velocity = vec4f(v, 1.0);
  pose.angular = vec4f(w, pose.angular.w);
  // Every lane has read bodies[i] before lane 0 replaces it.
  workgroupBarrier();
  if (movable && lane == 0u) { bodies[i] = b; poses[i] = pose; }
  storageBarrier();
}

// Free-slip ghost momentum closes the truncated quadratic transfer at the stationary wall. A pressure face can
// have nonzero open area with its centre inside the box; it still needs gravity before the pressure projection.
// Reflection preserves tangential velocity and reverses the normal component; all sums are fixed-point integers.
@compute @workgroup_size(64)
fn fixedGhostP2g(@builtin(global_invocation_id) id: vec3u) {
  if(id.x>=P.dims.w) { return; }
  let p=loadParticle(id.x); if(p.pos.w<0.0 || p.pos.y<P.lo.y) { return; }
  let near=nearestFixed(p.pos.xyz); if(near.x<0.0 || near.y>=2.0) { return; }
  let normal=fixedBoxNormal(F.items[u32(near.x)],p.pos.xyz);
  let image=p.pos.xyz-2.0*near.y*normal;
  for(var a=0;a<3;a++) {
    let shift=0.5*axisUnit(a); let stencil=weights(image+shift);
    for(var i=0;i<3;i++) { for(var j=0;j<3;j++) { for(var k=0;k<3;k++) {
      let node=stencil.base+vec3i(i,j,k); if(!insideFace(node)) { continue; }
      let weight=stencil.w[i].x*stencil.w[j].y*stencil.w[k].z;
      let delta=reflect(vec3f(node)+0.5-shift-image,normal);
      let affine=vec3f(dot(p.c0.xyz,delta),dot(p.c1.xyz,delta),dot(p.c2.xyz,delta));
      let velocity=reflect(p.vel.xyz+affine,normal);
      let b=faceIndex(node)*6u+u32(a)*2u;
      atomicAdd(&faceAcc[b],enc(weight*velocity[a])); atomicAdd(&faceAcc[b+1u],enc(weight));
    } } }
  }
}

// Whether the a-face at `node` is the face of an upright box, or lies less than half a cell behind it. Nothing crosses it, and
// that is known: left out of the mean below, as it was until 29 December, the face one cell off spoke for the wall, and where
// the water left a wall the particles beside it read the opposite and were held against it (275 in a cell of « La vanne »).
fn onUprightFace(node: vec3i, a: i32, near: vec2f) -> bool {
  let box=F.items[u32(near.x)]; if(box.extent.w>0.5 || near.y<-0.5) { return false; }
  return abs(fixedBoxNormal(box,vec3f(node)+0.5-0.5*axisUnit(a))[a])>0.999;
}
struct FixedGridSample { velocity: vec3f, oldVelocity: vec3f, valid: u32 }
// Trilinear sampling of the projected and transferred fields at a reflected MAC position. Using the same
// current validity mask for both preserves the FLIP increment, including newly pressure-supported faces.
fn fixedGridSample(point: vec3f) -> FixedGridSample {
  var result=FixedGridSample(vec3f(0.0),vec3f(0.0),0u);
  for(var a=0;a<3;a++) {
    let p=point-0.5+0.5*axisUnit(a); let base=vec3i(floor(p)); let f=fract(p);
    var value=0.0; var old=0.0; var total=0.0;
    for(var k=0u;k<8u;k++) {
      let offset=vec3i(i32(k&1u),i32((k>>1u)&1u),i32(k>>2u)); var node=base+offset;
      if(USE_WAVE_MAKER) {
        var lo=vec3i(ceil(P.lo.xyz-0.5));lo.x=i32(ceil(W.x-0.5));
        var hi=vec3i(floor(P.hi.xyz-0.5)); if(openCeiling()) { hi.y=i32(P.dims.y)-2; }
        lo[a]=0;hi[a]=i32(P.dims[a]); node=clamp(node,lo,hi);
      }
      if(!insideFace(node)) { continue; }
      let weight=select(1.0-f,f,offset==vec3i(1)); let w=weight.x*weight.y*weight.z;
      let near=fixedNodeNear(node,a);
      if(near.y<0.0) { if(onUprightFace(node,a,near)) { total+=w; } continue; } // the wall's own speed: none
      let v=faceVel[faceIndex(node)]; if((u32(v.w)&(1u<<u32(a)))==0u) { continue; }
      value+=w*v[a];old+=w*faceVelOld[faceIndex(node)][a];total+=w;
    }
    if(total>1e-6) {result.velocity[a]=value/total;result.oldVelocity[a]=old/total;result.valid|=1u<<u32(a);}
  }
  return result;
}

// O2 (18 November): the free-slip ghost value g2p reads at a face node inside a fixed obstacle depends on the node and
// on the grid only, not on the particle. It is computed here once per substep, after the projection, with the same
// arithmetic g2p used for each of the 81 nodes of each particle. Per face node: the ghost velocity per axis, then bits
// 0-2 (the ghost is valid on that axis) and bits 3-5 (that axis' face lies inside an obstacle); the second texture
// holds the ghost of the transferred field (FLIP reference).
override FIXED_GHOST_GRID: bool = false;
// A particle is outside every obstacle and its stencil reaches 1.5 cells along each axis, 2.6 cells in all: the nodes
// deeper than this are read by no particle.
const FIXED_GHOST_REACH = 3.0;
@group(0) @binding(45) var fixedGhost: texture_3d<f32>;
@group(0) @binding(46) var fixedGhostOld: texture_3d<f32>;
@group(0) @binding(47) var fixedGhostOut: texture_storage_3d<rgba32float, write>;
@group(0) @binding(48) var fixedGhostOldOut: texture_storage_3d<rgba32float, write>;
// S1 (22 December): the glass panes among the boxes, one bit each (glassBoxMask, fixedObstacles.ts).
override GLASS_BOXES: u32 = 0u;
// Within a cell of a pane's top and a cell and a half of its side: a node there is nearer to the top face, but the
// particles that read it stand beside the pane. Mirrored across the top it gave them the opposite of the water's vertical
// speed, and the brim held them up: water hung there, climbed, and crossed a drop at a time. It is mirrored across the
// side, as the nodes below it are. Left without a value, these nodes sent jets up the glass at 4 m/s.
const BRIM_DEPTH = vec2f(1.0,1.5);
// S2: beside a pane, within BRIM_REACH cells of its side and under its top edge by no more.
const BRIM_REACH = 1.5;
fn besideBrim(x: vec3f) -> bool {
  if(roundVessel(F.items[0])) { let place=vesselPlace(F.items[0],x); return place.y<0.0 && place.y>-BRIM_REACH && place.x<BRIM_REACH; }
  for(var i=0u;i<F.counts.x;i++) {
    if((GLASS_BOXES&(1u<<i))==0u) { continue; }
    let q=abs(fixedLocal(F.items[i],x))-F.items[i].extent.xyz;
    if(q.y<0.0 && q.y>-BRIM_REACH && max(q.x,q.z)<BRIM_REACH) { return true; }
  }
  return false;
}
struct FixedGhost { velocity: f32, oldVelocity: f32, valid: bool }
fn fixedGhostAt(node: vec3i, a: i32, near: vec2f) -> FixedGhost {
  let point=vec3f(node)+0.5-0.5*axisUnit(a);
  let box=F.items[u32(near.x)];
  var normal=fixedBoxNormal(box,point); var depth=near.y;
  if((GLASS_BOXES&(1u<<u32(near.x)))!=0u) {
    let local=fixedLocal(box,point); let q=abs(local)-box.extent.xyz; let side=select(0,2,q.z>q.x);
    if(q.y>-BRIM_DEPTH.x && q[side]>-BRIM_DEPTH.y) {
      normal=fixedWorld(box,axisUnit(side)*select(-1.0,1.0,local[side]>=0.0)); depth=q[side];
    }
  }
  if(roundVessel(box)) { // K5: the same under the rim of the round glass
    let place=vesselPlace(box,point);
    if(place.y>-BRIM_DEPTH.x && place.x>-BRIM_DEPTH.y) {
      let d=box.center.xz-point.xz; normal=vec3f(d.x,0.0,d.y)/max(length(d),1e-6); depth=place.x;
    }
  }
  let reflected=fixedGridSample(point-2.0*depth*normal);
  var required=1u<<u32(a);
  if(abs(normal[a])>1e-6) {for(var b=0;b<3;b++) {if(abs(normal[b])>1e-6) {required|=1u<<u32(b);}}}
  return FixedGhost(reflect(reflected.velocity,normal)[a],reflect(reflected.oldVelocity,normal)[a],(reflected.valid&required)==required);
}
@compute @workgroup_size(4,4,4)
fn fixedGhostFaces(@builtin(global_invocation_id) id: vec3u) {
  let n=vec3i(id); if(!insideFace(n)) { return; }
  var value=vec3f(0.0); var old=vec3f(0.0); var bits=0u;
  for(var a=0;a<3;a++) {
    let near=fixedNodeNear(n,a);
    if(near.x<0.0 || near.y>=0.0) { continue; }
    bits|=8u<<u32(a);
    if(near.y<-FIXED_GHOST_REACH) { continue; }
    let ghost=fixedGhostAt(n,a,near);
    value[a]=ghost.velocity; old[a]=ghost.oldVelocity; if(ghost.valid) { bits|=1u<<u32(a); }
  }
  textureStore(fixedGhostOut,n,vec4f(value,f32(bits))); textureStore(fixedGhostOldOut,n,vec4f(old,0.0));
}
