//! "Copy diagnostic info": a report to paste into a bug report. Version, Windows, the game
//! window, settings and the end of the log; no donor name or code, nothing personal.

use tauri::AppHandle;
use windows::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
use windows::core::{HSTRING, w};

use crate::{log, settings, win};

/// A string value under HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion.
fn windows_value(name: &str) -> Option<String> {
    let mut buffer = [0u16; 128];
    let mut size = (buffer.len() * 2) as u32;
    // SAFETY: the buffer and its size in bytes are passed together.
    let result = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            w!(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion"),
            &HSTRING::from(name),
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    if result.is_err() {
        return None;
    }
    let len = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..len]))
}

fn windows_version() -> String {
    let product = windows_value("ProductName").unwrap_or_else(|| "Windows".into());
    let display = windows_value("DisplayVersion").unwrap_or_default();
    let build = windows_value("CurrentBuildNumber").unwrap_or_default();
    // Windows 11 still reports "Windows 10" as its product name; the build number tells them apart.
    let product = if build.parse::<u32>().is_ok_and(|b| b >= 22000) {
        product.replace("Windows 10", "Windows 11")
    } else {
        product
    };
    format!("{product} {display} (build {build})")
}

/// Version, system, game window and settings: the head of both reports.
pub fn summary(app: &AppHandle) -> String {
    let s = settings::current(app);
    let shortcuts = &s.shortcuts;
    let game = match win::game_client_rect() {
        Some(r) => format!("found, client area {}x{}", r.width, r.height),
        None => "not running".into(),
    };
    [
        format!("DabloonPoe {}", app.package_info().version),
        format!("System: {}", windows_version()),
        format!("Game window: {game}"),
        format!(
            "Shortcuts: mod check = {}, stays open = {}, screen read = {}, price check = {}, trade site = {}, compare = {}, keep open = {}, close = {}",
            shortcuts.mod_check.label,
            shortcuts.mod_check_sticky.label,
            shortcuts.screen_read.label,
            shortcuts.trade_search.label,
            shortcuts.trade_site.label,
            shortcuts.compare.label,
            shortcuts.keep_open.label,
            shortcuts.close_overlay.label
        ),
        format!("Advanced Trading shortcut: {}", shortcut_code(&shortcuts.advanced_trading)),
        format!("Expedition cheatsheet shortcut: {}", shortcut_code(&shortcuts.expedition_cheatsheet)),
        format!(
            "Overlay: scale {:.2}, position {}",
            s.overlay.scale,
            if s.overlay.position.is_some() { "saved" } else { "default" }
        ),
        format!(
            "Shortcuts (codes): mod check = {}, stays open = {}, price check = {}, trade site = {}, keep open = {}, close = {}, show window = {}",
            shortcut_code(&shortcuts.mod_check),
            shortcut_code(&shortcuts.mod_check_sticky),
            shortcut_code(&shortcuts.trade_search),
            shortcut_code(&shortcuts.trade_site),
            shortcut_code(&shortcuts.keep_open),
            shortcut_code(&shortcuts.close_overlay),
            shortcut_code(&shortcuts.show_window)
        ),
        {
            let alt = &s.alt_shortcuts;
            let set: Vec<String> = [
                ("mod check", &alt.mod_check),
                ("stays open", &alt.mod_check_sticky),
                ("screen read", &alt.screen_read),
                ("price check", &alt.trade_search),
                ("trade site", &alt.trade_site),
                ("compare", &alt.compare),
                ("keep open", &alt.keep_open),
                ("close", &alt.close_overlay),
                ("show window", &alt.show_window),
                ("advanced trading", &alt.advanced_trading),
                ("expedition cheatsheet", &alt.expedition_cheatsheet),
            ]
            .iter()
            .filter(|(_, b)| b.is_set())
            .map(|(name, b)| format!("{name} = {}", shortcut_code(b)))
            .collect();
            format!("Alternate shortcuts: {}", if set.is_empty() { "none".into() } else { set.join(", ") })
        },
    ]
    .join("\n")
}

fn shortcut_code(binding: &settings::Binding) -> String {
    if binding.is_set() {
        format!("{} ({}, vk {})", binding.label, binding.code, binding.vk)
    } else {
        "none".into()
    }
}

#[tauri::command]
pub fn diagnostic_info(app: AppHandle) -> String {
    [summary(&app), String::new(), "--- End of the log ---".into(), log::tail(60)].join("\n")
}

/// Opens the log file in the default text editor.
#[tauri::command]
pub fn open_log(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let path = log::path().ok_or("no log file")?;
    if !path.exists() {
        log::line("Log opened from the settings.");
    }
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}
