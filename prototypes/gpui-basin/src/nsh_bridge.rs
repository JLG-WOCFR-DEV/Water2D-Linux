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

/// Canonical NSH host-channel & native component name for Water2D.
pub const NSH_COMPONENT_NAME: &str = "water-basin";

/// Validates an NSH host-channel message name via `nsh-core` when enabled.
pub fn validate_channel_name(name: &str) -> Result<(), String> {
    #[cfg(feature = "nsh-gpui")]
    {
        nsh_core::host_channel::check_name(name)
    }
    #[cfg(not(feature = "nsh-gpui"))]
    {
        if name.is_empty() || name.len() > 256 {
            Err("invalid NSH channel name".to_string())
        } else {
            Ok(())
        }
    }
}

/// Applies a JSON-encoded NSH command to the Rust simulation scene and returns
/// the updated JSON snapshot.
pub fn dispatch_json(scene: &mut Scene, payload: &str) -> Result<String, String> {
    validate_channel_name(NSH_COMPONENT_NAME)?;
    let cmd: NshWaterCommand = serde_json::from_str(payload).map_err(|e| e.to_string())?;
    scene.apply(cmd.into());
    serde_json::to_string(&NshWaterSnapshot::from_scene(scene)).map_err(|e| e.to_string())
}

/// Applies a single JSON-encoded NSH command to a fresh `Scene` and returns
/// the resulting snapshot JSON (used by CLI `--nsh-dispatch`).
pub fn dispatch_single_json(payload: &str) -> Result<String, String> {
    let mut scene = Scene::new();
    dispatch_json(&mut scene, payload)
}

/// Runs a deterministic NSH command roundtrip smoke sequence on a fresh `Scene`
/// and returns the final serialized `NshWaterSnapshot`.
pub fn nsh_smoke_sequence() -> Result<String, String> {
    let mut scene = Scene::new();
    for payload in [
        r#"{"type":"toggle-invisible-walls"}"#,
        r#"{"type":"toggle-ambiance"}"#,
        r#"{"type":"splash"}"#,
    ] {
        let _ = dispatch_json(&mut scene, payload)?;
    }
    scene.advance(1);
    let _ = dispatch_json(&mut scene, r#"{"type":"toggle-pause"}"#)?;
    let _ = dispatch_json(&mut scene, r#"{"type":"single-step"}"#)?;
    serde_json::to_string_pretty(&NshWaterSnapshot::from_scene(&scene))
        .map_err(|e| e.to_string())
}

/// Native Shell (`nsh-platform-gpui`) component host running on GPUI Fast.
///
/// Any `nsh-platform-gpui` shell can register `"water-basin"` via
/// [`register_water_basin_component`] or build ready-to-use [`nsh_app_options`].
#[cfg(all(
    feature = "nsh-gpui",
    any(target_os = "linux", target_os = "macos", windows)
))]
pub mod gpui_host {
    use nsh_platform_gpui::{
        AppOptions, ComponentContext, Components, NativeComponent,
        gpui::{
            AnyElement, App, InteractiveElement, IntoElement, ParentElement,
            StatefulInteractiveElement, Styled, Window, div, px, rgb,
        },
    };
    use serde_json::Value as JsonValue;

    use super::{NSH_COMPONENT_NAME, NshWaterCommand, NshWaterSnapshot};
    use crate::scene::{Command, Scene};

    /// GPUI Fast `NativeComponent` embedding the Water2D scene state & quick controls
    /// directly inside an NSH surface layout.
    pub struct WaterBasinNativeComponent {
        cx: ComponentContext,
        scene: Scene,
    }

    impl WaterBasinNativeComponent {
        pub fn new(cx: ComponentContext) -> Self {
            Self {
                cx,
                scene: Scene::new(),
            }
        }

        fn emit_snapshot(&self) {
            if let Ok(val) = serde_json::to_value(NshWaterSnapshot::from_scene(&self.scene)) {
                self.cx.emit("snapshot", val);
            }
        }
    }

