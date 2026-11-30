#[cfg(target_os = "linux")]
fn main() {
    if std::env::args().nth(1).as_deref() == Some("--replay") {
        println!("{}", water_basin::replay());
    } else {
        water_basin::run();
    }
}
#[cfg(not(target_os = "linux"))]
fn main() {}
