// Closed-basin PBF subset of src/shaders/3d/head.ts and kernels.ts (kPredict,
// kLambda, kDeltaCalc, kFinalize, kCurl, kVCCCalc/Apply). Neighbour sums run in
// source units so the regularizer, pressure and speed-dependent coefficients retain
// their original dimensions. Public positions and velocities are in basin units.
const UNIT: f32 = 0.00625;
const DT: f32 = 1.0 / 120.0;
const H: f32 = 28.0;
const H2: f32 = 784.0;
const K_POLY: f32 = 1.481011480277626e-13;
const K_SPIKY: f32 = 2.9724492813764064e-8;
const RHO: f32 = 0.0002442601097636527;
const W_DQ: f32 = 0.00005880583787957406;
const LOWER = vec3f(-352.0, -76.8, -240.0);
const UPPER = vec3f(352.0, 144.0, 240.0);
const DIMS = vec3i(26, 8, 18);
const CELLS = 3744u;
const BLOCKS = 59u;

struct Auxiliary {
    previous: vec4f,
    constraint: vec4f, // lambda, density / target, gradient squared, padding
    curl: vec4f,
    old_velocity: vec4f,
}
struct Grid {
    count: array<atomic<u32>, CELLS>,
    start: array<u32, CELLS>,
    cursor: array<atomic<u32>, CELLS>,
    blocks: array<u32, BLOCKS>,
}
struct Impulse {
    center_radius: vec4f,
    velocity: vec4f,
}
@group(0) @binding(0) var<storage, read_write> position: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> velocity: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> q: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> alternate: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> aux: array<Auxiliary>;
@group(0) @binding(5) var<storage, read_write> grid: Grid;
@group(0) @binding(6) var<storage, read_write> ids: array<u32>;
struct Duck {
    world: mat4x4f,
    local: mat4x4f,
    center: array<vec4f, 6>,
    axes: array<vec4f, 6>,
    roll: vec4f,
}
@group(0) @binding(7) var<uniform> duck: Duck;
@group(1) @binding(0) var<uniform> impulse: Impulse;

fn limited(v: vec3f, maximum: f32) -> vec3f {
    let magnitude = length(v);
    if magnitude > maximum { return v * (maximum / magnitude); }
    return v;
}
fn project(p: vec3f) -> vec3f {
    return clamp(p, LOWER + vec3f(4.0, 8.0, 4.0), UPPER - vec3f(4.0));
}
// Fixed-body specialization of duckProxyProject and kBodyPush. Matrix and
// inflated ellipsoids are shared with the obstacle-aware host seed.
fn project_duck(p: vec3f) -> vec3f {
    if duck.center[0].w > 0. { return p; }
    let local = (duck.local * vec4f(p * UNIT, 1.0)).xyz;
    if dot(local, local) > 2.56 { return p; }
    var result = local;
    var touched = false;
    for (var sweep = 0u; sweep < 4u; sweep++) {
        var changed = false;
        for (var e = 0u; e < 6u; e++) {
            let center = duck.center[e].xyz;
            let axes = duck.axes[e].xyz;
            let delta = result - center;
            let distance = length(delta / axes);
            if distance < 1.0 {
                let radial = select(vec3f(0.0, axes.y, 0.0), delta / max(distance, 1e-6), distance > 1e-6);
                result = center + radial;
                touched = true;
                changed = true;
            }
        }
        if !changed { break; }
    }
    if !touched { return p; }
    // A contact at an ellipsoid intersection can remain inside another lobe
    // after the four source sweeps. For this residual only, leave the union
    // along a local x ray, with a fixed bound of six analytic intervals.
    var residual = false;
    var outer_x = result.x;
    let side = select(-1.0, 1.0, result.x >= 0.0);
    for (var e = 0u; e < 6u; e++) {
        let center = duck.center[e].xyz;
        let axes = duck.axes[e].xyz;
        let r = (result - center) / axes;
        residual = residual || dot(r,r) < 0.99998;
        let disc = 1.0 - dot(r.yz,r.yz);
        if disc > 0.0 {
            let edge = center.x + side * axes.x * sqrt(disc);
            if side * edge > side * outer_x {
                outer_x = edge;
            }
        }
    }
    if residual { result.x = outer_x; }
    return (duck.world * vec4f(result, 1.0)).xyz / UNIT;
}

