//! Pontra: the desktop app. A tray (menu bar) popover, a centered onboarding
//! window and a Settings window, around the engine in `pontra-core`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod updates;
mod windows;

use std::sync::Mutex;
use std::time::Duration;

use pontra_core::store::Tool;
use pontra_core::{Pontra, UiEvent};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;

use crate::windows::{POPOVER, open_onboarding, open_settings, show_popover, toggle_popover};

pub const TRAY: &str = "main";

pub struct AppState {
    pub pontra: Pontra,
    pub port: Mutex<Option<u16>>,
    pub log_file: std::path::PathBuf,
}

fn main() {
    use_bundled_adapter();
    pontra_core::util_path::widen_path();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_popover(app)))
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Updates::default())
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::open_logs,
            commands::server_port,
            commands::approve_pair,
            commands::reject_pair,
            commands::view_pair,
            commands::disconnect_site,
            commands::update_site,
            commands::report_site,
            commands::update_settings,
            commands::add_account,
            commands::sign_in,
            commands::rename_account,
            commands::remove_account,
            commands::install_tool,
            commands::refresh_tools,
            commands::stop_task,
            commands::answer_step,
            commands::dismiss_notice,
            commands::open_window,
            commands::close_window,
            commands::resize_popover,
            commands::open_url,
            commands::diagnostics,
            commands::quit,
            updates::update_status,
            updates::check_update,
            updates::install_update,
            updates::restart_app,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let log_file = data_dir.join("pontra.log");
            init_logging(&log_file);
            match std::env::var_os("PONTRA_CLAUDE_ACP") {
                Some(path) => tracing::info!("Claude adapter: bundled ({})", path.to_string_lossy()),
                None => tracing::info!("Claude adapter: fetched with npx"),
            }

            let version = app.package_info().version.to_string();
            let pontra = tauri::async_runtime::block_on(Pontra::open(data_dir.clone(), &version))?;
            // The setting follows what the system says, in case the person changed it there.
            let at_login = app.autolaunch().is_enabled().unwrap_or(false);
            if pontra.settings().onboarded && pontra.settings().open_at_login != at_login {
                pontra.update_settings(pontra_core::SettingsPatch { open_at_login: Some(at_login), ..Default::default() });
            }
            app.manage(AppState { pontra: pontra.clone(), port: Mutex::new(None), log_file });
            build_tray(app.handle())?;
            windows::setup_popover(app.handle());

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(start_engine(handle.clone(), pontra.clone()));
            tauri::async_runtime::spawn(forward_events(handle.clone(), pontra.clone()));
            tauri::async_runtime::spawn(updates::run(handle.clone()));
            if !pontra.settings().onboarded {
                open_onboarding(&handle);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Pontra failed to start")
        .run(|app, event| {
            // Closing every window keeps Pontra running in the tray.
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = event {
                api.prevent_exit();
            }
            let _ = app;
        });
}

/// Starts the local server, then checks the AI tools and the blocklist.
async fn start_engine(app: AppHandle, pontra: Pontra) {
    match pontra_core::server::serve(pontra.clone()).await {
        Ok(port) => *app.state::<AppState>().port.lock().expect("lock") = Some(port),
        Err(error) => {
            tracing::error!("cannot start the local server: {error:#}");
            let _ = app.emit("server-error", error.to_string());
        }
    }
    // First run: the logins the person already has become their first accounts.
    if pontra.accounts().is_empty() {
        for tool in [Tool::Claude, Tool::Codex] {
            if pontra.existing_sign_in(tool).await.is_some() {
                pontra.add_account(tool, if tool == Tool::Claude { "Claude" } else { "Codex" }, true);
            }
        }
    }
    pontra.refresh_tools().await;
    for account in pontra.accounts() {
        if account.tool == Tool::Claude
            && account.models.is_empty()
            && account.signed_in
            && let Err(error) = pontra.discover_models(&account).await
        {
            tracing::info!("couldn't list models for {}: {error:#}", account.label);
        }
    }
    loop {
        pontra.refresh_blocklist(false).await;
        tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
    }
}

