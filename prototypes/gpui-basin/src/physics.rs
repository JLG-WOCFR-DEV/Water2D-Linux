//! Closed, fixed-population basin specialization of Water2D's Sim3D.
//! The WGSL retains the source-unit PBF and velocity equations. Stable grid
//! indices replace physical particle reordering so draw consumers retain IDs.
use wgpu::{self as w, util::DeviceExt};

pub const SPACING: f32 = 0.10;
pub const FIXED_DT: f32 = 1.0 / 120.0;
const SEED_SIZE: [u32; 3] = [44, 5, 30];
const COUNT: u32 = SEED_SIZE[0] * SEED_SIZE[1] * SEED_SIZE[2];
const CELLS: u32 = 26 * 8 * 18;
const BLOCKS: u32 = CELLS.div_ceil(64);

// src/duckProxy3d.ts. Keep centers and radii in GLB-local coordinates.
// The same transforms and axes feed reset placement and GPU contacts.
const DUCK: [([f32; 3], [f32; 3]); 6] = [
    ([0.0, -0.06, -0.08], [0.78, 0.56, 1.08]),
    ([0.0, 0.62, 0.42], [0.42, 0.42, 0.42]),
    ([0.0, 0.4112, 0.13], [0.20, 0.20, 0.20]),
    ([-0.70, -0.02, -0.14], [0.40, 0.16, 0.52]),
    ([0.70, -0.02, -0.14], [0.40, 0.16, 0.52]),
    ([0.0, 0.14, -1.06], [0.10, 0.22, 0.36]),
];

struct Duck {
    world: glam::Mat4,
    local: glam::Mat4,
    skin: f32,
}
impl Duck {
    fn new() -> Self {
        let world = crate::scene::Scene::new().duck_model();
        Self {
            world,
            local: world.inverse(),
            skin: 3.0 * 0.00625 / world.x_axis.truncate().length(),
        }
    }

    fn parameters(&self) -> Vec<f32> {
        let mut data = Vec::from(self.world.to_cols_array());
        data.extend(self.local.to_cols_array());
        for (center, _) in DUCK {
            data.extend(center);
            data.push(0.0);
        }
        for (_, radii) in DUCK {
            data.extend(radii.map(|r| r + self.skin));
            data.push(0.0);
        }
        data.extend([0.; 4]); // roll sine, cosine minus one, angular speed and acceleration
        data
    }

    // Analytic intersection of each inflated ellipsoid with the seed row.
    fn water_intervals(&self, y: f32, z: f32) -> Vec<(f32, f32)> {
        use glam::Vec3;
        let origin = self.local.transform_point3(Vec3::new(0.0, y, z));
        let direction = self.local.transform_vector3(Vec3::X);
        let mut solid = Vec::new();
        for (center, radii) in DUCK {
            let axes = Vec3::from(radii) + self.skin;
            let d = direction / axes;
            let o = (origin - Vec3::from(center)) / axes;
            let a = d.length_squared();
            let b = d.dot(o);
            let discriminant = b * b - a * (o.length_squared() - 1.0);
            if discriminant > 0.0 {
                let root = discriminant.sqrt();
                solid.push(((-b - root) / a, (-b + root) / a));
            }
        }
        solid.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut water = Vec::new();
        let mut cursor = -2.2_f32;
        for (lo, hi) in solid {
            if lo > cursor {
                water.push((cursor, lo));
            }
            cursor = cursor.max(hi);
        }
        water.push((cursor, 2.2));
        water
    }
}

fn seed() -> Vec<[f32; 4]> {
    let duck = Duck::new();
    let mut positions = Vec::with_capacity(COUNT as usize);
    let layer_count = SEED_SIZE[0] * SEED_SIZE[2];
    for yi in 0..SEED_SIZE[1] {
        let y = -0.48 + (yi as f32 + 0.5) * SPACING;
        let rows: Vec<_> = (0..SEED_SIZE[2])
            .map(|zi| {
                let z = -1.5 + (zi as f32 + 0.5) * SPACING;
                let water = duck.water_intervals(y, z);
                let length = water.iter().map(|(a, b)| b - a).sum::<f32>();
                (z, water, length)
            })
            .collect();
        let layer_length: f32 = rows.iter().map(|row| row.2).sum();
        let mut cumulative = 0.0;
        let mut assigned = 0;
        for (z, water, length) in rows {
            cumulative += length;
            let end = (layer_count as f32 * cumulative / layer_length).round() as u32;
            let n = end - assigned;
            assigned = end;
            for j in 0..n {
                let mut distance = (j as f32 + 0.5) * length / n as f32;
                let mut x = water.last().unwrap().1;
                for &(lo, hi) in &water {
                    if distance <= hi - lo {
                        x = lo + distance;
                        break;
                    }
                    distance -= hi - lo;
                }
                positions.push([x, y, z, 1.0]);
            }
        }
    }
    positions
}

pub struct Physics {
    bottle: bool,
    duck_uniform: w::Buffer,
    pub(crate) heightfield: crate::gpu::Heightfield,
    project_volume: w::ComputePipeline,
    pub positions: w::Buffer,
    pub velocities: w::Buffer,
    pub count: u32,
    grid: w::Buffer,
    groups: [w::BindGroup; 2],
    forcing_layout: w::BindGroupLayout,
    impulse: w::ComputePipeline,
    grid_stages: Vec<(w::ComputePipeline, u32)>,
    lambda: w::ComputePipeline,
    correction: w::ComputePipeline,
    finalize: w::ComputePipeline,
    curl: w::ComputePipeline,
    velocity: w::ComputePipeline,
    #[cfg(test)]
    aux: w::Buffer,
    #[cfg(test)]
    projected: w::Buffer,
}

