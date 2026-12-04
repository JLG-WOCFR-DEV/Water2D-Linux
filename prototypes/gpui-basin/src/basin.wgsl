struct Scene {
    inverse_view_projection: mat4x4f,
    duck_model: mat4x4f,
    inverse_duck_model: mat4x4f,
    eye: vec4f,
    view: vec4f,
}
struct BvhNode {
    min: vec3f,
    escape: u32,
    max: vec3f,
    leaf: u32,
}
struct Triangle {
    a: vec4f,
    b: vec4f,
    c: vec4f,
    normal_a: vec4f,
    normal_b: vec4f,
    normal_c: vec4f,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> duck_nodes: array<BvhNode>;
@group(0) @binding(2) var<storage, read> duck_triangles: array<Triangle>;
@group(0) @binding(3) var<storage, read> surface_heights: array<f32>;

const NX = 81u;
const NZ = 57u;
const HEIGHT_COUNT = NX * NZ;
const HALF = vec2f(2.2, 1.5);
const SPACING = 2. * HALF / vec2f(f32(NX - 1u), f32(NZ - 1u));
const FLOOR = -0.48;
const RIM = 0.20;
const OUTER = vec2f(2.37, 1.67);
const FAR = 64.;
const EPS = 0.00035;
const WATER_IOR = 1.333;
const EXTINCTION = vec3f(1.25, 0.48, 0.27);
const KEY = vec3f(-0.39036, 0.86747, 0.30361);
const FILL = vec3f(0.80310, 0.48186, -0.35296);
const DUCK = 1u;
const TILE = 2u;
const RIM_STONE = 3u;
const EXTERIOR = 4u;
const STUDIO = 5u;

struct Ray {
    origin: vec3f,
    direction: vec3f,
    inverse: vec3f,
}
struct Hit {
    distance: f32,
    kind: u32,
    normal: vec3f,
    color: vec3f,
}
struct SurfaceHit {
    distance: f32,
    normal: vec3f,
}
struct Interface {
    reflected: vec3f,
    transmitted: vec3f,
    fresnel: f32,
    eta: f32,
    tir: bool,
}

fn ray_at(origin: vec3f, direction: vec3f) -> Ray {
    let sign_dir = select(vec3f(-1.), vec3f(1.), direction >= vec3f(0.));
    return Ray(origin, direction, sign_dir / max(abs(direction), vec3f(1e-8)));
}

fn box_times(ray: Ray, low: vec3f, high: vec3f) -> vec2f {
    let a = (low - ray.origin) * ray.inverse;
    let b = (high - ray.origin) * ray.inverse;
    let entry = min(a, b);
    let exit = max(a, b);
    return vec2f(max(entry.x, max(entry.y, entry.z)), min(exit.x, min(exit.y, exit.z)));
}

fn box_hit(ray: Ray, low: vec3f, high: vec3f, best: Hit) -> Hit {
    let times = box_times(ray, low, high);
    if (times.x >= best.distance || times.y < max(times.x, EPS)) { return best; }
    let distance = select(times.y, times.x, times.x >= EPS);
    if (distance >= best.distance) { return best; }
    let point = ray.origin + distance * ray.direction;
    let center = (high + low) * 0.5;
    let q = (point - center) * 2. / (high - low);
    let a = abs(q);
    var normal = vec3f(0., 0., sign(q.z));
    if (a.x >= max(a.y, a.z)) { normal = vec3f(sign(q.x), 0., 0.); }
    else if (a.y >= a.z) { normal = vec3f(0., sign(q.y), 0.); }
    var kind = EXTERIOR;
    if (normal.y > 0.5 && point.y > RIM - 0.005) {
        kind = RIM_STONE;
    } else if ((normal.y > 0.5 && abs(point.y - FLOOR) < 0.005)
        || (abs(normal.x) > 0.5 && abs(abs(point.x) - HALF.x) < 0.005)
        || (abs(normal.z) > 0.5 && abs(abs(point.z) - HALF.y) < 0.005)) {
        kind = TILE;
    }
    return Hit(distance, kind, normal, vec3f(0.));
}

fn triangle_hit(ray: Ray, tri: Triangle, best: Hit) -> Hit {
    let ba = tri.b.xyz - tri.a.xyz;
    let ca = tri.c.xyz - tri.a.xyz;
    let h = cross(ray.direction, ca);
    let det = dot(ba, h);
    if (abs(det) < 1e-10) { return best; }
    let oa = ray.origin - tri.a.xyz;
    let u = dot(oa, h) / det;
    if (u < -1e-6 || u > 1.000001) { return best; }
    let q = cross(oa, ba);
    let v = dot(ray.direction, q) / det;
    if (v < -1e-6 || u + v > 1.000001) { return best; }
    let distance = dot(ca, q) / det;
    if (distance < EPS || distance >= best.distance) { return best; }
    return Hit(distance, DUCK, tri.normal_a.xyz * (1. - u - v) + tri.normal_b.xyz * u + tri.normal_c.xyz * v,
        vec3f(tri.a.w, tri.b.w, tri.c.w));
}

fn duck_hit(ray: Ray, best: Hit) -> Hit {
    let local = ray_at((scene.inverse_duck_model * vec4f(ray.origin, 1.)).xyz,
        (scene.inverse_duck_model * vec4f(ray.direction, 0.)).xyz);
    var current = best;
    let end = duck_nodes[0].escape;
    var i = 0u;
    while (i < end) {
        let node = duck_nodes[i];
        let interval = box_times(local, node.min, node.max);
        if (interval.x >= current.distance || interval.y < max(interval.x, EPS)) {
            i = node.escape;
            continue;
        }
        let count = node.leaf >> 24u;
        let first = node.leaf & 0xFFFFFFu;
        for (var t = first; t < first + count; t++) {
            current = triangle_hit(local, duck_triangles[t], current);
        }
        i++;
    }
    if (current.kind == DUCK) {
        current.normal = normalize((scene.duck_model * vec4f(current.normal, 0.)).xyz);
    }
    return current;
}

fn invisible_walls() -> bool {
    return (u32(max(scene.view.x, 0.0) + 0.5) & 1u) != 0u;
}

fn sunset_mode() -> bool {
    return (u32(max(scene.view.x, 0.0) + 0.5) & 2u) != 0u;
}

fn world_hit(ray: Ray) -> Hit {
    var best = Hit(FAR, 0u, vec3f(0., 1., 0.), vec3f(0.));
    if (ray.direction.y < -0.0001) {
        let ground = (-0.651 - ray.origin.y) / ray.direction.y;
        if (ground >= EPS && ground < FAR) { best.distance = ground; best.kind = STUDIO; }
    }
    if (!invisible_walls()) {
        let exterior = box_times(ray, vec3f(-OUTER.x, -0.65, -OUTER.y), vec3f(OUTER.x, RIM, OUTER.y));
        if (exterior.y >= max(exterior.x, EPS) && exterior.x < best.distance) {
            // Five touching solids define a single open-top tank.
            best = box_hit(ray, vec3f(-OUTER.x, -0.65, -OUTER.y), vec3f(OUTER.x, FLOOR, OUTER.y), best);
            best = box_hit(ray, vec3f(-OUTER.x, FLOOR, -OUTER.y), vec3f(-HALF.x, RIM, OUTER.y), best);
            best = box_hit(ray, vec3f(HALF.x, FLOOR, -OUTER.y), vec3f(OUTER.x, RIM, OUTER.y), best);
            best = box_hit(ray, vec3f(-HALF.x, FLOOR, -OUTER.y), vec3f(HALF.x, RIM, -HALF.y), best);
            best = box_hit(ray, vec3f(-HALF.x, FLOOR, HALF.y), vec3f(HALF.x, RIM, OUTER.y), best);
        }
    } else {
        // Mode mur invisible : garder uniquement le sol caustique discret sous le bloc d'eau libre.
        let floor_box = box_times(ray, vec3f(-HALF.x, -0.52, -HALF.y), vec3f(HALF.x, FLOOR, HALF.y));
        if (floor_box.y >= max(floor_box.x, EPS) && floor_box.x < best.distance) {
            best = box_hit(ray, vec3f(-HALF.x, -0.52, -HALF.y), vec3f(HALF.x, FLOOR, HALF.y), best);
        }
    }
    if scene.view.y < 0. {
        for (var i=0; i<2; i++) {
            let x=select(-1.76,1.76,i==1);
            var rod=box_hit(ray, vec3f(x-.014,FLOOR,-.014),vec3f(x+.014,.24,.014),best);
            if rod.distance < best.distance {rod.kind=6u+u32(i); best=rod;}
        }
        return best;
    }
    return duck_hit(ray, best);
}

fn field_cell(cell: vec2i) -> vec4f {
    let i = u32(cell.y) * NX + u32(cell.x);
    return vec4f(surface_heights[i], surface_heights[i + 1u], surface_heights[i + NX], surface_heights[i + NX + 1u]);
}

fn field_index(grid: vec2f) -> vec2i {
    return clamp(vec2i(floor(grid)), vec2i(0), vec2i(i32(NX) - 2, i32(NZ) - 2));
}

fn field_grid(world: vec2f) -> vec2f {
    return (world + HALF) / SPACING;
}

fn field_height(world: vec2f) -> f32 {
    let grid = field_grid(world);
    let cell = field_index(grid);
    let uv = clamp(grid - vec2f(cell), vec2f(0.), vec2f(1.));
    let h = field_cell(cell);
    return mix(mix(h.x, h.y, uv.x), mix(h.z, h.w, uv.x), uv.y);
}

fn in_water(point: vec3f) -> bool {
    return all(abs(point.xz) <= HALF) && point.y >= FLOOR && point.y < field_height(point.xz);
}

fn crossing_root(abc: vec3f, interval: f32, entering: bool) -> f32 {
    let a = abc.x;
    let b = abc.y;
    let c = abc.z;
    if (abs(a) < 1e-5) {
        if (select(b > 1e-6, b < -1e-6, entering)) {
            let t = -c / b;
            if (t >= -2e-6 && t <= interval + 2e-6) { return clamp(t, 0., interval); }
        }
        return FAR;
    }
    let det = b * b - 4. * a * c;
    if (det <= 1e-10) { return FAR; }
    let root = sqrt(det);
    let q = -0.5 * (b + select(-root, root, b >= 0.));
    let ta = q / a;
    let tb = c / q;
    let wanted = select(-1., 1., entering);
    if (ta >= -2e-6 && ta <= interval + 2e-6 && wanted * (b + 2. * a * ta) < 0.) {
        return clamp(ta, 0., interval);
    }
    if (tb >= -2e-6 && tb <= interval + 2e-6 && wanted * (b + 2. * a * tb) < 0.) {
        return clamp(tb, 0., interval);
    }
    return FAR;
}

fn surface_hit(ray: Ray, stop: f32, wet: bool) -> SurfaceHit {
    let low = surface_heights[HEIGHT_COUNT] - 1.00002;
    let high = surface_heights[HEIGHT_COUNT + 1u] - 0.99998;
    let interval = box_times(ray, vec3f(-HALF.x, low, -HALF.y), vec3f(HALF.x, high, HALF.y));
    let limit = min(stop, interval.y);
    var start = max(interval.x, EPS);
    if (start >= limit) { return SurfaceHit(FAR, vec3f(0., 1., 0.)); }
    let origin = field_grid(ray.origin.xz);
    let speed = ray.direction.xz / SPACING;
    let inverse = ray.inverse.xz * SPACING;
    let positive = ray.direction.xz >= vec2f(0.);
    let increment = select(vec2i(-1), vec2i(1), positive);
    let offset = select(vec2f(0.), vec2f(1.), positive);
    var cell = field_index(origin + start * speed);
    for (var i = 0u; i < NX + NZ; i++) {
        if (any(cell < vec2i(0)) || any(cell >= vec2i(i32(NX) - 1, i32(NZ) - 1))) { break; }
        let next = select(vec2f(FAR), (vec2f(cell) + offset - origin) * inverse, abs(ray.direction.xz) > vec2f(1e-8));
        let end = max(start, min(min(next.x, next.y), limit));
        let ys = ray.origin.y + start * ray.direction.y;
        let ye = ray.origin.y + end * ray.direction.y;
        let h = field_cell(cell);
        if (max(ys, ye) >= min(min(h.x, h.y), min(h.z, h.w)) - 2e-6
            && min(ys, ye) <= max(max(h.x, h.y), max(h.z, h.w)) + 2e-6) {
            let uv = origin + start * speed - vec2f(cell);
            let slope = h.yz - vec2f(h.x);
            let bend = h.w - h.y - h.z + h.x;
            let deriv = slope + bend * uv.yx;
            // Bilinear height becomes a quadratic along a ray within one cell.
            let t = crossing_root(vec3f(-bend * speed.x * speed.y,
                ray.direction.y - dot(deriv, speed),
                ys - h.x - dot(slope, uv) - bend * uv.x * uv.y), end - start, !wet);
            if (t < FAR && start + t < stop && ys + t * ray.direction.y > FLOOR + 1e-5) {
                let gradient = (deriv + bend * t * speed.yx) / SPACING;
                return SurfaceHit(start + t, normalize(vec3f(-gradient.x, 1., -gradient.y)));
            }
        }
        if (end >= limit) { break; }
        if (next.x <= next.y + 1e-6) { cell.x += increment.x; }
        if (next.y <= next.x + 1e-6) { cell.y += increment.y; }
        start = end;
    }
    return SurfaceHit(FAR, vec3f(0., 1., 0.));
}

fn optical_interface(direction: vec3f, air_normal: vec3f, wet: bool) -> Interface {
    let n = select(air_normal, -air_normal, wet);
    let eta = select(1. / WATER_IOR, WATER_IOR, wet);
    let cos_i = clamp(dot(-direction, n), 0., 1.);
    let k = 1. - eta * eta * (1. - cos_i * cos_i);
    let reflected = reflect(direction, n);
    if (k <= 0.) { return Interface(reflected, vec3f(0.), 1., eta, true); }
    let cos_t = sqrt(k);
    let s = (eta * cos_i - cos_t) / (eta * cos_i + cos_t);
    let p = (cos_i - eta * cos_t) / (cos_i + eta * cos_t);
    let transmitted = normalize(eta * direction + (eta * cos_i - cos_t) * n);
    return Interface(reflected, transmitted, 0.5 * (s * s + p * p), eta, false);
}

fn interface_stays_on_sides(optics: Interface, geometric: vec3f, direction: vec3f, wet: bool) -> bool {
    let side = select(1., -1., wet);
    return side * dot(direction, geometric) < 0.
        && side * dot(optics.reflected, geometric) >= 0.
        && (optics.tir || side * dot(optics.transmitted, geometric) <= 0.);
}

fn surface_interface(ray: Ray, surface: SurfaceHit, wet: bool) -> Interface {
    let center = (ray.origin + ray.direction * surface.distance).xz;
    let radius = 1.75 * SPACING;
    let x = vec2f(radius.x, 0.);
    let z = vec2f(0., radius.y);
    // Centered differences of bilinear heights are continuous across cells.
    // Keep the analytical cell normal for geometric crossing and sidedness.
    let slope = vec2f(field_height(center + x) - field_height(center - x),
        field_height(center + z) - field_height(center - z)) / (2. * radius);
    var normal = normalize(vec3f(-slope.x, 1., -slope.y));
    let geometric = surface.normal;
    let side = select(1., -1., wet);
    for (var i = 0u; i < 3u; i++) {
        if (side * dot(ray.direction, normal) < 0.) {
            let optics = optical_interface(ray.direction, normal, wet);
            if (interface_stays_on_sides(optics, geometric, ray.direction, wet)) { return optics; }
        }
        normal = normalize(normal + geometric);
    }
    return optical_interface(ray.direction, geometric, wet);
}

fn beer(length_in_water: f32) -> vec3f {
    return exp(-EXTINCTION * max(length_in_water, 0.));
}

fn water_radiance(radiance: vec3f, distance: f32, direction: vec3f) -> vec3f {
    let transmittance = beer(distance);
    let zenith = 0.5 + 0.5 * direction.y;
    let forward = pow(max(dot(direction, KEY), 0.), 12.);
    let scattering = mix(vec3f(.024, .111, .136), vec3f(.054, .196, .213), zenith)
        + vec3f(.036, .064, .072) * forward;
    return radiance * transmittance + scattering * (1. - transmittance);
}

fn sky(direction: vec3f) -> vec3f {
    let elevation = smoothstep(-0.25, 0.85, direction.y);
    let primary = direction - KEY;
    let secondary = direction - FILL;
    let panel = exp(-20. * primary.x * primary.x - 75. * primary.z * primary.z - 6. * primary.y * primary.y);
    let strip = exp(-110. * secondary.x * secondary.x - 14. * secondary.z * secondary.z - 10. * secondary.y * secondary.y);
    if (sunset_mode()) {
        let horizon = vec3f(0.88, 0.42, 0.20);
        let zenith = vec3f(0.11, 0.22, 0.48);
        return mix(horizon, zenith, elevation)
            + vec3f(2.40, 1.48, 0.86) * panel + vec3f(0.32, 0.46, 0.72) * strip;
    }
    let horizon = vec3f(0.56, 0.72, 0.88);
    let zenith = vec3f(0.10, 0.36, 0.78);
    return mix(horizon, zenith, elevation)
        + vec3f(2.15, 2.25, 2.15) * panel + vec3f(0.28, 0.56, 0.78) * strip;
}

fn tile_color(point: vec3f, normal: vec3f, projected_pixel: f32) -> vec3f {
    var uv = point.xz;
    if (abs(normal.x) > 0.5) { uv = point.zy; }
    if (abs(normal.z) > 0.5) { uv = point.xy; }
    let grid = uv * 4.;
    let grout = abs(fract(grid + .5) - .5);
    let boundary = min(grout.x, grout.y);
    let smoothed = smoothstep(max(.054 - projected_pixel, .006), .054 + projected_pixel, boundary);
    let tile = floor(grid + .0001);
    let glaze = .92 + .11 * fract(sin(dot(tile, vec2f(37.3, 53.7))) * 43758.5);
    return mix(vec3f(.052, .111, .131), vec3f(.305, .525, .512) * glaze, smoothed);
}

fn field_normal(world: vec2f) -> vec3f {
    let x = vec2f(SPACING.x, 0.);
    let z = vec2f(0., SPACING.y);
    let slope = vec2f(
        field_height(world + x) - field_height(world - x),
        field_height(world + z) - field_height(world - z),
    ) / (2. * SPACING);
    return normalize(vec3f(-slope.x, 1., -slope.y));
}

fn project_key_ray(sxz: vec2f, floor_y: f32, eta: f32) -> vec2f {
    let sy = field_height(sxz);
    let n = field_normal(sxz);
    let rd = refract(-KEY, n, eta);
    if (dot(rd, rd) < 1e-6 || rd.y >= -0.08) { return sxz; }
    let t = max(0., (sy - floor_y) / (-rd.y));
    return sxz + rd.xz * t;
}

fn caustic_channel(point: vec3f, ior: f32) -> f32 {
    // Back-projected Snell entry + 2x2 Jacobian area ratio (Wallace 2010).
    // Flat water produces exactly unit illumination (1.0).
    let eta = 1. / ior;
    let flat_rd = refract(-KEY, vec3f(0., 1., 0.), eta);
    let depth0 = max(field_height(point.xz) - point.y, 0.);
    if (depth0 < 1e-4) { return 1.; }
    var entry = point.xz - flat_rd.xz * (depth0 / max(-flat_rd.y, 0.1));
    let depth1 = max(field_height(entry) - point.y, 0.);
    entry = point.xz - flat_rd.xz * (depth1 / max(-flat_rd.y, 0.1));
    let dx = SPACING.x;
    let dz = SPACING.y;
    let old_area = 4. * dx * dz;
    let ex = project_key_ray(entry + vec2f(dx, 0.), point.y, eta)
        - project_key_ray(entry - vec2f(dx, 0.), point.y, eta);
    let ez = project_key_ray(entry + vec2f(0., dz), point.y, eta)
        - project_key_ray(entry - vec2f(0., dz), point.y, eta);
    let new_area = abs(ex.x * ez.y - ex.y * ez.x);
    return clamp(old_area / max(new_area, old_area * 0.18), 0.55, 1.85);
}

fn caustic_rgb(point: vec3f) -> vec3f {
    // Cauchy water dispersion around WATER_IOR = 1.333 (Abbe Vd ≈ 55.8).
    return vec3f(
        caustic_channel(point, WATER_IOR - 0.0040),
        caustic_channel(point, WATER_IOR),
        caustic_channel(point, WATER_IOR + 0.0055),
    );
}

fn agx_contrast(x: vec3f) -> vec3f {
    let x2 = x * x;
    let x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
        - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

fn agx_tonemap_linear(hdr: vec3f) -> vec3f {
    let agx_mat = mat3x3f(
        vec3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051),
        vec3f(0.0784335999999992, 0.878468636469772, 0.0784336),
        vec3f(0.0792237451477643, 0.0791661274605434, 0.879142973793104),
    );
    let agx_inv = mat3x3f(
        vec3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438),
        vec3f(-0.0980208811401368, 1.15190312990417, -0.0980434501171241),
        vec3f(-0.0990297440797205, -0.0989611768448433, 1.15107367264116),
    );
    var v = agx_mat * max(hdr, vec3f(0.));
    v = clamp((log2(max(v, vec3f(1e-10))) + 12.47393) / 16.5, vec3f(0.), vec3f(1.));
    v = agx_inv * agx_contrast(v);
    // Basin target expects linear output (sRGB surface format handles display OETF).
    return pow(clamp(v, vec3f(0.), vec3f(1.)), vec3f(2.2));
}

