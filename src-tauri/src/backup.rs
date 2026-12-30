//! Settings export and import (Options → Backup): every setting, or only the build profiles (to
//! share map marks and item rules). Personal data — the account name and the supporter code
//! — is left out unless the user asks for it. Nothing of the file's content is logged.
//! The trade-site login never goes in a file, whatever the user asks for, nor does "travel to
//! hideout is on": it is turned on through its warning only. A file of LazyPoe2 0.3.34 or before may
//! hold a login: it is ignored.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::settings::{self, MapProfile, Settings};

/// What a backup file holds.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Backup {
    /// "LazyPoe2", to recognise the file.
    pub app: String,
    pub version: String,
    /// "all" (every setting) or "profiles" (the build profiles only).
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profiles: Option<Vec<MapProfile>>,
    /// The saved crafts and trades (saved.rs): added to the ones there, never in their place.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved: Option<serde_json::Value>,
}

/// What an import would bring, shown before it is applied.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub kind: String,
    pub version: String,
    pub profiles: Vec<String>,
    pub account: bool,
    /// Saved crafts and trades in the file.
    pub saved: usize,
}

/// The file picked, waiting for the user's "Apply".
static PENDING: Mutex<Option<Backup>> = Mutex::new(None);

/// Builds the backup of the settings as they are now.
pub fn build(app: &AppHandle, current: &Settings, profiles_only: bool, personal: bool) -> Result<Backup, String> {
    let mut backup = Backup {
        app: "DabloonPoe".into(),
        version: app.package_info().version.to_string(),
        kind: if profiles_only { "profiles" } else { "all" }.into(),
        ..Default::default()
    };
    if profiles_only {
        backup.profiles = Some(current.map_check.profiles.clone());
        return Ok(backup);
    }
    let mut copy = current.clone();
    // Local to this computer: not worth carrying over, and the session cookie must never leave the machine.
    copy.last_seen_version = String::new();
    copy.trade.poesessid = String::new();
    backup.saved = Some(crate::saved::export(app, if personal { None } else { Some(&current.trade.account) })?.into());
    if !personal {
        copy.trade.account = String::new();
    }
    backup.settings = Some(exported_settings(&copy)?);
    Ok(backup)
}

/// The settings as written to a file.
fn exported_settings(settings: &Settings) -> Result<serde_json::Value, String> {
    let mut copy = settings.clone();
    copy.trade.poesessid = String::new();
    serde_json::to_value(&copy).map_err(|e| e.to_string())
}

/// The settings once a backup is applied over `current`.
pub fn merged(current: &Settings, backup: &Backup) -> Result<Settings, String> {
    if backup.kind == "profiles" {
        let mut next = current.clone();
        for mut profile in backup.profiles.clone().unwrap_or_default() {
            // Same name as one already there: "Ranger (2)".
            let base = profile.name.clone();
            let mut n = 2;
            while next.map_check.profiles.iter().any(|p| p.name == profile.name) {
                profile.name = format!("{base} ({n})");
                n += 1;
            }
            next.map_check.profiles.push(profile);
        }
        return Ok(next);
    }
    let value = backup.settings.clone().ok_or("This file holds no settings.")?;
    let mut next: Settings = serde_json::from_value(value).map_err(|_| "This file's settings can't be read.".to_string())?;
    next.migrate_keys();
    next.last_seen_version = current.last_seen_version.clone();
    // Session cookie is strictly local: never imported or wiped by a backup file.
    next.trade.poesessid = current.trade.poesessid.clone();
    // Left out of the file: keep this computer's own.
    if next.trade.account.is_empty() {
        next.trade.account = current.trade.account.clone();
    }
    Ok(next)
}

/// Reads a backup file's text.
pub fn parse(text: &str) -> Result<Backup, String> {
    let mut backup: Backup = serde_json::from_str(text).map_err(|_| "This isn't a DabloonPoe settings file.".to_string())?;
    if (backup.app != "DabloonPoe" && backup.app != "LazyPoe2") || (backup.kind != "all" && backup.kind != "profiles") {
        return Err("This isn't a DabloonPoe settings file.".into());
    }
    if backup.kind == "profiles" {
        backup.settings = None;
        backup.saved = None;
    }
    Ok(backup)
}

