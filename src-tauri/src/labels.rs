//! Price labels drawn over the game, beside the lines a screen read found (the Runeshape
//! tome's runes…): a transparent window the mouse goes through, hidden as soon as the
//! player presses a key, clicks or scrolls (the page may have changed), after `SHOWN_FOR`, or when
//! the game is no longer in front. The screen is never captured from here: one key press, one
//! capture (lib.rs). Nothing is sent to the game.

use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};
static SESSION: AtomicU64 = AtomicU64::new(0);
pub fn begin_session() -> u64 { SESSION.fetch_add(1, Ordering::SeqCst) + 1 }
pub fn session_current(session: u64) -> bool { SESSION.load(Ordering::SeqCst) == session }
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_EXSTYLE, GetWindowLongPtrW, HWND_TOPMOST, SW_HIDE, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SetWindowLongPtrW, SetWindowPos, ShowWindow, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TRANSPARENT,
};

use crate::{ocr, win};

pub const LABELS: &str = "labels";

/// How long the labels stay: time to read a list, without staying long over another page.
const SHOWN_FOR: Duration = Duration::from_secs(10);
static SHOWN: AtomicBool = AtomicBool::new(false);

/// Grace window after pressing Screen Read so key-up/micro-input does not silently cancel OCR.
const INPUT_GRACE: Duration = Duration::from_millis(350);
/// The player pressed a key, clicked or scrolled since the last screen read began. Only that: not
/// which key, nor how many times.
static INPUT_SEEN: AtomicBool = AtomicBool::new(false);
/// When the latest screen read started.
static STARTED: Mutex<Option<Instant>> = Mutex::new(None);
/// When labels last left the screen.
static CLEARED: Mutex<Option<Instant>> = Mutex::new(None);

/// Called by the input hooks: a single atomic write, the hiding is done by the labels' own thread.
pub fn note_input() {
    if !SHOWN.load(Ordering::SeqCst)
        && STARTED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some_and(|at| at.elapsed() < INPUT_GRACE)
    {
        return;
    }
    INPUT_SEEN.store(true, Ordering::SeqCst);
}

pub fn input_seen() -> bool {
    INPUT_SEEN.load(Ordering::SeqCst)
}

/// True when the current screen read has been running longer than `limit` (allows a fresh press to supersede a slow/stuck scan).
pub fn read_elapsed_over(limit: Duration) -> bool {
    STARTED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some_and(|at| at.elapsed() >= limit)
}

/// A new screen read: the labels of the last one go first, and the input is watched from now on.
pub fn start_read(app: &AppHandle) -> u64 {
    if SHOWN.load(Ordering::SeqCst) {
        hide_labels(app.clone());
    }
    *STARTED.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    INPUT_SEEN.store(false, Ordering::SeqCst);
    begin_session()
}

/// Labels left the screen so recently that a capture could still hold them.
pub fn just_cleared() -> bool {
    CLEARED.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() < Duration::from_millis(60))
}

fn must_hide(shown_for: Duration, game_focused: bool, input: bool) -> bool {
    input || shown_for >= SHOWN_FOR || !game_focused
}

/// The labels of a read may be shown: no newer read nor cancellation, and the page it read is untouched.
fn may_show(current: bool, game_focused: bool, input: bool) -> bool {
    current && !must_hide(Duration::ZERO, game_focused, input)
}

/// One label: its text at the right of a line read, in screen pixels.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Label {
    pub x: i32,
    pub y: i32,
    pub height: i32,
    pub text: String,
    /// Greyed: a reward without a price ("no price").
    #[serde(default)]
    pub muted: bool,
    /// The note of a list read again by itself: a green "OCR ON" dot shows it's running.
    #[serde(default)]
    pub live: bool,
    /// The most expensive line of the list: drawn in the chosen colour.
    #[serde(default)]
    pub best: bool,
    /// The width of the stash cell this price is written in, at its bottom; 0: beside a line.
    #[serde(default)]
    pub cell: i32,
    /// Optional stat rank badge (S+, S, A, B) shown alongside a modifier tier.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rank: Option<String>,
}

/// The screen area to read again, in screen pixels.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Clone, Serialize)]
struct LabelsEvent {
    /// Positions relative to the labels window (the game's client area).
    labels: Vec<Label>,
    /// The names read, to find them again.
    names: Vec<String>,
}

fn hwnd(window: &WebviewWindow) -> Option<HWND> {
    window.hwnd().ok().map(|h| HWND(h.0 as _))
}

