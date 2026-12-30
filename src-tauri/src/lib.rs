mod backup;
mod crash;
mod game_exit;
mod debug;
mod diagnostics;
mod hot_corner;
mod hotkeys;
mod item_copy;
mod labels;
mod log;
mod ocr;
mod overlay;
mod overlay_watch;
mod prices;
mod saved;
mod settings;
mod stash_scan;
mod stash_store;
mod trade;
mod tray;
mod updater;
mod win;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::ShortcutState;

/// Event sent to the frontend after each mod check.
#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum ItemCopyEvent {
    /// trade: "panel" (price check in the overlay) or "site" (search opened in the browser).
    Copied { text: String, trade: Option<&'static str>, window: String, cursor: [i32; 2] },
    /// trade: "advanced" when that view was asked for: the overlay says what to do, or opens it empty.
    Failed { error: String, trade: Option<&'static str>, window: String },
}

/// Mod check: copies the hovered item (one in-game action) and shows the overlay.
/// A mod check closer than this to the previous trigger is the same key press repeated (key
/// repeat, or mouse software that repeats a key while its button is held): ignored, so one
/// press makes one copy. Each ignored repeat extends the wait, so a held key fires once.
const REPEAT_WINDOW: std::time::Duration = std::time::Duration::from_millis(400);
static LAST_TRIGGER: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
/// The mod check shortcut is still being repeated (mouse software repeating a key while its
/// button is held): counts as held, so the overlay stays open.
pub fn mod_check_repeating() -> bool {
    LAST_TRIGGER.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() < REPEAT_WINDOW)
}

