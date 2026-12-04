#[cfg(target_os = "linux")]
fn main() {
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("--replay") => {
            println!("{}", water_basin::replay());
        }
        Some("--nsh-smoke") => match water_basin::nsh_bridge::nsh_smoke_sequence() {
            Ok(json) => println!("{json}"),
            Err(err) => {
                eprintln!("nsh-smoke error: {err}");
                std::process::exit(1);
            }
        },
        Some("--nsh-dispatch") => {
            let payload = args.next().unwrap_or_else(|| {
                eprintln!("usage: water-basin --nsh-dispatch '<json>'");
                std::process::exit(2);
            });
            match water_basin::nsh_bridge::dispatch_single_json(&payload) {
                Ok(json) => println!("{json}"),
                Err(err) => {
                    eprintln!("nsh-dispatch error: {err}");
                    std::process::exit(1);
                }
            }
        }
        _ => {
            water_basin::run();
        }
    }
}
#[cfg(not(target_os = "linux"))]
fn main() {}
