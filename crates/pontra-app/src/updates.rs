//! Keeping Pontra up to date.
//!
//! Pontra asks pontra.dev for the newest version a minute after it starts and
//! every six hours after that. Every update is signed: the app only installs
//! one signed with Pontra's update key, whose public half is in
//! tauri.conf.json. With "Install updates automatically" on, a new version
//! downloads and installs by itself and starts the next time Pontra opens (or
//! when the person clicks Restart). With it off, Pontra only says one is ready.
//!
//! On Linux, .deb and .rpm installs update with dpkg or rpm, which ask for the
//! person's password, so there Pontra never installs by itself: it says an
//! update is ready and installs when the person clicks Install. Those installs
//! can also update through apt or dnf, from pontra.dev's repositories.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::AppState;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "state")]
pub enum UpdateStatus {
    /// Not checked since Pontra started.
    #[default]
    Idle,
    Checking,
    /// This is the newest version.
    Current {
        checked_at: i64,
    },
    /// A newer version exists; the person chose to install updates themselves.
    Available {
        version: String,
        notes: Option<String>,
        /// Installing asks for the person's password (.deb and .rpm installs).
        asks_password: bool,
    },
    Downloading {
        version: String,
        percent: Option<u8>,
    },
    /// Installed: starts when Pontra restarts.
    Ready {
        version: String,
    },
    Failed {
        error: String,
    },
}

#[derive(Default)]
pub struct Updates {
    status: Mutex<UpdateStatus>,
    pending: Mutex<Option<Update>>,
}

impl Updates {
    pub fn status(&self) -> UpdateStatus {
        self.status.lock().expect("lock").clone()
    }
}

fn set(app: &AppHandle, status: UpdateStatus) {
    *app.state::<Updates>().status.lock().expect("lock") = status.clone();
    let _ = app.emit("update", status);
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Whether installing an update asks for the person's password: true for
/// .deb and .rpm installs, which update with dpkg or rpm.
fn asks_password() -> bool {
    use tauri::utils::config::BundleType;
    matches!(tauri::utils::platform::bundle_type(), Some(BundleType::Deb | BundleType::Rpm))
}

/// Looks for a newer version. With `install`, also downloads and installs it.
pub async fn check(app: &AppHandle, install: bool) -> UpdateStatus {
    // Don't step on a download that is already running, or redo a finished one.
    if matches!(app.state::<Updates>().status(), UpdateStatus::Downloading { .. } | UpdateStatus::Ready { .. } | UpdateStatus::Checking) {
        return app.state::<Updates>().status();
    }
    set(app, UpdateStatus::Checking);
    let found = match app.updater() {
        Ok(updater) => updater.check().await,
        Err(error) => Err(error),
    };
    match found {
        Ok(None) => set(app, UpdateStatus::Current { checked_at: now_ms() }),
        Ok(Some(update)) => {
            tracing::info!("update available: {}", update.version);
            let status = UpdateStatus::Available { version: update.version.clone(), notes: update.body.clone(), asks_password: asks_password() };
            *app.state::<Updates>().pending.lock().expect("lock") = Some(update);
            set(app, status);
            if install && !asks_password() {
                return self::install(app).await;
            }
        }
        Err(error) => {
            tracing::info!("couldn't check for updates: {error}");
            set(app, UpdateStatus::Failed { error: "Couldn't reach pontra.dev. Check your internet connection and try again.".into() });
        }
    }
    app.state::<Updates>().status()
}

/// Downloads and installs the update found by the last check.
pub async fn install(app: &AppHandle) -> UpdateStatus {
    let Some(update) = app.state::<Updates>().pending.lock().expect("lock").take() else {
        return app.state::<Updates>().status();
    };
    let version = update.version.clone();
    set(app, UpdateStatus::Downloading { version: version.clone(), percent: Some(0) });
    let mut got: u64 = 0;
    let mut last = 0u8;
    let progress_app = app.clone();
    let progress_version = version.clone();
    let result = update
        .download_and_install(
            move |chunk, total| {
                got += chunk as u64;
                let percent = total.map(|t| ((got * 100) / t.max(1)).min(100) as u8);
                if let Some(p) = percent
                    && p >= last + 5
                {
                    last = p;
                    set(&progress_app, UpdateStatus::Downloading { version: progress_version.clone(), percent: Some(p) });
                }
            },
            || {},
        )
        .await;
    match result {
        Ok(()) => {
            tracing::info!("update {version} installed; it starts when Pontra restarts");
            set(app, UpdateStatus::Ready { version });
        }
        Err(error) => {
            tracing::warn!("update {version} failed: {error}");
            set(app, UpdateStatus::Failed { error: "The update didn't install. Try again, or download Pontra from pontra.dev.".into() });
        }
    }
    app.state::<Updates>().status()
}

/// Checks a minute after start, then every six hours. Builds for development
/// don't check by themselves: there is nothing to update them to.
pub async fn run(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tokio::time::sleep(Duration::from_secs(60)).await;
    loop {
        let auto = app.state::<AppState>().pontra.settings().auto_update;
        check(&app, auto).await;
        // A failed background check isn't worth showing: try again next time.
        if matches!(app.state::<Updates>().status(), UpdateStatus::Failed { .. }) {
            set(&app, UpdateStatus::Idle);
        }
        tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
    }
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> UpdateStatus {
    app.state::<Updates>().status()
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> UpdateStatus {
    let auto = app.state::<AppState>().pontra.settings().auto_update;
    check(&app, auto).await
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> UpdateStatus {
    install(&app).await
}

#[tauri::command]
pub fn restart_app(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statuses_reach_the_page_in_camel_case() {
        let current = serde_json::to_value(UpdateStatus::Current { checked_at: 5 }).unwrap();
        assert_eq!(current, serde_json::json!({ "state": "current", "checkedAt": 5 }));
        let available = serde_json::to_value(UpdateStatus::Available { version: "1.0.0".into(), notes: None, asks_password: true }).unwrap();
        assert_eq!(available["asksPassword"], true);
    }
}