/// Engine events → window updates, the tray title, notifications.
async fn forward_events(app: AppHandle, pontra: Pontra) {
    let mut events = pontra.events();
    let mut last_title = String::new();
    loop {
        let event = match events.recv().await {
            Ok(event) => event,
            Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => UiEvent::Changed,
            Err(_) => break,
        };
        match &event {
            UiEvent::PairRequested { .. } | UiEvent::ToolApproval { .. } => {
                // During onboarding the approve screen is a step there.
                if pontra.settings().onboarded || app.get_webview_window(windows::ONBOARDING).is_none() {
                    show_popover(&app);
                } else if let Some(window) = app.get_webview_window(windows::ONBOARDING) {
                    let _ = window.set_focus();
                }
            }
            UiEvent::Notice(notice) => {
                let popover_open = app.get_webview_window(POPOVER).is_some_and(|w| w.is_visible().unwrap_or(false));
                let settings = pontra.settings();
                let (title, body) = match notice.kind.as_str() {
                    "done" => ("Task finished".to_owned(), notice.display.clone()),
                    "failed" => ("Task failed".to_owned(), notice.display.clone()),
                    "limit" => ("Plan limit reached".to_owned(), format!("{} couldn't finish a task", notice.display)),
                    "blocked" => ("Website blocked".to_owned(), format!("{} was blocked by Pontra", notice.display)),
                    _ => (String::new(), String::new()),
                };
                let wanted = notice.kind != "done" || settings.notify_done;
                if !popover_open && wanted && !title.is_empty() {
                    let _ = app.notification().builder().title(title).body(body).show();
                }
            }
            UiEvent::Changed => {}
        }
        let snapshot = pontra.snapshot();
        let title = tray_title(&snapshot);
        if title != last_title {
            if let Some(tray) = app.tray_by_id(TRAY) {
                let _ = tray.set_title(if title.is_empty() { None } else { Some(title.as_str()) });
                let _ = tray.set_tooltip(Some(if title.is_empty() { "Pontra" } else { title.as_str() }));
            }
            last_title = title;
        }
        let _ = app.emit("snapshot", &snapshot);
    }
}

/// Words next to the tray icon, only when something needs the person.
fn tray_title(snapshot: &pontra_core::Snapshot) -> String {
    if !snapshot.pairs.is_empty() {
        "Connect request".into()
    } else if !snapshot.approvals.is_empty() {
        "Waiting for you".into()
    } else if !snapshot.running.is_empty() {
        "Working".into()
    } else if snapshot.settings.paused {
        "Paused".into()
    } else {
        String::new()
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Pontra", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Pontra", true, Some("CmdOrCtrl+Q"))?;
    let menu = Menu::with_items(app, &[&open, &settings, &separator, &quit])?;
    let icon = Image::from_bytes(include_bytes!("../icons/tray.png"))?;
    let builder = TrayIconBuilder::with_id(TRAY).tooltip("Pontra").menu(&menu).show_menu_on_left_click(false);
    // macOS draws a template icon in the menu bar's own colour.
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(icon);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.icon(app.default_window_icon().cloned().unwrap_or(icon));
    builder
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_popover(app),
            "settings" => open_settings(app, None),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_popover(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn init_logging(file: &std::path::Path) {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into());
    match std::fs::OpenOptions::new().create(true).append(true).open(file) {
        Ok(file) => tracing_subscriber::fmt().with_env_filter(filter).with_ansi(false).with_writer(Mutex::new(file)).init(),
        Err(_) => tracing_subscriber::fmt().with_env_filter(filter).init(),
    }
}

/// The Claude adapter ships inside the app, next to this program. Point the
/// engine at it, so a first task never waits for a download. (Run before any
/// thread starts; without it, development runs fetch the pinned version.)
fn use_bundled_adapter() {
    if std::env::var_os("PONTRA_CLAUDE_ACP").is_some() {
        return;
    }
    let name = if cfg!(windows) { "claude-agent-acp.exe" } else { "claude-agent-acp" };
    let Some(adapter) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join(name))) else { return };
    if adapter.is_file() {
        // SAFETY: called first thing in main, before any other thread exists.
        unsafe { std::env::set_var("PONTRA_CLAUDE_ACP", adapter) };
    }
}