/// The saved crafts and trades this backup will add.
fn saved_to_apply(backup: &Backup) -> Vec<serde_json::Value> {
    if backup.kind == "all" { crate::saved::importable(backup.saved.as_ref()) } else { Vec::new() }
}

/// Preview of what applying `backup` over `current` would change.
pub fn summarize(current: &Settings, backup: &Backup) -> Result<ImportSummary, String> {
    let profiles = match backup.kind.as_str() {
        "profiles" => backup.profiles.clone().unwrap_or_default(),
        _ => merged(current, backup)?.map_check.profiles,
    };
    let account = backup.kind == "all"
        && backup
            .settings
            .as_ref()
            .and_then(|s| s.pointer("/trade/account"))
            .and_then(|a| a.as_str())
            .is_some_and(|a| !a.is_empty());
    Ok(ImportSummary {
        kind: backup.kind.clone(),
        version: backup.version.clone(),
        profiles: profiles.into_iter().map(|p| p.name).collect(),
        account,
        saved: saved_to_apply(backup).len(),
    })
}

/// Asks where to save, then writes the backup. Returns false when the user cancelled.
#[tauri::command]
pub async fn export_settings(app: AppHandle, window: WebviewWindow, profiles_only: bool, personal: bool) -> Result<bool, String> {
    let backup = build(&app, &settings::current(&app), profiles_only, personal)?;
    let name = if profiles_only { "DabloonPoe-profiles.json" } else { "DabloonPoe-settings.json" };
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter("DabloonPoe settings", &["json"])
        .set_file_name(name)
        .blocking_save_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(false) };
    let json = serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())?;
    crate::log::line(format!("Settings exported ({}{}).", backup.kind, if personal { ", with personal data" } else { "" }));
    Ok(true)
}

/// Asks for a file and reads it; applied only by `import_apply`. None when the user cancelled.
#[tauri::command]
pub async fn import_pick(app: AppHandle, window: WebviewWindow) -> Result<Option<ImportSummary>, String> {
    let picked = app.dialog().file().set_parent(&window).add_filter("DabloonPoe settings", &["json"]).blocking_pick_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    let text = std::fs::read_to_string(&path).map_err(|_| "This file can't be read.".to_string())?;
    let backup = parse(&text)?;
    let summary = summarize(&settings::current(&app), &backup)?;
    *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(backup);
    Ok(Some(summary))
}

