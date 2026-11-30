//! Roll around the centre of the tank floor. A smooth envelope brings the tank
//! back to rest after three cycles. Physics and the camera use the same motion.
use gpui_kit::component::StyledExt;
use gpui_kit::*;
use std::sync::mpsc::{Receiver, channel};
use wgpu::{self as w, util::DeviceExt};

pub use crate::roll::{LAST_STEP, RELEASE, motion};
const STRIDE: u32 = 6;
const SAMPLES: usize = (LAST_STEP / STRIDE + 1) as usize;
const GAUGES: [u64; 2] = [28 * 81 + 8, 28 * 81 + 72];

pub struct Gauges {
    pub motion: w::Buffer,
    history: w::Buffer,
    staging: w::Buffer,
    pending: Option<(usize, Receiver<Result<(), w::BufferAsyncError>>)>,
    pub samples: Vec<[f32; 2]>,
    pub updated: bool,
}
impl Gauges {
    pub fn new(device: &w::Device) -> Self {
        let buffer = |label, usage| {
            device.create_buffer(&w::BufferDescriptor {
                label: Some(label),
                size: (SAMPLES * 8) as u64,
                usage,
                mapped_at_creation: false,
            })
        };
        Self {
            motion: device.create_buffer_init(&w::util::BufferInitDescriptor {
                label: Some("Tank roll motion"),
                usage: w::BufferUsages::COPY_SRC,
                contents: include_bytes!(concat!(env!("OUT_DIR"), "/tank-motion.bin")),
            }),
            history: buffer(
                "Tank gauge history",
                w::BufferUsages::COPY_SRC | w::BufferUsages::COPY_DST,
            ),
            staging: buffer(
                "Tank gauge readback",
                w::BufferUsages::MAP_READ | w::BufferUsages::COPY_DST,
            ),
            pending: None,
            samples: vec![],
            updated: false,
        }
    }
    pub fn capture(
        &self,
        enc: &mut w::CommandEncoder,
        physics: &crate::physics::Physics,
        step: u32,
    ) {
        if !step.is_multiple_of(STRIDE) {
            return;
        }
        physics.heightfield.encode_slosh(enc, physics.count);
        for (side, node) in GAUGES.into_iter().enumerate() {
            enc.copy_buffer_to_buffer(
                &physics.heightfield.heights,
                node * 4,
                &self.history,
                u64::from(step / STRIDE) * 8 + side as u64 * 4,
                4,
            );
        }
    }
    pub fn pending(&self) -> bool {
        self.pending.is_some()
    }
    pub fn poll(&mut self, device: &w::Device) -> Result<(), String> {
        self.updated = false;
        if let Some((count, rx)) = &self.pending {
            #[cfg(target_os = "linux")]
            device.poll(w::PollType::Poll).map_err(|e| e.to_string())?;
            let _ = device;
            match rx.try_recv() {
                Ok(result) => {
                    result.map_err(|e| e.to_string())?;
                    let view = self
                        .staging
                        .get_mapped_range(..(*count * 8) as u64)
                        .map_err(|e| e.to_string())?;
                    self.samples = bytemuck::cast_slice(&view).to_vec();
                    drop(view);
                    self.staging.unmap();
                    self.pending = None;
                    self.updated = true;
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => (),
                Err(e) => return Err(e.to_string()),
            }
        }
        Ok(())
    }
    pub fn copy(&self, enc: &mut w::CommandEncoder, step: u32) -> Option<usize> {
        let count = (step / STRIDE + 1) as usize;
        if self.pending() || count <= self.samples.len() {
            return None;
        }
        enc.copy_buffer_to_buffer(&self.history, 0, &self.staging, 0, (count * 8) as u64);
        Some(count)
    }
    pub fn map(&mut self, count: usize) {
        let (tx, rx) = channel();
        self.staging
            .map_async(w::MapMode::Read, ..(count * 8) as u64, move |r| {
                let _ = tx.send(r);
            });
        self.pending = Some((count, rx));
    }
}

const LEFT: u32 = 0x63dfd4;
const RIGHT: u32 = 0xffb76b;
pub fn laboratory() -> Vec<[f32; 2]> {
    include_str!("../data/bernardo-nobody-2deg.csv")
        .lines()
        .skip(1)
        .map(|line| {
            let mut cols = line
                .split(',')
                .skip(1)
                .map(|v| v.parse().expect("laboratory height"));
            [cols.next().unwrap(), cols.next().unwrap()]
        })
        .collect()
}

pub fn chart(samples: Vec<[f32; 2]>, lab: &[[f32; 2]]) -> impl IntoElement {
    fn plot(data: Vec<[f32; 2]>, range: f32, now: f32) -> impl IntoElement {
        canvas(
            |_, _, _| (),
            move |b, _, window, _| {
                let pos = |x: f32, y: f32| {
                    point(
                        b.origin.x + b.size.width * x,
                        b.origin.y + b.size.height * (0.5 - 0.48 * y / range),
                    )
                };
                let line = |points: Vec<Point<Pixels>>, width: f32| {
                    let mut path = PathBuilder::stroke(px(width));
                    if let Some((a, rest)) = points.split_first() {
                        path.move_to(*a);
                        for &p in rest {
                            path.line_to(p);
                        }
                    }
                    path.build().ok()
                };
                for x in [0., 0.25, 0.5, 0.75, 1.] {
                    if let Some(path) = line(vec![pos(x, -range), pos(x, range)], 1.) {
                        window.paint_path(path, rgb(0x28474d));
                    }
                }
                if let Some(path) = line(vec![pos(0., 0.), pos(1., 0.)], 1.) {
                    window.paint_path(path, rgb(0x466169));
                }
                if let Some(path) = line(vec![pos(now, -range), pos(now, range)], 1.) {
                    window.paint_path(path, rgb(0x8aa0aa));
                }
                for (side, color) in [LEFT, RIGHT].into_iter().enumerate() {
                    if data.len() < 2 {
                        continue;
                    }
                    let points = data
                        .iter()
                        .enumerate()
                        .map(|(i, p)| pos(i as f32 / 240., p[side] - data[0][side]))
                        .collect();
                    if let Some(path) = line(points, 1.8) {
                        window.paint_path(path, rgb(color));
                    }
                }
            },
        )
        .w_full()
        .h(px(54.))
    }
    let scale = |s: &[[f32; 2]], min: f32| {
        s.iter()
            .flat_map(|p| [(p[0] - s[0][0]).abs(), (p[1] - s[0][1]).abs()])
            .fold(min, f32::max)
    };
    let now = samples.len().saturating_sub(1) as f32 / (SAMPLES - 1) as f32;
    let range = (scale(&samples, 0.10) * 10.).ceil() / 10.;
    let lab_range = scale(lab, 20.).ceil();
    div()
        .v_flex()
        .bg(rgb(0x11262d))
        .text_color(rgb(0xc6dbdb))
        .px_4()
        .py_2()
        .text_xs()
        .child(format!(
            "Variation de hauteur · simulation de -{range:.1} à +{range:.1} unité"
        ))
        .child(plot(samples, range, now))
        .child(format!(
            "Laboratoire · Bernardo & Brito · de -{lab_range:.0} à +{lab_range:.0} px vidéo"
        ))
        .child(plot(lab.to_vec(), lab_range, now))
        .child(
            div()
                .h_flex()
                .justify_between()
                .children(["0 s", "3 s", "6 s", "9 s", "12 s"].map(|v| div().child(v))),
        )
}