impl Physics {
    pub fn new(device: &w::Device, mesh: &[[f32; 10]]) -> Self {
        Self::with_seed(device, mesh, &seed(), false)
    }
    pub fn bottle(device: &w::Device, mesh: &[[f32; 10]]) -> Self {
        Self::with_seed(device, mesh, &Self::bottle_seed(), true)
    }
    fn bottle_seed() -> Vec<[f32; 4]> {
        let mut points = Vec::new();
        for layer in 0..12 {
            for x in -4..=4 {
                for depth in -4..=4 {
                    if x * x + depth * depth <= 16 {
                        points.push([
                            x as f32 * 0.1,
                            0.20 + depth as f32 * 0.1,
                            -0.95 + layer as f32 * 0.1,
                            1.,
                        ]);
                    }
                }
            }
        }
        points
    }
    pub fn refill(&self, queue: &w::Queue) {
        self.heightfield.particle_projection(queue);
        queue.write_buffer(
            &self.positions,
            0,
            bytemuck::cast_slice(&Self::bottle_seed()),
        );
        queue.write_buffer(&self.velocities, 0, &vec![0; self.count as usize * 16]);
    }
    pub fn bottle_pose(&self, queue: &w::Queue, angle: f32) {
        let mut params = Duck::new().parameters();
        params[35] = 2.;
        let n = params.len();
        params[n - 4] = angle.sin();
        params[n - 3] = angle.cos();
        queue.write_buffer(&self.duck_uniform, 0, bytemuck::cast_slice(&params));
    }
    fn with_seed(
        device: &w::Device,
        mesh: &[[f32; 10]],
        points: &[[f32; 4]],
        bottle: bool,
    ) -> Self {
        let storage =
            w::BufferUsages::STORAGE | w::BufferUsages::COPY_SRC | w::BufferUsages::COPY_DST;
        let positions = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some(if bottle {
                "Bottle PBF positions"
            } else {
                "PBF positions"
            }),
            contents: bytemuck::cast_slice(points),
            usage: storage,
        });
        let buffer = |name, size| {
            device.create_buffer(&w::BufferDescriptor {
                label: Some(name),
                size,
                usage: storage,
                mapped_at_creation: false,
            })
        };
        let count = points.len() as u32;
        let bytes = u64::from(count) * 16;
        let velocities = buffer("PBF velocities", bytes);
        let q = buffer("PBF predictions", bytes);
        let alternate = buffer("PBF alternate predictions", bytes);
        let aux = buffer("PBF constraints and velocity scratch", 4 * bytes);
        let grid = buffer("PBF counted grid", u64::from(CELLS * 3 + BLOCKS) * 4);
        let ids = buffer("PBF sorted particle IDs", u64::from(count) * 4);
        let duck = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some("PBF fixed duck proxy"),
            contents: bytemuck::cast_slice(&Duck::new().parameters()),
            usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
        });
        let heightfield = crate::gpu::Heightfield::new(device, &positions, mesh, bottle);
        let storage_entries = std::array::from_fn::<_, 9, _>(|i| w::BindGroupLayoutEntry {
            binding: i as u32,
            visibility: w::ShaderStages::COMPUTE,
            ty: w::BindingType::Buffer {
                ty: if i == 7 {
                    w::BufferBindingType::Uniform
                } else {
                    w::BufferBindingType::Storage { read_only: false }
                },
                min_binding_size: None,
                has_dynamic_offset: false,
            },
            count: None,
        });
        let group_layout = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: Some("PBF buffers"),
            entries: &storage_entries,
        });
        let forcing_layout = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: Some("PBF disturbance"),
            entries: &[w::BindGroupLayoutEntry {
                binding: 0,
                visibility: w::ShaderStages::COMPUTE,
                ty: w::BindingType::Buffer {
                    ty: w::BufferBindingType::Uniform,
                    min_binding_size: None,
                    has_dynamic_offset: false,
                },
                count: None,
            }],
        });
        let normal_layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: Some("PBF"),
            bind_group_layouts: &[Some(&group_layout)],
            immediate_size: 0,
        });
        let input_layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: Some("PBF input"),
            bind_group_layouts: &[Some(&group_layout), Some(&forcing_layout)],
            immediate_size: 0,
        });
        let groups = [(&q, &alternate), (&alternate, &q)].map(|(src, dst)| {
            let buffers = [
                &positions,
                &velocities,
                src,
                dst,
                &aux,
                &grid,
                &ids,
                &duck,
                &heightfield.volume,
            ];
            let entries = std::array::from_fn::<_, 9, _>(|i| w::BindGroupEntry {
                binding: i as u32,
                resource: buffers[i].as_entire_binding(),
            });
            device.create_bind_group(&w::BindGroupDescriptor {
                label: Some("PBF Jacobi buffers"),
                layout: &group_layout,
                entries: &entries,
            })
        });
        let module = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("PBF basin physics"),
            source: w::ShaderSource::Wgsl(include_str!("physics.wgsl").into()),
        });
        let pipeline = |entry, layout: &w::PipelineLayout| {
            device.create_compute_pipeline(&w::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(layout),
                module: &module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let particle_groups = count.div_ceil(64);
        let grid_stages = [
            ("predict", particle_groups),
            ("count_cells", particle_groups),
            ("scan_cells", BLOCKS),
            ("scan_blocks", 1),
            ("finish_grid", BLOCKS),
            ("scatter", particle_groups),
            ("sort_cells", BLOCKS),
        ]
        .into_iter()
        .map(|(name, n)| (pipeline(name, &normal_layout), n))
        .collect();
        Self {
            bottle,
            duck_uniform: duck,
            heightfield,
            project_volume: pipeline("project_volume", &normal_layout),
            positions,
            velocities,
            count,
            grid,
            groups,
            forcing_layout,
            impulse: pipeline("disturb", &input_layout),
            grid_stages,
            lambda: pipeline("lambda", &normal_layout),
            correction: pipeline("correct", &normal_layout),
            finalize: pipeline("finalize", &normal_layout),
            curl: pipeline("curl", &normal_layout),
            velocity: pipeline("finish_velocity", &normal_layout),
            #[cfg(test)]
            aux,
            #[cfg(test)]
            projected: alternate,
        }
    }

    /// Restore initial world-space state. Jacobi, grid, and velocity scratch
    /// are rebuilt before every use, including on the first step after reset.
    #[cfg(test)]
    pub fn reset(&self, queue: &w::Queue) {
        self.reset_mode(queue, false);
    }

    pub fn reset_mode(&self, queue: &w::Queue, tank: bool) {
        let mut params = Duck::new().parameters();
        params[35] = u8::from(tank) as f32; // first ellipsoid's unused w
        queue.write_buffer(&self.duck_uniform, 0, bytemuck::cast_slice(&params));
        self.heightfield.reset_columns(queue, tank);
        let points = if tank {
            let mut points = Vec::with_capacity(COUNT as usize);
            for y in 0..SEED_SIZE[1] {
                for z in 0..SEED_SIZE[2] {
                    for x in 0..SEED_SIZE[0] {
                        points.push([
                            -2.2 + (x as f32 + 0.5) * SPACING,
                            -0.48 + (y as f32 + 0.5) * SPACING,
                            -1.5 + (z as f32 + 0.5) * SPACING,
                            1.,
                        ]);
                    }
                }
            }
            points
        } else {
            seed()
        };
        queue.write_buffer(&self.heightfield.volume, 0, &[0; 32]);
        queue.write_buffer(&self.positions, 0, bytemuck::cast_slice(&points));
        queue.write_buffer(&self.velocities, 0, &vec![0u8; self.count as usize * 16]);
    }

    pub fn roll_step(&self, encoder: &mut w::CommandEncoder, motion: &w::Buffer, step: u32) {
        encoder.copy_buffer_to_buffer(
            motion,
            u64::from(step) * 16,
            &self.duck_uniform,
            self.duck_uniform.size() - 16,
            16,
        );
        self.encode(encoder, 1);
    }

    /// Impart a velocity impulse (world units per second) throughout a column.
    /// Each command owns its constants so multiple actions can share an encoder.
    pub fn disturb(
        &self,
        device: &w::Device,
        encoder: &mut w::CommandEncoder,
        center_xz: [f32; 2],
        velocity: [f32; 3],
        radius: f32,
    ) {
        if !radius.is_finite()
            || radius <= 0.0
            || !center_xz.into_iter().chain(velocity).all(f32::is_finite)
        {
            return;
        }
        let data = [
            center_xz[0],
            center_xz[1],
            radius,
            0.0,
            velocity[0],
            velocity[1],
            velocity[2],
            0.0,
        ];
        let input = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some("PBF impulse parameters"),
            contents: bytemuck::cast_slice(&data),
            usage: w::BufferUsages::UNIFORM,
        });
        let group = device.create_bind_group(&w::BindGroupDescriptor {
            label: Some("PBF impulse"),
            layout: &self.forcing_layout,
            entries: &[w::BindGroupEntry {
                binding: 0,
                resource: input.as_entire_binding(),
            }],
        });
        let mut pass = encoder.begin_compute_pass(&w::ComputePassDescriptor {
            label: Some("Local water impulse"),
            ..Default::default()
        });
        pass.set_pipeline(&self.impulse);
        pass.set_bind_group(0, &self.groups[0], &[]);
        pass.set_bind_group(1, &group, &[]);
        pass.dispatch_workgroups(self.count.div_ceil(64), 1, 1);
    }

    fn start_step<'a>(&'a self, encoder: &'a mut w::CommandEncoder) -> w::ComputePass<'a> {
        encoder.clear_buffer(&self.grid, 0, Some(u64::from(CELLS) * 4));
        let mut pass = encoder.begin_compute_pass(&w::ComputePassDescriptor {
            label: Some("3D position-based fluid"),
            ..Default::default()
        });
        pass.set_bind_group(0, &self.groups[0], &[]);
        for (stage, groups) in &self.grid_stages {
            pass.set_pipeline(stage);
            pass.dispatch_workgroups(*groups, 1, 1);
        }
        pass
    }

    pub fn encode(&self, encoder: &mut w::CommandEncoder, steps: u32) {
        let n = self.count.div_ceil(64);
        for _ in 0..steps {
            if !self.bottle {
                // The original closed-volume constraint uses the particle hull.
                // Gauge and display passes reconstruct column depth separately.
                self.heightfield.encode_field(encoder, self.count, true);
                self.heightfield.measure_volume(encoder);
                {
                    let mut pass = encoder.begin_compute_pass(&Default::default());
                    pass.set_bind_group(0, &self.groups[0], &[]);
                    pass.set_pipeline(&self.project_volume);
                    pass.dispatch_workgroups(n, 1, 1);
                }
            }
            let mut pass = self.start_step(encoder);
            for iteration in 0..3 {
                pass.set_bind_group(0, &self.groups[iteration % 2], &[]);
                for stage in [&self.lambda, &self.correction] {
                    pass.set_pipeline(stage);
                    pass.dispatch_workgroups(n, 1, 1);
                }
            }
            pass.set_bind_group(0, &self.groups[1], &[]);
            for stage in [&self.finalize, &self.curl, &self.velocity] {
                pass.set_pipeline(stage);
                pass.dispatch_workgroups(n, 1, 1);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use glam::DVec3;

    fn assert_outside_duck(points: &[[f32; 4]]) {
        let duck = Duck::new();
        for point in points {
            let local = duck
                .local
                .transform_point3(glam::Vec3::from_slice(&point[..3]));
            for (center, radii) in DUCK {
                let scaled =
                    (local - glam::Vec3::from(center)) / (glam::Vec3::from(radii) + duck.skin);
                assert!(scaled.length_squared() >= 0.99995, "particle {:?}", point);
            }
        }
    }
    #[test]
    fn duck_proxy_matches_typescript_source() {
        let source = include_str!("../../../src/duckProxy3d.ts");
        let rows = source
            .split_once("export const DUCK_PROXY_ELLIPSOIDS = [")
            .unwrap()
            .1
            .split_once("] as const")
            .unwrap()
            .0;
        let mut geometry = Vec::new();
        for row in rows.split("center:").skip(1) {
            let points: Vec<_> = row
                .split('[')
                .skip(1)
                .map(|array| {
                    let mut xyz = array
                        .split_once(']')
                        .unwrap()
                        .0
                        .split(',')
                        .map(|s| s.trim().parse::<f32>().unwrap());
                    let triple = [
                        xyz.next().unwrap(),
                        xyz.next().unwrap(),
                        xyz.next().unwrap(),
                    ];
                    assert!(xyz.next().is_none());
                    triple
                })
                .collect();
            assert_eq!(points.len(), 2);
            geometry.push((points[0], points[1]));
        }
        assert_eq!(&geometry[..], &DUCK[..]);
    }

    #[test]
    fn closed_basin_seed() {
        let points = seed();
        assert_eq!(points, seed());
        assert_outside_duck(&points);
        assert_eq!(points.len(), 6600);
        assert!(points.iter().all(|p| p[3] == 1.0));
        let first = points[0];
        let last = points[points.len() - 1];
        for (value, expected) in first
            .into_iter()
            .chain(last)
            .zip([-2.15, -0.43, -1.45, 1.0, 2.15, -0.03, 1.45, 1.0])
        {
            assert!((value - expected).abs() < 0.005);
        }
        assert_eq!(BLOCKS, 59);
        assert_eq!(FIXED_DT * 120.0, 1.0);
    }

    // Independent double-precision all-pairs oracle, in source units. The
    // diagnostic samples a corner, interior, free surface and a displaced
    // particle; it deliberately never uses cell IDs, GPU lambdas or grid data.
    const H: f64 = 28.0;
    const UNIT: f64 = 0.00625;
    fn weight(r2: f64) -> f64 {
        let k = 315.0 / (64.0 * std::f64::consts::PI * H.powi(9));
        k * (H * H - r2).max(0.0).powi(3)
    }
    fn grad_kernel(r: f64) -> f64 {
        45.0 * (H - r).powi(2) / (std::f64::consts::PI * H.powi(6) * r)
    }
    fn rest_density() -> f64 {
        let mut rho = 0.0;
        for x in (-28..=28).step_by(16) {
            for y in (-28..=28).step_by(16) {
                for z in (-28..=28).step_by(16) {
                    rho += weight(f64::from(x * x + y * y + z * z));
                }
            }
        }
        rho
    }
    fn reference_lambda(i: usize, points: &[DVec3], rho0: f64) -> (f64, f64) {
        let mut rho = weight(0.0);
        let mut gradient_sum = DVec3::ZERO;
        let mut squares = 0.0;
        for (j, &p) in points.iter().enumerate() {
            let d = points[i] - p;
            let r2 = d.length_squared();
            if i == j || r2 >= H * H {
                continue;
            }
            rho += weight(r2);
            let grad = d * (grad_kernel(r2.sqrt() + 1e-6) / rho0);
            gradient_sum -= grad;
            squares += grad.length_squared();
        }
        (
            -(rho / rho0 - 1.0).max(0.0) / (squares + gradient_sum.length_squared() + 0.001),
            rho / rho0,
        )
    }
    fn confine(p: DVec3) -> DVec3 {
        p.clamp(
            DVec3::new(-348.0, -68.8, -236.0),
            DVec3::new(348.0, 140.0, 236.0),
        )
    }
    fn reference_projection(i: usize, points: &[DVec3], rho0: f64) -> DVec3 {
        let (li, _) = reference_lambda(i, points, rho0);
        let mut delta = DVec3::ZERO;
        for (j, &p) in points.iter().enumerate() {
            let d = points[i] - p;
            let r = d.length();
            if i == j || !(1e-6..H).contains(&r) {
                continue;
            }
            let (lj, _) = reference_lambda(j, points, rho0);
            let scorr = -2.0 * (weight(r * r) / weight((0.25 * H).powi(2))).powi(4);
            delta -= d * ((li + lj + scorr) / rho0 * grad_kernel(r));
        }
        confine(points[i] + delta.clamp_length_max(7.2))
    }

    #[cfg(target_os = "linux")]
    fn read(device: &w::Device, queue: &w::Queue, buffer: &w::Buffer) -> Vec<[f32; 4]> {
        read_buffer(device, queue, buffer)
    }
    #[cfg(target_os = "linux")]
    fn read_buffer<T: bytemuck::Pod>(
        device: &w::Device,
        queue: &w::Queue,
        buffer: &w::Buffer,
    ) -> Vec<T> {
        let staging = device.create_buffer(&w::BufferDescriptor {
            label: Some("PBF test readback"),
            size: buffer.size(),
            usage: w::BufferUsages::COPY_DST | w::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_buffer_to_buffer(buffer, 0, &staging, 0, buffer.size());
        queue.submit([enc.finish()]);
        let (send, receive) = std::sync::mpsc::channel();
        staging.map_async(w::MapMode::Read, .., move |r| send.send(r).unwrap());
        device.poll(w::PollType::wait_indefinitely()).unwrap();
        receive.recv().unwrap().unwrap();
        let view = staging.get_mapped_range(..).unwrap();
        let out = bytemuck::cast_slice(&view).to_vec();
        drop(view);
        staging.unmap();
        out
    }

    // Symmetric CPU pairs, sorted on X only for early exit. Every particle
    // contributes to its own density and every in-support pair contributes to
    // both endpoints, irrespective of the GPU grid or the Jacobi scratch.
    fn density_error(points: &[[f32; 4]]) -> (f64, f64) {
        let mut sorted: Vec<_> = points
            .iter()
            .map(|p| glam::DVec3::new(p[0] as f64, p[1] as f64, p[2] as f64) / UNIT)
            .collect();
        sorted.sort_by(|a, b| a.x.total_cmp(&b.x));
        let mut rho = vec![weight(0.0); points.len()];
        let k = weight(0.0) / (H * H).powi(3);
        for (i, p) in sorted.iter().enumerate() {
            for j in i + 1..sorted.len() {
                let d = sorted[j] - *p;
                if d.x >= H {
                    break;
                }
                let t = H * H - d.length_squared();
                if t > 0.0 {
                    let contribution = k * t * t * t;
                    rho[i] += contribution;
                    rho[j] += contribution;
                }
            }
        }
        let target = rest_density();
        let mean_error =
            rho.iter().map(|r| (r / target - 1.0).abs()).sum::<f64>() / points.len() as f64;
        let peak = rho.iter().copied().fold(0.0_f64, f64::max) / target;
        (mean_error, peak)
    }

    #[cfg(target_os = "linux")]
    fn check_final_contact(sim: &Physics, device: &w::Device, queue: &w::Queue) {
        use glam::Vec3;
        let duck = Duck::new();
        // Exposed axial poles of five different lobes, plus two detached
        // particles carrying an unrelated earlier normal in scratch.
        let cases = [
            (0, -Vec3::Y),
            (1, Vec3::Y),
            (3, -Vec3::X),
            (4, Vec3::X),
            (5, -Vec3::Z),
        ];
        let mut q = Vec::new();
        let mut normals = Vec::new();
        for (lobe, axis) in cases {
            let (c, r) = DUCK[lobe];
            let local = Vec3::from(c) + axis * (Vec3::from(r) + duck.skin);
            let world = duck.world.transform_point3(local) / (UNIT as f32);
            q.push(world.extend(0.0).to_array());
            normals.push(duck.world.transform_vector3(axis).normalize());
        }
        q.push([280.0, 0.0, 120.0, 0.0]);
        let outside = duck
            .world
            .transform_point3(Vec3::from(DUCK[0].0) - Vec3::Y * (DUCK[0].1[1] + duck.skin + 0.002));
        q.push((outside / (UNIT as f32)).extend(0.0).to_array());
        normals.extend([Vec3::ZERO; 2]);
        let stale = [[0.0_f32, 0.0, 1.0, 1.0]; 7 * 4];
        queue.write_buffer(&sim.projected, 0, bytemuck::cast_slice(&q));
        queue.write_buffer(&sim.aux, 0, bytemuck::cast_slice(&stale));
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            pass.set_bind_group(0, &sim.groups[1], &[]);
            pass.set_pipeline(&sim.finalize);
            pass.dispatch_workgroups(1, 1, 1);
        }
        queue.submit([encoder.finish()]);
        let observed = read(device, queue, &sim.aux);
        for (i, expected) in normals.iter().enumerate() {
            let n = observed[4 * i];
            assert_eq!(n[3], if *expected == Vec3::ZERO { 0.0 } else { 1.0 });
            assert!(
                (Vec3::from_slice(&n[..3]) - *expected).length() < 5e-5,
                "contact {i}: {n:?}"
            );
        }
    }

    #[cfg(target_os = "linux")]
    fn long_run(
        sim: &Physics,
        device: &w::Device,
        queue: &w::Queue,
        stirred: bool,
    ) -> Vec<Vec<[f32; 4]>> {
        use glam::Vec3;
        let center = [0.87, 0.44];
        let strength = 1.20_f32;
        let impulse = Vec3::new(0.46 * strength, strength, -0.31 * strength);
        sim.reset(queue);
        if stirred {
            let mut encoder = device.create_command_encoder(&Default::default());
            sim.disturb(device, &mut encoder, center, impulse.to_array(), 0.48);
            queue.submit([encoder.finish()]);
            let initial = read(device, queue, &sim.positions);
            assert_eq!(initial, seed());
            let mut affected = 0;
            for (p, v) in initial.iter().zip(read(device, queue, &sim.velocities)) {
                let r2 = (p[0] - center[0]).powi(2) + (p[2] - center[1]).powi(2);
                let expected = impulse * (1.0 - r2 / 0.48_f32.powi(2)).max(0.0);
                if expected.length_squared() == 0.0 {
                    assert_eq!(v, [0.0; 4]);
                } else {
                    affected += 1;
                }
                assert!((Vec3::from_slice(&v[..3]) - expected).length() < 1e-6);
            }
            assert!(affected > 30 && affected < sim.count / 5);
            println!(
                "One local impulse changes {affected} velocities with analytic falloff and zero position change"
            );
        }
        // Independent host quadrature of the actual rendered height buffer.
        let columns = crate::gpu::water_bvh::waterline_columns(
            &crate::scene::duck_mesh(),
            crate::scene::Scene::new().duck_model(),
            81,
            57,
        );
        let wet_volume = || {
            let mut enc = device.create_command_encoder(&Default::default());
            sim.heightfield.encode(&mut enc, sim.count);
            queue.submit([enc.finish()]);
            let heights: Vec<f32> = read_buffer(device, queue, &sim.heightfield.heights);
            let depth = |i: usize| {
                let h = f64::from(heights[i]);
                let [start, count] = columns[i].map(|v| v.to_bits() as usize);
                let solid: f64 = columns[start..start + count]
                    .iter()
                    .map(|&[lo, hi]| {
                        (h.min(f64::from(hi)) - (-0.48_f64).max(f64::from(lo))).max(0.)
                    })
                    .sum();
                h + 0.48 - solid
            };
            let mut sum = 0.;
            for z in 0..56 {
                for x in 0..80 {
                    let i = z * 81 + x;
                    sum += depth(i) + depth(i + 1) + depth(i + 81) + depth(i + 82);
                }
            }
            sum * 4.4 * 3.0 / (4. * 80. * 56.)
        };
        let rest_volume = wet_volume();
        let seed_mean_y =
            seed().iter().map(|p| f64::from(p[1])).sum::<f64>() / f64::from(sim.count);
        assert!(rest_volume > 6. && rest_volume < 6.6);
        let mut snapshots = Vec::new();
        let mut previous = 0;
        let mut max_kinetic = 0.0_f64;
        let mut max_density_error = 0.0_f64;
        let mut max_peak_density = 0.0_f64;
        let mut level_range = (f32::INFINITY, f32::NEG_INFINITY);
        let mut last_energy = 0.0_f64;
        for step in [1, 8, 24, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600] {
            let mut encoder = device.create_command_encoder(&Default::default());
            sim.encode(&mut encoder, step - previous);
            queue.submit([encoder.finish()]);
            previous = step;
            let p = read(device, queue, &sim.positions);
            let v = read(device, queue, &sim.velocities);
            assert_outside_duck(&p);
            let mut heights = Vec::with_capacity(p.len());
            let mut kinetic = 0.0;
            for (p, v) in p.iter().zip(v) {
                assert!(p.iter().chain(&v).all(|x| x.is_finite()));
                assert!(
                    p[0].abs() <= 2.175002
                        && (-0.455002..=0.875002).contains(&p[1])
                        && p[2].abs() <= 1.475002
                );
                assert_eq!(p[3], 1.0);
                assert_eq!(v[3], 0.0);
                let speed = Vec3::from_slice(&v[..3]).length();
                assert!(speed < 13.75002);
                kinetic += 0.5 * f64::from(speed).powi(2);
                heights.push(p[1]);
            }
            kinetic /= sim.count as f64;
            last_energy = kinetic;
            heights.sort_by(f32::total_cmp);
            let surface_p95 = heights[heights.len() * 95 / 100];
            let mean_y = heights.iter().map(|&y| f64::from(y)).sum::<f64>() / heights.len() as f64;
            let volume = wet_volume();
            let drift = (volume / rest_volume - 1.).abs();
            println!(
                "volume stirred={stirred} step={step} seed={rest_volume:.7} measured={volume:.7} drift={drift:.7} centroid={mean_y:.5}"
            );

            assert!(drift < 0.005, "volume at step {step}");
            assert!(
                (mean_y - seed_mean_y).abs() < 0.005,
                "centroid at step {step}"
            );
            let (mean_error, max_ratio) = density_error(&p);
            max_kinetic = max_kinetic.max(kinetic);
            max_density_error = max_density_error.max(mean_error);
            max_peak_density = max_peak_density.max(max_ratio);
            level_range = (
                level_range.0.min(surface_p95),
                level_range.1.max(surface_p95),
            );
            println!(
                "stirred={stirred} step={step} density_mae={mean_error:.4} rho_max={max_ratio:.4} kinetic={kinetic:.5} mean_y={mean_y:.5} y95={surface_p95:.5}"
            );
            // Deliberately narrower than the hardware limits: bulk energy below
            // half a free fall through this fill depth; centroid within one
            // spacing of the seeded center, physical free surface near rest.
            assert!(mean_error < 0.18 && max_ratio < 1.80, "density at {step}");
            assert!(kinetic < 1.80, "bulk kinetic energy at {step}");
            assert!(
                (-0.33..-0.13).contains(&mean_y) && (-0.16..0.18).contains(&surface_p95),
                "level at {step}"
            );
            if step <= 24 {
                snapshots.push(p);
            }
        }
        println!(
            "600 substeps stirred={stirred}: density mean-error max={max_density_error:.5}, max ratio={max_peak_density:.4}, y95={level_range:?}, kinetic peak={max_kinetic:.6}, final={last_energy:.6}"
        );
        assert!(
            last_energy < 0.125,
            "late RMS speed above 0.5 world units/s"
        );
        snapshots
    }

    #[cfg(target_os = "linux")]
    #[test]
    #[ignore = "requires a hardware Vulkan adapter"]
    fn bottle_pour_and_impact() {
        let adapter =
            pollster::block_on(w::Instance::default().request_adapter(&Default::default()))
                .unwrap();
        assert_ne!(adapter.get_info().device_type, w::DeviceType::Cpu);
        let (device, queue) =
            pollster::block_on(adapter.request_device(&Default::default())).unwrap();
        let sim = Physics::bottle(&device, &crate::scene::duck_mesh());
        sim.refill(&queue);
        let mut hit = vec![false; sim.count as usize];
        let mut bounced = hit.clone();
        let mut escaped = 0;
        for frame in 0..240 {
            let angle = ((frame as f32 - 25.).max(0.) * 0.018).min(150f32.to_radians());
            sim.bottle_pose(&queue, angle);
            let mut encoder = device.create_command_encoder(&Default::default());
            sim.encode(&mut encoder, 2);
            queue.submit([encoder.finish()]);
            let points = read(&device, &queue, &sim.positions);
            escaped = 0;
            for (i, p) in points.iter().enumerate() {
                assert!(p.iter().all(|v| v.is_finite()));
                if p[3] == 0. {
                    escaped += 1;
                    hit[i] |= p[2] < -1.435;
                    bounced[i] |= hit[i] && p[2] > -1.37;
                }
            }
            if frame < 25 {
                assert_eq!(escaped, 0);
            }
        }
        let impacts = hit.iter().filter(|b| **b).count();
        let rebounds = bounced.iter().filter(|b| **b).count();
        println!(
            "Bottle Vulkan: {} particles, {escaped} escaped, {impacts} impacted, {rebounds} rose again",
            sim.count
        );
        assert!(escaped > 30 && impacts > 30 && rebounds > 0);
    }
    #[test]
    #[ignore = "requires a hardware WebGPU/Vulkan adapter"]
    fn gpu_solver_probe() {
        let instance = w::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&w::RequestAdapterOptions {
            power_preference: w::PowerPreference::HighPerformance,
            ..Default::default()
        }))
        .unwrap();
        let info = adapter.get_info();
        assert_ne!(
            info.device_type,
            w::DeviceType::Cpu,
            "software adapter {}",
            info.name
        );
        let (device, queue) =
            pollster::block_on(adapter.request_device(&Default::default())).unwrap();
        let sim = Physics::new(&device, &crate::scene::duck_mesh());
        // Raising one particle vertically cannot lift a whole column of water
        // in the empty rolling tank. Compare every surface node, including walls.
        sim.reset_mode(&queue, true);
        let surface = |limited| {
            let mut e = device.create_command_encoder(&Default::default());
            if limited {
                sim.heightfield.encode_slosh(&mut e, sim.count);
            } else {
                sim.heightfield.encode(&mut e, sim.count);
            }
            queue.submit([e.finish()]);
            read_buffer::<f32>(&device, &queue, &sim.heightfield.heights)
        };
        let before = surface(true);
        let mut raised = read(&device, &queue, &sim.positions);
        raised[0][1] = 0.85;
        queue.write_buffer(&sim.positions, 0, bytemuck::cast_slice(&raised));
        assert_eq!(before, surface(true));
        for particle in raised.iter_mut().take(80) {
            particle[0] = 2.10;
            particle[2] = 1.39;
        }
        queue.write_buffer(&sim.positions, 0, bytemuck::cast_slice(&raised));
        let raw = surface(false);
        let contained = surface(true);
        let nodes = 81 * 57;
        assert!(raw[..nodes].iter().any(|&height| height > 0.20));
        assert!(contained[..nodes].iter().all(|&height| height <= 0.195));
        let integral = |heights: &[f32]| {
            heights[..nodes]
                .iter()
                .enumerate()
                .map(|(i, &height)| {
                    let wx = if matches!(i % 81, 0 | 80) { 0.5 } else { 1.0 };
                    let wz = if matches!(i / 81, 0 | 56) { 0.5 } else { 1.0 };
                    wx * wz * (f64::from(height) + 0.48)
                })
                .sum::<f64>()
                * 4.4
                * 3.0
                / (80.0 * 56.0)
        };
        assert!((integral(&raw) - integral(&contained)).abs() < 1e-5);
        sim.reset(&queue);
        let mut fixture = seed();
        let displaced = (44 * 30 * 2 + 44 * 15 + 35) as usize;
        fixture[displaced][0] += 0.024;
        fixture[displaced][1] -= 0.018;
        queue.write_buffer(&sim.positions, 0, bytemuck::cast_slice(&fixture));
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = sim.start_step(&mut encoder);
            for stage in [&sim.lambda, &sim.correction] {
                pass.set_pipeline(stage);
                pass.dispatch_workgroups(sim.count.div_ceil(64), 1, 1);
            }
        }
        queue.submit([encoder.finish()]);
        let aux = read(&device, &queue, &sim.aux);
        let projected = read(&device, &queue, &sim.projected);
        let prediction: Vec<_> = fixture
            .iter()
            .map(|p| {
                confine(
                    DVec3::new(p[0].into(), p[1].into(), p[2].into()) / UNIT
                        - DVec3::Y * (1400.0 / 120.0_f64.powi(2)),
                )
            })
            .collect();
        let mut error = [0_f64; 3];
        for i in [
            0,
            displaced,
            displaced + 1,
            displaced + 44 * 30 * 2,
            COUNT as usize - 1,
        ] {
            let (lambda, ratio) = reference_lambda(i, &prediction, rest_density());
            let expected = reference_projection(i, &prediction, rest_density());
            let p = projected[i];
            error[0] = error[0].max((f64::from(aux[i * 4 + 1][0]) - lambda).abs());
            error[1] = error[1].max((f64::from(aux[i * 4 + 1][1]) - ratio).abs());
            error[2] = error[2].max(
                (DVec3::new(p[0].into(), p[1].into(), p[2].into()) - expected).length() * UNIT,
            );
        }
        println!(
            "GPU {} {:?}, {} particles; five f64 all-pairs probes: max |lambda| error {:.7}, density ratio error {:.8}, position error {:.9} world units",
            info.name, info.backend, COUNT, error[0], error[1], error[2]
        );
        assert!(error[0] < 0.002 && error[1] < 2e-5 && error[2] < 2e-6);
        let run = |disturbed| {
            sim.reset(&queue);
            let mut encoder = device.create_command_encoder(&Default::default());
            if disturbed {
                sim.disturb(
                    &device,
                    &mut encoder,
                    [0.40, -0.15],
                    [0.25, 1.7, -0.1],
                    0.40,
                );
            }
            sim.encode(&mut encoder, 24);
            queue.submit([encoder.finish()]);
            let p = read(&device, &queue, &sim.positions);
            let v = read(&device, &queue, &sim.velocities);
            assert_outside_duck(&p);
            for (p, v) in p.iter().zip(&v) {
                assert!(p.iter().chain(v).all(|x| x.is_finite()));
                assert!(
                    p[0].abs() <= 2.175002
                        && (-0.455002..=0.875002).contains(&p[1])
                        && p[2].abs() <= 1.475002
                );
                assert_eq!(p[3], 1.0);
                assert_eq!(v[3], 0.0);
                assert!(v[0].hypot(v[1]).hypot(v[2]) < 13.75002);
            }
            p
        };
        check_final_contact(&sim, &device, &queue);
        let calm = long_run(&sim, &device, &queue, false);
        let stirred = long_run(&sim, &device, &queue, true);
        if let Some(path) = std::env::var_os("BASIN_PHYSICS_REFERENCE") {
            let path = std::path::PathBuf::from(path);
            std::fs::write(&path, bytemuck::cast_slice(&calm[1])).unwrap();
            std::fs::write(
                path.with_extension("stirred.bin"),
                bytemuck::cast_slice(&stirred[1]),
            )
            .unwrap();
        }
        let initial = seed();
        for (index, steps) in [1, 8, 24].into_iter().enumerate() {
            let mut max_delta = 0.0_f32;
            let mut near_rms = 0.0_f32;
            let mut far_rms = 0.0_f32;
            let mut near = 0;
            let mut far = 0;
            for ((p, a), b) in initial.iter().zip(&calm[index]).zip(&stirred[index]) {
                let r = (p[0] - 0.87).hypot(p[2] - 0.44);
                let d = glam::Vec3::from_slice(&a[..3]).distance(glam::Vec3::from_slice(&b[..3]));
                max_delta = max_delta.max(d);
                if r < 0.48 {
                    near_rms += d * d;
                    near += 1;
                }
                if r > 2.1 {
                    far_rms += d * d;
                    far += 1;
                }
            }
            near_rms = (near_rms / near as f32).sqrt();
            far_rms = (far_rms / far as f32).sqrt();
            println!(
                "step={steps}, paired impulse displacement: local RMS={near_rms:.7}, distant RMS={far_rms:.7}, max={max_delta:.7}"
            );
            assert!(near_rms > 0.001 && near_rms > 2.0 * far_rms);
            assert!(max_delta < steps as f32 * FIXED_DT * 3.0);
            if steps == 1 {
                assert!(far_rms < 1e-7);
            }
        }
        let control = run(false);
        let perturbed = run(true);
        let replay = run(true);
        assert_eq!(perturbed, replay);
        let mut max_displacement = 0_f32;
        let mut max_outside = 0_f32;
        for ((a, b), p) in control.iter().zip(&perturbed).zip(seed()) {
            let d = (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2]);
            max_displacement = max_displacement.max(d);
            if (p[0] - 0.40).hypot(p[2] + 0.15) > 0.5 {
                max_outside = max_outside.max(d);
            }
        }
        println!(
            "24 fixed steps: max impulse response {max_displacement:.6}, response outside radius+0.1 {max_outside:.6}, repeat identical for {} particles",
            perturbed.len()
        );
        assert!((0.01..0.65).contains(&max_displacement) && (0.0001..0.50).contains(&max_outside));
        sim.reset(&queue);
        assert_eq!(read(&device, &queue, &sim.positions), seed());
        assert!(
            read(&device, &queue, &sim.velocities)
                .iter()
                .all(|v| *v == [0.0; 4])
        );
    }
}
