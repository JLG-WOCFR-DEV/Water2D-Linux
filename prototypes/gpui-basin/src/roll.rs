pub const LAST_STEP: u32 = 1440;
pub const HZ: f32 = 0.3542;
pub const RELEASE: f32 = 3. / HZ;

pub fn motion(t: f32) -> (f32, [f32; 4]) {
    if t >= RELEASE {
        return (0., [0.; 4]);
    }
    let w = std::f32::consts::TAU * HZ;
    let k = std::f32::consts::TAU / RELEASE;
    let (sn, cs) = (w * t).sin_cos();
    let (sk, ck) = (k * t).sin_cos();
    let envelope = (1. - ck) * 0.5;
    let amp = 2_f32.to_radians();
    let angle = amp * envelope * sn;
    let speed = amp * (envelope * w * cs + 0.5 * k * sk * sn);
    let acc = amp * ((0.5 * k * k * ck - envelope * w * w) * sn + k * sk * w * cs);
    (angle, [angle.sin(), angle.cos() - 1., speed, acc])
}
