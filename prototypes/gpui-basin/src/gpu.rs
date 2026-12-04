use crate::{physics::Physics, scene::Scene};
use wgpu::{self as w, util::DeviceExt};

#[path = "water_bvh.rs"]
pub(crate) mod water_bvh;
use water_bvh::{DuckBvh, waterline_columns};

const HEIGHT_WIDTH: u32 = 81;
const HEIGHT_DEPTH: u32 = 57;
const HEIGHT_COUNT: u32 = HEIGHT_WIDTH * HEIGHT_DEPTH;
const WORKGROUP: u32 = 64;
const MAX_CATCHUP_TICKS: u32 = 4;

pub struct Gpu {
    surface: w::Surface<'static>,
    config: w::SurfaceConfiguration,
    device: w::Device,
    queue: w::Queue,
    uniform: w::Buffer,
    render_group: w::BindGroup,
    render: w::RenderPipeline,
    physics: Physics,
    bottle: Physics,
    last_ticks: Option<u32>,
    reset_epoch: u32,
    simulated_steps: u32,
    pub adapter: String,
    pub gauges: Option<crate::slosh::Gauges>,
}

pub(crate) struct Heightfield {
    columns: w::Buffer,
    solid_columns: Vec<[f32; 2]>,
    measure: w::ComputePipeline,
    pub(crate) volume: w::Buffer,
    group: w::BindGroup,
    clear: w::ComputePipeline,
    splat: w::ComputePipeline,
    bridge: w::ComputePipeline,
    physical_caps: w::ComputePipeline,
    physical_bridge: w::ComputePipeline,
    filter: w::ComputePipeline,
    contain_slosh: w::ComputePipeline,
    pub(crate) heights: w::Buffer,
}

