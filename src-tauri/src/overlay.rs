//! Overlay window behaviour, modelled on Exiled Exchange 2:
//! - shown over the game without taking keyboard focus;
//! - placed on the same side of the game window as the cursor, next to the game's side panel;
//! - hidden on a click outside it, when the cursor moves away from where the hotkey was
//!   pressed (unless the keep-open key is held or the cursor is over the overlay), with the
//!   close shortcut, or when the game loses focus.
//!
//! One overlay window is "current": it shows the checks. When it is pinned and the user wants
//! pinned overlays kept (Options → Overlay), the next check goes to another overlay window,
//! prepared hidden as soon as the overlay was pinned, which becomes the current one; the pinned
//! window stays on screen, on its own, until its close button (or unpin) closes it.

use std::collections::HashSet;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread::sleep;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::UI::Input::KeyboardAndMouse::{VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongPtrW, HWND_TOPMOST, IsWindowVisible, SW_HIDE, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOMOVE,
    SWP_NOSIZE, SetWindowLongPtrW, SetWindowPos, ShowWindow, WS_EX_NOACTIVATE,
};

use crate::overlay_watch::{Area, Front, Reason, Sample, Watch, keep_place};
use crate::settings;
use crate::win::{self, Rect, cursor_pos, foreground, is_key_down};

pub const OVERLAY_LABEL: &str = "overlay";
/// Cursor distance, in logical pixels, that hides the overlay (EE2: 2.5rem).
const CLOSE_DISTANCE: f64 = 40.0;
const WATCH_INTERVAL: Duration = Duration::from_millis(16);

/// Where the hotkey was pressed, captured before showing the overlay.
#[derive(Clone, Copy)]
pub struct Anchor {
    pub cursor: (i32, i32),
    pub game: Rect,
    /// Opened with the "stays open" mod check: moving the mouse away doesn't close it.
    pub sticky: bool,
    /// Opened with a price check shortcut (the panel when sticky, the trade site otherwise).
    pub trade: bool,
}

pub struct OverlayState {
    /// The overlay window that shows the checks.
    current: Mutex<String>,
    /// A hidden overlay window prepared for the next check, while the current one is pinned.
    spare: Mutex<Option<String>>,
    /// Overlay windows whose page is loaded (listening for checks).
    ready: Mutex<HashSet<String>>,
    next_id: AtomicU64,
    anchor: Mutex<Option<Anchor>>,
    /// Bumped on each show/hide; stops stale cursor watchers.
    generation: AtomicU64,
    /// Pinned by the user: stays open until closed with its close button.
    pinned: AtomicBool,
    visible: AtomicBool,
    /// Advanced Trading or Advanced Crafting is shown: moving the mouse away doesn't close it,
    /// whatever shortcut opened the overlay.
    stays: AtomicBool,
}

impl Default for OverlayState {
    fn default() -> Self {
        Self {
            current: Mutex::new(OVERLAY_LABEL.into()),
            spare: Mutex::new(None),
            ready: Mutex::new(HashSet::new()),
            next_id: AtomicU64::new(1),
            anchor: Mutex::new(None),
            generation: AtomicU64::new(0),
            pinned: AtomicBool::new(false),
            visible: AtomicBool::new(false),
            stays: AtomicBool::new(false),
        }
    }
}

pub fn current_label(app: &AppHandle) -> String {
    app.state::<OverlayState>().current.lock().unwrap().clone()
}

fn is_current(app: &AppHandle, window: &WebviewWindow) -> bool {
    window.label() == current_label(app)
}

/// Every overlay window: the current one and the pinned ones left on screen.
fn overlay_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows().into_iter().filter(|(label, _)| label.starts_with(OVERLAY_LABEL)).map(|(_, w)| w).collect()
}

