//! Small Win32 helpers: game window lookup, cursor, keys and window rectangles.
//! Read-only queries about windows and input state; nothing touches the game process.

use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    ClientToScreen, GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VIRTUAL_KEY};
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, GetClientRect, GetCursorPos, GetForegroundWindow, GetWindowRect, IsIconic,
};
use windows::core::w;

/// A screen rectangle in physical pixels.
#[derive(Clone, Copy)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

/// The game's main window, found by its title.
pub fn find_game_window() -> Option<HWND> {
    // SAFETY: plain Win32 call with a static wide string.
    unsafe { FindWindowW(None, w!("Path of Exile 2")) }.ok()
}

/// Handle of the window in front, as an integer (comparable, and Send).
pub fn foreground() -> isize {
    // SAFETY: plain Win32 call.
    unsafe { GetForegroundWindow() }.0 as isize
}

/// True when the game window is in front.
pub fn is_game_focused() -> bool {
    find_game_window().is_some_and(|game| game.0 as isize == foreground())
}

/// True when the window belongs to the game's program (PathOfExile….exe), not to a folder or a page
/// with the same title. From Windows' list of programs: the game's process isn't opened.
pub fn is_game_process(hwnd: HWND) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0;
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut is_game = false;
    // SAFETY: valid out-pointers, the struct size set as required, and the snapshot closed after use.
    unsafe {
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
        let mut more = Process32FirstW(list, &mut entry).is_ok();
        while more {
            if entry.th32ProcessID == pid {
                is_game = is_game_program(&String::from_utf16_lossy(&entry.szExeFile));
                break;
            }
            more = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    is_game
}

fn is_game_program(name: &str) -> bool {
    name.to_ascii_lowercase().starts_with("pathofexile")
}

/// True when the game window is minimized; None when the game isn't running.
pub fn is_game_minimized() -> Option<bool> {
    // SAFETY: plain Win32 call on a window handle.
    find_game_window().map(|game| unsafe { IsIconic(game) }.as_bool())
}

/// The game window's client area, on screen.
pub fn game_client_rect() -> Option<Rect> {
    let hwnd = find_game_window()?;
    let mut rect = RECT::default();
    let mut origin = POINT::default();
    // SAFETY: valid window handle and out-pointers.
    unsafe {
        GetClientRect(hwnd, &mut rect).ok()?;
        ClientToScreen(hwnd, &mut origin).ok().ok()?;
    }
    Some(Rect { left: origin.x, top: origin.y, width: rect.right - rect.left, height: rect.bottom - rect.top })
}

/// Outer rectangle of a window, on screen.
pub fn window_rect(hwnd: isize) -> RECT {
    let mut rect = RECT::default();
    // SAFETY: window handle and out-pointer; an invalid handle just leaves the rect empty.
    let _ = unsafe { GetWindowRect(HWND(hwnd as _), &mut rect) };
    rect
}

/// The window on screen at this point (0: none).
pub fn window_at((x, y): (i32, i32)) -> isize {
    // SAFETY: plain Win32 call.
    unsafe { windows::Win32::UI::WindowsAndMessaging::WindowFromPoint(POINT { x, y }) }.0 as isize
}

/// The window a child or an owned window (a list, a dialog) belongs to.
pub fn root_owner(hwnd: isize) -> isize {
    use windows::Win32::UI::WindowsAndMessaging::{GA_ROOTOWNER, GetAncestor};
    // SAFETY: plain Win32 call; an invalid handle gives none.
    unsafe { GetAncestor(HWND(hwnd as _), GA_ROOTOWNER) }.0 as isize
}

/// True for a window of DabloonPoe, or of the WebView2 it started (its drop-down lists).
pub fn is_of_this_app(hwnd: isize) -> bool {
    use std::collections::HashMap;
    use std::sync::{LazyLock, Mutex};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    /// Asked at each pass while the overlay is shown: the list of programs is read once for each.
    static CHILDREN: LazyLock<Mutex<HashMap<u32, bool>>> = LazyLock::new(Default::default);
    let mut pid = 0;
    // SAFETY: valid out-pointer.
    unsafe { GetWindowThreadProcessId(HWND(hwnd as _), Some(&mut pid)) };
    let own = std::process::id();
    pid == own || (pid != 0 && *CHILDREN.lock().unwrap_or_else(|e| e.into_inner()).entry(pid).or_insert_with(|| parent_of(pid) == Some(own)))
}

/// The program that started this one, from Windows' list of programs.
fn parent_of(pid: u32) -> Option<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut parent = None;
    // SAFETY: the struct size set as required, and the snapshot closed after use.
    unsafe {
        let list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut more = Process32FirstW(list, &mut entry).is_ok();
        while more {
            if entry.th32ProcessID == pid {
                parent = Some(entry.th32ParentProcessID);
                break;
            }
            more = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    parent
}

pub fn cursor_pos() -> (i32, i32) {
    let mut p = POINT::default();
    // SAFETY: valid out-pointer.
    let _ = unsafe { GetCursorPos(&mut p) };
    (p.x, p.y)
}

/// Bounds of the screen the point is on.
pub fn monitor_rect(x: i32, y: i32) -> RECT {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: plain Win32 calls; the struct size is set as required.
    unsafe {
        let monitor = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
        let _ = GetMonitorInfoW(monitor, &mut info);
    }
    info.rcMonitor
}

/// True while a key or mouse button is held down.
pub fn is_key_down(vk: VIRTUAL_KEY) -> bool {
    // SAFETY: plain Win32 call.
    (unsafe { GetAsyncKeyState(vk.0 as i32) } as u16 & 0x8000) != 0
}

// Owned dialogs and child windows count as interaction inside this application.
pub fn foreground_is_ours() -> bool {
    use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetWindowThreadProcessId, GA_ROOTOWNER};
    let mut pid = 0;
    unsafe {
        let root = GetAncestor(GetForegroundWindow(), GA_ROOTOWNER);
        GetWindowThreadProcessId(root, Some(&mut pid));
    }
    pid == std::process::id()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_program_knows_its_parent() {
        let mut child = std::process::Command::new("cmd").args(["/c", "pause"]).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::null()).spawn().unwrap();
        assert_eq!(super::parent_of(child.id()), Some(std::process::id()));
        let _ = child.kill();
        let _ = child.wait();
    }

    #[test]
    fn only_the_games_own_programs() {
        for name in ["PathOfExile.exe", "PathOfExileSteam.exe", "PathOfExile_x64Steam.exe"] {
            assert!(super::is_game_program(name));
        }
        for name in ["explorer.exe", "chrome.exe", "dabloon-poe.exe", ""] {
            assert!(!super::is_game_program(name));
        }
    }
}