// Friction belongs to the surface occupied after the last Jacobi step.
// Intermediate projections can touch a different lobe or detach completely.
fn final_duck_normal(p: vec3f) -> vec4f {
    if duck.center[0].w > 0. { return vec4f(0.); }
    let local = (duck.local * vec4f(p * UNIT, 1.0)).xyz;
    if dot(local,local) > 2.56 { return vec4f(0.0); }
    var minimum = 1e10;
    var gradient = vec3f(0.0);
    for (var e = 0u; e < 6u; e++) {
        let axes = duck.axes[e].xyz;
        let scaled = (local - duck.center[e].xyz) / axes;
        let implicit = dot(scaled,scaled) - 1.0;
        if implicit < minimum {
            minimum = implicit;
            gradient = scaled / axes;
        }
    }
    // Squared normalized distance; covers the bounded residual and f32
    // round trip between scene and proxy coordinates (well below 0.1 mm).
    if abs(minimum) > 5e-5 { return vec4f(0.0); }
    return vec4f(normalize((duck.world * vec4f(gradient,0.0)).xyz), 1.0);
}
// The vertical screen axis is simulation z. The mouth is an open disk.
fn vessel_local(world:vec3f)->vec3f {
    let p=world-vec3f(0.,.2,.14);
    return vec3f(duck.roll.y*p.x+duck.roll.x*p.z,p.y,-duck.roll.x*p.x+duck.roll.y*p.z);
}
fn vessel_radius(z:f32)->f32 {return .47-.245*smoothstep(.55,.91,z);}
fn vessel_project(p:vec3f, inside:bool)->vec3f {
    var local=vessel_local(p*UNIT);
    let radius=vessel_radius(local.z);
    let r=length(local.xy);
    if inside {
        local.z=max(local.z,-1.13);
        if local.z < 1.13 || r > radius-.042 {
            local=vec3f(local.xy*min(1.,(radius-.042)/max(r,.0001)),local.z);
        }
    } else if local.z < 1.14 && local.z > -1.22 && r < radius+.04 {
        if local.z < -1.13 {local.z=-1.22;}
        else {local=vec3f(local.xy*(radius+.04)/max(r,.0001),local.z);}
    }
    return project((vec3f(duck.roll.y*local.x-duck.roll.x*local.z,local.y,duck.roll.x*local.x+duck.roll.y*local.z)+vec3f(0.,.2,.14))/UNIT);
}
fn boundary(p:vec3f,i:u32)->vec3f {
    if duck.center[0].w==2. {return vessel_project(project(p),position[i].w>0.);}
    return project_duck(project(p));
}
fn poly6(r2: f32) -> f32 {
    let t = max(H2 - r2, 0.0);
    return K_POLY * t * t * t;
}
fn spiky(r: f32) -> f32 {
    return K_SPIKY * (H - r) * (H - r) / r;
}
fn cell(p: vec3f) -> vec3i {
    return clamp(vec3i(floor((p - LOWER) / H)), vec3i(0), DIMS - vec3i(1));
}
fn linear(c: vec3i) -> u32 {
    return u32(c.x + DIMS.x * (c.y + DIMS.y * c.z));
}

@compute @workgroup_size(64)
fn disturb(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&position) { return; }
    let d = position[i].xz - impulse.center_radius.xy;
    let radius = impulse.center_radius.z;
    let fall = max(0.0, 1.0 - dot(d, d) / (radius * radius));
    velocity[i] = vec4f(limited(velocity[i].xyz + fall * impulse.velocity.xyz, 2200.0 * UNIT), 0.0);
}