/// The overlay window a new item goes to. The current one, unless it is pinned and the user
/// keeps pinned overlays: then the prepared window takes over and the pinned one is left as is.
pub fn target_for_new_item(app: &AppHandle) -> String {
    let state = app.state::<OverlayState>();
    let keep = settings::current(app).overlay.pinned_stays;
    if keep && state.pinned.load(Ordering::SeqCst) && state.visible.load(Ordering::SeqCst) {
        let spare = state.spare.lock().unwrap().clone();
        match spare {
            Some(spare) if state.ready.lock().unwrap().contains(&spare) => {
                let mut current = state.current.lock().unwrap();
                crate::debug::line(format!("[overlay] {} stays pinned; new checks go to {spare}", *current));
                *current = spare;
                *state.spare.lock().unwrap() = None;
                // The pinned window lives on by itself: no watcher, no longer "the overlay".
                state.generation.fetch_add(1, Ordering::SeqCst);
                state.pinned.store(false, Ordering::SeqCst);
                state.visible.store(false, Ordering::SeqCst);
            }
            _ => crate::debug::line("[overlay] pinned, but no other overlay window is ready yet: the pinned one is reused"),
        }
    }
    current_label(app)
}

/// Prepares a hidden overlay window for the next check (when the current one gets pinned).
fn prepare_spare(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    if state.spare.lock().unwrap().is_some() {
        return;
    }
    let label = format!("{OVERLAY_LABEL}-{}", state.next_id.fetch_add(1, Ordering::SeqCst));
    *state.spare.lock().unwrap() = Some(label.clone());
    let app = app.clone();
    // Not on the command's thread: building a window there can deadlock on Windows.
    std::thread::spawn(move || {
        let built = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html?view=overlay".into()))
            .title("DabloonPoe Overlay")
            .inner_size(460.0, 600.0)
            .min_inner_size(280.0, 120.0)
            .visible(false)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .resizable(true)
            .shadow(false)
            .build();
        match built {
            Ok(_) => crate::debug::line(format!("[overlay] {label} prepared for the next check")),
            Err(e) => {
                crate::debug::line(format!("[overlay] could not prepare another overlay window: {e}"));
                *app.state::<OverlayState>().spare.lock().unwrap() = None;
            }
        }
    });
}

/// An overlay window's page is loaded and listening for checks.
#[tauri::command]
pub fn overlay_ready(app: AppHandle, window: WebviewWindow) {
    app.state::<OverlayState>().ready.lock().unwrap().insert(window.label().to_string());
}

/// Closes a pinned overlay left on screen (not the current one).
fn close_left_behind(app: &AppHandle, window: &WebviewWindow) {
    crate::log::line("Overlay closed: pinned window, by the user.");
    if let Some(hwnd) = overlay_hwnd(window) {
        give_keyboard_back(hwnd);
    }
    app.state::<OverlayState>().ready.lock().unwrap().remove(window.label());
    let _ = window.close();
}

pub fn is_visible(app: &AppHandle) -> bool {
    app.state::<OverlayState>().visible.load(Ordering::SeqCst)
}

/// True when an overlay window itself is in front (the user clicked into it).
pub fn is_focused(app: &AppHandle) -> bool {
    let fg = foreground();
    overlay_windows(app).iter().filter_map(overlay_hwnd).any(|hwnd| hwnd == fg)
}

/// Gives the keyboard back to the game, when this overlay has it: never takes the front from
/// another application, which the user may just have gone to.
fn give_keyboard_back(overlay: isize) {
    if ![overlay, 0].contains(&foreground()) {
        return;
    }
    if let Some(game) = win::find_game_window() {
        // SAFETY: the game's window handle; the overlay is in front, so Windows lets it pass the front on.
        let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(game) };
    }
}

/// Shows the last item's overlay again (back from the options opened from it): the game is put
/// back in front, and the overlay stays until a click in the game, wherever the mouse goes.
pub fn reopen(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    {
        let mut anchor = state.anchor.lock().unwrap();
        let Some(a) = anchor.as_mut() else { return };
        a.cursor = cursor_pos();
        a.sticky = true;
    }
    if let Some(game) = win::find_game_window() {
        // SAFETY: the game's window handle; this app is in front (the user just clicked it).
        let _ = unsafe { windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow(game) };
    }
    let _ = app.emit_to(current_label(app), "reopen-overlay", ());
}