fn hit_radiance(ray: Ray, hit: Hit, wet: bool) -> vec3f {
    if (hit.kind == 0u) { return sky(ray.direction); }
    let at = ray.origin + ray.direction * hit.distance;
    let n = hit.normal;
    let diffuse = max(dot(n, KEY), 0.);
    let reflected = reflect(ray.direction, n);
    let rim_light = max(dot(n, FILL), 0.);
    let duck_position = scene.duck_model[3].xyz;
    var light = vec3f(.26, .33, .37) + diffuse * vec3f(.73, .73, .63) + rim_light * vec3f(.10, .16, .22);
    if (wet) {
        let depth = max(field_height(at.xz) - at.y, 0.);
        light = light * beer(depth / .93) * .87 + vec3f(.02, .06, .071);
    }
    if hit.kind >= 6u {return select(vec3f(.12,.82,.75),vec3f(1.,.53,.16),hit.kind==7u);}
    if (hit.kind == DUCK) {
        let gloss = pow(max(dot(reflected, KEY), 0.), 53.) * .56 + pow(max(dot(reflected, FILL), 0.), 30.) * .15;
        let outline = scene.view.y * .40 * pow(1. - clamp(dot(n, -ray.direction), 0., 1.), 2.7);
        return hit.color * light + gloss * vec3f(1., .96, .86) + outline * vec3f(.22, .72, .70);
    }
    if (hit.kind == TILE) {
        let near = at.xz - duck_position.xz - vec2f(.10, -.10);
        let shade = select(1. - .52 * exp(-dot(near, near) * 3.8),1.,scene.view.y < 0.);
        let aa = clamp(hit.distance * 3.2 / scene.view.w / max(abs(dot(n, ray.direction)), .16), .015, .15);
        let focus = select(vec3f(1.), caustic_rgb(at), wet);
        return tile_color(at, n, aa) * light * shade * focus;
    }
    if (hit.kind == STUDIO) {
        let contact = length(max(abs(at.xz) - OUTER, vec2f(0.)));
        let ambient = 0.55 + 0.45 * (1. - exp(-1.2 * contact));
        let pool = exp(-0.08 * dot(at.xz, at.xz));
        let base_day = mix(vec3f(0.055, 0.088, 0.138), vec3f(0.24, 0.32, 0.41), pool);
        let base_sunset = mix(vec3f(0.085, 0.068, 0.088), vec3f(0.28, 0.19, 0.17), pool);
        let floor_tint = select(base_day, base_sunset, sunset_mode());
        let grid_uv = abs(fract(at.xz * 1.25 + 0.5) - 0.5);
        let grid_line = 1. - smoothstep(0., 0.02, min(grid_uv.x, grid_uv.y));
        let accented = floor_tint * ambient + vec3f(0.018, 0.032, 0.048) * grid_line * pool;
        let dist_fade = 1. / (1. + 0.018 * dot(at.xz, at.xz));
        return mix(sky(normalize(vec3f(at.x, 0.08 * length(at.xz), at.z))) * 0.42, accented, dist_fade);
    }
    // Cadre / socle galerie en ardoise sombre anodisée + bord supérieur biseauté élégant.
    let stone = select(vec3f(0.058, 0.068, 0.082), vec3f(0.11, 0.14, 0.165), hit.kind == RIM_STONE);
    let bevel_light = 0.14 * pow(max(dot(reflected, KEY), 0.), 24.);
    let seam = select(0.94, 1., abs(fract((at.y + 0.65) * 6.) - .5) < .48);
    return stone * light * seam + vec3f(bevel_light);
}