/// A copy is in progress: another one would fight over the clipboard.
static COPYING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// One copy at a time: holds its flag, and frees it when dropped, so an early
/// return or a panic can't leave it set (every later one would then be ignored).
struct Busy(&'static std::sync::atomic::AtomicBool);

impl Busy {
    /// None when one is already in progress.
    fn start(flag: &'static std::sync::atomic::AtomicBool) -> Option<Self> {
        // Built only when accepted: a refused guard would free the running one's flag when dropped.
        (!flag.swap(true, std::sync::atomic::Ordering::SeqCst)).then(|| Self(flag))
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        self.0.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

/// `sticky`: the overlay doesn't close when the mouse moves away (Escape or a click outside do).
/// What a mod check is for, besides showing the item.
#[derive(Clone, Copy, PartialEq)]
pub enum Trade {
    No,
    /// The price check in the overlay (stays open, to tick what to search).
    Panel,
    /// The search opened on the trade site, in the browser.
    Site,
    /// Not a trade: the item compared with the user's saved gear.
    Compare,
}

pub fn on_mod_check(app: &AppHandle, sticky: bool, trade: Trade) {
    let which = match trade {
        Trade::Panel => " (price check)",
        Trade::Site => " (trade site)",
        Trade::Compare => " (compare)",
        Trade::No if sticky => " (stays open)",
        Trade::No => "",
    };
    debug::line(format!("[copy] mod check{which} pressed"));
    if !win::is_game_focused() {
        debug::line("[copy] ignored: the game isn't in front");
        return;
    }
    {
        let mut last = LAST_TRIGGER.lock().unwrap_or_else(|e| e.into_inner());
        let now = std::time::Instant::now();
        let repeat = last.is_some_and(|at| now.duration_since(at) < REPEAT_WINDOW);
        *last = Some(now);
        if repeat {
            debug::line("[copy] ignored: same key press repeated (key repeat or mouse software)");
            return;
        }
    }
    let Some(busy) = Busy::start(&COPYING) else {
        debug::line("[copy] ignored: a copy is already in progress");
        return;
    };
    let Some(game) = win::game_client_rect() else {
        debug::line("[copy] ignored: no game window");
        return;
    };
    debug::line(format!(
        "[copy] sending the game's item copy (Ctrl+C); cursor {:?}, game area {}x{} at {},{}",
        win::cursor_pos(),
        game.width,
        game.height,
        game.left,
        game.top
    ));
    let anchor = overlay::Anchor { cursor: win::cursor_pos(), game, sticky, trade: trade == Trade::Panel || trade == Trade::Site };

    // The copy shortcuts' own keys (the D of Ctrl + D, the V of Alt + V): released before the
    // copy, as Exiled Exchange 2 does, so the game never gets them (D may move the character).
    let current = settings::current(app);
    let shortcut_keys: Vec<u16> = [current.shortcuts, current.alt_shortcuts]
        .iter()
        .flat_map(|s| [&s.mod_check, &s.mod_check_sticky, &s.trade_search, &s.trade_site, &s.compare])
        .filter(|b| b.is_set() && !b.is_mouse())
        .filter_map(|b| u16::try_from(b.vk).ok())
        .collect();

    let app = app.clone();
    // Clipboard polling blocks, so keep it off the shortcut thread.
    std::thread::spawn(move || {
        let copied = item_copy::copy_hovered_item(&shortcut_keys);
        drop(busy);
        // Nothing copied while the overlay is shown: what it shows stays, and so does the way it was opened.
        if copied.is_ok() || !overlay::is_visible(&app) {
            overlay::set_anchor(&app, anchor);
        }
        let shown = match trade {
            Trade::No => None,
            Trade::Panel => Some("panel"),
            Trade::Site => Some("site"),
            Trade::Compare => Some("compare"),
        };
        let event = match copied {
            Ok(text) => {
                debug::line(format!("[copy] item text received:\n{text}"));
                // Pinned overlay: shown in another overlay window, if the user wants the pinned one kept.
                let window = overlay::target_for_new_item(&app);
                ItemCopyEvent::Copied { text, trade: shown, window, cursor: [anchor.cursor.0, anchor.cursor.1] }
            }
            Err(error) => {
                debug::line(format!("[copy] failed: {error}"));
                log::line(format!("Mod check: {error}"));
                ItemCopyEvent::Failed { error, trade: None, window: overlay::current_label(&app) }
            }
        };
        let _ = app.emit("item-copy", event);
    });
}

const REGEX_REPEAT_WINDOW: std::time::Duration = std::time::Duration::from_millis(300);
static LAST_REGEX_TRIGGER: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

/// Pastes the Nth regex preset into PoE2's vendor or stash highlight box (Ctrl+F -> Ctrl+V).
pub fn on_regex_paste(app: &AppHandle, index: usize) {
    debug::line(format!("[regex] preset #{index} pressed"));
    if !win::is_game_focused() {
        debug::line("[regex] ignored: the game isn't in front");
        return;
    }
    {
        let mut last = LAST_REGEX_TRIGGER.lock().unwrap_or_else(|e| e.into_inner());
        let now = std::time::Instant::now();
        let repeat = last.is_some_and(|at| now.duration_since(at) < REGEX_REPEAT_WINDOW);
        *last = Some(now);
        if repeat {
            debug::line("[regex] ignored: same key press repeated");
            return;
        }
    }
    let Some(busy) = Busy::start(&COPYING) else {
        debug::line("[regex] ignored: clipboard action already in progress");
        return;
    };
    let current = settings::current(app);
    let Some(preset) = current.regex_presets.get(index) else {
        return;
    };
    let pattern = preset.pattern.clone();
    if pattern.trim().is_empty() {
        return;
    }
    let shortcut_keys: Vec<u16> = (!preset.shortcut.is_mouse() && preset.shortcut.is_set())
        .then(|| u16::try_from(preset.shortcut.vk).ok())
        .flatten()
        .into_iter()
        .collect();
    let label = if preset.name.trim().is_empty() {
        format!("#{}", index + 1)
    } else {
        preset.name.clone()
    };
    std::thread::spawn(move || {
        let result = item_copy::paste_regex(&pattern, &shortcut_keys);
        drop(busy);
        if let Err(error) = result {
            debug::line(format!("[regex] failed ({label}): {error}"));
            log::line(format!("Regex paste ({label}): {error}"));
        } else {
            debug::line(format!("[regex] pasted ({label}, {} chars)", pattern.chars().count()));
        }
    });
}

/// The session of the screen read in progress; 0: none.
static READING: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Frees `READING` when dropped, unless a newer read took over.
struct Reading(u64);

impl Drop for Reading {
    fn drop(&mut self) {
        let _ = READING.compare_exchange(self.0, 0, std::sync::atomic::Ordering::SeqCst, std::sync::atomic::Ordering::SeqCst);
    }
}

/// A read in progress keeps its place, unless its page was touched since: its labels won't show.
fn may_read(in_progress: bool, page_touched: bool) -> bool {
    !in_progress || page_touched
}

/// What a screen read found, for the overlay.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ScreenReadEvent {
    session: u64,
    lines: Vec<ocr::Line>,
    error: Option<String>,
    window: String,
    /// Read again by itself (the page under the price labels changed), not by the key.
    auto: bool,
}

/// The list under the price labels changed (a new stash page; Options → Experimental, "read
/// again"): only that part of the screen read again, without the key. Only while the game is in
/// front; nothing is sent to the game. The labels sit right of it, so they aren't read.
#[tauri::command]
fn screen_reread(app: AppHandle, area: labels::Area) {
    // Automatic screen capture is disabled: GGG requires a manual key press per read.
    let _ = (app, area);
}

/// Screen read: one capture of the game window, read with Windows' OCR, for what can't be
/// copied (the Well of Souls' options…). Nothing is sent to the game.
pub fn on_screen_read(app: &AppHandle) {
    if !settings::current(app).screen_read { return; }
    debug::line("[ocr] screen read pressed");
    if !win::is_game_focused() && !overlay::is_focused(app) {
        debug::line("[ocr] ignored: the game isn't in front");
        return;
    }
    screen_read(app);
}

#[derive(Clone, Serialize)]
struct ExpeditionCheatsheetEvent {
    window: String,
}

/// Toggles the Expedition cheatsheet overlay in front of the game.
pub fn on_expedition_cheatsheet(app: &AppHandle) {
    debug::line("[overlay] expedition cheatsheet pressed");
    if !win::is_game_focused() && !overlay::is_focused(app) {
        debug::line("[overlay] expedition cheatsheet ignored: the game isn't in front");
        return;
    }
    if let Some(game) = win::game_client_rect() {
        overlay::set_anchor(app, overlay::Anchor { cursor: win::cursor_pos(), game, sticky: true, trade: false });
    }
    let window = overlay::target_for_new_item(app);
    let _ = app.emit("expedition-cheatsheet", ExpeditionCheatsheetEvent { window });
}

fn screen_read(app: &AppHandle) {
    let auto = false;
    if !may_read(
        READING.load(std::sync::atomic::Ordering::SeqCst) != 0,
        labels::input_seen() || labels::read_elapsed_over(std::time::Duration::from_secs(2)),
    ) {
        debug::line("[ocr] ignored: a screen read is already in progress");
        return;
    }
    let session = labels::start_read(app);
    READING.store(session, std::sync::atomic::Ordering::SeqCst);
    let busy = Reading(session);
    let Some(game) = win::game_client_rect() else {
        debug::line("[ocr] ignored: no game window");
        return;
    };
    overlay::set_anchor(app, overlay::Anchor { cursor: win::cursor_pos(), game, sticky: true, trade: false });
    let app = app.clone();
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        // Our overlays hidden for the capture: their own text isn't read.
        let hidden = overlay::hide_for_capture(&app);
        if !hidden.is_empty() || labels::just_cleared() {
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
        if !settings::current(&app).screen_read || !win::is_game_focused() {
            overlay::show_after_capture(&app, &hidden);
            return;
        }
        let image = ocr::capture(game);
        overlay::show_after_capture(&app, &hidden);
        // Small game text reads better enlarged: twice up to 1600 px high.
        let scale = if game.height <= 1600 { 2 } else { 1 };
        let read = image.and_then(|image| {
            ocr::read_both(&image, "en", scale, (game.left, game.top))
        });
        drop(busy);
        let window = overlay::current_label(&app);
        let event = match read {
            Ok(lines) => {
                // The count only: the text read stays out of the log.
                log::line(format!("Screen read: {} lines read in {} ms.", lines.len(), start.elapsed().as_millis()));
                ScreenReadEvent { session, lines, error: None, window, auto }
            }
            Err(error) => {
                debug::line(format!("[ocr] failed: {error}"));
                log::line(format!("Screen read: {error}"));
                ScreenReadEvent { session, lines: Vec::new(), error: Some(error), window, auto }
            }
        };
        if labels::session_current(session) && win::is_game_focused() && settings::current(&app).screen_read {
            let _ = app.emit("screen-read", event);
        }
    });
}

static STASH_SCANNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StashScanEvent {
    session: u64,
    result: Option<stash_scan::StashScanResult>,
    error: Option<String>,
    window: String,
}

/// Stash Value scan: one capture of the game window on the user's key press, read with our
/// native pure-Rust fixed-layout cell & digit matcher. Nothing is sent to the game.
pub fn on_stash_scan(app: &AppHandle) {
    if !settings::current(app).stash_value.enabled {
        return;
    }
    debug::line("[stash] scan pressed");
    if !win::is_game_focused() && !overlay::is_focused(app) {
        debug::line("[stash] ignored: the game isn't in front");
        return;
    }
    let Some(busy) = Busy::start(&STASH_SCANNING) else {
        debug::line("[stash] ignored: a scan is already in progress");
        return;
    };
    let Some(game) = win::game_client_rect() else {
        debug::line("[stash] ignored: no game window");
        return;
    };
    let session = labels::start_read(app);
    overlay::set_anchor(app, overlay::Anchor { cursor: win::cursor_pos(), game, sticky: true, trade: false });
    let app = app.clone();
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        let hidden = overlay::hide_for_capture(&app);
        if !hidden.is_empty() || labels::just_cleared() {
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
        if !settings::current(&app).stash_value.enabled || (!win::is_game_focused() && !overlay::is_focused(&app)) {
            overlay::show_after_capture(&app, &hidden);
            drop(busy);
            return;
        }
        let captured = ocr::capture(game);
        overlay::show_after_capture(&app, &hidden);
        let scanned = captured.and_then(|img| {
            let view = stash_scan::BgraView {
                width: img.width as usize,
                height: img.height as usize,
                pixels: &img.pixels,
            };
            stash_scan::scan(&view, (game.left, game.top))
        });
        drop(busy);
        let window = overlay::current_label(&app);
        let event = match scanned {
            Ok(result) => {
                log::line(format!(
                    "Stash scan: tab={} cells={} method={} in {} ms.",
                    result.tab.as_deref().unwrap_or("none"),
                    result.cells_detected,
                    result.method,
                    start.elapsed().as_millis()
                ));
                StashScanEvent { session, result: Some(result), error: None, window }
            }
            Err(error) => {
                debug::line(format!("[stash] failed: {error}"));
                log::line(format!("Stash scan: {error}"));
                StashScanEvent { session, result: None, error: Some(error), window }
            }
        };
        if labels::session_current(session) && settings::current(&app).stash_value.enabled {
            let _ = app.emit("stash-scan", event);
        }
    });
}