pub fn set_anchor(app: &AppHandle, anchor: Anchor) {
    *app.state::<OverlayState>().anchor.lock().unwrap() = Some(anchor);
}

fn overlay_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window(&current_label(app)).ok_or_else(|| "overlay window missing".into())
}

/**
 * Hides the overlays on screen for a screen capture (so their own text isn't read), without
 * changing their state: `show_after_capture` puts them back. Returns the ones hidden.
 */
pub struct HiddenCapture { windows: Vec<(String, isize)>, generation: u64 }
impl HiddenCapture { pub fn is_empty(&self) -> bool { self.windows.is_empty() } }

pub fn hide_for_capture(app: &AppHandle) -> HiddenCapture {
    let generation = app.state::<OverlayState>().generation.load(Ordering::SeqCst);
    let mut hidden = Vec::new();
    for (label, window) in app.webview_windows() {
        if !label.starts_with("overlay") && label != crate::labels::LABELS {
            continue;
        }
        let Some(hwnd) = overlay_hwnd(&window) else { continue };
        // SAFETY: a live window handle of this app.
        unsafe {
            if IsWindowVisible(HWND(hwnd as _)).as_bool() {
                let _ = ShowWindow(HWND(hwnd as _), SW_HIDE);
                hidden.push((label, hwnd));
            }
        }
    }
    HiddenCapture { windows: hidden, generation }
}

pub fn show_after_capture(app: &AppHandle, hidden: &HiddenCapture) {
    if win::find_game_window().is_none() { return; }
    // Closed, or shown again, meanwhile: only the pinned overlays left on screen come back.
    let same = app.state::<OverlayState>().generation.load(Ordering::SeqCst) == hidden.generation;
    let current = current_label(app);
    let live: HashSet<isize> = app.webview_windows().values().filter_map(overlay_hwnd).collect();
    for (label, hwnd) in &hidden.windows {
        let left_pinned = label.starts_with(OVERLAY_LABEL) && *label != current;
        if !live.contains(hwnd) || !(same || left_pinned) { continue; }
        // SAFETY: handles from `hide_for_capture`; shown again without taking the focus.
        let _ = unsafe { ShowWindow(HWND(*hwnd as _), SW_SHOWNOACTIVATE) };
    }
}

fn overlay_hwnd(window: &WebviewWindow) -> Option<isize> {
    window.hwnd().ok().map(|h| h.0 as isize)
}

fn mouse_button_down() -> bool {
    is_key_down(VK_LBUTTON) || is_key_down(VK_RBUTTON)
}

/// Height, in logical pixels, available to the overlay (the game window's height).
#[tauri::command]
pub fn overlay_max_height(app: AppHandle) -> Result<f64, String> {
    let window = overlay_window(&app)?;
    let anchor = app.state::<OverlayState>().anchor.lock().unwrap().ok_or("no anchor")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    Ok(anchor.game.height as f64 / scale)
}

/// How the page asks for the overlay.
#[derive(Clone, Copy, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shown {
    /// Only its content changed: the overlay on screen takes its new size, and is never opened by it.
    refit: bool,
    /// Where it is, as far as it fits, rather than at its usual place.
    in_place: bool,
    /// See `OverlayState::stays`.
    stays: bool,
    /// Place the overlay immediately to the right of this physical screen X (e.g. the stash edge).
    beside_x: Option<i32>,
    /// Automatically pin the overlay so the player can click through stash tabs without closing it.
    auto_pin: bool,
}