/// Applies the file picked by `import_pick` (or forgets it when `apply` is false).
#[tauri::command]
pub fn import_apply(app: AppHandle, apply: bool) -> Result<(), String> {
    let Some(backup) = PENDING.lock().unwrap_or_else(|e| e.into_inner()).take() else {
        return Err("No file to import.".into());
    };
    if !apply {
        return Ok(());
    }
    // First, as they only add: when it fails, nothing else changes; tried again, nothing comes twice.
    crate::saved::import(&app, saved_to_apply(&backup))?;
    settings::update(&app, |s| {
        *s = merged(s, &backup)?;
        Ok(())
    })?;
    crate::log::line(format!("Settings imported ({}).", backup.kind));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(name: &str) -> MapProfile {
        MapProfile { name: name.into(), ..Default::default() }
    }

    #[test]
    fn profiles_are_added_with_new_names() {
        let mut current = Settings::default();
        current.map_check.profiles = vec![profile("Ranger")];
        let backup = Backup { app: "LazyPoe2".into(), kind: "profiles".into(), profiles: Some(vec![profile("Ranger"), profile("Witch")]), ..Default::default() };
        let names: Vec<_> = merged(&current, &backup).unwrap().map_check.profiles.into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["Ranger", "Ranger (2)", "Witch"]);
    }

    #[test]
    fn personal_data_left_out_is_kept_from_this_computer() {
        let mut file = Settings::default();
        file.language = "fr".into();
        let backup = Backup { app: "LazyPoe2".into(), kind: "all".into(), settings: Some(serde_json::to_value(&file).unwrap()), ..Default::default() };
        let mut current = Settings::default();
        current.trade.account = "Me#1234".into();
        current.last_seen_version = "0.3.12".into();
        let next = merged(&current, &backup).unwrap();
        assert_eq!(next.language, "fr");
        assert_eq!(next.trade.account, "Me#1234");
        assert_eq!(next.last_seen_version, "0.3.12");
    }

    #[test]
    fn saved_crafts_and_trades_travel_with_a_full_backup_only() {
        let settings = serde_json::to_value(Settings::default()).unwrap();
        let entry = serde_json::json!({ "id": "a", "kind": "craft", "name": "Gloves", "data": {} });
        let file = |kind: &str, saved: serde_json::Value| serde_json::json!({ "app": "LazyPoe2", "kind": kind, "settings": settings, "saved": saved }).to_string();
        let count = |text: String| summarize(&Settings::default(), &parse(&text).unwrap()).unwrap().saved;
        assert_eq!(count(file("all", serde_json::json!([entry, 5, { "id": "b" }]))), 1);
        assert_eq!(count(file("profiles", serde_json::json!([entry]))), 0);
        // A file from before them, or a damaged list: the settings still load.
        assert_eq!(count(serde_json::json!({ "app": "LazyPoe2", "kind": "all", "settings": settings }).to_string()), 0);
        assert_eq!(count(file("all", serde_json::json!("damaged"))), 0);
    }

    #[test]
    fn other_files_are_refused() {
        assert!(parse("{}").is_err());
        assert!(parse("not json").is_err());
        assert!(parse(r#"{"app":"LazyPoe2","kind":"profiles","profiles":[]}"#).is_ok());
    }

    #[test]
    fn profiles_backup_strips_settings() {
        let json = r#"{
            "app": "LazyPoe2",
            "version": "0.3.23",
            "kind": "profiles",
            "profiles": [{"name": "Monk"}],
            "settings": {"language": "fr", "trade": {"account": "Other#9999"}}
        }"#;
        let parsed = parse(json).unwrap();
        assert!(parsed.settings.is_none());

        let current = Settings::default();
        let summary = summarize(&current, &parsed).unwrap();
        assert_eq!(summary.kind, "profiles");
        assert_eq!(summary.profiles, ["Monk"]);
        assert!(!summary.account);

        // Even if constructed directly without parse(), profiles backup never applies an account.
        let direct = Backup {
            app: "LazyPoe2".into(),
            kind: "profiles".into(),
            profiles: Some(vec![profile("Monk")]),
            settings: Some(serde_json::json!({"trade": {"account": "Other#9999"}})),
            ..Default::default()
        };
        let direct_summary = summarize(&current, &direct).unwrap();
        assert!(!direct_summary.account);
    }

    /// A full backup of 0.3.34 with removed fields still loads cleanly.
    #[test]
    fn an_old_backup_with_a_trade_login_still_loads_without_it() {
        let json = r#"{
            "app": "LazyPoe2",
            "version": "0.3.34",
            "kind": "all",
            "settings": {
                "language": "fr",
                "chatCommands": true,
                "shortcuts": {"hideout": {"code": "F6", "vk": 117, "modifiers": [], "label": "F6"}},
                "trade": {"account": "Me#1234", "listings": 20}
            },
            "saved": [{"id": "a", "kind": "craft", "name": "Gloves", "data": {}}],
            "poesessid": "0123456789abcdef0123456789abcdef"
        }"#;
        let parsed = parse(json).unwrap();
        let summary = summarize(&Settings::default(), &parsed).unwrap();
        assert_eq!((summary.account, summary.saved), (true, 1));
        let next = merged(&Settings::default(), &parsed).unwrap();
        assert_eq!((next.trade.account.as_str(), next.trade.listings), ("Me#1234", 20));
        assert!(!serde_json::to_string(&parsed).unwrap().contains("0123456789abcdef"));
    }

    #[test]
    fn poesessid_is_never_exported_and_preserved_on_import() {
        let mut current = Settings::default();
        current.trade.poesessid = "local-secret-token".into();
        let exported = exported_settings(&current).unwrap();
        assert_eq!(exported.pointer("/trade/poesessid").and_then(|v| v.as_str()), Some(""));
        assert!(!exported.to_string().contains("local-secret-token"));

        let incoming = Backup {
            app: "DabloonPoe".into(),
            kind: "all".into(),
            settings: Some(serde_json::json!({"trade": {"poesessid": "foreign-secret", "listings": 20}})),
            ..Default::default()
        };
        let next = merged(&current, &incoming).unwrap();
        assert_eq!(next.trade.poesessid, "local-secret-token");
        assert_eq!(next.trade.listings, 20);
    }
}
