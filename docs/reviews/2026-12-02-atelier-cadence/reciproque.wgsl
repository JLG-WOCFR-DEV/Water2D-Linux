fn tapBoxHit(ro: vec3f, rd: vec3f, inverse: vec3f, parallel: vec3<bool>, lo: vec3f, hi: vec3f, limit: f32) -> bool {
  if (any(select(vec3<bool>(false), ro < lo, parallel)) || any(select(vec3<bool>(false), ro > hi, parallel))) { return false; }
  let loDelta = lo - ro;
  let hiDelta = hi - ro;
  let a = loDelta * inverse;
  let b = hiDelta * inverse;
  let near = select(min(a, b), vec3f(0.0), parallel);
  let far = select(max(a, b), vec3f(limit), parallel);
  let entered = max(0.0, max(near.x, max(near.y, near.z)));
  let exited = min(limit, min(far.x, min(far.y, far.z)));
  let margin = 1e-5 * max(1.0, max(abs(entered), abs(exited)));
  if (exited > entered + margin) { return true; }
  if (exited < entered - margin) { return false; }
  let exactA = loDelta / rd;
  let exactB = hiDelta / rd;
  let exactNear = select(min(exactA, exactB), vec3f(0.0), parallel);
  let exactFar = select(max(exactA, exactB), vec3f(limit), parallel);
  return min(limit, min(exactFar.x, min(exactFar.y, exactFar.z))) >= max(0.0, max(exactNear.x, max(exactNear.y, exactNear.z)));
}
fn sceneMeshSurface(ro: vec3f, rd: vec3f, maxDistance: f32, first: u32, end: u32, lod: f32) -> TapHit {
  var result = TapHit(-1.0,vec3f(0.0,1.0,0.0),vec3f(0.0),0.2,1.0,0.0);
  // Classify parallel slabs once per ray and never divide by zero.
  let parallel = abs(rd) < vec3f(1e-9);
  let slabDirection = select(rd, vec3f(1.0), parallel);
  let slabInverse = vec3f(1.0) / slabDirection;
  var nearest=maxDistance; var at=first;
  var triangle = 0u; var barycentric = vec2f(0.0);
  while (at<end) {
    let node=tapNodes[at];
    if (!tapBoxHit(ro,slabDirection,slabInverse,parallel,node.lo,node.hi,nearest)) {
      if (node.first==0xffffffffu) { at=node.count; } else { at++; }
      continue;
    }
    if (node.first==0xffffffffu) { at++; continue; }
    for (var i=node.first; i<node.first+node.count; i++) {
      let tri=tapTriangles[i]; let e1=tri.b.xyz-tri.a.xyz; let e2=tri.c.xyz-tri.a.xyz;
      let p=cross(rd,e2); let det=dot(e1,p);
      if (abs(det)<1e-15) { continue; }
      let d=ro-tri.a.xyz; let u=dot(d,p)/det; let q=cross(d,e1); let v=dot(rd,q)/det; let t=dot(e2,q)/det;
      if (u<0.0 || v<0.0 || u+v>1.0 || t<=0.00001 || t>=nearest) { continue; }
      nearest=t; triangle=i; barycentric=vec2f(u,v);
    }
    at++;
  }
  if (nearest < maxDistance) {
    let tri = tapTriangles[triangle];
    // Shade only the winning triangle. The traversal needs distance and barycentrics.
    let u = barycentric.x;
    let v = barycentric.y;
    let normal = normalize(tri.na.xyz * (1.0-u-v) + tri.nb.xyz * u + tri.nc.xyz * v);
    result = TapHit(nearest, normal, tri.colorRough.xyz, clamp(tri.colorRough.w, 0.06, 1.0), tri.metal.x, 0.0);
    if (tri.metal.y >= 1.0 && lod >= 0.0) {
      let uv = vec2f(tri.a.w, tri.b.w) * (1.0 - barycentric.x - barycentric.y)
        + vec2f(tri.c.w, tri.na.w) * barycentric.x + vec2f(tri.nb.w, tri.nc.w) * barycentric.y;
      result.color *= textureSampleLevel(sceneBodyAlbedo, scenePbrSampler, uv, i32(tri.metal.y) - 1, lod).rgb;
    }
  }
  return result;
}