impl Heightfield {
    pub(crate) fn new(
        device: &w::Device,
        particles: &w::Buffer,
        mesh: &[[f32; 10]],
        bottle: bool,
    ) -> Self {
        let columns = waterline_columns(
            mesh,
            Scene::new().duck_model(),
            HEIGHT_WIDTH as usize,
            HEIGHT_DEPTH as usize,
        );
        let storage_buffer = |label, size, extra_usage| {
            device.create_buffer(&w::BufferDescriptor {
                label: Some(label),
                size,
                usage: w::BufferUsages::STORAGE | extra_usage,
                mapped_at_creation: false,
            })
        };
        let volume = storage_buffer(
            "Basin closed volume constraint",
            32,
            w::BufferUsages::COPY_DST,
        );
        let caps = storage_buffer(
            if bottle {
                "Bottle temporary particle caps"
            } else {
                "Basin temporary particle caps"
            },
            u64::from(HEIGHT_COUNT) * 4,
            w::BufferUsages::COPY_SRC,
        );
        let heights = storage_buffer(
            if bottle {
                "Bottle particle surface heights"
            } else {
                "Basin particle surface heights"
            },
            u64::from(HEIGHT_COUNT + 2) * 4,
            w::BufferUsages::COPY_SRC,
        );
        let solid_columns = columns;
        let columns = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some(if bottle {
                "Bottle duck waterline columns"
            } else {
                "Basin duck waterline columns"
            }),
            contents: bytemuck::cast_slice(&solid_columns),
            usage: w::BufferUsages::STORAGE | w::BufferUsages::COPY_SRC | w::BufferUsages::COPY_DST,
        });
        let resolved = storage_buffer(
            if bottle {
                "Bottle caps with solid continuation"
            } else {
                "Basin caps with solid continuation"
            },
            u64::from(HEIGHT_COUNT) * 8,
            w::BufferUsages::COPY_SRC,
        );
        let layout = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: Some("Basin heightfield resources"),
            entries: &[
                storage_entry(0, w::ShaderStages::COMPUTE, true),
                storage_entry(1, w::ShaderStages::COMPUTE, false),
                storage_entry(2, w::ShaderStages::COMPUTE, false),
                storage_entry(3, w::ShaderStages::COMPUTE, true),
                storage_entry(4, w::ShaderStages::COMPUTE, false),
                storage_entry(5, w::ShaderStages::COMPUTE, false),
            ],
        });
        let group = make_group(
            device,
            &layout,
            &[particles, &caps, &heights, &columns, &resolved, &volume],
        );
        let layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: Some("Basin heightfield layout"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let shader = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("Basin particle surface reconstruction"),
            source: w::ShaderSource::Wgsl(include_str!("water_surface.wgsl").into()),
        });
        let pipeline = |entry| {
            device.create_compute_pipeline(&w::ComputePipelineDescriptor {
                label: Some(entry),
                layout: Some(&layout),
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        Self {
            group,
            columns,
            solid_columns,
            clear: pipeline("clear_caps"),
            splat: pipeline("splat_caps"),
            bridge: pipeline("bridge_caps"),
            physical_caps: pipeline("physical_caps"),
            physical_bridge: pipeline("physical_bridge"),
            filter: pipeline("filter_caps"),
            contain_slosh: pipeline("contain_slosh"),
            measure: pipeline("measure_volume"),
            volume,
            heights,
        }
    }

    pub(crate) fn particle_projection(&self, queue: &w::Queue) {
        let mut columns = vec![[0f32; 2]; HEIGHT_COUNT as usize];
        columns[0][0] = -2.;
        queue.write_buffer(&self.columns, 0, bytemuck::cast_slice(&columns));
    }
    pub(crate) fn reset_columns(&self, queue: &w::Queue, empty: bool) {
        if empty {
            let mut columns = vec![[0f32; 2]; HEIGHT_COUNT as usize];
            columns[0][0] = -1.;
            queue.write_buffer(&self.columns, 0, bytemuck::cast_slice(&columns));
        } else {
            queue.write_buffer(&self.columns, 0, bytemuck::cast_slice(&self.solid_columns));
        }
    }

    pub(crate) fn measure_volume(&self, encoder: &mut w::CommandEncoder) {
        let mut pass = encoder.begin_compute_pass(&Default::default());
        pass.set_pipeline(&self.measure);
        pass.set_bind_group(0, &self.group, &[]);
        pass.dispatch_workgroups(1, 1, 1);
    }

    pub(crate) fn encode(&self, encoder: &mut w::CommandEncoder, particles: u32) {
        self.encode_field(encoder, particles, false);
    }
    pub(crate) fn encode_slosh(&self, encoder: &mut w::CommandEncoder, particles: u32) {
        self.encode(encoder, particles);
        let mut pass = encoder.begin_compute_pass(&Default::default());
        pass.set_pipeline(&self.contain_slosh);
        pass.set_bind_group(0, &self.group, &[]);
        pass.dispatch_workgroups(1, 1, 1);
    }

    pub(crate) fn encode_field(
        &self,
        encoder: &mut w::CommandEncoder,
        particles: u32,
        physical: bool,
    ) {
        let mut pass = encoder.begin_compute_pass(&w::ComputePassDescriptor {
            label: Some("Basin particle surface reconstruction"),
            timestamp_writes: None,
        });
        pass.set_bind_group(0, &self.group, &[]);
        let field_groups = HEIGHT_COUNT.div_ceil(WORKGROUP);
        pass.set_pipeline(&self.clear);
        pass.dispatch_workgroups(field_groups, 1, 1);
        pass.set_pipeline(if physical {
            &self.physical_caps
        } else {
            &self.splat
        });
        pass.dispatch_workgroups(particles.div_ceil(WORKGROUP), 1, 1);
        pass.set_pipeline(if physical {
            &self.physical_bridge
        } else {
            &self.bridge
        });
        pass.dispatch_workgroups(field_groups, 1, 1);
        pass.set_pipeline(&self.filter);
        pass.dispatch_workgroups(field_groups, 1, 1);
    }
}

fn storage_entry(
    binding: u32,
    visibility: w::ShaderStages,
    read_only: bool,
) -> w::BindGroupLayoutEntry {
    w::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: w::BindingType::Buffer {
            ty: w::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn make_group(
    device: &w::Device,
    layout: &w::BindGroupLayout,
    buffers: &[&w::Buffer],
) -> w::BindGroup {
    let entries: Vec<_> = buffers
        .iter()
        .enumerate()
        .map(|(binding, buffer)| w::BindGroupEntry {
            binding: binding as u32,
            resource: buffer.as_entire_binding(),
        })
        .collect();
    device.create_bind_group(&w::BindGroupDescriptor {
        label: None,
        layout,
        entries: &entries,
    })
}

impl Gpu {
    pub async fn new(
        instance: w::Instance,
        surface: w::Surface<'static>,
        mesh: &[[f32; 10]],
    ) -> Result<Self, String> {
        let adapter = instance
            .request_adapter(&w::RequestAdapterOptions {
                compatible_surface: Some(&surface),
                power_preference: w::PowerPreference::HighPerformance,
                force_fallback_adapter: false,
                ..Default::default()
            })
            .await
            .map_err(|e| e.to_string())?;
        let info = adapter.get_info();
        if info.device_type == w::DeviceType::Cpu {
            return Err("Adaptateur logiciel".into());
        }
        let (device, queue) = adapter
            .request_device(&w::DeviceDescriptor {
                label: Some("Bassin"),
                ..Default::default()
            })
            .await
            .map_err(|e| e.to_string())?;
        let mut config = surface
            .get_default_config(&adapter, 1, 1)
            .ok_or("Surface incompatible")?;
        let view_format = config.format.add_srgb_suffix();
        if view_format != config.format {
            config.view_formats.push(view_format);
        }
        let scope = device.push_error_scope(w::ErrorFilter::Validation);
        let physics = Physics::new(&device, mesh);
        let bottle = Physics::bottle(&device, mesh);
        let acceleration = DuckBvh::new(mesh);
        let gpu_storage = |label, contents| {
            device.create_buffer_init(&w::util::BufferInitDescriptor {
                label: Some(label),
                contents,
                usage: w::BufferUsages::STORAGE,
            })
        };
        let nodes = gpu_storage("Basin duck BVH", bytemuck::cast_slice(&acceleration.nodes));
        let triangles = gpu_storage(
            "Basin duck triangles",
            bytemuck::cast_slice(&acceleration.triangles),
        );
        let uniform = device.create_buffer(&w::BufferDescriptor {
            label: Some("Basin camera and scene"),
            size: 224,
            usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let fragment = w::ShaderStages::FRAGMENT;
        let resources = device.create_bind_group_layout(&w::BindGroupLayoutDescriptor {
            label: Some("Basin ray tracing resources"),
            entries: &[
                w::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: fragment,
                    ty: w::BindingType::Buffer {
                        ty: w::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                storage_entry(1, fragment, true),
                storage_entry(2, fragment, true),
                storage_entry(3, fragment, true),
                storage_entry(4, fragment, true),
            ],
        });
        let render_group = make_group(
            &device,
            &resources,
            &[
                &uniform,
                &nodes,
                &triangles,
                &physics.heightfield.heights,
                &bottle.heightfield.heights,
            ],
        );
        let layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: Some("Basin ray tracing layout"),
            bind_group_layouts: &[Some(&resources)],
            immediate_size: 0,
        });
        let shader = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("Basin optical transport"),
            source: w::ShaderSource::Wgsl(include_str!("basin.wgsl").into()),
        });
        let render = device.create_render_pipeline(&w::RenderPipelineDescriptor {
            label: Some("Basin optical transport"),
            layout: Some(&layout),
            vertex: w::VertexState {
                module: &shader,
                entry_point: Some("fullscreen"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(w::FragmentState {
                module: &shader,
                entry_point: Some("shade"),
                compilation_options: Default::default(),
                targets: &[Some(w::ColorTargetState {
                    format: view_format,
                    blend: None,
                    write_mask: w::ColorWrites::ALL,
                })],
            }),
            primitive: Default::default(),
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        if let Some(error) = scope.pop().await {
            return Err(format!("Initialisation du bassin GPU — {error}"));
        }
        let name = format!("{:?} {}", info.backend, info.name);
        Ok(Self {
            surface,
            config,
            device,
            queue,
            uniform,
            render_group,
            render,
            physics,
            bottle,
            last_ticks: None,
            reset_epoch: 0,
            simulated_steps: 0,
            adapter: name,
            gauges: None,
        })
    }

    fn advance_water(&mut self, encoder: &mut w::CommandEncoder, strength: u8, steps: u32) {
        if strength > 0 {
            let speed = strength as f32 * 0.4;
            self.physics.disturb(
                &self.device,
                encoder,
                [0.87, 0.44],
                [0.46 * speed, speed, -0.31 * speed],
                0.48,
            );
        }
        if let Some(gauges) = &self.gauges {
            let end = self
                .simulated_steps
                .saturating_add(steps)
                .min(crate::slosh::LAST_STEP);
            for i in self.simulated_steps..end {
                self.physics.roll_step(encoder, &gauges.motion, i);
                gauges.capture(encoder, &self.physics, i + 1);
            }
            self.simulated_steps = end;
        } else {
            self.physics.encode(encoder, steps);
            self.simulated_steps = self.simulated_steps.wrapping_add(steps);
        }
    }

    pub fn simulated_steps(&self) -> u32 {
        self.simulated_steps
    }

    pub fn draw(&mut self, scene: &mut Scene, width: u32, height: u32) -> Result<bool, String> {
        if width == 0 || height == 0 {
            return Ok(false);
        }
        if self.config.width != width || self.config.height != height || self.last_ticks.is_none() {
            self.config.width = width;
            self.config.height = height;
            self.surface.configure(&self.device, &self.config);
        }
        let frame = match self.surface.get_current_texture() {
            w::CurrentSurfaceTexture::Success(f) | w::CurrentSurfaceTexture::Suboptimal(f) => f,
            w::CurrentSurfaceTexture::Lost | w::CurrentSurfaceTexture::Outdated => {
                self.config.width = 0;
                return Ok(false);
            }
            w::CurrentSurfaceTexture::Timeout | w::CurrentSurfaceTexture::Occluded => {
                return Ok(false);
            }
            other => return Err(format!("Surface GPU: {other:?}")),
        };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let reset = self.reset_epoch != scene.reset_epoch;
        let initial = self.last_ticks.is_none();
        if reset {
            if scene.bottle {
                self.bottle.refill(&self.queue);
            }
            self.physics.reset_mode(&self.queue, scene.slosh);
            self.gauges = scene.slosh.then(|| crate::slosh::Gauges::new(&self.device));
            if let Some(g) = &self.gauges {
                g.capture(&mut encoder, &self.physics, 0);
            }
            self.reset_epoch = scene.reset_epoch;
            self.simulated_steps = 0;
        }
        let prior = if reset {
            0
        } else {
            self.last_ticks.unwrap_or(scene.ticks)
        };
        // Bound wall-clock catch-up. Manual ticks keep their exact order, including
        // the impulse queued before each tick, even if the surface was unavailable.
        let manual_count = scene.manual_ticks.len().min(MAX_CATCHUP_TICKS as usize);
        for strength in scene.manual_ticks.drain(..manual_count) {
            self.advance_water(&mut encoder, strength, 2);
        }
        let realtime_budget = MAX_CATCHUP_TICKS - manual_count as u32;
        let ticks = scene.ticks.wrapping_sub(prior).min(realtime_budget);
        if ticks > 0 && !scene.bottle {
            self.advance_water(
                &mut encoder,
                std::mem::take(&mut scene.pending_strength),
                2 * ticks,
            );
        }
        if scene.bottle {
            self.bottle.bottle_pose(&self.queue, scene.bottle_angle);
            self.bottle.encode(&mut encoder, 2 * ticks);
            self.simulated_steps += 2 * ticks;
            self.bottle
                .heightfield
                .encode(&mut encoder, self.bottle.count);
        }
        let steps = 2 * (ticks + manual_count as u32);
        if scene.slosh && self.simulated_steps == crate::slosh::LAST_STEP {
            scene.paused = true;
        }
        self.last_ticks = Some(if realtime_budget > 0 {
            scene.ticks
        } else {
            prior
        });
        if !scene.bottle && (initial || reset || steps > 0) {
            let field = &self.physics.heightfield;
            if scene.slosh {
                field.encode_slosh(&mut encoder, self.physics.count);
            } else {
                field.encode(&mut encoder, self.physics.count);
            }
        }
        let mut data = [0f32; 56];
        let model = scene.duck_model();
        let angle = if scene.slosh {
            crate::slosh::motion(self.simulated_steps as f32 / 120.).0
        } else {
            0.
        };
        let pivot = glam::Vec3::Y * -0.48;
        let rotation = glam::Mat4::from_translation(pivot)
            * glam::Mat4::from_rotation_z(angle)
            * glam::Mat4::from_translation(-pivot);
        data[..16].copy_from_slice(
            &(scene.projection(width as f32 / height as f32) * rotation)
                .inverse()
                .to_cols_array(),
        );
        data[16..32].copy_from_slice(&model.to_cols_array());
        data[32..48].copy_from_slice(&model.inverse().to_cols_array());
        data[48..51].copy_from_slice(&rotation.inverse().transform_point3(scene.eye()).to_array());
        data[51] = f32::from_bits(self.simulated_steps());
        let visual_flags = (if scene.invisible_walls { 1.0 } else { 0.0 })
            + (if scene.sunset { 2.0 } else { 0.0 });
        data[52..].copy_from_slice(&[
            visual_flags,
            if scene.slosh {
                -1.
            } else {
                f32::from(scene.selected as u8)
            },
            width as f32,
            height as f32,
        ]);
        if scene.bottle {
            data[48] = scene.bottle_angle;
            data[49] = f32::from(scene.tilt).to_radians();
            data[53] = 2.;
        }
        self.queue
            .write_buffer(&self.uniform, 0, bytemuck::cast_slice(&data));
        let view = frame.texture.create_view(&w::TextureViewDescriptor {
            format: Some(self.config.format.add_srgb_suffix()),
            ..Default::default()
        });
        {
            let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
                label: Some("Basin optical transport"),
                color_attachments: &[Some(w::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    depth_slice: None,
                    ops: w::Operations {
                        load: w::LoadOp::Clear(w::Color::BLACK),
                        store: w::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(&self.render);
            pass.set_bind_group(0, &self.render_group, &[]);
            pass.draw(0..3, 0..1);
        }
        let mut read = None;
        if let Some(g) = &mut self.gauges {
            g.poll(&self.device)?;
            read = g.copy(&mut encoder, self.simulated_steps);
        }
        self.queue.submit([encoder.finish()]);
        if let (Some(g), Some(n)) = (&mut self.gauges, read) {
            g.map(n);
        }
        self.queue.present(frame);
        Ok(true)
    }
}
