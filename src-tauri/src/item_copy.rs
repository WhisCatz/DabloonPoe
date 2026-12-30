//! Copies the hovered item's text from Path of Exile 2.
//!
//! GGG compliance: one user key press triggers exactly one in-game action,
//! the game's own item copy (Ctrl+C, advanced text included), and the clipboard is read once:
//! "Reading from the screen or clipboard may only be performed once per manual key press."
//! We never read game memory or network traffic; the only data source is the clipboard.
//!
//! The copy is detected with Windows' clipboard sequence number, which goes up whenever
//! anything is copied: checking it doesn't read the clipboard. Only once it changed is the
//! text read, a single time. Nothing is saved, cleared or put back: after a check the item's
//! text stays on the clipboard, as after the game's own Ctrl + C.

use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput, VIRTUAL_KEY, VK_C,
    VK_CONTROL, VK_F, VK_LCONTROL, VK_LMENU, VK_LSHIFT, VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_SHIFT, VK_V,
};

use crate::win::is_key_down;

const COPY_TIMEOUT: Duration = Duration::from_millis(1000);
/// How often the sequence number (not the clipboard) is checked.
const SEQUENCE_POLL: Duration = Duration::from_millis(10);
/// Once the number moved, how long it must hold still (the game done writing) before the one read.
const SETTLE: Duration = Duration::from_millis(60);
/// Wait between Ctrl+F (focuses PoE2's search box) and Ctrl+V (pastes the regex).
const FIND_PASTE_GAP: Duration = Duration::from_millis(70);
/// Wait after Ctrl+V before restoring the user's previous clipboard text so PoE2 finishes reading it.
const CLIPBOARD_RESTORE_WAIT: Duration = Duration::from_millis(150);

/// Copies `pattern` to the clipboard, sends Ctrl+F then Ctrl+V to focus and fill PoE2's
/// vendor/stash highlight box, and restores the previous clipboard text if unchanged.
pub fn paste_regex(pattern: &str, shortcut_keys: &[u16]) -> Result<(), String> {
    let previous = {
        let mut clipboard = arboard::Clipboard::new()
            .map_err(|e| format!("Could not open clipboard ({e})"))?;
        let prev = clipboard.get_text().ok();
        clipboard
            .set_text(pattern.to_string())
            .map_err(|e| format!("Could not write regex to clipboard ({e})"))?;
        prev
    };

    crate::hotkeys::forget_released_keys();
    release_held(shortcut_keys);
    send_find_and_paste();

    if let Some(prev) = previous {
        sleep(CLIPBOARD_RESTORE_WAIT);
        if let Ok(mut clipboard) = arboard::Clipboard::new()
            && clipboard.get_text().ok().as_deref() == Some(pattern)
        {
            let _ = clipboard.set_text(prev);
        }
    }
    Ok(())
}

/// Sends Ctrl+C to the game and returns the copied item text (one clipboard read).
pub fn copy_hovered_item(shortcut_keys: &[u16]) -> Result<String, String> {
    // SAFETY: plain Windows call, no arguments.
    let before = unsafe { GetClipboardSequenceNumber() };

    crate::hotkeys::forget_released_keys();
    release_held(shortcut_keys);
    send_copy();

    let started = Instant::now();
    // SAFETY: as above.
    let mut seen = unsafe { GetClipboardSequenceNumber() };
    while seen == before {
        if started.elapsed() > COPY_TIMEOUT {
            crate::log::line(format!("Mod check: the game copied nothing in {} ms.", COPY_TIMEOUT.as_millis()));
            return Err("No item text on the clipboard (is the cursor over an item?)".to_string());
        }
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        seen = unsafe { GetClipboardSequenceNumber() };
    }
    // The game may write in several steps (a long unique): wait until the number holds still.
    let mut still = Instant::now();
    while still.elapsed() < SETTLE && started.elapsed() < COPY_TIMEOUT * 2 {
        sleep(SEQUENCE_POLL);
        // SAFETY: as above.
        let now = unsafe { GetClipboardSequenceNumber() };
        if now != seen {
            seen = now;
            still = Instant::now();
        }
    }

    // The one read of this key press.
    let text = arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(|e| format!("The clipboard couldn't be read ({e})"))?;
    if is_item_text(&text) {
        crate::log::line(format!("Mod check: copied in {} ms ({} lines).", started.elapsed().as_millis(), text.lines().count()));
        Ok(text)
    } else {
        // Only its size in the log: it may be anything the user had copied.
        Err(format!("The game copied something that isn't an item's text ({} characters)", text.chars().count()))
    }
}

/// Time between the injected key events. Sent all at once, the game (which reads the keyboard
/// once per frame) can miss the Alt release: it then believes Alt is still held and leaves the
/// item's detailed tooltip open and stuck. Same keys, same single copy, just spaced out.
pub(crate) const KEY_GAP: Duration = Duration::from_millis(25);

