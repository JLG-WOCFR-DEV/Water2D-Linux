fn tapBoxHit(ro: vec3f, rd: vec3f, lo: vec3f, hi: vec3f, limit: f32) -> bool {
  var near = 0.0; var far = limit;
  for (var k=0u; k<3u; k++) {
    if (abs(rd[k]) < 1e-9) { if (ro[k]<lo[k] || ro[k]>hi[k]) { return false; } }
    else { let a=(lo[k]-ro[k])/rd[k]; let b=(hi[k]-ro[k])/rd[k]; near=max(near,min(a,b)); far=min(far,max(a,b)); }
  }
  return far >= near;
}
fn sceneMeshSurface(ro: vec3f, rd: vec3f, maxDistance: f32, first: u32, end: u32, lod: f32) -> TapHit {
  var result = TapHit(-1.0,vec3f(0.0,1.0,0.0),vec3f(0.0),0.2,1.0,0.0);
  var nearest=maxDistance; var at=first;
  var triangle = 0u; var barycentric = vec2f(0.0);
  while (at<end) {
    let node=tapNodes[at];
    if (!tapBoxHit(ro,rd,node.lo,node.hi,nearest)) {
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
      let normal=normalize(tri.na.xyz*(1.0-u-v)+tri.nb.xyz*u+tri.nc.xyz*v);
      result=TapHit(t,normal,tri.colorRough.xyz,clamp(tri.colorRough.w,0.06,1.0),tri.metal.x,0.0);
    }
    at++;
  }
  if (result.distance > 0.0) {
    let tri = tapTriangles[triangle];
    if (tri.metal.y >= 1.0 && lod >= 0.0) {
      let uv = vec2f(tri.a.w, tri.b.w) * (1.0 - barycentric.x - barycentric.y)
        + vec2f(tri.c.w, tri.na.w) * barycentric.x + vec2f(tri.nb.w, tri.nc.w) * barycentric.y;
      result.color *= textureSampleLevel(sceneBodyAlbedo, scenePbrSampler, uv, i32(tri.metal.y) - 1, lod).rgb;
    }
  }
  return result;
}
