const NX = 81u;
const NZ = 57u;
const N = NX * NZ;
const HALF = vec2f(2.2, 1.5);
const SPACING = 2. * HALF / vec2f(f32(NX - 1u), f32(NZ - 1u));
const REACH = 0.146;

@group(0) @binding(0) var<storage, read> positions: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> caps: array<atomic<u32>>;
// Height bits use an offset of +1 so unsigned atomics preserve their order.
// The last two words hold bounds. The render shader uses the same binding as f32.
@group(0) @binding(2) var<storage, read_write> heights: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read> duck_columns: array<vec2f>;
// Resolved height and the lower bound of its supported opaque interval.
@group(0) @binding(4) var<storage, read_write> resolved_caps: array<vec2u>;
var<workgroup> minima: array<u32, 64>;
var<workgroup> maxima: array<u32, 64>;

@compute @workgroup_size(64)
fn clear_caps(@builtin(global_invocation_id) id: vec3u) {
    if (id.x < N) { atomicStore(&caps[id.x], 0u); }
    if (id.x == 0u) {
        atomicStore(&heights[N], bitcast<u32>(2.));
        atomicStore(&heights[N + 1u], 0u);
    }
}

@compute @workgroup_size(64)
fn splat_caps(@builtin(global_invocation_id) id: vec3u) {
    splat(id, duck_columns[0].x);
}
@compute @workgroup_size(64)
fn physical_caps(@builtin(global_invocation_id) id:vec3u) { splat(id,0.); }
fn splat(id:vec3u, mode:f32) {
    if (id.x >= arrayLength(&positions)) { return; }
    let pos = positions[id.x].xyz;
    // In a filled tank only candidate caps close to the free surface can win.
    // The other particles remain eligible when the upper layers move away.

    if mode < 0. {
        // Sum volume rather than connecting the highest particle to the bed.
        // Mirrored kernel support gives the same depth up to a closed wall.
        let spread=select(.22,.080,mode < -1.);
        let centre=(pos.xz+HALF)/SPACING;
        let low=vec2i(floor(centre-spread/SPACING));
        let high=vec2i(ceil(centre+spread/SPACING));
        for(var z=low.y;z<=high.y;z++){for(var x=low.x;x<=high.x;x++){
            let d=(vec2f(f32(x),f32(z))-centre)*SPACING/spread;
            let k=max(0.,1.-dot(d,d));
            let node=vec2u(min(abs(vec2i(x,z)),2*vec2i(i32(NX)-1,i32(NZ)-1)-vec2i(x,z)));
            var weight=.001*3./(3.14159265*spread*spread)*k*k;
            if(mode == -1. && (node.x==0u || node.x==NX-1u)){weight*=2.;}
            if(mode == -1. && (node.y==0u || node.y==NZ-1u)){weight*=2.;}
            atomicAdd(&caps[node.y*NX+node.x],u32(round(weight*1000000.)));
        }}
        return;
    }
    let grid = (pos.xz + HALF) / SPACING;
    let lo = max(vec2i(0), vec2i(ceil(grid - REACH / SPACING)));
    let hi = min(vec2i(i32(NX) - 1, i32(NZ) - 1), vec2i(floor(grid + REACH / SPACING)));
    for (var z = lo.y; z <= hi.y; z++) {
        for (var x = lo.x; x <= hi.x; x++) {
            let delta = (vec2f(f32(x), f32(z)) - grid) * SPACING;
            let cap = REACH * REACH - dot(delta, delta);
            if (cap > 0.) {
                let h = 1. + pos.y + 0.36 * sqrt(cap);
                let index = u32(z) * NX + u32(x);
                let encoded = bitcast<u32>(h);
                if (encoded > atomicLoad(&caps[index])) {
                    atomicMax(&caps[index], encoded);
                }
            }
        }
    }
}