fn segment_radiance(color: vec3f, length_in_scene: f32, direction: vec3f, wet: bool) -> vec3f {
    if (wet) { return water_radiance(color, length_in_scene, direction); }
    return color;
}

fn world_radiance(ray: Ray, hit: Hit, wet: bool) -> vec3f {
    return segment_radiance(hit_radiance(ray, hit, wet), hit.distance, ray.direction, wet);
}

fn terminal_radiance(ray: Ray, wet: bool) -> vec3f {
    let hit = world_hit(ray);
    let surface = surface_hit(ray, hit.distance, wet);
    if (surface.distance < hit.distance) {
        // Beyond two interfaces, retain scattering on the traversed segment
        // without treating the untraced continuation as water or geometry.
        return segment_radiance(vec3f(0.), surface.distance, ray.direction, wet);
    }
    return world_radiance(ray, hit, wet);
}

fn secondary_radiance(ray: Ray, wet: bool) -> vec3f {
    let hit = world_hit(ray);
    let surface = surface_hit(ray, hit.distance, wet);
    if (surface.distance >= hit.distance) { return world_radiance(ray, hit, wet); }
    let point = ray.origin + ray.direction * surface.distance;
    let optical = surface_interface(ray, surface, wet);
    let reflected = ray_at(point + optical.reflected * EPS, optical.reflected);
    var color = terminal_radiance(reflected, wet) * optical.fresnel;
    if (!optical.tir) {
        let transmitted = ray_at(point + optical.transmitted * EPS, optical.transmitted);
        color += terminal_radiance(transmitted, !wet)
            * ((1. - optical.fresnel) * optical.eta * optical.eta);
    }
    return segment_radiance(color, surface.distance, ray.direction, wet);
}