    impl NativeComponent for WaterBasinNativeComponent {
        fn render(&mut self, _window: &mut Window, _cx: &mut App) -> Option<AnyElement> {
            let invisible = self.scene.invisible_walls;
            let sunset = self.scene.sunset;
            let paused = self.scene.paused;
            let context_wall = self.cx.clone();
            let context_amb = self.cx.clone();

            Some(
                div()
                    .id("nsh-water-basin")
                    .size_full()
                    .flex()
                    .flex_col()
                    .gap(px(8.0))
                    .p(px(12.0))
                    .bg(rgb(0x0c141d))
                    .text_color(rgb(0xe8f1f8))
                    .child(format!(
                        "Water2D NSH · GPUI Fast + wgpu | {} | {}",
                        if invisible { "Mur invisible" } else { "Aquarium" },
                        if sunset { "Coucher" } else { "Jour" }
                    ))
                    .child(
                        div()
                            .flex()
                            .flex_row()
                            .gap(px(8.0))
                            .child(
                                div()
                                    .id("nsh-btn-wall")
                                    .px(px(10.0))
                                    .py(px(6.0))
                                    .rounded(px(999.0))
                                    .bg(if invisible { rgb(0x164e63) } else { rgb(0x1e293b) })
                                    .child("Mur invisible")
                                    .on_click(move |_, _, _| {
                                        context_wall.emit(
                                            "command",
                                            serde_json::json!({ "type": "toggle-invisible-walls" }),
                                        );
                                    }),
                            )
                            .child(
                                div()
                                    .id("nsh-btn-ambiance")
                                    .px(px(10.0))
                                    .py(px(6.0))
                                    .rounded(px(999.0))
                                    .bg(if sunset { rgb(0x7c2d12) } else { rgb(0x1e293b) })
                                    .child(if sunset { "Coucher" } else { "Jour" })
                                    .on_click(move |_, _, _| {
                                        context_amb.emit(
                                            "command",
                                            serde_json::json!({ "type": "toggle-ambiance" }),
                                        );
                                    }),
                            )
                            .child(
                                div()
                                    .id("nsh-status-pill")
                                    .px(px(10.0))
                                    .py(px(6.0))
                                    .rounded(px(999.0))
                                    .bg(rgb(0x17202b))
                                    .child(if paused { "Pause" } else { "Actif" }),
                            ),
                    )
                    .into_any_element(),
            )
        }

        fn set_prop(
            &mut self,
            name: &str,
            value: Option<&JsonValue>,
            _window: &mut Window,
            _cx: &mut App,
        ) {
            match name {
                "invisibleWalls" => {
                    if let Some(flag) = value.and_then(|v| v.as_bool()) {
                        self.scene.invisible_walls = flag;
                    }
                }
                "sunset" => {
                    if let Some(flag) = value.and_then(|v| v.as_bool()) {
                        self.scene.sunset = flag;
                    }
                }
                "paused" => {
                    if let Some(flag) = value.and_then(|v| v.as_bool()) {
                        self.scene.paused = flag;
                    }
                }
                _ => {}
            }
            self.cx.redraw();
            self.emit_snapshot();
        }

        fn command(
            &mut self,
            name: &str,
            args: &JsonValue,
            _window: &mut Window,
            _cx: &mut App,
        ) {
            let cmd = match name {
                "toggle-invisible-walls" => Some(Command::ToggleInvisibleWalls),
                "toggle-ambiance" => Some(Command::ToggleAmbiance),
                "toggle-pause" => Some(Command::TogglePause),
                "single-step" => Some(Command::SingleStep),
                "splash" => Some(Command::Splash),
                "reset-water" => Some(Command::ResetWater),
                "dispatch" => serde_json::from_value::<NshWaterCommand>(args.clone())
                    .ok()
                    .map(Into::into),
                _ => None,
            };
            if let Some(cmd) = cmd {
                self.scene.apply(cmd);
                self.cx.redraw();
                self.emit_snapshot();
            }
        }
    }

    /// Registers `"water-basin"` into an NSH `Components` registry.
    pub fn register_water_basin_component(components: &Components) {
        components.register(
            NSH_COMPONENT_NAME,
            std::rc::Rc::new(|cx| Box::new(WaterBasinNativeComponent::new(cx))),
        );
    }

    /// Builds `nsh_platform_gpui::AppOptions` pre-wired with the `"water-basin"` component.
    pub fn nsh_app_options() -> AppOptions {
        let options = AppOptions::default();
        register_water_basin_component(&options.components);
        options
    }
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

    #[test]
    fn nsh_smoke_sequence_advances_and_validates_channel() {
        let json = nsh_smoke_sequence().unwrap();
        let snap: NshWaterSnapshot = serde_json::from_str(&json).unwrap();
        assert!(snap.invisible_walls);
        assert!(snap.sunset);
        assert!(snap.ticks >= 1);
    }

    #[cfg(all(
        feature = "nsh-gpui",
        any(target_os = "linux", target_os = "macos", windows)
    ))]
    #[test]
    fn nsh_gpui_host_registers_water_basin_component() {
        let opts = gpui_host::nsh_app_options();
        assert!(std::mem::size_of_val(&opts) > 0);
    }
}