/// Positions and shows the overlay, sized to its content (logical pixels).
#[tauri::command]
pub fn show_overlay(app: AppHandle, window: WebviewWindow, content_width: f64, content_height: f64, ocr_session: Option<u64>, how: Option<Shown>) -> Result<(), String> {
    let how = how.unwrap_or_default();
    if ocr_session.is_some_and(|session| !crate::labels::session_current(session)) { return Ok(()); }
    if !is_current(&app, &window) {
        return Ok(()); // A pinned overlay left on screen: it stays where the user put it.
    }
    if win::find_game_window().is_none() {
        dismiss_without_game(&app);
        return Ok(());
    }
    let state = app.state::<OverlayState>();
    let already_shown = state.visible.load(Ordering::SeqCst);
    if how.refit && !already_shown {
        return Ok(()); // Closed while the page was measuring: it isn't opened again.
    }
    state.stays.store(how.stays, Ordering::SeqCst);
    let anchor = state.anchor.lock().unwrap().ok_or("no anchor")?;
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let game = anchor.game;
    let before = area_of(overlay_hwnd(&window).unwrap_or_default());

    let width = ((content_width * scale).round() as i32).min(game.width).max(1);
    let height = ((content_height * scale).ceil() as i32).min(game.height).max(1);
    let (x, y) = if let Some(right_x) = how.beside_x {
        (
            (right_x + (12.0 * scale).round() as i32).clamp(game.left, (game.left + game.width - width).max(game.left)),
            game.top + ((game.height - height) / 2).max(0),
        )
    } else {
        match settings::current(&app).overlay.position {
            // Where the user last put it, kept inside the game window.
            Some(p) => (
                (game.left + p.x).clamp(game.left, (game.left + game.width - width).max(game.left)),
                (game.top + p.y).clamp(game.top, (game.top + game.height - height).max(game.top)),
            ),
            // Default: dead-center of the game window.
            None => (
                game.left + ((game.width - width) / 2).max(0),
                game.top + ((game.height - height) / 2).max(0),
            ),
        }
    };
    let (x, y) = beside_pinned(&app, &window, (x, y), width, height, game);
    let (x, y) = if how.in_place && already_shown {
        // Another width: the usual place across the screen, the same height on it.
        let left = if (before.right - before.left - width).abs() <= 1 { before.left } else { x };
        keep_place((left, before.top), (width, height), Area { left: game.left, top: game.top, right: game.left + game.width, bottom: game.top + game.height })
    } else {
        (x, y)
    };

    crate::debug::line(format!(
        "[overlay] shown{}: {width}x{height} at {x},{y} (content {content_width:.0}x{content_height:.0}, display scale {scale}, position {})",
        if state.pinned.load(Ordering::SeqCst) { " (pinned, kept as is)" } else { "" },
        if how.beside_x.is_some() { "beside stash" } else if settings::current(&app).overlay.position.is_some() { "saved by the user" } else { "default" }
    ));
    // A pinned overlay keeps the position and size the user gave it.
    if !state.pinned.load(Ordering::SeqCst) {
        window.set_size(PhysicalSize::new(width, height)).map_err(|e| e.to_string())?;
        window.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())?;
    }
    if how.auto_pin && !state.pinned.load(Ordering::SeqCst) {
        state.pinned.store(true, Ordering::SeqCst);
        if settings::current(&app).overlay.pinned_stays {
            prepare_spare(&app);
        }
    }
    if how.refit {
        return Ok(()); // On screen and watched already.
    }
    let hwnd = HWND(overlay_hwnd(&window).ok_or("no overlay handle")? as _);
    // SAFETY: valid window handle; show and raise without activating (the game keeps focus).
    // WS_EX_NOACTIVATE also keeps clicks on the overlay from activating it: the game stays in
    // front, so its "mute in background" option doesn't cut the sound.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if style & WS_EX_NOACTIVATE.0 as isize == 0 {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | WS_EX_NOACTIVATE.0 as isize);
        }
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }

    state.visible.store(true, Ordering::SeqCst);
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || watch_cursor(app, generation, anchor, scale, already_shown.then_some(before)));
    Ok(())
}