@compute @workgroup_size(64)
fn predict(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&position) { return; }
    let old_v = velocity[i].xyz / UNIT;
    var g = vec3f(0., -1400., 0.);
    if duck.center[0].w > 0. {
        let r = position[i].xy / UNIT - vec2f(0., LOWER.y);
        let w = duck.roll.z;
        let acceleration = vec2f(-1400.*duck.roll.x, -1400.*(1.+duck.roll.y))
            + w*w*r + duck.roll.w*vec2f(r.y,-r.x) + 2.*w*vec2f(old_v.y,-old_v.x);
        g = vec3f(acceleration,0.);
    }
    if duck.center[0].w==2. {g=vec3f(0.,0.,-1400.);}
    let v = limited(old_v + g * DT, 2200.);

    let predicted = vec4f(boundary(position[i].xyz / UNIT + v * DT,i), 0.0);
    q[i] = predicted;
    aux[i].previous = predicted;
}

@compute @workgroup_size(64)
fn count_cells(@builtin(global_invocation_id) gid: vec3u) {
    if gid.x < arrayLength(&q) {
        atomicAdd(&grid.count[linear(cell(q[gid.x].xyz))], 1u);
    }
}

var<workgroup> scan: array<u32, 64>;
fn inclusive_scan(lane: u32, initial: u32) -> u32 {
    scan[lane] = initial;
    workgroupBarrier();
    for (var offset = 1u; offset < 64u; offset *= 2u) {
        var add = 0u;
        if lane >= offset { add = scan[lane - offset]; }
        workgroupBarrier();
        scan[lane] += add;
        workgroupBarrier();
    }
    return scan[lane];
}

@compute @workgroup_size(64)
fn scan_cells(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    let c = group.x * 64u + lane;
    var n = 0u;
    if c < CELLS { n = atomicLoad(&grid.count[c]); }
    let inclusive = inclusive_scan(lane, n);
    if c < CELLS { grid.start[c] = inclusive - n; }
    if lane == 63u { grid.blocks[group.x] = inclusive; }
}
@compute @workgroup_size(64)
fn scan_blocks(@builtin(local_invocation_index) lane: u32) {
    var n = 0u;
    if lane < BLOCKS { n = grid.blocks[lane]; }
    let inclusive = inclusive_scan(lane, n);
    if lane < BLOCKS { grid.blocks[lane] = inclusive - n; }
}
@compute @workgroup_size(64)
fn finish_grid(@builtin(global_invocation_id) gid: vec3u) {
    let c = gid.x;
    if c >= CELLS { return; }
    let start = grid.start[c] + grid.blocks[c / 64u];
    grid.start[c] = start;
    atomicStore(&grid.cursor[c], start);
}
@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let slot = atomicAdd(&grid.cursor[linear(cell(q[i].xyz))], 1u);
    ids[slot] = i;
}
@compute @workgroup_size(64)
fn sort_cells(@builtin(global_invocation_id) gid: vec3u) {
    let c = gid.x;
    if c >= CELLS { return; }
    let first = grid.start[c];
    let end = atomicLoad(&grid.cursor[c]);
    // One lane owns a disjoint range. Sort particle IDs to make reductions
    // independent of the order of atomic scatter, including across resets.
    for (var e = first + 1u; e < end; e++) {
        let id = ids[e];
        var j = e;
        while j > first {
            if ids[j - 1u] <= id { break; }
            ids[j] = ids[j - 1u];
            j--;
        }
        ids[j] = id;
    }
}

