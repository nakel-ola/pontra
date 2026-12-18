//! Pontra's three windows: the tray popover, the centered onboarding window
//! and Settings. All three load the same UI with a different `view`.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_positioner::{Position, WindowExt};

pub const POPOVER: &str = "popover";
pub const ONBOARDING: &str = "onboarding";
pub const SETTINGS: &str = "settings";

/// The popover hides when it loses focus, like a menu.
pub fn setup_popover(app: &AppHandle) {
    let Some(popover) = app.get_webview_window(POPOVER) else { return };
    let window = popover.clone();
    popover.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            let _ = window.hide();
        }
    });
}

pub fn show_popover(app: &AppHandle) {
    let Some(popover) = app.get_webview_window(POPOVER) else { return };
    // Before the tray is clicked once, the positioner doesn't know where it is.
    let position = if cfg!(target_os = "windows") { Position::TrayCenter } else { Position::TrayBottomCenter };
    if popover.as_ref().window().move_window(position).is_err() {
        let fallback = if cfg!(target_os = "windows") { Position::BottomRight } else { Position::TopRight };
        let _ = popover.as_ref().window().move_window(fallback);
    }
    let _ = popover.show();
    let _ = popover.set_focus();
    let _ = popover.emit("shown", ());
}

pub fn toggle_popover(app: &AppHandle) {
    match app.get_webview_window(POPOVER) {
        Some(popover) if popover.is_visible().unwrap_or(false) => {
            let _ = popover.hide();
        }
        _ => show_popover(app),
    }
}

/// A menu bar app's windows open behind other apps unless it becomes a
/// regular app while they are open: do that, and go back when they close.
fn bring_forward(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        let _ = app.show();
        // The Dock tile appears now; give it Pontra's icon (on the main thread).
        let _ = app.run_on_main_thread(set_dock_icon);
    }
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    let _ = app;
}

fn back_to_menu_bar_when_closed(app: &AppHandle, window: &tauri::WebviewWindow) {
    let handle = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            #[cfg(target_os = "macos")]
            {
                let others_open = [ONBOARDING, SETTINGS].iter().any(|label| handle.get_webview_window(label).is_some());
                if !others_open {
                    let _ = handle.set_activation_policy(tauri::ActivationPolicy::Accessory);
                }
            }
            let _ = &handle;
        }
    });
}

/// The Raycast-style window in the middle of the screen.
pub fn open_onboarding(app: &AppHandle) {
    if let Some(popover) = app.get_webview_window(POPOVER) {
        let _ = popover.hide();
    }
    if let Some(window) = app.get_webview_window(ONBOARDING) {
        bring_forward(app, &window);
        return;
    }
    let built = WebviewWindowBuilder::new(app, ONBOARDING, WebviewUrl::App("index.html?view=onboarding".into()))
        .title("Welcome to Pontra")
        .inner_size(720.0, 480.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(true)
        .center()
        .focused(true)
        .build();
    match built {
        Ok(window) => {
            bring_forward(app, &window);
            back_to_menu_bar_when_closed(app, &window);
        }
        Err(error) => tracing::error!("cannot open onboarding: {error}"),
    }
}

pub fn open_settings(app: &AppHandle, section: Option<&str>) {
    if let Some(popover) = app.get_webview_window(POPOVER) {
        let _ = popover.hide();
    }
    if let Some(window) = app.get_webview_window(SETTINGS) {
        bring_forward(app, &window);
        if let Some(section) = section {
            let _ = window.emit("section", section);
        }
        return;
    }
    let url = match section {
        Some(section) => format!("index.html?view=settings&section={section}"),
        None => "index.html?view=settings".into(),
    };
    let builder = WebviewWindowBuilder::new(app, SETTINGS, WebviewUrl::App(url.into()))
        .title("Pontra Settings")
        .inner_size(820.0, 640.0)
        .min_inner_size(720.0, 520.0)
        .center()
        .focused(true);
    #[cfg(target_os = "macos")]
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    match builder.build() {
        Ok(window) => {
            bring_forward(app, &window);
            back_to_menu_bar_when_closed(app, &window);
        }
        Err(error) => tracing::error!("cannot open settings: {error}"),
    }
}

/// The Dock and app switcher icon. A bundled app gets it from its .icns; this
/// also covers running the binary on its own, where macOS shows a blank one.
#[cfg(target_os = "macos")]
fn set_dock_icon() {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;
    let Some(main_thread) = MainThreadMarker::new() else { return };
    let data = NSData::with_bytes(include_bytes!("../icons/icon.png"));
    if let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) {
        let app = NSApplication::sharedApplication(main_thread);
        unsafe { app.setApplicationIconImage(Some(&image)) };
    }
}
