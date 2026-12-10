// Lot 1 (10 December): the solver's pressure, in pascals, for the View → Pressure field. The projection subtracts
// dt * (p_hi - p_lo) from face velocities in cells/s, so p (solver) = p (Pa) / (rho0 * dx^2): gauge pressure, zero at the
// free surface. Only liquid cells carry a value; r = pascals, g = 1 in liquid (0 elsewhere).
struct Params { dims: vec4u, scale: vec4f } // nx, ny, nz, unused; Pa per solver unit (rho0 * dx^2), unused x3
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> pressure: array<f32>;
@group(0) @binding(2) var<storage, read> cellType: array<u32>;
@group(0) @binding(3) var output: texture_storage_3d<rgba16float, write>;

@compute @workgroup_size(4, 4, 4)
fn exportPressure(@builtin(global_invocation_id) id: vec3u) {
  if (any(id >= P.dims.xyz)) { return; }
  let i = id.x + P.dims.x * (id.y + P.dims.y * id.z);
  let liquid = cellType[i] == 1u;
  let pa = select(0.0, pressure[i] * P.scale.x, liquid);
  textureStore(output, id, vec4f(clamp(pa, -60000.0, 60000.0), select(0.0, 1.0, liquid), 0.0, 1.0));
}