/// Shows the labels over the game window, the mouse going through them.
#[tauri::command]
pub fn show_labels(app: AppHandle, labels: Vec<Label>, names: Vec<String>, session: u64) -> Result<(), String> {
    if !may_show(session_current(session), win::is_game_focused(), input_seen()) { return Err("expired screen read".into()); }
    let window = app.get_webview_window(LABELS).ok_or("labels window missing")?;
    let game = win::game_client_rect().ok_or("no game window")?;
    window.set_size(PhysicalSize::new(game.width, game.height)).map_err(|e| e.to_string())?;
    window.set_position(PhysicalPosition::new(game.left, game.top)).map_err(|e| e.to_string())?;
    let relative = labels.into_iter().map(|l| Label { x: l.x - game.left, y: l.y - game.top, ..l }).collect();
    let _ = app.emit_to(LABELS, "labels", LabelsEvent { labels: relative, names });
    let hwnd = hwnd(&window).ok_or("no labels window handle")?;
    // SAFETY: a live window handle of this app. Click-through (transparent to the mouse) and
    // never activated: the game keeps the focus and every click.
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let wanted = (WS_EX_NOACTIVATE.0 | WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0) as isize;
        if style & wanted != wanted {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | wanted);
        }
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
    SHOWN.store(true, Ordering::SeqCst);
    // Cancelled meanwhile: nothing would hide them later.
    if !session_current(session) {
        hide_labels(app);
        return Err("expired screen read".into());
    }
    let since = Instant::now();
    std::thread::spawn(move || {
        while session_current(session) {
            if must_hide(since.elapsed(), win::is_game_focused(), input_seen()) {
                // Unless a new read began just now: it isn't cancelled.
                if end_session(session) {
                    clear(&app);
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
    });
    crate::debug::line("[labels] shown");
    Ok(())
}

#[tauri::command]
pub fn hide_labels(app: AppHandle) {
    begin_session();
    clear(&app);
}

/// Ends this session; false when it isn't the current one anymore.
fn end_session(session: u64) -> bool {
    SESSION.compare_exchange(session, session + 1, Ordering::SeqCst, Ordering::SeqCst).is_ok()
}

/// Takes the labels off the screen.
fn clear(app: &AppHandle) {
    let was_shown = SHOWN.swap(false, Ordering::SeqCst);
    let _ = app.emit("ocr-cancelled", ());
    if let Some(window) = app.get_webview_window(LABELS) {
        if let Some(hwnd) = hwnd(&window) {
            // SAFETY: a live window handle of this app.
            let _ = unsafe { ShowWindow(hwnd, SW_HIDE) };
        }
        if was_shown {
            *CLEARED.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
        }
        let _ = app.emit_to(LABELS, "labels", LabelsEvent { labels: Vec::new(), names: Vec::new() });
        crate::debug::line("[labels] hidden");
    }
}

#[derive(Serialize)]
pub struct RegionRead {
    /// The game is in front: when it isn't, nothing is read.
    focused: bool,
    lines: Vec<ocr::Line>,
}

/// Legacy tracking commands cannot capture the screen without a manual key press.
#[tauri::command]
pub async fn region_signature(area: Area) -> Result<Vec<u8>, String> {
    let _ = area;
    Ok(Vec::new())
}

#[tauri::command]
pub async fn read_region(area: Area) -> Result<RegionRead, String> {
    let _ = area;
    Ok(RegionRead { focused: false, lines: Vec::new() })
}

#[cfg(test)]
mod lifecycle_tests {
    use super::*;
    #[test]
    fn labels_go_after_the_delay_or_when_the_game_is_left() {
        assert!(!must_hide(Duration::ZERO, true, false));
        assert!(!must_hide(SHOWN_FOR - Duration::from_millis(1), true, false));
        assert!(must_hide(SHOWN_FOR, true, false));
        assert!(must_hide(Duration::ZERO, false, false));
        assert!(must_hide(Duration::ZERO, true, true));
    }
    #[test]
    fn labels_of_a_page_touched_during_its_read_never_show() {
        assert!(may_show(true, true, false));
        assert!(!may_show(true, true, true));
        assert!(!may_show(false, true, false));
        assert!(!may_show(true, false, false));
    }
    /// GGG's rule, one key press for one action: nothing here may look at the screen again.
    #[test]
    fn labels_never_capture_the_screen() {
        let code = include_str!("labels.rs").split("#[cfg(test)]").next().unwrap();
        assert!(!code.contains("capture("));
    }
    #[test]
    fn a_closed_session_cannot_publish_late_results() {
        let old = begin_session();
        let new = begin_session();
        assert!(!session_current(old));
        // The old labels' own thread, late, doesn't cancel the new read.
        assert!(!end_session(old));
        assert!(session_current(new));
        assert!(end_session(new));
        assert!(!session_current(new));
    }
}