/// Releases the shortcut's own key if the user still holds it (key-up only, nothing pressed):
/// otherwise its key repeats reach the game once Alt joins the held keys (D moves the character).
fn release_held(keys: &[u16]) {
    for &vk in keys {
        let vk = VIRTUAL_KEY(vk);
        if is_key_down(vk) {
            crate::hotkeys::released_by_copy(vk.0);
            // SAFETY: a fully initialised keyboard event.
            unsafe {
                SendInput(&[key(vk, true)], std::mem::size_of::<INPUT>() as i32);
            }
        }
    }
}

/// Presses Ctrl+C once, as Exiled Exchange 2 does: the game now puts the advanced text (modifier
/// headers, tiers, ranges) in its plain copy, and it answers Ctrl+C on items where it ignores
/// Ctrl+Alt+C (a Vaal unique such as Zerphi's Genesis). Alt and Shift still held from the user's
/// shortcut (Alt + V) are released first, else the game would get Ctrl+Alt+C again; a held Ctrl is
/// reused and left down.
fn send_copy() {
    let ctrl_held = is_key_down(VK_CONTROL);

    let mut inputs = Vec::new();
    for vk in [VK_SHIFT, VK_MENU] {
        if is_key_down(vk) {
            crate::hotkeys::released_by_copy(vk.0);
            inputs.push(key(vk, true));
        }
    }
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, false));
    }
    inputs.push(key(VK_C, false));
    inputs.push(key(VK_C, true));
    if !ctrl_held {
        inputs.push(key(VK_CONTROL, true));
    }

    for (i, input) in inputs.iter().enumerate() {
        if i > 0 {
            sleep(KEY_GAP);
        }
        // SAFETY: a fully initialised keyboard event.
        unsafe {
            SendInput(std::slice::from_ref(input), std::mem::size_of::<INPUT>() as i32);
        }
    }
}

/// Presses Ctrl+F (focuses and selects PoE2's vendor/stash search box) followed by Ctrl+V.
/// Releases left/right Shift and Alt explicitly (games polling side-specific VKs can otherwise
/// see Ctrl+Shift+F and ignore it) and checks Ctrl before each chord in case the user releases
/// a Ctrl-based shortcut mid-sequence.
fn send_find_and_paste() {
    send_ctrl_chord(VK_F);
    sleep(FIND_PASTE_GAP);
    send_ctrl_chord(VK_V);
}

fn send_ctrl_chord(target: VIRTUAL_KEY) {
    let mut inputs = Vec::new();
    for (left, right, generic) in [
        (VK_LSHIFT, VK_RSHIFT, VK_SHIFT),
        (VK_LMENU, VK_RMENU, VK_MENU),
    ] {
        let mut released_side = false;
        for specific in [left, right] {
            if is_key_down(specific) {
                crate::hotkeys::released_by_copy(specific.0);
                crate::hotkeys::released_by_copy(generic.0);
                inputs.push(key(specific, true));
                released_side = true;
            }
        }
        if !released_side && is_key_down(generic) {
            crate::hotkeys::released_by_copy(generic.0);
            inputs.push(key(generic, true));
        }
    }

    let ctrl_held = is_key_down(VK_LCONTROL) || is_key_down(VK_RCONTROL) || is_key_down(VK_CONTROL);
    if !ctrl_held {
        inputs.push(key(VK_LCONTROL, false));
    }
    inputs.push(key(target, false));
    inputs.push(key(target, true));
    if !ctrl_held {
        inputs.push(key(VK_LCONTROL, true));
    }

    for (i, input) in inputs.iter().enumerate() {
        if i > 0 {
            sleep(KEY_GAP);
        }
        // SAFETY: a fully initialised keyboard event.
        unsafe {
            SendInput(std::slice::from_ref(input), std::mem::size_of::<INPUT>() as i32);
        }
    }
}

pub(crate) fn key(vk: VIRTUAL_KEY, up: bool) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

/// Matches only the item-class headers supported by the clipboard parser.
fn is_item_text(text: &str) -> bool {
    ["Item Class: ", "Classe d'objet : ", "Classe d’objet : ",
     "Classe d'objet: ", "Classe d’objet: ", "Clase de objeto: "]
        .iter().any(|header| text.starts_with(header))
}

#[cfg(test)]
mod tests {
    use super::is_item_text;
    #[test]
    fn accepts_supported_clipboard_headers() {
        assert!(is_item_text(include_str!("../../src/item/fixtures/rare-dagger-es.txt")));
        for text in ["Item Class: Daggers", "Classe d'objet : Dagues", "Classe d’objet: Dagues"] {
            assert!(is_item_text(text));
        }
        for text in ["", "Clase de objeto", "Clase de objeto inventado", "Classe de texte", "hello", "Rareza: Raro"] {
            assert!(!is_item_text(text));
        }
    }
}
