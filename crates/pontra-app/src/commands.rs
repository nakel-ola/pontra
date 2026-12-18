//! What the windows may ask the app to do.

use pontra_core::store::Tool;
use pontra_core::{ApproveChoice, SettingsPatch, SitePatch, Snapshot};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use crate::AppState;
use crate::windows::{self, POPOVER};

type Result<T> = std::result::Result<T, String>;

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub fn snapshot(state: State<'_, AppState>) -> Snapshot {
    state.pontra.snapshot()
}

#[tauri::command]
pub fn approve_pair(state: State<'_, AppState>, id: String, choice: ApproveChoice) -> Result<()> {
    state.pontra.approve_pair(&id, choice).map_err(err)
}

#[tauri::command]
pub fn reject_pair(state: State<'_, AppState>, id: String) {
    state.pontra.reject_pair(&id);
}

#[tauri::command]
pub fn view_pair(state: State<'_, AppState>, id: String) {
    state.pontra.view_pair(&id);
}

#[tauri::command]
pub fn disconnect_site(state: State<'_, AppState>, origin: String) {
    state.pontra.disconnect_site(&origin);
}

#[tauri::command]
pub fn update_site(state: State<'_, AppState>, origin: String, patch: SitePatch) -> Result<()> {
    state.pontra.update_site(&origin, patch).map_err(err)
}