/// Re-registers the Windows Run entry if autostart is already enabled on an installed stable copy,
/// so upgrading from v0.4.0 (`lazy-poe2.exe`) updates the registry path to `dabloon-poe.exe`.
fn refresh_autostart_path(app: &AppHandle) {
    let info = updater::build_info(app);
    if info.is_dev || !info.installed {
        return;
    }
    let manager = app.autolaunch();
    if manager.is_enabled().unwrap_or(false)
        && let Err(err) = manager.enable()
    {
        log::line(format!("Could not refresh Windows autostart path: {err}"));
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch just shows the running copy's window.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main_window(app)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        hotkeys::on_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_window_event(tray::on_window_event)
        .manage(overlay::OverlayState::default())
        .manage(settings::SettingsState::default())
        .manage(hotkeys::Registered::default())
        .manage(updater::PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            overlay::show_overlay,
            overlay::hide_overlay,
            overlay::overlay_max_height,
            overlay::set_overlay_pinned,
            overlay::remember_overlay_position,
            overlay::fit_overlay_height,
            overlay::overlay_ready,
            labels::show_labels,
            labels::hide_labels,
            labels::read_region,
            labels::region_signature,
            trade::trade_search,
            trade::trade_fetch,
            trade::trade_rate_limit,
            prices::price_leagues,
            prices::price_overview,
            prices::price_unique_overview,
            prices::price_exchange_digest,
            tray::open_options,
            tray::back_to_overlay,
            screen_reread,
            overlay::overlay_keyboard,
            backup::export_settings,
            backup::import_pick,
            backup::import_apply,
            saved::saved_list,
            saved::saved_get,
            saved::saved_put,
            saved::saved_rename,
            saved::saved_delete,
            stash_store::stash_store_get,
            stash_store::stash_store_save,
            settings::get_settings,
            settings::save_settings,
            log::log_message,
            crash::report_crash,
            crash::take_pending_crash,
            crash::test_crash,
            diagnostics::diagnostic_info,
            diagnostics::open_log,
            debug::debug_status,
            debug::debug_record,
            debug::debug_line,
            debug::debug_report,
            debug::open_debug_report,
            updater::app_build_info,
            updater::check_for_update,
            updater::install_update,
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            log::init(&handle);
            log::line(format!("DabloonPoe {} started.", handle.package_info().version));
            crash::install(&handle);
            tray::create(app)?;
            // Loaded here unless a window already asked for them (see SettingsState).
            settings::current(&handle);
            refresh_autostart_path(&handle);
            hotkeys::start_mouse_hook(handle.clone());
            hot_corner::start(handle.clone());
            let watch = handle.clone();
            std::thread::spawn(move || hotkeys::watch_show_window_key(watch));
            std::thread::spawn(move || hotkeys::sync_keyboard_shortcuts(handle));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod busy_tests {
    use super::Busy;
    use std::sync::atomic::AtomicBool;

    #[test]
    fn a_second_one_is_refused_until_the_first_ends() {
        static FLAG: AtomicBool = AtomicBool::new(false);
        let first = Busy::start(&FLAG);
        assert!(first.is_some());
        assert!(Busy::start(&FLAG).is_none());
        assert!(Busy::start(&FLAG).is_none()); // a refusal doesn't free the first one's flag
        drop(first);
        assert!(Busy::start(&FLAG).is_some());
    }

    #[test]
    fn freed_by_an_early_return() {
        static FLAG: AtomicBool = AtomicBool::new(false);
        fn copy(game: Option<()>) -> Option<()> {
            let _busy = Busy::start(&FLAG)?;
            game
        }
        assert!(copy(None).is_none()); // no game window
        assert!(copy(Some(())).is_some()); // the next one isn't ignored
    }

    #[test]
    fn freed_when_its_thread_panics() {
        static FLAG: AtomicBool = AtomicBool::new(false);
        let busy = Busy::start(&FLAG).unwrap();
        let thread = std::thread::spawn(move || {
            let _busy = busy;
            panic!("expected by this test");
        });
        assert!(thread.join().is_err());
        assert!(Busy::start(&FLAG).is_some());
    }
}

#[cfg(test)]
mod screen_read_tests {
    use super::*;
    use std::sync::atomic::Ordering::SeqCst;

    #[test]
    fn a_new_read_replaces_only_one_whose_page_was_touched() {
        assert!(may_read(false, false));
        assert!(!may_read(true, false));
        assert!(may_read(true, true));
        // The replaced read, ending late, doesn't free the new one's place.
        let old = Reading(1);
        READING.store(2, SeqCst);
        drop(old);
        assert_eq!(READING.load(SeqCst), 2);
        drop(Reading(2));
        assert_eq!(READING.load(SeqCst), 0);
    }
}
