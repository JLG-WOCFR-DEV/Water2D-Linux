//! Parses and validates every `.wgsl` of a folder with Naga, the WGSL compiler of Firefox and wgpu. No GPU needed.
//! No optional capability is granted: the app must run on a plain WebGPU device.
use naga::valid::{Capabilities, ValidationFlags, Validator};
use std::{fs, path::Path, process::ExitCode};

fn check(source: &str, name: &str) -> Result<Vec<String>, String> {
    let module =
        naga::front::wgsl::parse_str(source).map_err(|e| e.emit_to_string_with_path(source, name))?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map_err(|e| e.emit_to_string_with_path(source, name))?;
    Ok(module.entry_points.iter().map(|e| e.name.clone()).collect())
}

fn main() -> ExitCode {
    let Some(folder) = std::env::args().nth(1) else {
        eprintln!("usage: water-naga <folder of .wgsl>");
        return ExitCode::FAILURE;
    };
    let mut files: Vec<_> = fs::read_dir(Path::new(&folder))
        .expect("readable folder")
        .map(|entry| entry.expect("readable entry").path())
        .filter(|path| path.extension().is_some_and(|e| e == "wgsl"))
        .collect();
    files.sort();
    let (mut failed, mut entries) = (0, 0);
    for path in &files {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let source = fs::read_to_string(path).expect("UTF-8 shader");
        match check(&source, &name) {
            Ok(names) => {
                entries += names.len();
                println!("ok   {name} ({} entry points)", names.len());
            }
            Err(message) => {
                failed += 1;
                println!("FAIL {name}\n{message}");
            }
        }
    }
    println!("naga: {}/{} modules valid, {entries} entry points", files.len() - failed, files.len());
    if failed > 0 || files.is_empty() { ExitCode::FAILURE } else { ExitCode::SUCCESS }
}

#[cfg(test)]
mod tests {
    use super::check;

    #[test]
    fn accepts_a_valid_module() {
        assert_eq!(check("@compute @workgroup_size(1) fn main() {}", "t"), Ok(vec!["main".into()]));
    }
    #[test]
    fn refuses_syntax_type_and_binding_errors() {
        for source in [
            "fn main( {}",
            "fn f() -> u32 { return 1.5; }",
            "@group(0) @binding(0) var<uniform> a: vec4f; @group(0) @binding(0) var<uniform> b: vec4f;
             @compute @workgroup_size(1) fn main() { _ = a.x + b.x; }",
        ] {
            assert!(check(source, "t").is_err(), "accepted: {source}");
        }
    }
}