struct Neighbors {
    low: vec3i,
    high: vec3i,
    cell: vec3i,
    entry: u32,
    end: u32,
}
fn neighbors(p: vec3f) -> Neighbors {
    let c = cell(p);
    let low = max(c - vec3i(1), vec3i(0));
    let high = min(c + vec3i(1), DIMS - vec3i(1));
    return Neighbors(low, high, low, 0u, 0u);
}
fn next_neighbor(it: ptr<function, Neighbors>) -> u32 {
    loop {
        if (*it).entry < (*it).end {
            let j = ids[(*it).entry];
            (*it).entry++;
            return j;
        }
        if (*it).cell.z > (*it).high.z { break; }
        let c = linear((*it).cell);
        (*it).entry = grid.start[c];
        (*it).end = atomicLoad(&grid.cursor[c]);
        (*it).cell.x++;
        if (*it).cell.x > (*it).high.x {
            (*it).cell.x = (*it).low.x;
            (*it).cell.y++;
            if (*it).cell.y > (*it).high.y {
                (*it).cell.y = (*it).low.y;
                (*it).cell.z++;
            }
        }
    }
    return 0xffffffffu;
}

@compute @workgroup_size(64)
fn lambda(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let p = q[i].xyz;
    var it = neighbors(p);
    var rho = poly6(0.0);
    var sum_gradient = vec3f(0.0);
    var sum_squares = 0.0;
    loop {
        let j = next_neighbor(&it);
        if j == 0xffffffffu { break; }
        if j == i { continue; }
        let d = p - q[j].xyz;
        let r2 = dot(d, d);
        if r2 >= H2 { continue; }
        rho += poly6(r2);
        let grad = (spiky(sqrt(r2) + 1e-6) / RHO) * d;
        sum_squares += dot(grad, grad);
        sum_gradient -= grad;
    }
    sum_squares += dot(sum_gradient, sum_gradient);
    let relative = rho / RHO;
    aux[i].constraint = vec4f(-max(relative - 1.0, 0.0) / (sum_squares + 0.001), relative, sum_squares, 0.0);
}

@compute @workgroup_size(64)
fn correct(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let p = q[i].xyz;
    let li = aux[i].constraint.x;
    var it = neighbors(p);
    var delta = vec3f(0.0);
    loop {
        let j = next_neighbor(&it);
        if j == 0xffffffffu { break; }
        if j == i { continue; }
        let d = p - q[j].xyz;
        let r2 = dot(d, d);
        if r2 >= H2 || r2 < 1e-12 { continue; }
        let r = sqrt(r2);
        let t = poly6(r2) / W_DQ;
        let scorr = -2.0 * t * t * t * t;
        delta -= ((li + aux[j].constraint.x + scorr) / RHO) * spiky(r) * d;
    }
    let momentum = (p - aux[i].previous.xyz) * 0.35;
    let step = limited(limited(delta, 16.0 * 0.45) + momentum, 16.0 * 0.50);
    aux[i].previous = q[i];
    alternate[i] = vec4f(boundary(p+step,i), 0.0);
}

@compute @workgroup_size(64)
fn finalize(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let p = project(q[i].xyz);
    var v = limited((p - position[i].xyz / UNIT) / DT, 2200.0);
    let sleep = max(0.35 * 1400.0 * DT, 0.5);
    let speed = length(v);
    if speed < sleep {
        v = vec3f(0.0);
    } else {
        v *= exp(-mix(1.6, 0.12, smoothstep(sleep, 8.0 * sleep, speed)) * DT);
    }
    if duck.center[0].w!=2. && p.y < LOWER.y + 4.0 + 10.0 {
        v.x *= exp(-3.0 * DT);
        v.z *= exp(-3.0 * DT);
        if v.y < 3.0 * sleep { v.y = min(v.y, 0.0) * 0.08; }
    }
    var inside=1.;
    if duck.center[0].w==2. {
        let local=vessel_local(p*UNIT);
        inside=select(position[i].w,0.,local.z>=1.13 && length(local.xy)<=vessel_radius(local.z)-.041);
        if p.z <= LOWER.z+4.1 {
            // Transfer normal impact momentum into the lateral flow and rebound.
            let impact=max(0.,-velocity[i].z/UNIT);
            let tangent=normalize(vec2f(p.x+.37,p.y-32.1)+vec2f(.001));
            v=vec3f(v.xy*.84+tangent*impact*.32,impact*.27);
        }
    }
    position[i] = vec4f(p * UNIT, inside);
    aux[i].previous = final_duck_normal(p);
    aux[i].old_velocity = vec4f(v, 0.0);
}