@compute @workgroup_size(64)
fn bridge_caps(@builtin(global_invocation_id) id: vec3u) {
    resolve_caps(id,duck_columns[0].x);
}
@compute @workgroup_size(64)
fn physical_bridge(@builtin(global_invocation_id) id:vec3u) {resolve_caps(id,0.);}
fn resolve_caps(id:vec3u,mode:f32) {
    if (id.x >= N) { return; }
    let raw = atomicLoad(&caps[id.x]);
    if mode < 0. {
        resolved_caps[id.x]=vec2u(bitcast<u32>(.52+f32(raw)*.000001),0u);
        return;
    }
    let span = bitcast<vec2u>(duck_columns[id.x]);
    resolved_caps[id.x] = vec2u(raw, 0u);
    if (span.y == 0u) { return; }
    let grid = vec2i(i32(id.x % NX), i32(id.x / NX));
    let bearings = array<vec2i, 8>(vec2i(-1,-1), vec2i(0,-1), vec2i(1,-1), vec2i(-1,0),
        vec2i(1,0), vec2i(-1,1), vec2i(0,1), vec2i(1,1));
    var weighted = 0.;
    var total = 0.;
    for (var bearing = 0u; bearing < 8u; bearing++) {
        let step = bearings[bearing];
        var exterior = 0;
        for (var distance = 1; distance <= 18; distance++) {
            let tap = grid + step * distance;
            if (any(tap < vec2i(0)) || any(tap >= vec2i(i32(NX), i32(NZ)))) { break; }
            let index = u32(tap.y) * NX + u32(tap.x);
            if (bitcast<u32>(duck_columns[index].y) != 0u) { continue; }
            exterior++;
            // Leave one grid edge between the ring and the collision skin.
            if (exterior == 1) { continue; }
            let sample = atomicLoad(&caps[index]);
            if (sample != 0u) {
                let weight = 1. / length(vec2f(step * distance));
                weighted += bitcast<f32>(sample) * weight;
                total += weight;
            }
            if (exterior >= 3) { break; }
        }
    }
    if (total > 0.) {
        let ring = weighted / total;
        // Extend a particle-supported waterline only where the solid spans it.
        // Geometry still owns the hit. Missing exterior support stays dry.
        for (var i = span.x; i < span.x + span.y; i++) {
            let interval = duck_columns[i] + vec2f(1.);
            if (ring > interval.x && ring < interval.y) {
                let lower = min(ring, interval.x + 0.00008);
                resolved_caps[id.x] = vec2u(max(raw, bitcast<u32>(ring)), bitcast<u32>(lower));
                break;
            }
        }
    }
}

@compute @workgroup_size(64)
fn filter_caps(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32) {
    var encoded = 0u;
    if duck_columns[0].x < -1. {
        if id.x<N {atomicStore(&heights[id.x],bitcast<u32>(f32(atomicLoad(&caps[id.x]))*.000001));}
        return;
    }
    if (id.x < N) {
        let grid = vec2i(i32(id.x % NX), i32(id.x / NX));
        let weights = array<f32, 5>(1., 4., 6., 4., 1.);
        var sum = 0.;
        var total = 0.;
        for (var z = -2; z <= 2; z++) {
            for (var x = -2; x <= 2; x++) {
                let tap = clamp(grid + vec2i(x, z), vec2i(0), vec2i(i32(NX) - 1, i32(NZ) - 1));
                let h = resolved_caps[u32(tap.y) * NX + u32(tap.x)].x;
                if (h != 0u) {
                    let w = weights[u32(x + 2)] * weights[u32(z + 2)];
                    sum += bitcast<f32>(h) * w;
                    total += w;
                }
            }
        }
        let edge = min(f32(min(grid.x, i32(NX) - 1 - grid.x)), f32(min(grid.y, i32(NZ) - 1 - grid.y)));
        // The top of the watertight wall bounds the field at its perimeter.
        let upper = mix(1.195, 1.92, smoothstep(0., 4., edge));
        let minimum = bitcast<f32>(resolved_caps[id.x].y);
        let height = max(minimum, select(0.52, sum / max(total, 1.), total > 0.));
        encoded = bitcast<u32>(clamp(height, 0.52, upper));
        atomicStore(&heights[id.x], bitcast<u32>(bitcast<f32>(encoded) - 1.));
    }
    minima[lane] = select(bitcast<u32>(2.), encoded, id.x < N);
    maxima[lane] = encoded;
    workgroupBarrier();
    for (var width = 32u; width > 0u; width >>= 1u) {
        if (lane < width) {
            minima[lane] = min(minima[lane], minima[lane + width]);
            maxima[lane] = max(maxima[lane], maxima[lane + width]);
        }
        workgroupBarrier();
    }
    if (lane == 0u) {
        atomicMin(&heights[N], minima[0]);
        atomicMax(&heights[N + 1u], maxima[0]);
    }
}

// Volume of the bilinear free surface above the tiled floor, excluding all
// submerged intervals of the fixed solid. The edge weights integrate each
// cell's four corners once. The surface derivative omits points inside solids.
@group(0) @binding(5) var<storage, read_write> volume: array<vec4f, 2>;
var<workgroup> volume_parts: array<vec4f, 64>;
var<workgroup> centroid_parts: array<f32, 64>;