/// The overlays left pinned on screen: the new one goes beside them rather than over them
/// (right of the one it would cover, or left of it when there's no room), inside the game.
fn beside_pinned(app: &AppHandle, window: &WebviewWindow, at: (i32, i32), width: i32, height: i32, game: Rect) -> (i32, i32) {
    let others: Vec<RECT> = overlay_windows(app)
        .iter()
        .filter(|w| w.label() != window.label() && w.is_visible().unwrap_or(false))
        .filter_map(overlay_hwnd)
        .map(win::window_rect)
        .collect();
    let overlaps = |x: i32, y: i32, r: &RECT| x < r.right && x + width > r.left && y < r.bottom && y + height > r.top;
    let (mut x, y) = at;
    for _ in 0..others.len() {
        let Some(hit) = others.iter().find(|r| overlaps(x, y, r)) else { break };
        x = if hit.right + width <= game.left + game.width { hit.right } else { (hit.left - width).max(game.left) };
    }
    (x, y)
}

/// Saves the overlay's current position (relative to the game window) for next time.
#[tauri::command]
pub fn remember_overlay_position(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    if !is_current(&app, &window) {
        return Ok(()); // A pinned overlay left on screen: its place is its own.
    }
    let game = win::game_client_rect().ok_or("game window not found")?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    settings::update(&app, |s| {
        s.overlay.position = Some(settings::Offset { x: pos.x - game.left, y: pos.y - game.top });
        Ok(())
    })?;
    Ok(())
}

/// A box to type in got the focus in the overlay (on: true): the overlay takes the keyboard,
/// so what the user types goes to it, not to the game. Left (on: false): the game gets the
/// keyboard back and the overlay goes back to never taking it.
#[tauri::command]
pub fn overlay_keyboard(window: WebviewWindow, on: bool) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
    let raw = overlay_hwnd(&window).ok_or("no overlay handle")?;
    let hwnd = HWND(raw as _);
    // SAFETY: a live window handle of this app.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if on {
            if !IsWindowVisible(hwnd).as_bool() {
                return Ok(()); // Closed meanwhile.
            }
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style & !(WS_EX_NOACTIVATE.0 as isize));
            // The user just clicked the overlay: Windows lets it come to the front.
            let _ = SetForegroundWindow(hwnd);
        } else {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | WS_EX_NOACTIVATE.0 as isize);
            give_keyboard_back(raw);
        }
    }
    Ok(())
}

