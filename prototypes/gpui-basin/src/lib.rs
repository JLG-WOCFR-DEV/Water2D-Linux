mod gpu;
mod host;
pub mod nsh_bridge;
mod physics;
mod roll;
mod scene;
mod slosh;

use gpui_kit::{
    component::{button::*, *},
    *,
};
use scene::{Command, Scene};
use std::{cell::RefCell, rc::Rc};
use web_time::Instant;

fn log(message: &str) {
    #[cfg(target_family = "wasm")]
    web_sys::console::log_1(&message.into());
    #[cfg(not(target_family = "wasm"))]
    println!("{message}");
}

enum Status {
    Loading,
    Ready(gpu::Gpu),
    Failed(String),
}
struct Basin {
    // The surface in Status must be dropped before the native host.
    status: Rc<RefCell<Status>>,
    host: Option<host::Host>,
    mesh: Rc<Vec<[f32; 10]>>,
    scene: Scene,
    lab: Vec<[f32; 2]>,
    bounds: Rc<RefCell<Bounds<Pixels>>>,
    last: Instant,
    fractional: f64,
    frame_pending: bool,
    revision: u64,
    settle_paused_frame: bool,
    frames: usize,
    timings: Vec<f32>,
}
impl Basin {
    fn new(window: &Window) -> Self {
        let mesh = Rc::new(scene::duck_mesh());
        let status = Rc::new(RefCell::new(Status::Loading));
        let host = match host::Host::open(window) {
            Ok((host, instance, surface)) => {
                let dest = status.clone();
                let verts = mesh.clone();
                let initialize_gpu = async move {
                    *dest.borrow_mut() = match gpu::Gpu::new(instance, surface, &verts).await {
                        Ok(gpu) => {
                            log(&format!("GPU {}", gpu.adapter));
                            Status::Ready(gpu)
                        }
                        Err(e) => {
                            log(&e);
                            Status::Failed(e)
                        }
                    };
                };
                #[cfg(target_family = "wasm")]
                wasm_bindgen_futures::spawn_local(initialize_gpu);
                #[cfg(target_os = "linux")]
                pollster::block_on(initialize_gpu);
                Some(host)
            }
            Err(e) => {
                log(&e);
                *status.borrow_mut() = Status::Failed(e);
                None
            }
        };
        Self {
            status,
            host,
            mesh,
            scene: Scene::new(),
            lab: slosh::laboratory(),
            bounds: Default::default(),
            last: Instant::now(),
            fractional: 0.,
            frame_pending: false,
            revision: 0,
            settle_paused_frame: false,
            frames: 0,
            timings: Vec::new(),
        }
    }
    fn apply(&mut self, command: Command, cx: &mut Context<Self>) {
        if matches!(
            command,
            Command::TogglePause | Command::ResetWater | Command::ReplaySlosh | Command::Slosh
        ) {
            self.last = Instant::now();
            self.fractional = 0.0;
        }
        self.scene.apply(command);
        self.revision = self.revision.wrapping_add(1);
        self.settle_paused_frame = self.scene.paused;
        log(&format!(
            "commande {command:?} sélection={} vagues={} orbite={} pause={} révision={}",
            self.scene.selected,
            self.scene.waves,
            self.scene.orbit,
            self.scene.paused,
            self.revision
        ));
        cx.notify();
    }
    fn button(
        &self,
        id: &'static str,
        label: &'static str,
        cmd: Command,
        cx: &Context<Self>,
    ) -> Button {
        Button::new(id)
            .label(label)
            .on_click(cx.listener(move |this, _, _, cx| this.apply(cmd, cx)))
    }
    fn schedule(&mut self, window: &mut Window, cx: &Context<Self>) {
        if self.frame_pending {
            return;
        }
        self.frame_pending = true;
        cx.on_next_frame(window, |this, window, cx| {
            this.frame_pending = false;
            let first = this.frames == 0;
            let presented = this.frame(window);
            // The X11 child drawable and GPUI parent are presented independently.
            // Re-present the settled scene after an edit made while paused.
            let settle = presented && std::mem::take(&mut this.settle_paused_frame);
            let failed = matches!(*this.status.borrow(), Status::Failed(_));
            let (new_samples, reading) = match &*this.status.borrow() {
                Status::Ready(gpu) => gpu
                    .gauges
                    .as_ref()
                    .map_or((false, false), |g| (g.updated, g.pending())),
                _ => (false, false),
            };
            if failed || new_samples || (first && this.frames > 0) {
                cx.notify();
            }
            if !failed
                && (!this.scene.paused
                    || reading
                    || !presented
                    || settle
                    || !this.scene.manual_ticks.is_empty())
            {
                this.schedule(window, cx);
            }
        });
    }

