use gpui_kit::Window;

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use raw_window_handle::{
        HasWindowHandle, RawDisplayHandle, RawWindowHandle, XlibDisplayHandle, XlibWindowHandle,
    };
    use std::ptr::{NonNull, null_mut};
    use x11_dl::{xfixes, xlib};
    pub struct Host {
        x: xlib::Xlib,
        display: NonNull<xlib::Display>,
        child: xlib::Window,
        rect: [i32; 4],
    }
    impl Host {
        pub fn open(
            window: &Window,
        ) -> Result<(Self, wgpu::Instance, wgpu::Surface<'static>), String> {
            let parent = match HasWindowHandle::window_handle(window)
                .map_err(|e| e.to_string())?
                .as_raw()
            {
                RawWindowHandle::Xcb(w) => w.window.get().into(),
                RawWindowHandle::Xlib(w) => w.window,
                _ => {
                    return Err(
                        "Lancer avec WAYLAND_DISPLAY désactivé pour utiliser X11/XWayland".into(),
                    );
                }
            };
            let x = xlib::Xlib::open().map_err(|e| e.to_string())?;
            let fix = xfixes::Xlib::open().map_err(|e| e.to_string())?;
            // This child has its own X connection. Its empty input region lets
            // GPUI receive pointer events on the parent, including over the water.
            unsafe {
                let display =
                    NonNull::new((x.XOpenDisplay)(null_mut())).ok_or("DISPLAY indisponible")?;
                let d = display.as_ptr();
                let child = (x.XCreateSimpleWindow)(d, parent, 0, 0, 1, 1, 0, 0, 0);
                let reg = (fix.XFixesCreateRegion)(d, null_mut(), 0);
                (fix.XFixesSetWindowShapeRegion)(d, child, 2, 0, 0, reg);
                (fix.XFixesDestroyRegion)(d, reg);
                (x.XMapWindow)(d, child);
                (x.XSync)(d, 0);
                let screen = (x.XDefaultScreen)(d);
                let host = Self {
                    x,
                    display,
                    child,
                    rect: [0; 4],
                };
                let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
                    backends: wgpu::Backends::VULKAN,
                    ..wgpu::InstanceDescriptor::new_without_display_handle()
                });
                // Viewport owns the surface and drops it before this host.
                let surface = instance
                    .create_surface_unsafe(wgpu::SurfaceTargetUnsafe::RawHandle {
                        raw_display_handle: Some(RawDisplayHandle::Xlib(XlibDisplayHandle::new(
                            Some(display.cast()),
                            screen,
                        ))),
                        raw_window_handle: RawWindowHandle::Xlib(XlibWindowHandle::new(child)),
                    })
                    .map_err(|e| e.to_string())?;
                Ok((host, instance, surface))
            }
        }
        pub fn resize(&mut self, r: [i32; 4], _: f32) {
            if self.rect != r {
                self.rect = r;
                unsafe {
                    (self.x.XMoveResizeWindow)(
                        self.display.as_ptr(),
                        self.child,
                        r[0],
                        r[1],
                        r[2] as u32,
                        r[3] as u32,
                    );
                    (self.x.XFlush)(self.display.as_ptr());
                }
            }
        }
    }
    impl Drop for Host {
        fn drop(&mut self) {
            unsafe {
                (self.x.XCloseDisplay)(self.display.as_ptr());
            }
        }
    }
}
#[cfg(target_family = "wasm")]
mod platform {
    use super::*;
    use wasm_bindgen::JsCast;
    use web_sys::HtmlCanvasElement;
    pub struct Host {
        canvas: HtmlCanvasElement,
        rect: [i32; 4],
        scale: f32,
    }
    impl Host {
        pub fn open(_: &Window) -> Result<(Self, wgpu::Instance, wgpu::Surface<'static>), String> {
            let doc = web_sys::window().unwrap().document().unwrap();
            let canvas: HtmlCanvasElement =
                doc.create_element("canvas").unwrap().dyn_into().unwrap();
            canvas.set_id("water-viewport");
            canvas
                .style()
                .set_css_text("position:fixed;pointer-events:none;z-index:5");
            doc.body().unwrap().append_child(&canvas).unwrap();
            let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
                backends: wgpu::Backends::BROWSER_WEBGPU,
                ..wgpu::InstanceDescriptor::new_without_display_handle()
            });
            let surface = instance
                .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
                .map_err(|e| e.to_string())?;
            Ok((
                Self {
                    canvas,
                    rect: [0; 4],
                    scale: 0.,
                },
                instance,
                surface,
            ))
        }
        pub fn resize(&mut self, r: [i32; 4], scale: f32) {
            if r == self.rect && scale == self.scale {
                return;
            }
            self.rect = r;
            self.scale = scale;
            let style = self.canvas.style();
            for (key, value) in ["left", "top", "width", "height"].iter().zip(r) {
                style
                    .set_property(key, &format!("{}px", value as f32 / scale))
                    .unwrap();
            }
            self.canvas.set_width(r[2] as u32);
            self.canvas.set_height(r[3] as u32);
        }
    }
    impl Drop for Host {
        fn drop(&mut self) {
            self.canvas.remove();
        }
    }
}
pub use platform::Host;
