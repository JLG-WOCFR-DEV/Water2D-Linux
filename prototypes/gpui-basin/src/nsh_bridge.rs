//! Native Shell (NSH) cross-platform command & state bridge for Water2D.
//!
//! Provides a strict JSON host-channel contract shared between:
//! - Desktop `nsh-platform-gpui` (running on GPUI Fast + GPUI Kit + wgpu Vulkan), and
//! - Web `nsh-platform-web` / browser UI (DOM + WebGPU).

use serde::{Deserialize, Serialize};

use crate::scene::{Command, Scene};

/// Host command emitted by an NSH UI layer (TSX/Rust on Web or GPUI Fast).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum NshWaterCommand {
    TogglePause,
    SingleStep,
    ToggleInvisibleWalls,
    ToggleAmbiance,
    Splash,
    ResetWater,
    Dive,
    ToggleSlosh,
    ReplaySlosh,
    ToggleBottle,
    Waves { delta: i8 },
    Orbit { delta: i8 },
    Tilt { delta: i8 },
    Upright,
}

impl From<NshWaterCommand> for Command {
    fn from(value: NshWaterCommand) -> Self {
        match value {
            NshWaterCommand::TogglePause => Command::TogglePause,
            NshWaterCommand::SingleStep => Command::SingleStep,
            NshWaterCommand::ToggleInvisibleWalls => Command::ToggleInvisibleWalls,
            NshWaterCommand::ToggleAmbiance => Command::ToggleAmbiance,
            NshWaterCommand::Splash => Command::Splash,
            NshWaterCommand::ResetWater => Command::ResetWater,
            NshWaterCommand::Dive => Command::Dive,
            NshWaterCommand::ToggleSlosh => Command::Slosh,
            NshWaterCommand::ReplaySlosh => Command::ReplaySlosh,
            NshWaterCommand::ToggleBottle => Command::Bottle,
            NshWaterCommand::Waves { delta } => Command::Waves(delta),
            NshWaterCommand::Orbit { delta } => Command::Orbit(delta),
            NshWaterCommand::Tilt { delta } => Command::Tilt(delta),
            NshWaterCommand::Upright => Command::Upright,
        }
    }
}

/// Read-only state snapshot pushed back to NSH views over `nsh/host`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NshWaterSnapshot {
    pub runtime: String,
    pub paused: bool,
    pub invisible_walls: bool,
    pub sunset: bool,
    pub underwater: bool,
    pub slosh: bool,
    pub bottle: bool,
    pub waves: i8,
    pub orbit: i16,
    pub tilt: i16,
    pub selected: bool,
    pub ticks: u32,
}

impl NshWaterSnapshot {
    pub fn from_scene(scene: &Scene) -> Self {
        Self {
            runtime: if cfg!(feature = "gpui-fast") {
                "gpui-fast+wgpu".to_string()
            } else {
                "gpui+wgpu".to_string()
            },
            paused: scene.paused,
            invisible_walls: scene.invisible_walls,
            sunset: scene.sunset,
            underwater: scene.underwater,
            slosh: scene.slosh,
            bottle: scene.bottle,
            waves: scene.waves,
            orbit: scene.orbit,
            tilt: scene.tilt,
            selected: scene.selected,
            ticks: scene.ticks,
        }
    }
}

/// Applies a JSON-encoded NSH command to the Rust simulation scene and returns
/// the updated JSON snapshot.
pub fn dispatch_json(scene: &mut Scene, payload: &str) -> Result<String, String> {
    let cmd: NshWaterCommand = serde_json::from_str(payload).map_err(|e| e.to_string())?;
    scene.apply(cmd.into());
    serde_json::to_string(&NshWaterSnapshot::from_scene(scene)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nsh_json_roundtrip_toggles_invisible_walls_and_ambiance() {
        let mut scene = Scene::new();
        let out = dispatch_json(&mut scene, r#"{"type":"toggle-invisible-walls"}"#).unwrap();
        let snap: NshWaterSnapshot = serde_json::from_str(&out).unwrap();
        assert!(snap.invisible_walls);
        assert!(!snap.sunset);
        assert_eq!(snap.runtime, "gpui-fast+wgpu");

        let out2 = dispatch_json(&mut scene, r#"{"type":"toggle-ambiance"}"#).unwrap();
        let snap2: NshWaterSnapshot = serde_json::from_str(&out2).unwrap();
        assert!(snap2.invisible_walls);
        assert!(snap2.sunset);
    }
}