/// Pinned overlay whose content changed (a currency ticked…): its height follows the content
/// (logical pixels), as far as the bottom of the game window. Position and width are kept.
#[tauri::command]
pub fn fit_overlay_height(app: AppHandle, window: WebviewWindow, content_height: f64, stays: Option<bool>) -> Result<(), String> {
    if is_current(&app, &window) {
        app.state::<OverlayState>().stays.store(stays.unwrap_or_default(), Ordering::SeqCst);
    }
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let room = win::game_client_rect().map_or(i32::MAX, |game| game.top + game.height - pos.y).max(1);
    let height = ((content_height * scale).ceil() as i32).clamp(1, room) as u32;
    if height != size.height {
        window.set_size(PhysicalSize::new(size.width, height)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_overlay_pinned(app: AppHandle, window: WebviewWindow, pinned: bool) {
    if !is_current(&app, &window) {
        // A pinned overlay left on screen has nothing to come back to: unpinned, it goes.
        if !pinned {
            close_left_behind(&app, &window);
        }
        return;
    }
    app.state::<OverlayState>().pinned.store(pinned, Ordering::SeqCst);
    if pinned && settings::current(&app).overlay.pinned_stays {
        prepare_spare(&app);
    }
}

#[tauri::command]
pub fn hide_overlay(app: AppHandle, window: WebviewWindow) {
    if is_current(&app, &window) {
        hide(&app, "a button of the window");
    } else {
        close_left_behind(&app, &window);
    }
}

/// Closes the overlay. Why goes to the normal log, so that a report of an overlay that went away can
/// be explained: never what it showed.
pub fn hide(app: &AppHandle, reason: &str) {
    crate::labels::hide_labels(app.clone());
    let state = app.state::<OverlayState>();
    if is_visible(app) {
        let view = if state.stays.load(Ordering::SeqCst) { " (Advanced Trading or Crafting)" } else { "" };
        crate::log::line(format!("Overlay closed{view}: {reason}."));
        crate::debug::line(format!("[overlay] closed: {reason}"));
    }
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.pinned.store(false, Ordering::SeqCst);
    state.visible.store(false, Ordering::SeqCst);
    let label = current_label(app);
    let _ = app.emit("overlay-hidden", &label);
    let Some(window) = app.get_webview_window(&label) else { return };
    // Shown with ShowWindow (to avoid stealing focus), so Tauri doesn't know it is
    // visible and its hide() would be a no-op: hide it the same way.
    if let Some(hwnd) = overlay_hwnd(&window) {
        // Closed while typing: Windows would pick the next window to put in front by itself.
        if foreground() == hwnd {
            give_keyboard_back(hwnd);
        }
        // SAFETY: valid window handle.
        let _ = unsafe { ShowWindow(HWND(hwnd as _), SW_HIDE) };
    }
}

fn area_of(hwnd: isize) -> Area {
    let RECT { left, top, right, bottom } = win::window_rect(hwnd);
    Area { left, top, right, bottom }
}

/// A window that goes with the overlay: another overlay, a note, the labels, or a drop-down list
/// (WebView2 opens it as a window of its own). Not the main window: going there is leaving the overlay.
fn goes_with_overlay(app: &AppHandle, hwnd: isize) -> bool {
    let root = win::root_owner(hwnd);
    let main = app.get_webview_window("main").and_then(|w| overlay_hwnd(&w));
    root != 0 && Some(root) != main && win::is_of_this_app(root)
}

/// Closes the overlay when it should (see `Watch`). One watcher at a time, from the overlay's
/// opening until it closes or is opened for something else. `before`: its place, if already shown.
fn watch_cursor(app: AppHandle, generation: u64, anchor: Anchor, scale: f64, before: Option<Area>) {
    let Some(window) = app.get_webview_window(&current_label(&app)) else { return };
    let overlay = overlay_hwnd(&window).unwrap_or_default();
    let game = win::find_game_window().map(|h| h.0 as isize).unwrap_or_default();
    let current = settings::current(&app);
    // Main and alternate keys alike.
    let sets = [&current.shortcuts, &current.alt_shortcuts];
    let keep_open: Vec<u16> =
        sets.iter().filter(|s| s.keep_open.is_set()).map(|s| s.keep_open.vk as u16).collect();
    // Holding the shortcut that opened the overlay keeps it open too (a mouse button bound to
    // a key, for instance): a mouse button is swallowed by the hook, so the hook tracks it.
    let openers: Vec<&crate::settings::Binding> = sets
        .iter()
        .flat_map(|shortcuts| {
            if anchor.trade {
                vec![if anchor.sticky { &shortcuts.trade_search } else { &shortcuts.trade_site }]
            } else if anchor.sticky {
                // The compare key opens a sticky overlay too: any may be held.
                vec![&shortcuts.mod_check_sticky, &shortcuts.compare]
            } else {
                vec![&shortcuts.mod_check]
            }
        })
        .filter(|b| b.is_set())
        .collect();
    let opener_held = || {
        openers.iter().any(|b| if b.is_mouse() { crate::hotkeys::action_button_held() } else { crate::hotkeys::key_held(b.vk as u16) })
    };
    let state = app.state::<OverlayState>();
    let is_current = || state.generation.load(Ordering::SeqCst) == generation;
    let started = Instant::now();
    let mut watch = Watch::new(
        if before.is_some() { cursor_pos() } else { anchor.cursor },
        before.unwrap_or_else(|| area_of(overlay)),
        before.is_some(),
        mouse_button_down(),
        CLOSE_DISTANCE * scale,
        scale,
    );

    let (reason, front) = loop {
        sleep(WATCH_INTERVAL);
        if !is_current() {
            return;
        }
        if win::find_game_window().is_none() {
            dismiss_without_game(&app);
            return;
        }
        let cursor = cursor_pos();
        let area = area_of(overlay); // Live: the user may have moved or resized it.
        let fg = foreground();
        let sample = Sample {
            now: started.elapsed(),
            front: match fg {
                0 => Front::Nothing,
                _ if fg == game => Front::Game,
                _ if fg == overlay || goes_with_overlay(&app, fg) => Front::Ours,
                _ => Front::Other,
            },
            cursor,
            area,
            over_ours: !area.contains(cursor) && goes_with_overlay(&app, win::window_at(cursor)),
            down: mouse_button_down(),
            // Released by the copy (Alt, the shortcut's key) but still held: counted as held.
            held: keep_open.iter().any(|&k| crate::hotkeys::key_held(k)) || opener_held() || crate::mod_check_repeating(),
            stays: anchor.sticky || state.stays.load(Ordering::SeqCst),
        };
        if state.pinned.load(Ordering::SeqCst) {
            watch.pinned(sample); // Only the close button closes it.
            continue;
        }
        if let Some(reason) = watch.step(sample) {
            break (reason, main_in_front(&app, fg));
        }
    };
    let detail = if reason == Reason::LeftGame && front { "the DabloonPoe window came in front" } else { reason.text() };
    let resized = match watch.since_resize(started.elapsed()) {
        Some(ago) if ago < Duration::from_secs(5) => format!(", {} ms after a resize", ago.as_millis()),
        _ => String::new(),
    };
    if is_current() {
        hide(&app, &format!("{detail}{resized}"));
    }
}

fn main_in_front(app: &AppHandle, front: isize) -> bool {
    app.get_webview_window("main").and_then(|w| overlay_hwnd(&w)) == Some(front)
}

/// Called independently of cursor watchers: pinned windows left behind have no watcher.
pub fn dismiss_without_game(app: &AppHandle) {
    let state = app.state::<OverlayState>();
    let was_visible = is_visible(app);
    if !invalidate_missing_game(&state, win::find_game_window().is_some()) { return; }
    if was_visible {
        crate::log::line("Overlay closed: the game's window is gone.");
    }
    hide(app, "the game's window is gone");
    for window in overlay_windows(app) {
        if let Some(hwnd) = overlay_hwnd(&window) {
            // SAFETY: live app-owned window; never activates another application.
            let _ = unsafe { ShowWindow(HWND(hwnd as _), SW_HIDE) };
        }
    }
    let _ = app.emit("overlay-hidden", Option::<String>::None);
    crate::labels::hide_labels(app.clone());
}
fn invalidate_missing_game(state: &OverlayState, game_exists: bool) -> bool {
    if game_exists || state.anchor.lock().unwrap().take().is_none() {
        return false;
    }
    state.generation.fetch_add(1, Ordering::SeqCst);
    state.visible.store(false, Ordering::SeqCst);
    state.pinned.store(false, Ordering::SeqCst);
    true
}

#[cfg(test)]
mod lifecycle_tests {
    use super::*;

    #[test]
    fn game_exit_invalidates_visible_hidden_and_pinned_sessions() {
        for visible in [false, true] {
            for pinned in [false, true] {
                let state = OverlayState::default();
                *state.anchor.lock().unwrap() = Some(Anchor {
                    cursor: (-1600, 40),
                    game: Rect { left: -1920, top: -200, width: 1920, height: 1080 },
                    sticky: pinned, trade: false,
                });
                state.visible.store(visible, Ordering::SeqCst);
                state.pinned.store(pinned, Ordering::SeqCst);
                assert!(!invalidate_missing_game(&state, true));
                assert!(state.anchor.lock().unwrap().is_some());
                let generation = state.generation.load(Ordering::SeqCst);
                assert!(invalidate_missing_game(&state, false));
                assert!(state.anchor.lock().unwrap().is_none());
                assert!(!state.visible.load(Ordering::SeqCst));
                assert!(!state.pinned.load(Ordering::SeqCst));
                assert_ne!(state.generation.load(Ordering::SeqCst), generation);
                assert!(!invalidate_missing_game(&state, false));
            }
        }
    }
}