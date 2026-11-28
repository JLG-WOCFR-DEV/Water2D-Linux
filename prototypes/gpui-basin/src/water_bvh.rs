use glam::{DVec2, Mat4, Vec2, Vec3};

const LEAF_TRIANGLES: usize = 6;

struct Triangle<'a> {
    vertices: &'a [[f32; 10]],
    min: Vec3,
    max: Vec3,
    center: Vec3,
}

pub(super) struct DuckBvh {
    pub nodes: Vec<[f32; 8]>,
    pub triangles: Vec<[f32; 24]>,
}

impl DuckBvh {
    pub fn new(mesh: &[[f32; 10]]) -> Self {
        let mut source: Vec<_> = mesh
            .chunks_exact(3)
            .map(|vertices| {
                let a = Vec3::from_slice(&vertices[0]);
                let b = Vec3::from_slice(&vertices[1]);
                let c = Vec3::from_slice(&vertices[2]);
                Triangle {
                    vertices,
                    min: a.min(b).min(c),
                    max: a.max(b).max(c),
                    center: (a + b + c) / 3.,
                }
            })
            .collect();
        let mut result = Self {
            nodes: Vec::new(),
            triangles: Vec::with_capacity(source.len()),
        };
        assert!(!source.is_empty(), "empty duck mesh");
        result.build(&mut source);
        result
    }

    fn build(&mut self, source: &mut [Triangle<'_>]) {
        let node = self.nodes.len();
        self.nodes.push([0.; 8]);
        let mut min = Vec3::splat(f32::INFINITY);
        let mut max = Vec3::splat(f32::NEG_INFINITY);
        let mut center_min = min;
        let mut center_max = max;
        for triangle in source.iter() {
            min = min.min(triangle.min);
            max = max.max(triangle.max);
            center_min = center_min.min(triangle.center);
            center_max = center_max.max(triangle.center);
        }
        // Padding keeps shared boundaries inside both adjacent boxes after transforms.
        min -= Vec3::splat(0.00001);
        max += Vec3::splat(0.00001);
        let first = self.triangles.len() as u32;
        if source.len() > LEAF_TRIANGLES {
            let extent = center_max - center_min;
            let axis = extent.max_position();
            let middle = source.len() / 2;
            source.select_nth_unstable_by(middle, |a, b| a.center[axis].total_cmp(&b.center[axis]));
            let (left, right) = source.split_at_mut(middle);
            self.build(left);
            self.build(right);
        } else {
            self.triangles.extend(source.iter().map(|triangle| {
                let mut packed = [0.; 24];
                for i in 0..3 {
                    packed[i * 4..i * 4 + 3].copy_from_slice(&triangle.vertices[i][..3]);
                    packed[i * 4 + 3] = triangle.vertices[0][6 + i];
                    packed[12 + i * 4..15 + i * 4].copy_from_slice(&triangle.vertices[i][3..6]);
                }
                packed
            }));
        }
        // Branches descend to their next node. Missed boxes skip the whole subtree.
        // Leaves pack the count in the high bits and the triangle offset in the low bits.
        let leaf = if source.len() <= LEAF_TRIANGLES {
            ((source.len() as u32) << 24) | first
        } else {
            0
        };
        self.nodes[node] = [
            min.x,
            min.y,
            min.z,
            f32::from_bits(self.nodes.len() as u32),
            max.x,
            max.y,
            max.z,
            f32::from_bits(leaf),
        ];
    }
}

// The first width*depth entries hold packed (interval offset, count) pairs.
// Following entries are the closed vertical intervals of the union of the GLB's
// overlapping opaque parts. No nearest-pair heuristic across different shells.
pub(crate) fn waterline_columns(
    mesh: &[[f32; 10]],
    model: Mat4,
    width: usize,
    depth: usize,
) -> Vec<[f32; 2]> {
    let extent = Vec2::new(2.2, 1.5);
    let pitch = 2. * extent / Vec2::new((width - 1) as f32, (depth - 1) as f32);
    let mut crossings = vec![Vec::<(f64, i32)>::new(); width * depth];
    for triangle in mesh.chunks_exact(3) {
        let vertex = |i: usize| model.transform_point3(Vec3::from_slice(&triangle[i]));
        let a = vertex(0);
        let mut b = vertex(1);
        let mut c = vertex(2);
        let project = |point: Vec3| DVec2::new(f64::from(point.x), f64::from(point.z));
        let pa = project(a);
        let mut pb = project(b);
        let mut pc = project(c);
        let det = orient(pa, pb, pc);
        if det.abs() < 1e-12 {
            continue;
        }
        // In xz projection, positive orientation is a downward-facing entry.
        let winding = if det > 0. { 1 } else { -1 };
        if winding < 0 {
            std::mem::swap(&mut b, &mut c);
            std::mem::swap(&mut pb, &mut pc);
        }
        let grid = |point: DVec2| (point + extent.as_dvec2()) / pitch.as_dvec2();
        let low = grid(pa.min(pb).min(pc)).ceil().max(DVec2::ZERO);
        let high = grid(pa.max(pb).max(pc)).floor();
        for z in low.y as usize..=(high.y as usize).min(depth - 1) {
            for x in low.x as usize..=(high.x as usize).min(width - 1) {
                let p = (Vec2::new(x as f32, z as f32) * pitch - extent).as_dvec2();
                let wa = orient(pb, pc, p);
                let wb = orient(pc, pa, p);
                let wc = orient(pa, pb, p);
                if covers_edge(wa, pb, pc) && covers_edge(wb, pc, pa) && covers_edge(wc, pa, pb) {
                    let y = (wa * f64::from(a.y) + wb * f64::from(b.y) + wc * f64::from(c.y))
                        / det.abs();
                    crossings[z * width + x].push((y, winding));
                }
            }
        }
    }
    let mut packed = vec![[0.; 2]; width * depth];
    for (column, mut hits) in crossings.into_iter().enumerate() {
        hits.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let start = packed.len();
        let mut begin = 0.;
        let mut occupancy = 0;
        let mut i = 0;
        while i < hits.len() {
            let (height, mut winding) = hits[i];
            i += 1;
            while i < hits.len() && hits[i].0 - height <= 1e-7 {
                winding += hits[i].1;
                i += 1;
            }
            let previous = occupancy;
            occupancy += winding;
            if previous == 0 && occupancy > 0 {
                begin = height;
            } else if previous > 0 && occupancy == 0 {
                packed.push([begin as f32, height as f32]);
            }
            if occupancy < 0 {
                break;
            }
        }
        if occupancy != 0 {
            // An open projection does not certify a solid continuation.
            packed.truncate(start);
        }
        packed[column] = [
            f32::from_bits(start as u32),
            f32::from_bits((packed.len() - start) as u32),
        ];
    }
    packed
}

fn orient(a: DVec2, b: DVec2, p: DVec2) -> f64 {
    (a - p).perp_dot(b - p)
}

fn covers_edge(value: f64, a: DVec2, b: DVec2) -> bool {
    // The tie belongs to exactly one of the two triangles sharing an edge.
    value > 0. || (value == 0. && (a.y < b.y || (a.y == b.y && a.x > b.x)))
}
