// ---------- P7: the taps, a rasterised PBR mesh (factor materials from Blender), in the tank frame ----------
struct TapVertex { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) colour: vec3f, @location(3) metallic: f32, @location(4) roughness: f32 }
struct TapOut { @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) normal: vec3f, @location(2) colour: vec3f, @location(3) metallic: f32, @location(4) roughness: f32 }
struct TapFragment { @location(0) colour: vec4f, @location(1) depth: f32 }
@vertex
fn tapVs(in: TapVertex) -> TapOut {
  var out: TapOut;
  out.clip = F.proj * (F.view * vec4f(in.position, 1.0));
  out.world = in.position;
  out.normal = normalize(in.normal);
  out.colour = in.colour; out.metallic = in.metallic; out.roughness = in.roughness;
  return out;
}
@fragment
fn tapFs(in: TapOut) -> TapFragment {
  let n = normalize(in.normal);
  let view = normalize(F.eye.xyz - in.world);
  let facing = select(n, -n, dot(n, view) < 0.0);
  let colour = shadeSurfacePbr(facing, view, in.colour, in.metallic, in.roughness);
  return TapFragment(vec4f(colour, 1.0), distance(F.eye.xyz, in.world));
}
