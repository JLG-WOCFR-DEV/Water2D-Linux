#[path = "src/roll.rs"]
mod roll;

fn main() {
    println!("cargo:rerun-if-changed=src/roll.rs");
    // Both targets embed the host-generated forcing. Small differences between
    // native and wasm trigonometry would otherwise perturb the particle paths.
    let mut bytes = Vec::with_capacity(roll::LAST_STEP as usize * 16);
    for step in 0..roll::LAST_STEP {
        let midpoint = (step as f32 + 0.5) / 120.;
        for component in roll::motion(midpoint).1 {
            bytes.extend(component.to_le_bytes());
        }
    }
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    std::fs::write(out.join("tank-motion.bin"), bytes).unwrap();
}