#[tauri::command]
pub async fn report_site(state: State<'_, AppState>, origin: String, reason: String, note: String, include_last_task: bool) -> Result<()> {
    state.pontra.report(&origin, &reason, &note, include_last_task).await.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn update_settings(app: AppHandle, state: State<'_, AppState>, patch: SettingsPatch) -> Result<()> {
    if let Some(on) = patch.open_at_login {
        let launcher = app.autolaunch();
        let changed = if on { launcher.enable() } else { launcher.disable() };
        changed.map_err(|e| format!("Couldn't change login items: {e}"))?;
    }
    let finished_onboarding = patch.onboarded == Some(true);
    state.pontra.update_settings(patch);
    if finished_onboarding {
        if let Some(window) = app.get_webview_window(windows::ONBOARDING) {
            let _ = window.close();
        }
    }
    Ok(())
}

/// Adds an account and signs it in. The first account of a tool uses the
/// login the person already has (or signs that one in).
#[tauri::command]
pub async fn add_account(state: State<'_, AppState>, tool: Tool, label: String) -> Result<String> {
    let pontra = &state.pontra;
    let first = !pontra.accounts().iter().any(|a| a.tool == tool);
    let account = pontra.add_account(tool, &label, first);
    let signed_in = first && pontra.existing_sign_in(tool).await.is_some();
    if !signed_in && let Err(error) = pontra.sign_in(&account.id).await {
        pontra.remove_account(&account.id);
        return Err(format!("{error:#}"));
    }
    pontra.refresh_tools().await;
    if let Some(account) = pontra.accounts().into_iter().find(|a| a.id == account.id) {
        let _ = pontra.discover_models(&account).await;
    }
    Ok(account.id)
}

#[tauri::command]
pub async fn sign_in(state: State<'_, AppState>, account_id: String) -> Result<()> {
    state.pontra.sign_in(&account_id).await.map_err(|e| format!("{e:#}"))?;
    if let Some(account) = state.pontra.accounts().into_iter().find(|a| a.id == account_id) {
        let _ = state.pontra.discover_models(&account).await;
    }
    Ok(())
}

#[tauri::command]
pub fn rename_account(state: State<'_, AppState>, id: String, label: String) {
    state.pontra.rename_account(&id, &label);
}

#[tauri::command]
pub fn remove_account(state: State<'_, AppState>, id: String) {
    state.pontra.remove_account(&id);
}

/// Installs Claude Code or Codex; each output line arrives as `install-progress`.
#[tauri::command]
pub async fn install_tool(app: AppHandle, state: State<'_, AppState>, tool: Tool) -> Result<()> {
    let emitter = app.clone();
    state
        .pontra
        .install(tool, move |line| {
            let _ = emitter.emit("install-progress", json!({ "tool": tool, "line": line }));
        })
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn refresh_tools(state: State<'_, AppState>) -> Result<()> {
    state.pontra.refresh_tools().await;
    Ok(())
}

#[tauri::command]
pub fn stop_task(state: State<'_, AppState>, origin: String) {
    state.pontra.stop_task(&origin);
}

#[tauri::command]
pub fn answer_step(state: State<'_, AppState>, id: String, allow: bool) {
    state.pontra.answer_step(&id, allow);
}

#[tauri::command]
pub fn dismiss_notice(state: State<'_, AppState>, id: String) {
    state.pontra.dismiss_notice(&id);
}

#[tauri::command]
pub fn open_window(app: AppHandle, name: String, section: Option<String>) {
    match name.as_str() {
        "settings" => windows::open_settings(&app, section.as_deref()),
        "onboarding" => windows::open_onboarding(&app),
        "popover" => {
            windows::show_popover(&app);
            if let Some(section) = section {
                let _ = app.emit_to(POPOVER, "section", section);
            }
        }
        _ => {}
    }
}

/// Shows the log file in the file manager.
#[tauri::command]
pub fn open_logs(app: AppHandle, state: State<'_, AppState>) -> Result<()> {
    app.opener().reveal_item_in_dir(&state.log_file).map_err(err)
}

/// Where websites reach Pontra, if it is listening.
#[tauri::command]
pub fn server_port(state: State<'_, AppState>) -> Option<u16> {
    *state.port.lock().expect("lock")
}

#[tauri::command]
pub fn close_window(window: tauri::WebviewWindow) {
    if window.label() == POPOVER {
        let _ = window.hide();
    } else {
        let _ = window.close();
    }
}

/// The popover fits its content.
#[tauri::command]
pub fn resize_popover(app: AppHandle, height: f64) {
    if let Some(popover) = app.get_webview_window(POPOVER) {
        let height = height.clamp(120.0, 720.0);
        let _ = popover.set_size(tauri::LogicalSize::new(404.0, height));
    }
}

#[tauri::command]
pub fn open_url(app: AppHandle, url: String) -> Result<()> {
    if !(url.starts_with("https://") || url.starts_with("http://localhost") || url.starts_with("http://127.0.0.1")) {
        return Err("Only web links open from Pontra".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(err)
}

/// A plain-text report for support: versions, tools, accounts (labels only),
/// and the end of the log. No prompts, no emails.
#[tauri::command]
pub fn diagnostics(state: State<'_, AppState>) -> String {
    let snapshot = state.pontra.snapshot();
    let port = *state.port.lock().expect("lock");
    let mut out = vec![
        format!("Pontra {}", snapshot.version),
        format!("System: {} {}", std::env::consts::OS, std::env::consts::ARCH),
        format!("Local server: {}", port.map_or("not running".into(), |p| format!("127.0.0.1:{p}"))),
        format!("Developer mode: {}", if snapshot.dev_mode { "on" } else { "off" }),
        format!("Paused: {}", snapshot.settings.paused),
    ];
    for (tool, status) in &snapshot.tools {
        out.push(format!("{tool}: {}", if status.installed { status.version.clone().unwrap_or_else(|| "installed".into()) } else { "not installed".into() }));
    }
    for account in &snapshot.accounts {
        out.push(format!(
            "Account {:?} ({:?}): {}, {} models{}",
            account.account.label,
            account.account.tool,
            if account.account.signed_in { "signed in" } else { "signed out" },
            account.models.len(),
            if account.limited { ", at its limit" } else { "" }
        ));
    }
    out.push(format!("Websites: {}", snapshot.sites.len()));
    out.push(String::new());
    out.push("Last log lines:".into());
    let log = std::fs::read_to_string(&state.log_file).unwrap_or_default();
    let lines: Vec<&str> = log.lines().collect();
    for line in &lines[lines.len().saturating_sub(40)..] {
        out.push(redact(line));
    }
    out.join("\n")
}

/// Hides anything that looks like an email address.
fn redact(line: &str) -> String {
    line.split(' ')
        .map(|word| if word.contains('@') && word.contains('.') { "[email]" } else { word })
        .collect::<Vec<_>>()
        .join(" ")
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
