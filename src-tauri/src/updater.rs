//! In-app update checking and installation via `tauri-plugin-updater`.
//!
//! Build channel (`stable` vs `dev`) and commit SHA are baked in at compile time by CI:
//! - Official (`v*` tag) builds check `latest.json` on the latest official GitHub Release.
//! - Dev (`main` branch) builds check `dev-latest.json` on the rolling `dev` pre-release.
//! - Installed copies (NSIS, with `uninstall.exe` beside the binary) install updates in-app
//!   with Ed25519 signature verification; portable `.exe` copies fall back to opening the
//!   release/download link.

use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::log;

const STABLE_ENDPOINT: &str =
    "https://github.com/WhisCatz/DabloonPoe/releases/latest/download/latest.json";
const DEV_ENDPOINT: &str =
    "https://github.com/WhisCatz/DabloonPoe/releases/download/dev/dev-latest.json";

const STABLE_RELEASE_URL: &str = "https://github.com/WhisCatz/DabloonPoe/releases/latest";
const DEV_RELEASE_URL: &str = "https://github.com/WhisCatz/DabloonPoe/releases/tag/dev";

const STABLE_PORTABLE_URL: &str =
    "https://github.com/WhisCatz/DabloonPoe/releases/latest/download/DabloonPoe.exe";
const DEV_PORTABLE_URL: &str =
    "https://github.com/WhisCatz/DabloonPoe/releases/download/dev/DabloonPoe.exe";

/// Holds the most recently discovered update so `install_update` doesn't need to re-query.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

/// Compile-time channel (`"dev"` or `"stable"`) and runtime install mode.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildInfo {
    pub version: String,
    pub display_version: String,
    pub channel: &'static str,
    pub is_dev: bool,
    pub commit_sha: Option<String>,
    pub installed: bool,
}

/// Result returned to the frontend when checking for updates.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub version: Option<String>,
    pub notes: String,
    pub date: Option<String>,
    pub is_dev: bool,
    pub installed: bool,
    pub release_url: &'static str,
    pub portable_url: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgressEvent {
    stage: &'static str,
    downloaded: u64,
    total: Option<u64>,
}

fn build_channel() -> &'static str {
    match option_env!("DABLOON_CHANNEL") {
        Some("dev") => "dev",
        _ => "stable",
    }
}

fn build_commit_sha() -> Option<String> {
    option_env!("DABLOON_GIT_SHA")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Strips any `-dev.<n>` prerelease suffix for clean display alongside the dev SHA badge.
fn display_version_for(raw_version: &str, is_dev: bool) -> String {
    if is_dev {
        raw_version.split('-').next().unwrap_or(raw_version).to_string()
    } else {
        raw_version.to_string()
    }
}

fn endpoint_for_channel(channel: &str) -> &'static str {
    if channel == "dev" {
        DEV_ENDPOINT
    } else {
        STABLE_ENDPOINT
    }
}

fn release_urls_for_channel(channel: &str) -> (&'static str, &'static str) {
    if channel == "dev" {
        (DEV_RELEASE_URL, DEV_PORTABLE_URL)
    } else {
        (STABLE_RELEASE_URL, STABLE_PORTABLE_URL)
    }
}

/// NSIS places `uninstall.exe` alongside the installed executable; portable `.exe` copies do not.
fn is_installed_dir(dir: &Path) -> bool {
    dir.join("uninstall.exe").is_file()
}

pub fn is_installed_copy() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(is_installed_dir))
        .unwrap_or(false)
}

pub fn build_info(app: &AppHandle) -> BuildInfo {
    let channel = build_channel();
    let is_dev = channel == "dev";
    let version = app.package_info().version.to_string();
    BuildInfo {
        display_version: display_version_for(&version, is_dev),
        version,
        channel,
        is_dev,
        commit_sha: build_commit_sha(),
        installed: is_installed_copy(),
    }
}

#[tauri::command]
pub fn app_build_info(app: AppHandle) -> BuildInfo {
    build_info(&app)
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<UpdateCheckResult, String> {
    let info = build_info(&app);
    let endpoint = endpoint_for_channel(info.channel);
    let (release_url, portable_url) = release_urls_for_channel(info.channel);
    let url = Url::parse(endpoint).map_err(|e| format!("Invalid update endpoint: {e}"))?;

    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| format!("Could not configure updater: {e}"))?
        .build()
        .map_err(|e| format!("Could not initialize updater: {e}"))?;

    let found = updater
        .check()
        .await
        .map_err(|e| format!("Could not check for updates: {e}"))?;

    if let Some(update) = found {
        let version = update.version.clone();
        let current_version = update.current_version.clone();
        let notes = update.body.clone().unwrap_or_default();
        let date = update.date.map(|d| d.to_string());
        log::line(format!(
            "Update available ({}): {} -> {}",
            info.channel, current_version, version
        ));
        *pending.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(update);
        Ok(UpdateCheckResult {
            available: true,
            current_version,
            version: Some(version),
            notes,
            date,
            is_dev: info.is_dev,
            installed: info.installed,
            release_url,
            portable_url,
        })
    } else {
        *pending.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
        Ok(UpdateCheckResult {
            available: false,
            current_version: info.version,
            version: None,
            notes: String::new(),
            date: None,
            is_dev: info.is_dev,
            installed: info.installed,
            release_url,
            portable_url,
        })
    }
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    if !is_installed_copy() {
        return Err(
            "Portable copies cannot install updates in-app. Use Download update instead.".into(),
        );
    }

    let update = pending.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    let Some(update) = update else {
        return Err("No pending update found. Check for updates again.".into());
    };

    let version = update.version.clone();
    log::line(format!("Downloading and installing DabloonPoe {version}..."));

    let progress_app = app.clone();
    let finish_app = app.clone();
    let mut downloaded: u64 = 0;

    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let _ = progress_app.emit_to(
                    "main",
                    "update-progress",
                    UpdateProgressEvent {
                        stage: "downloading",
                        downloaded,
                        total: content_len,
                    },
                );
            },
            move || {
                let _ = finish_app.emit_to(
                    "main",
                    "update-progress",
                    UpdateProgressEvent {
                        stage: "installing",
                        downloaded,
                        total: Some(downloaded),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("Update installation failed: {e}"))?;

    log::line(format!("DabloonPoe {version} installed; restarting."));
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_selects_isolated_endpoints_and_urls() {
        assert_eq!(endpoint_for_channel("stable"), STABLE_ENDPOINT);
        assert_eq!(endpoint_for_channel("dev"), DEV_ENDPOINT);
        assert_eq!(endpoint_for_channel("unknown"), STABLE_ENDPOINT);

        assert_eq!(release_urls_for_channel("stable"), (STABLE_RELEASE_URL, STABLE_PORTABLE_URL));
        assert_eq!(release_urls_for_channel("dev"), (DEV_RELEASE_URL, DEV_PORTABLE_URL));
    }

    #[test]
    fn display_version_strips_dev_prerelease_suffix_only_on_dev() {
        assert_eq!(display_version_for("0.3.53-dev.142", true), "0.3.53");
        assert_eq!(display_version_for("0.3.53", true), "0.3.53");
        assert_eq!(display_version_for("0.3.53", false), "0.3.53");
        assert_eq!(display_version_for("0.3.54-rc.1", false), "0.3.54-rc.1");
    }

    #[test]
    fn installed_copy_detected_by_nsis_uninstaller() {
        let dir = std::env::temp_dir().join(format!("dabloon_updater_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!is_installed_dir(&dir));
        std::fs::write(dir.join("uninstall.exe"), b"nsis").unwrap();
        assert!(is_installed_dir(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