    fn frame(&mut self, window: &Window) -> bool {
        let now = Instant::now();
        let elapsed = (now - self.last).as_secs_f64();
        self.last = now;
        self.fractional += elapsed * 60.;
        let steps = self.fractional.floor();
        self.fractional -= steps;
        self.scene.advance(steps as u32);
        let bounds = *self.bounds.borrow();
        let s = window.scale_factor();
        let rect = [
            bounds.origin.x,
            bounds.origin.y,
            bounds.size.width,
            bounds.size.height,
        ]
        .map(|p| (f32::from(p) * s).round() as i32);
        if rect[2] <= 0 || rect[3] <= 0 {
            return false;
        }
        let mut status = self.status.borrow_mut();
        if let (Some(host), Status::Ready(gpu)) = (&mut self.host, &mut *status) {
            host.resize(rect, s);
            let start = Instant::now();
            match gpu.draw(&mut self.scene, rect[2] as u32, rect[3] as u32) {
                Ok(true) => {
                    #[cfg(target_os = "linux")]
                    if let Some(g) = &gpu.gauges
                        && g.updated
                        && g.samples.len() == 241
                        && std::env::var_os("BASIN_TRACE_PRESENT").is_some()
                    {
                        println!("slosh samples {:?}", g.samples);
                    }
                    #[cfg(target_os = "linux")]
                    if self.scene.paused && std::env::var_os("BASIN_TRACE_PRESENT").is_some() {
                        log(&format!(
                            "present revision={} reset={} steps={} underwater={} settled={}",
                            self.revision,
                            self.scene.reset_epoch,
                            gpu.simulated_steps(),
                            self.scene.underwater,
                            !self.settle_paused_frame
                        ));
                    }
                    self.frames += 1;
                    if self.frames == 1 {
                        log(&format!("viewport {}x{}", rect[2], rect[3]));
                    }
                    if (61..=660).contains(&self.frames) {
                        self.timings
                            .push((Instant::now() - start).as_secs_f32() * 1000.);
                    }
                    if self.frames == 660 {
                        self.timings.sort_by(f32::total_cmp);
                        log(&format!(
                            "600 frames draw CPU p50={:.2}ms p95={:.2}ms",
                            self.timings[299], self.timings[569]
                        ));
                    }
                    return true;
                }
                Ok(false) => {}
                Err(e) => {
                    log(&e);
                    *status = Status::Failed(e);
                }
            }
        }
        false
    }
}
impl Render for Basin {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let state = match &*self.status.borrow() {
            Status::Ready(_) => None,
            Status::Loading => Some("Initialisation GPU…".into()),
            Status::Failed(e) => Some(e.clone()),
        };
        if !matches!(*self.status.borrow(), Status::Failed(_)) {
            self.schedule(window, cx);
        }
        let bounds = self.bounds.clone();
        let entity = cx.weak_entity();
        let viewport = div()
            .id("viewport")
            .flex_1()
            .min_w_0()
            .h_full()
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, event: &MouseDownEvent, _, cx| {
                    let b = *this.bounds.borrow();
                    let w = f32::from(b.size.width);
                    let h = f32::from(b.size.height);
                    if !this.scene.slosh && !this.scene.bottle && w > 0. && h > 0. {
                        let uv = [
                            f32::from(event.position.x - b.origin.x) / w,
                            f32::from(event.position.y - b.origin.y) / h,
                        ];
                        this.apply(Command::Pick(this.scene.pick(uv, w / h, &this.mesh)), cx);
                    }
                }),
            )
            .child(
                canvas(
                    move |b, window, cx| {
                        if *bounds.borrow() != b {
                            *bounds.borrow_mut() = b;
                            let _ = entity.update(cx, |this, cx| this.schedule(window, cx));
                        }
                    },
                    |_, _, _, _| {},
                )
                .size_full(),
            );
        let row = |l, r| div().h_flex().gap_2().child(l).child(r);
        let measurements = match &*self.status.borrow() {
            Status::Ready(gpu) => gpu
                .gauges
                .as_ref()
                .map(|g| g.samples.clone())
                .unwrap_or_default(),
            _ => vec![],
        };
        let t = measurements.len().saturating_sub(1) as f32 / 20.;
        let last = measurements.last().copied().unwrap_or_default();
        let first = measurements.first().copied().unwrap_or_default();
        let panel = div()
            .id("inspector")
            .overflow_y_scroll()
            .v_flex()
            .w(px(220.))
            .h_full()
            .flex_shrink_0()
            .p_4()
            .gap_3()
            .bg(rgb(0x162b32))
            .text_color(rgb(0xe7f4f1));
        if self.scene.bottle {
            return div().h_flex().size_full().child(viewport).child(
                panel
                    .child(div().text_xl().child("Bouteille"))
                    .child(format!("Inclinaison   {}°", self.scene.tilt))
                    .child(row(
                        self.button("left", "−15°", Command::Tilt(-15), cx),
                        self.button("right", "+15°", Command::Tilt(15), cx),
                    ))
                    .child(self.button("upright", "Redresser", Command::Upright, cx))
                    .child(self.button("back", "Retour au bassin", Command::Bottle, cx))
                    .child(self.button("refill", "Remplir à nouveau", Command::ResetWater, cx))
                    .children(state),
            );
        }
        if self.scene.slosh {
            let status = if t >= 12. {
                "Terminé"
            } else if t >= slosh::RELEASE {
                "Oscillation libre"
            } else {
                "Roulis imposé"
            };
            let panel = panel
                .child(div().text_xl().child("Cuve oscillante"))
                .child(div().text_sm().child("Roulis · 2° max · 0,3542 Hz"))
                .child(format!("{status} · {t:.2} s"))
                .child(
                    div()
                        .mt_4()
                        .text_color(rgb(0x63dfd4))
                        .child(format!("Gauche   {:+.3}", last[0] - first[0])),
                )
                .child(
                    div()
                        .text_color(rgb(0xffb76b))
                        .child(format!("Droite   {:+.3}", last[1] - first[1])),
                )
                .child(
                    self.button(
                        "play",
                        if self.scene.paused {
                            "Reprendre"
                        } else {
                            "Pause"
                        },
                        Command::TogglePause,
                        cx,
                    )
                    .disabled(t >= 12.),
                )
                .child(self.button("replay", "Rejouer", Command::ReplaySlosh, cx))
                .child(self.button("back", "Retour au bassin", Command::Slosh, cx))
                .child(div().mt_4().text_xs().child(
                    "Référence vidéo en pixels. Géométrie et mouvement propres au laboratoire.",
                ))
                .children(state);
            return div()
                .h_flex()
                .size_full()
                .bg(rgb(0x30474e))
                .child(
                    div()
                        .v_flex()
                        .flex_1()
                        .min_w_0()
                        .h_full()
                        .child(viewport.min_h_0().h_auto())
                        .child(slosh::chart(measurements, &self.lab)),
                )
                .child(panel);
        }
        let sidebar = panel
            .child(div().text_xl().child("Water2D"))
            .child(div().text_sm().child("GPUI Fast · NSH · WebGPU"))
            .child(row(
                self.button(
                    "invisible-walls",
                    if self.scene.invisible_walls {
                        "Aquarium verre"
                    } else {
                        "Mur invisible"
                    },
                    Command::ToggleInvisibleWalls,
                    cx,
                ),
                self.button(
                    "ambiance",
                    if self.scene.sunset { "Jour" } else { "Coucher" },
                    Command::ToggleAmbiance,
                    cx,
                ),
            ))
            .child(div().mt_4().child("Sélection"))
            .child(if self.scene.selected {
                "Canard en vinyle"
            } else {
                "Aucun objet"
            })
            .child(
                div()
                    .mt_4()
                    .child(format!("Force du remous   {} / 5", self.scene.waves)),
            )
            .child(row(
                self.button("less", "−", Command::Waves(-1), cx),
                self.button("more", "+", Command::Waves(1), cx),
            ))
            .child(div().mt_4().child("Caméra"))
            .child(row(
                self.button("left", "Gauche", Command::Orbit(-1), cx),
                self.button("right", "Droite", Command::Orbit(1), cx),
            ))
            .child(row(
                self.button(
                    "play",
                    if self.scene.paused {
                        "Reprendre"
                    } else {
                        "Pause"
                    },
                    Command::TogglePause,
                    cx,
                )
                .w(px(105.)),
                self.button("step", "Un pas", Command::SingleStep, cx)
                    .w(px(73.))
                    .disabled(!self.scene.paused),
            ))
            .child(self.button(
                "dive",
                if self.scene.underwater {
                    "Revenir en surface"
                } else {
                    "Plonger"
                },
                Command::Dive,
                cx,
            ))
            .child(row(
                self.button("splash", "Agiter", Command::Splash, cx),
                self.button("reset-water", "Réinitialiser", Command::ResetWater, cx),
            ))
            .child(self.button("tank", "Cuve oscillante", Command::Slosh, cx))
            .child(self.button("bottle", "Bouteille", Command::Bottle, cx))
            .children(state);
        div()
            .h_flex()
            .size_full()
            .bg(rgb(0x30474e))
            .child(viewport)
            .child(sidebar)
    }
}
fn open(cx: &mut App) {
    gpui_kit::init(cx);
    component::theme::Theme::change(component::theme::ThemeMode::Dark, None, cx);
    #[cfg(target_family = "wasm")]
    {
        cx.text_system()
            .add_fonts(vec![std::borrow::Cow::Borrowed(
                include_bytes!("../web/IBMPlexSans-Regular.ttf").as_slice(),
            )])
            .unwrap();
        component::theme::Theme::update(cx, |theme| theme.font_family = "IBM Plex Sans".into());
    }
    let opts = WindowOptions {
        titlebar: Some(TitlebarOptions {
            title: Some("Water2D · Bassin Rust".into()),
            ..Default::default()
        }),
        window_bounds: Some(WindowBounds::Windowed(Bounds::centered(
            None,
            size(px(900.), px(580.)),
            cx,
        ))),
        ..Default::default()
    };
    gpui_kit::open_window(opts, cx, |window, cx| cx.new(|_| Basin::new(window)))
        .expect("Fenêtre GPUI");
    cx.activate(true);
}
#[cfg(target_os = "linux")]
pub fn run() {
    gpui_kit::platform::linux(WindowingModes::X11)
        .with_assets(gpui_kit::assets::Assets)
        .run(open);
}
#[cfg(target_family = "wasm")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn launch() {
    use gpui_kit::web::{CanvasFontFallback, WebBackendPreference, WebPlatform};
    thread_local! {static APP:RefCell<Option<ApplicationHandle>>=const{RefCell::new(None)};}
    console_error_panic_hook::set_once();
    gpui_kit::platform::web_init();
    let platform = Rc::new(WebPlatform::new_with_backend_and_font_fallback(
        false,
        WebBackendPreference::WebGpu,
        CanvasFontFallback::EmojiAndCjk,
    ));
    let app = Application::with_platform(platform).with_assets(gpui_kit::assets::Assets::new("./"));
    APP.with(|store| *store.borrow_mut() = Some(app.run_embedded(open)));
}

// A stable cross-target diagnostic uses integer state and ray hits on the actual mesh.
#[cfg_attr(target_family = "wasm", wasm_bindgen::prelude::wasm_bindgen)]
pub fn replay() -> String {
    let mesh = scene::duck_mesh();
    let mut scene = Scene::new();
    scene.apply(Command::Pick(scene.pick([0.04, 0.05], 1.4, &mesh)));
    let miss = scene.selected;
    scene.apply(Command::Pick(scene.pick([0.5, 0.5], 1.4, &mesh)));
    scene.apply(Command::Waves(1));
    scene.apply(Command::Orbit(-1));
    scene.advance(1);
    scene.apply(Command::TogglePause);
    scene.advance(1);
    format!(
        "{miss}/{}/{}/{}/{}/{}",
        scene.selected, scene.waves, scene.orbit, scene.paused, scene.ticks
    )
}