@compute @workgroup_size(64)
fn measure_volume(@builtin(local_invocation_index) lane: u32) {
    var local = vec4f(0.);
    for (var i = lane; i < N; i += 64u) {
        let h = bitcast<f32>(atomicLoad(&heights[i]));
        var depth = h + 0.48;
        var moment = 0.5 * (h*h - 0.48*0.48);
        // Vertical dilation about the lowest allowable particle center. Caps
        // contribute approximately half a spacing above their centers.
        var derivative = max(h + 0.43 - 0.05, 0.);
        let intervals = bitcast<vec2u>(duck_columns[i]);
        for (var k = intervals.x; k < intervals.x + intervals.y; k++) {
            let shell = duck_columns[k];
            let lo = max(-0.48, shell.x);
            let hi = min(h, shell.y);
            if (hi > lo) {
                depth -= hi - lo;
                moment -= 0.5 * (hi*hi - lo*lo);
            }
            if (shell.x < h && h < shell.y) { derivative = 0.; }
        }
        let weight = node_area_weight(i);
        local += vec4f(depth, derivative, moment, h) * weight * SPACING.x * SPACING.y;
    }
    var particle_y = 0.;
    for (var j = lane; j < arrayLength(&positions); j += 64u) {
        particle_y += positions[j].y;
    }
    centroid_parts[lane] = particle_y;
    volume_parts[lane] = local;
    workgroupBarrier();
    for (var width = 32u; width > 0u; width >>= 1u) {
        if (lane < width) { volume_parts[lane] += volume_parts[lane + width]; centroid_parts[lane] += centroid_parts[lane + width]; }
        workgroupBarrier();
    }
    if (lane == 0u) {
        let actual = volume_parts[0];
        let first = volume[0].x == 0.;
        let rest_volume = select(volume[0].x, actual.x, first);
        let strain = clamp((rest_volume - actual.x) / max(actual.y, 0.001), -.025, .025);
        let particle_mean = centroid_parts[0] / f32(arrayLength(&positions));
        let centroid_error = actual.z / actual.x - particle_mean;
        // Retain the seed's quadrature bias between point samples and the
        // reconstructed continuum. Waves can change the continuum centroid.
        let bias = select(volume[1].x, centroid_error, first);
        let internal = clamp(0.35 * (centroid_error - bias - strain * (particle_mean + .43)), -.003, .003);
        volume[0] = vec4f(rest_volume, strain, internal, actual.w / (4.*HALF.x*HALF.y));
        volume[1] = vec4f(bias, 0., 0., 0.);
    }
}

// Keep the displayed water inside the closed rolling tank. Redistribute
// surplus using the same trapezoidal node areas as the volume integral.
var<workgroup> slosh_volume_parts: array<vec2f, 64>;

fn node_area_weight(i: u32) -> f32 {
    let x = i % NX;
    let z = i / NX;
    return select(1., .5, x == 0u || x == NX - 1u)
        * select(1., .5, z == 0u || z == NZ - 1u);
}

@compute @workgroup_size(64)
fn contain_slosh(@builtin(local_invocation_index) lane: u32) {
    const RIM = .195;
    var balance = vec2f(0.);
    for (var i = lane; i < N; i += 64u) {
        let difference = bitcast<f32>(atomicLoad(&heights[i])) - RIM;
        balance += vec2f(max(difference, 0.), max(-difference, 0.)) * node_area_weight(i);
    }
    slosh_volume_parts[lane] = balance;
    workgroupBarrier();
    for (var width = 32u; width > 0u; width >>= 1u) {
        if lane < width {
            slosh_volume_parts[lane] += slosh_volume_parts[lane + width];
        }
        workgroupBarrier();
    }
    let fraction = clamp(slosh_volume_parts[0].x / max(slosh_volume_parts[0].y, 1e-6), 0., 1.);
    var minimum = bitcast<u32>(2.);
    var maximum = 0u;
    for (var i = lane; i < N; i += 64u) {
        let height = bitcast<f32>(atomicLoad(&heights[i]));
        let corrected = min(RIM, height + max(RIM - height, 0.) * fraction);
        atomicStore(&heights[i], bitcast<u32>(corrected));
        let encoded = bitcast<u32>(corrected + 1.);
        minimum = min(minimum, encoded);
        maximum = max(maximum, encoded);
    }
    minima[lane] = minimum;
    maxima[lane] = maximum;
    workgroupBarrier();
    for (var width = 32u; width > 0u; width >>= 1u) {
        if lane < width {
            minima[lane] = min(minima[lane], minima[lane + width]);
            maxima[lane] = max(maxima[lane], maxima[lane + width]);
        }
        workgroupBarrier();
    }
    if lane == 0u {
        atomicStore(&heights[N], minima[0]);
        atomicStore(&heights[N + 1u], maxima[0]);
    }
}
