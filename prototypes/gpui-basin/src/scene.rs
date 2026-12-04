use std::collections::VecDeque;

use glam::{Mat4, Vec3, Vec4};

#[derive(Clone, Copy, Debug)]
pub enum Command {
    Pick(bool),
    TogglePause,
    SingleStep,
    Waves(i8),
    Orbit(i8),
    Dive,
    Splash,
    ResetWater,
    Slosh,
    ReplaySlosh,
    Bottle,
    Tilt(i8),
    Upright,
    ToggleInvisibleWalls,
    ToggleAmbiance,
}

#[derive(Default, Debug)]
pub struct Scene {
    pub selected: bool,
    pub paused: bool,
    pub waves: i8,
    pub orbit: i16,
    pub ticks: u32,
    pub underwater: bool,
    pub slosh: bool,
    pub bottle: bool,
    pub tilt: i16,
    pub bottle_angle: f32,
    pub invisible_walls: bool,
    pub sunset: bool,

    pub reset_epoch: u32,
    pub pending_strength: u8,
    pub manual_ticks: VecDeque<u8>,
}
impl Scene {
    pub fn new() -> Self {
        Self {
            waves: 2,
            ..Self::default()
        }
    }
    pub fn apply(&mut self, cmd: Command) {
        match cmd {
            Command::Bottle => {
                self.bottle = !self.bottle;
                self.tilt = 0;
                self.bottle_angle = 0.;

                self.paused = false;
                self.apply(Command::ResetWater);
            }
            Command::Tilt(delta) => self.tilt = (self.tilt + i16::from(delta)).clamp(-150, 150),
            Command::Upright => self.tilt = 0,
            Command::ToggleInvisibleWalls => self.invisible_walls = !self.invisible_walls,
            Command::ToggleAmbiance => self.sunset = !self.sunset,
            Command::Pick(value) => self.selected = value,
            Command::TogglePause => self.paused = !self.paused,
            Command::SingleStep => {
                if self.paused {
                    self.manual_ticks
                        .push_back(std::mem::take(&mut self.pending_strength));
                }
            }
            Command::Waves(delta) => self.waves = (self.waves + delta).clamp(0, 5),
            Command::Orbit(delta) => self.orbit = (self.orbit + delta as i16).rem_euclid(24),
            Command::Dive => self.underwater = !self.underwater,
            Command::Splash => {
                self.pending_strength = (self.pending_strength + self.waves as u8).min(5);
            }
            Command::ReplaySlosh => {
                self.apply(Command::ResetWater);
                self.paused = false;
            }
            Command::Slosh => {
                self.slosh = !self.slosh;
                self.selected = false;
                self.underwater = false;
                self.paused = false;
                self.apply(Command::ResetWater);
            }
            Command::ResetWater => {
                if self.bottle {
                    self.bottle_angle = 0.;
                    self.tilt = 0;
                }
                self.reset_epoch = self.reset_epoch.wrapping_add(1);
                self.pending_strength = 0;
                self.manual_ticks.clear();
                self.ticks = 0;
            }
        }
    }
    pub fn advance(&mut self, steps: u32) {
        if !self.paused {
            self.ticks = self.ticks.wrapping_add(steps);
            if self.bottle {
                let target = f32::from(self.tilt).to_radians();
                for _ in 0..steps.min(8) {
                    self.bottle_angle += (target - self.bottle_angle).clamp(-0.018, 0.018);
                }
            }
        }
    }
    pub fn eye(&self) -> Vec3 {
        let angle = 0.72 + std::f32::consts::TAU * self.orbit as f32 / 24.0;
        let (radius, height) = if self.underwater {
            (0.85, -0.39)
        } else {
            (6.4, 4.1)
        };
        Vec3::new(angle.sin() * radius, height, angle.cos() * radius)
    }
    pub fn projection(&self, aspect: f32) -> Mat4 {
        let (fov, aim_height): (f32, f32) = if self.underwater {
            (88., 0.18)
        } else {
            (40., 0.08)
        };
        Mat4::perspective_rh(fov.to_radians(), aspect, 0.025, 40.)
            * Mat4::look_at_rh(self.eye(), Vec3::Y * aim_height, Vec3::Y)
    }
    pub fn duck_model(&self) -> Mat4 {
        Mat4::from_translation(Vec3::Y * 0.09)
            * Mat4::from_rotation_y(-0.10)
            * Mat4::from_scale(Vec3::splat(0.52))
    }
    pub fn pick(&self, uv: [f32; 2], aspect: f32, vertices: &[[f32; 10]]) -> bool {
        let inv = self.projection(aspect).inverse();
        let p = inv * Vec4::new(2. * uv[0] - 1., 1. - 2. * uv[1], 0.5, 1.);
        let local = self.duck_model().inverse();
        let origin = local.transform_point3(self.eye());
        let dir = local
            .transform_vector3(p.truncate() / p.w - self.eye())
            .normalize();
        vertices.chunks_exact(3).any(|tri| {
            let pos = |i: usize| Vec3::from_slice(&tri[i][..3]);
            let a = pos(0);
            let e1 = pos(1) - a;
            let e2 = pos(2) - a;
            let h = dir.cross(e2);
            let det = e1.dot(h);
            if det.abs() < 1e-7 {
                return false;
            }
            let d = origin - a;
            let u = d.dot(h) / det;
            let q = d.cross(e1);
            let v = dir.dot(q) / det;
            u >= 0. && v >= 0. && u + v <= 1. && e2.dot(q) / det > 0.
        })
    }
}
pub fn duck_mesh() -> Vec<[f32; 10]> {
    let doc = gltf::Gltf::from_slice(include_bytes!(
        "../../../public/assets/canard/canard_vinyle.glb"
    ))
    .expect("GLB canard");
    fn visit(node: gltf::Node<'_>, parent: Mat4, blob: &[u8], out: &mut Vec<[f32; 10]>) {
        let m = parent * Mat4::from_cols_array_2d(&node.transform().matrix());
        let normal_matrix = m.inverse().transpose();
        if let Some(mesh) = node.mesh() {
            for prim in mesh.primitives() {
                let r = prim.reader(|_| Some(blob));
                let ps: Vec<_> = r.read_positions().unwrap().collect();
                let ns: Vec<_> = r.read_normals().unwrap().collect();
                let col = prim.material().pbr_metallic_roughness().base_color_factor();
                for index in r.read_indices().unwrap().into_u32() {
                    let p = m.transform_point3(ps[index as usize].into());
                    let n = normal_matrix
                        .transform_vector3(ns[index as usize].into())
                        .normalize();
                    out.push([p.x, p.y, p.z, n.x, n.y, n.z, col[0], col[1], col[2], 1.]);
                }
            }
        }
        for child in node.children() {
            visit(child, m, blob, out);
        }
    }
    let mut out = Vec::new();
    for n in doc.default_scene().unwrap().nodes() {
        visit(n, Mat4::IDENTITY, doc.blob.as_ref().unwrap(), &mut out);
    }
    out
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paused_water_can_step_reset_and_change_camera() {
        let mut s = Scene::new();
        s.apply(Command::SingleStep);
        assert_eq!(s.ticks, 0);
        s.apply(Command::TogglePause);
        s.apply(Command::Dive);
        assert!(s.eye().y > -0.48 && s.eye().y < 0.0);
        s.apply(Command::Splash);
        s.apply(Command::Waves(-2));
        s.apply(Command::Splash);
        assert_eq!(s.pending_strength, 2);
        s.apply(Command::SingleStep);
        s.apply(Command::Waves(5));
        for _ in 0..20 {
            s.apply(Command::Splash);
        }
        s.apply(Command::SingleStep);
        for _ in 0..4 {
            s.apply(Command::SingleStep);
        }
        s.advance(10);
        assert_eq!(s.ticks, 0);
        assert_eq!(
            s.manual_ticks.iter().copied().collect::<Vec<_>>(),
            [2, 5, 0, 0, 0, 0]
        );
        s.apply(Command::ResetWater);
        assert!(s.manual_ticks.is_empty());
        assert_eq!((s.reset_epoch, s.pending_strength, s.ticks), (1, 0, 0));
        assert!(s.paused && s.underwater);
    }
    #[test]
    fn selection_and_commands() {
        let mut s = Scene::new();
        let mesh = duck_mesh();
        assert!(s.pick([0.5, 0.5], 1.4, &mesh));
        assert!(!s.pick([0.04, 0.05], 1.4, &mesh));
        s.apply(Command::Pick(true));
        s.apply(Command::Waves(1));
        s.apply(Command::Orbit(-1));
        s.advance(1);
        s.apply(Command::TogglePause);
        s.advance(1);
        assert_eq!((s.selected, s.waves, s.orbit, s.ticks), (true, 3, 23, 1));
    }
}