fn trace_radiance(ray: Ray, wet: bool) -> vec3f {
    let hit = world_hit(ray);
    let surface = surface_hit(ray, hit.distance, wet);
    if (surface.distance >= hit.distance) { return world_radiance(ray, hit, wet); }
    let point = ray.origin + ray.direction * surface.distance;
    let optical = surface_interface(ray, surface, wet);
    let reflected = ray_at(point + optical.reflected * EPS, optical.reflected);
    var color = secondary_radiance(reflected, wet) * optical.fresnel;
    if (!optical.tir) {
        let transmitted = ray_at(point + optical.transmitted * EPS, optical.transmitted);
        color += secondary_radiance(transmitted, !wet) * ((1. - optical.fresnel) * optical.eta * optical.eta);
    }
    return segment_radiance(color, surface.distance, ray.direction, wet);
}

@vertex fn fullscreen(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
    let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    return vec4f(uv * 2. - 1., 0., 1.);
}

@group(0) @binding(4) var<storage,read> poured_depth: array<f32>;
fn pour_depth(p:vec2f)->f32 {
    let g=clamp((p+vec2f(2.2,1.5))*vec2f(80./4.4,56./3.),vec2f(0.),vec2f(79.999,55.999));
    let i=u32(g.y)*81u+u32(g.x);
    let f=fract(g);
    return mix(mix(poured_depth[i],poured_depth[i+1u],f.x),mix(poured_depth[i+81u],poured_depth[i+82u],f.x),f.y);
}
fn bottle_color(ndc:vec2f)->vec4f {
    let p=ndc*vec2f(scene.view.z/scene.view.w,1.)*1.68;
    let a=scene.eye.x;
    let local=mat2x2f(vec2f(cos(a),-sin(a)),vec2f(sin(a),cos(a)))*(p-vec2f(0.,.14));
    let radius=.47-.245*smoothstep(.55,.91,local.y);
    var color=mix(vec3f(.032,.063,.080),vec3f(.20,.29,.30),clamp(.55+p.y*.26,0.,1.));
    if abs(p.x)<2.2 && p.y< -1.49 {color=vec3f(.19,.27,.28);}
    let shell=smoothstep(-.008,.008,min(radius-abs(local.x),min(local.y+1.18,1.14-local.y)));
    let gloss=pow(abs(local.x)/radius,5.);
    color=mix(color,vec3f(.66,.84,.86),shell*(.11+.48*min(gloss,1.)));
    if abs(p.x)<2.2 && abs(p.y)<1.5 {
        let d=pour_depth(p);
        let gradient=pour_depth(p+vec2f(.018,.025))-d;
        let wet=smoothstep(.012,.073,d);
        let water=mix(vec3f(.19,.73,.77),vec3f(.016,.25,.32),1.-exp(-3.*d));
        color=mix(color,water+clamp(gradient,-.12,.18),wet*.94);
    }
    if abs(local.y-1.135)<.018 && abs(local.x)<.24 {color=mix(color,vec3f(.66,.86,.86),.8);}
    return vec4f(color,1.);
}

@fragment fn shade(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
    let ndc = pixel.xy / scene.view.zw * vec2f(2., -2.) + vec2f(-1., 1.);
    if (scene.view.y == 2.) { return bottle_color(ndc); }
    let far_point = scene.inverse_view_projection * vec4f(ndc, 0.95, 1.);
    let ray = ray_at(scene.eye.xyz, normalize(far_point.xyz / far_point.w - scene.eye.xyz));
    let linear = max(trace_radiance(ray, in_water(ray.origin)), vec3f(0.));
    return vec4f(agx_tonemap_linear(linear * 1.12), 1.);
}
