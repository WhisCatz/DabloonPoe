//! Local persistence for Stash Value snapshots and user-learned unknown slot names.
//! Stored in `stash-value.json` inside the app config folder (beside `settings.json`),
//! keeping settings light and syncing updates across the main and overlay windows.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::log;

static LOCK: Mutex<()> = Mutex::new(());

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("stash-value.json"))
        .map_err(|e| e.to_string())
}

fn read_file(path: &Path) -> Result<Value, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_else(|_| serde_json::json!({}))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(serde_json::json!({})),
        Err(e) => Err(format!("stash-value.json unreadable: {e}")),
    }
}

fn write_file(path: &Path, value: &Value) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn stash_store_get(app: AppHandle) -> Result<Value, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = store_path(&app)?;
    read_file(&path)
}

#[tauri::command]
pub fn stash_store_save(app: AppHandle, data: Value) -> Result<(), String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = store_path(&app)?;
    if let Err(e) = write_file(&path, &data) {
        log::line(format!("Stash store save failed: {e}"));
        return Err(e);
    }
    let _ = app.emit("stash-store-changed", &data);
    Ok(())
}