@compute @workgroup_size(64)
fn curl(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let p = q[i].xyz;
    let v = aux[i].old_velocity.xyz;
    var w = vec3f(0.0);
    var it = neighbors(p);
    loop {
        let j = next_neighbor(&it);
        if j == 0xffffffffu { break; }
        let d = p - q[j].xyz;
        let r2 = dot(d, d);
        if r2 >= H2 || r2 < 1e-12 { continue; }
        w += cross(aux[j].old_velocity.xyz - v, spiky(sqrt(r2)) * d);
    }
    aux[i].curl = vec4f(w, 0.0);
}

fn cohesion(r: f32) -> f32 {
    let u = (H - r) * r;
    let normalized = u * u * u / (4.0 * 7529536.0);
    if r > 0.5 * H { return normalized; }
    return 2.0 * normalized - 0.25;
}
@compute @workgroup_size(64)
fn finish_velocity(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&q) { return; }
    let p = q[i].xyz;
    let v = aux[i].old_velocity.xyz;
    let speed = length(v);
    let w = aux[i].curl.xyz;
    let magnitude = length(w);
    var xsph = vec3f(0.0);
    var grad = vec3f(0.0);
    var coh = vec3f(0.0);
    var it = neighbors(p);
    loop {
        let j = next_neighbor(&it);
        if j == 0xffffffffu { break; }
        if j == i { continue; }
        let d = p - q[j].xyz;
        let r2 = dot(d, d);
        if r2 >= H2 { continue; }
        xsph += (aux[j].old_velocity.xyz - v) * poly6(r2);
        if r2 < 1e-12 { continue; }
        let r = sqrt(r2);
        grad -= spiky(r) * (length(aux[j].curl.xyz) - magnitude) * d;
        coh -= (6.0 * cohesion(r) * DT * smoothstep(35.0, 140.0, speed)) * d / r;
    }
    var acc = (0.08 / RHO) * xsph + coh;
    if length(grad) > 1e-9 && magnitude > 1e-9 {
        acc += cross(normalize(grad), w) * H * smoothstep(50.0, 180.0, speed);
    }
    var out = v + acc;
    let contact = aux[i].previous;
    if contact.w > 0.0 {
        let vn = dot(out, contact.xyz);
        let vt = out - contact.xyz * vn;
        out = (contact.xyz * max(vn, 0.0) * 0.22 + vt * 0.90) * 0.82;
    }
    velocity[i] = vec4f(limited(out, 2200.0) * UNIT, 0.0);
}

// Project the bulk volume mode before the next local PBF solve. This modifies
// the actual centers while keeping the bottom layer and tangential motion free
// of an artificial velocity impulse. Contact constraints remain authoritative.
@group(0) @binding(8) var<storage, read_write> closed_volume: array<vec4f, 2>;
@compute @workgroup_size(64)
fn project_volume(@builtin(global_invocation_id) gid: vec3u) {
    let i = gid.x;
    if i >= arrayLength(&position) || all(closed_volume[0].yz == vec2f(0.)) { return; }
    var p = position[i].xyz / UNIT;
    let bed = LOWER.y + 8.;
    let span = max(closed_volume[0].w / UNIT - 8. - bed, 1.);
    let fraction = clamp((p.y - bed) / span, 0., 1.);
    let interior = 4. * fraction * (1. - fraction);
    p.y += (p.y - bed) * closed_volume[0].y + interior * closed_volume[0].z / UNIT;
    let moved = project_duck(project(p)) * UNIT;
    velocity[i] = vec4f(limited(velocity[i].xyz + (moved - position[i].xyz) / DT, 2200. * UNIT), 0.);
    position[i] = vec4f(moved, 1.);
}
