// P18 immutable OBB geometry; compiled away when USE_FIXED_OBSTACLES=false.
override USE_FIXED_OBSTACLES: bool = false;
// Fontaine: in a recirculating scene the density correction also removes excess density next to the fixed boxes (never a
// deficit: the kernel sum is short there). Its basins are only a few cells wide, all of them within two cells of a box.
override CORRECT_DENSITY_AT_FIXED: bool = false;
// Fontaine: the ghost value of a face node inside a box takes its normal part from a sample that knows where the wall
// is (fixedGridSample `wall`). Without it, a node just under the box face reads the full opposite of its outside
// neighbour, the interpolated normal velocity vanishes half a cell off the wall instead of on it, and in the layer in
// between a particle moves against the grid flow: under an upwelling it is pressed on the floor and cannot leave.
// On for a recirculating scene only: Île and Plage keep the original transfer bit for bit.
override FIXED_GHOST_AT_WALL: bool = false;
struct FixedBox { center: vec4f, extent: vec4f, a0: vec4f, a1: vec4f, a2: vec4f }
struct FixedBoxes { counts: vec4u, items: array<FixedBox,8> }
@group(0) @binding(41) var<uniform> F: FixedBoxes;
@group(0) @binding(42) var fixedCuts: texture_3d<f32>;
fn fixedLocal(b: FixedBox, x: vec3f) -> vec3f { let d=x-b.center.xyz; return vec3f(dot(d,b.a0.xyz),dot(d,b.a1.xyz),dot(d,b.a2.xyz)); }
fn fixedWorld(b: FixedBox, x: vec3f) -> vec3f { return b.a0.xyz*x.x+b.a1.xyz*x.y+b.a2.xyz*x.z; }
fn fixedBoxDistance(b: FixedBox, x: vec3f) -> f32 {
  let q=abs(fixedLocal(b,x))-b.extent.xyz;
  return length(max(q,vec3f(0.0)))+min(max(q.x,max(q.y,q.z)),0.0);
}
fn fixedBoxNormal(b: FixedBox, x: vec3f) -> vec3f {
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
// Continuous slab contact, followed by endpoint projection. Expanding each local extent-extent by reach is a
// conservative sphere proxy for bodies (and exact point-vs-box for particles). Fixed order, no float atomics.
fn fixedContact(start: vec3f, end: vec3f, reach: f32) -> FixedContact {
  var result=FixedContact(end,vec3f(0.0));
  // O2: each box is expanded by reach+0.001 per local axis, so its corners lie sqrt(3)(reach+0.001) from the true box.
  // A segment farther than its own length plus that from every box enters no expanded box and ends beyond reach:
  // the sweeps below would return it unchanged.
  if(nearestFixed(start).y>length(end-start)+1.75*(reach+0.001)+0.005) { return result; }
  for(var sweep=0;sweep<4;sweep++) { for(var i=0u;i<F.counts.x;i++) {
    let b=F.items[i]; let extent=b.extent.xyz+reach+0.001;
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

struct FixedGridSample { velocity: vec3f, oldVelocity: vec3f, valid: u32, wall: vec3f }
// Trilinear sampling of the projected and transferred fields at a reflected MAC position. Using the same
// current validity mask for both preserves the FLIP increment, including newly pressure-supported faces.
// `wall` (FIXED_GHOST_AT_WALL): per component, the factor that turns the sample into what its normal part is worth
// once the nodes inside the boxes are counted. They are skipped above, which is right for the tangential part (free
// slip: constant across the wall) but not for the normal one: those nodes are the ghost's own layer and carry the
// opposite normal velocity. With s the share of the fluid nodes among fluid and box nodes, g = -(s u + (1 - s) g)
// gives g = -u s / (2 - s): -u when the mirror point sees fluid only, towards 0 as the node nears the box face
// (for a face at depth d under an axis-aligned wall s = 2d, hence -u d / (1 - d): the linear field that vanishes
// on the wall).
fn fixedGridSample(point: vec3f) -> FixedGridSample {
  var result=FixedGridSample(vec3f(0.0),vec3f(0.0),0u,vec3f(1.0));
  for(var a=0;a<3;a++) {
    let p=point-0.5+0.5*axisUnit(a); let base=vec3i(floor(p)); let f=fract(p);
    var value=0.0; var old=0.0; var total=0.0; var boxed=0.0;
    for(var k=0u;k<8u;k++) {
      let offset=vec3i(i32(k&1u),i32((k>>1u)&1u),i32(k>>2u)); var node=base+offset;
      if(USE_WAVE_MAKER) {
        var lo=vec3i(ceil(P.lo.xyz-0.5));lo.x=i32(ceil(W.x-0.5));
        var hi=vec3i(floor(P.hi.xyz-0.5)); if(USE_OPEN_TOP) { hi.y=i32(P.dims.y)-2; }
        lo[a]=0;hi[a]=i32(P.dims[a]); node=clamp(node,lo,hi);
      }
      if(!insideFace(node)) { continue; }
      let weight=select(1.0-f,f,offset==vec3i(1)); let w=weight.x*weight.y*weight.z;
      if(fixedNodeNear(node,a).y<0.0) { boxed+=w; continue; }
      let v=faceVel[faceIndex(node)]; if((u32(v.w)&(1u<<u32(a)))==0u) { continue; }
      value+=w*v[a];old+=w*faceVelOld[faceIndex(node)][a];total+=w;
    }
    if(total>1e-6) {
      result.velocity[a]=value/total;result.oldVelocity[a]=old/total;result.valid|=1u<<u32(a);
      if(FIXED_GHOST_AT_WALL) { let share=total/(total+boxed); result.wall[a]=share/(2.0-share); }
    }
  }
  return result;
}
// Free-slip ghost of a sample taken at the mirror point: the tangential part is kept, the normal part reversed.
fn fixedGhost(velocity: vec3f, wall: vec3f, normal: vec3f) -> vec3f {
  if(FIXED_GHOST_AT_WALL) { return velocity-(dot(velocity,normal)+dot(velocity*wall,normal))*normal; }
  return reflect(velocity,normal);
}
