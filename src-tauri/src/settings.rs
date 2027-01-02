//! User settings, stored as JSON in the app's config folder.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::log;

/// A keyboard key or mouse button, with optional modifiers.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    /// W3C key code ("KeyV", "F5", "AltLeft"…) or a mouse button
    /// ("MouseLeft", "MouseRight", "MouseMiddle", "MouseBack", "MouseForward"). For letters, digits
    /// and punctuation: the key typed (its place on a QWERTY keyboard), not the place pressed.
    pub code: String,
    /// Windows virtual-key code of `code` (mouse buttons included).
    pub vk: u32,
    /// Any of "Ctrl", "Alt", "Shift".
    #[serde(default)]
    pub modifiers: Vec<String>,
    /// Human-readable name, e.g. "Alt + V".
    pub label: String,
}

impl Binding {
    fn key(code: &str, vk: u32, modifiers: &[&str], label: &str) -> Self {
        Self {
            code: code.into(),
            vk,
            modifiers: modifiers.iter().map(|m| m.to_string()).collect(),
            label: label.into(),
        }
    }

    /// No key: the shortcut is off.
    pub fn none() -> Self {
        Self { code: String::new(), vk: 0, modifiers: Vec::new(), label: "Not set".into() }
    }

    pub fn is_set(&self) -> bool {
        !self.code.is_empty()
    }

    pub fn is_mouse(&self) -> bool {
        self.code.starts_with("Mouse")
    }

    pub fn has(&self, modifier: &str) -> bool {
        self.modifiers.iter().any(|m| m == modifier)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcuts {
    /// Copy the hovered item and show its possible mods.
    pub mod_check: Binding,
    /// Same, but the overlay stays open when the mouse moves away (no key to hold).
    #[serde(default = "default_mod_check_sticky")]
    pub mod_check_sticky: Binding,
    /// Held: keeps the overlay open while the mouse moves away.
    pub keep_open: Binding,
    /// Closes the overlay (only active while it is shown).
    pub close_overlay: Binding,
    /// Opens the DabloonPoe window, from anywhere. Not set by default.
    pub show_window: Binding,
    /// Copies the hovered item and shows the price check in the overlay.
    #[serde(default = "default_trade_search")]
    pub trade_search: Binding,
    /// Copies the hovered item and opens its search on the trade site, in the browser.
    #[serde(default = "default_trade_site")]
    pub trade_site: Binding,
    /// Reads the modifiers on screen (OCR), for what can't be copied (the Well of Souls…).
    #[serde(default = "default_screen_read")]
    pub screen_read: Binding,
    /// Copies the hovered item and compares it with the user's saved gear. Not set by default.
    pub compare: Binding,
    /// Toggles the Expedition cheatsheet overlay.
    pub expedition_cheatsheet: Binding,
    /// Toggles the Pricing Quick Guide reminder overlay. Not set by default.
    #[serde(default)]
    pub pricing_guide: Binding,
    /// Scans the currently open specialty stash tab (Currency, Essence, Abyss, …) for Stash Value.
    #[serde(default = "default_stash_scan")]
    pub stash_scan: Binding,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self {
            mod_check: Binding::none(),
            mod_check_sticky: default_mod_check_sticky(),
            keep_open: Binding::none(),
            close_overlay: Binding::key("Escape", 0x1B, &[], "Escape"),
            show_window: default_show_window(),
            trade_search: default_trade_search(),
            trade_site: default_trade_site(),
            screen_read: default_screen_read(),
            compare: Binding::none(),
            expedition_cheatsheet: default_expedition_cheatsheet(),
            pricing_guide: Binding::none(),
            stash_scan: default_stash_scan(),
        }
    }
}

impl Shortcuts {
    /// Every shortcut that acts when pressed (all but `keep_open`, held), with its name for the log.
    fn pressed(&mut self) -> [(&'static str, &mut Binding); 11] {
        // Every field named: a new shortcut doesn't compile until it is listed here.
        let Self { mod_check, mod_check_sticky, keep_open: _, close_overlay, show_window, trade_search, trade_site, screen_read, compare, expedition_cheatsheet, pricing_guide, stash_scan } = self;
        [
            ("mod check", mod_check), ("mod check (stays open)", mod_check_sticky), ("close overlay", close_overlay), ("open window", show_window),
            ("price check", trade_search), ("trade site", trade_site), ("screen read", screen_read), ("compare", compare),
            ("expedition cheatsheet", expedition_cheatsheet), ("pricing quick guide", pricing_guide), ("scan stash tab", stash_scan),
        ]
    }

    /// No key at all: the alternate shortcuts' default.
    pub fn none() -> Self {
        Self {
            mod_check: Binding::none(),
            mod_check_sticky: Binding::none(),
            keep_open: Binding::none(),
            close_overlay: Binding::none(),
            show_window: Binding::none(),
            trade_search: Binding::none(),
            trade_site: Binding::none(),
            screen_read: Binding::none(),
            compare: Binding::none(),
            expedition_cheatsheet: Binding::none(),
            pricing_guide: Binding::none(),
            stash_scan: Binding::none(),
        }
    }
}

/// Punctuation keys by virtual-key code. The last two have no code of their own on a QWERTY
/// keyboard ("Oem8": the ! of an AZERTY one). Same list as src/settings.ts.
const PUNCTUATION: [(u32, &str); 13] = [
    (0xBA, "Semicolon"), (0xBB, "Equal"), (0xBC, "Comma"), (0xBD, "Minus"), (0xBE, "Period"), (0xBF, "Slash"), (0xC0, "Backquote"),
    (0xDB, "BracketLeft"), (0xDC, "Backslash"), (0xDD, "BracketRight"), (0xDE, "Quote"), (0xDF, "Oem8"), (0xE2, "IntlBackslash"),
];

/// The code of a key a keyboard layout can move (letters, digits, punctuation), from what it types.
fn typed_code(vk: u32) -> Option<String> {
    match vk {
        0x41..=0x5A => Some(format!("Key{}", vk as u8 as char)),
        0x30..=0x39 => Some(format!("Digit{}", vk as u8 as char)),
        _ => PUNCTUATION.iter().find(|(v, _)| *v == vk).map(|(_, code)| (*code).to_string()),
    }
}

/// What such a code types: the reverse of `typed_code`.
fn typed_vk(code: &str) -> Option<u32> {
    (0x30..=0xE2).find(|vk| typed_code(*vk).is_some_and(|c| c == code))
}

/// The character a key types alone on the user's keyboard.
fn layout_char(vk: u32) -> Option<char> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{MAPVK_VK_TO_CHAR, MapVirtualKeyW};
    // SAFETY: plain Win32 call. The top bit only marks an accent key (^).
    let c = unsafe { MapVirtualKeyW(vk, MAPVK_VK_TO_CHAR) } & 0xFFFF;
    char::from_u32(c).filter(|c| !c.is_control() && *c != ' ')
}

/// Shortcuts saved up to 0.3.31 kept the place of the key pressed (the A of an AZERTY keyboard was
/// saved, shown and reserved as Q) beside the key typed, `vk`: the key typed wins. Nothing changes
/// where both agree (QWERTY), nor for the keys no layout moves, mouse buttons and unknown codes.
/// Two shortcuts never end up on the same key: the one already there stays, the other keeps the key
/// it worked with so far. Returns whether something changed.
fn migrate_shortcuts(main: &mut Shortcuts, alt: &mut Shortcuts, layout: impl Fn(u32) -> Option<char>) -> bool {
    // Held, not pressed: it can share its key with a shortcut.
    let mut changed = false;
    for hold in [&mut main.keep_open, &mut alt.keep_open] {
        if let Some(fixed) = typed_binding(hold, &layout) {
            *hold = fixed;
            changed = true;
        }
    }
    let same_key = |a: &Binding, b: &Binding| a.is_set() && a.vk == b.vk && ["Ctrl", "Alt", "Shift"].iter().all(|m| a.has(m) == b.has(m));
    let mut all: Vec<(String, &mut Binding)> = main.pressed().into_iter().map(|(n, b)| (n.to_string(), b)).collect();
    all.extend(alt.pressed().into_iter().map(|(n, b)| (format!("{n} (alternate)"), b)));
    let moved: Vec<Option<Binding>> = all.iter().map(|(_, b)| typed_binding(b, &layout)).collect();
    let mut taken: Vec<Binding> = all.iter().zip(&moved).filter(|(_, m)| m.is_none()).map(|((_, b), _)| (**b).clone()).collect();
    let mut refused = Vec::new();
    for (i, fixed) in moved.into_iter().enumerate() {
        let Some(fixed) = fixed else { continue };
        changed = true;
        if taken.iter().any(|t| same_key(t, &fixed)) {
            refused.push((i, fixed));
            continue;
        }
        log::line(format!("Settings: shortcut {} moved from {} to {}, the key typed.", all[i].0, all[i].1.code, fixed.code));
        taken.push(fixed.clone());
        *all[i].1 = fixed;
    }
    for (i, fixed) in refused {
        let (name, binding) = &mut all[i];
        let mut kept = binding.clone();
        kept.vk = typed_vk(&kept.code).unwrap_or(kept.vk);
        if same_key(&kept, &fixed) || taken.iter().any(|t| same_key(t, &kept)) {
            log::line(format!("Settings: shortcut {name} removed, both {} and {} are used by other shortcuts.", kept.code, fixed.code));
            kept = Binding::none();
        } else {
            log::line(format!("Settings: shortcut {name} stays on {}, {} is used by another shortcut.", kept.code, fixed.code));
            taken.push(kept.clone());
        }
        **binding = kept;
    }
    changed
}

/// The binding on the key typed; None when it already is (or isn't a key a layout moves).
fn typed_binding(binding: &Binding, layout: &impl Fn(u32) -> Option<char>) -> Option<Binding> {
    if typed_vk(&binding.code).is_none() && !matches!(binding.code.as_str(), "IntlRo" | "IntlYen") {
        return None;
    }
    let code = typed_code(binding.vk).filter(|code| *code != binding.code)?;
    let letter_or_digit = |code: &str| code.strip_prefix("Key").or(code.strip_prefix("Digit")).map(String::from);
    let old_name = binding.label.rsplit(" + ").next().unwrap_or_default();
    let name = letter_or_digit(&code)
        // Punctuation was already shown as typed, unless it took a letter's or digit's place, or is an accent key.
        .or_else(|| (letter_or_digit(&binding.code).is_none() && old_name != binding.code).then(|| old_name.to_string()))
        .or_else(|| layout(binding.vk).map(|c| c.to_uppercase().collect()))
        .unwrap_or_else(|| code.clone());
    let modifiers = binding.modifiers.iter().map(String::as_str);
    let label = modifiers.chain([name.as_str()]).collect::<Vec<_>>().join(" + ");
    Some(Binding { code, label, ..binding.clone() })
}

fn default_trade_site() -> Binding {
    Binding::key("KeyT", 0x54, &["Ctrl"], "Ctrl + T")
}

fn default_trade_search() -> Binding {
    Binding::key("KeyD", 0x44, &["Ctrl"], "Ctrl + D")
}

/// Mod check (stays open) is the default on Ctrl + E.
fn default_mod_check_sticky() -> Binding {
    Binding::key("KeyE", 0x45, &["Ctrl"], "Ctrl + E")
}

/// Opens the DabloonPoe window from anywhere, including in-game.
fn default_show_window() -> Binding {
    Binding::key("Space", 0x20, &["Shift"], "Shift + Space")
}

fn default_screen_read() -> Binding {
    Binding::key("KeyB", 0x42, &["Ctrl"], "Ctrl + B")
}

fn default_expedition_cheatsheet() -> Binding {
    Binding::key("KeyG", 0x47, &["Ctrl"], "Ctrl + G")
}

fn default_stash_scan() -> Binding {
    Binding::key("KeyQ", 0x51, &["Ctrl", "Shift"], "Ctrl + Shift + Q")
}

/// Overlay position, in physical pixels, relative to the game window's top-left corner.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Offset {
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlaySettings {
    /// Overlay size relative to the default, set by resizing a pinned overlay.
    pub scale: f64,
    /// Where the user last moved the overlay; None = next to the game's side panel.
    pub position: Option<Offset>,
    /// Background opacity, 0.3 to 1.
    pub opacity: f64,
    /// Parts of the item view the overlay hides: "possible", "enchants", "essences", "source".
    pub hidden_sections: Vec<String>,
    /// Too tall for the game window: prefixes and suffixes side by side (true) or one column that scrolls.
    pub two_columns: bool,
    /// A check while the overlay is pinned opens another overlay (true) or replaces the pinned one's item.
    pub pinned_stays: bool,
}

impl Default for OverlaySettings {
    fn default() -> Self {
        Self { scale: 1.0, position: None, opacity: 0.95, hidden_sections: Vec::new(), two_columns: true, pinned_stays: true }
    }
}

/// Text colours of the item view (CSS colours, "#rrggbb").
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TextColors {
    /// The item's own modifiers.
    pub current_mods: String,
    /// Modifiers that can roll.
    pub possible_mods: String,
    /// Titles of the "can roll" lists.
    pub can_roll: String,
    /// Those titles when the currency removes or replaces existing modifiers.
    pub destructive: String,
    /// The price check's value sliders.
    pub price_bars: String,
}

impl Default for TextColors {
    fn default() -> Self {
        Self {
            current_mods: "#8888ff".into(),
            possible_mods: "#c9c2ad".into(),
            can_roll: "#7bc67b".into(),
            destructive: "#e05a4f".into(),
            price_bars: "#4f8f7b".into(),
        }
    }
}

/// Opening the main window by pushing the mouse into a screen corner.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HotCorner {
    pub enabled: bool,
    /// "topLeft" or "topRight", on any screen.
    pub corner: String,
    /// Time in the corner before the window opens, in milliseconds.
    pub delay_ms: u32,
    /// Also while the game is in front (off: the corner never pulls you out of the game).
    pub in_game: bool,
}

impl Default for HotCorner {
    fn default() -> Self {
        Self { enabled: false, corner: "topRight".into(), delay_ms: 2000, in_game: true }
    }
}

/// Currency prices from poe.ninja, shown next to a ticked currency's name.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PriceSettings {
    pub enabled: bool,
    /// poe.ninja league name; empty = the current softcore trade league.
    pub league: String,
    /// Currencies the prices are shown in: any of "exalted", "chaos", "divine".
    pub units: Vec<String>,
}

impl Default for PriceSettings {
    fn default() -> Self {
        Self { enabled: true, league: String::new(), units: vec!["exalted".into()] }
    }
}

/// Map check: a waystone's or tablet's modifiers, the ones the user marked as dangerous or wanted
/// shown in colour, by profile (one per build).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MapCheck {
    /// Off: waystones show the crafting view, as other items.
    pub enabled: bool,
    /// The profile used (index in `profiles`).
    pub active: usize,
    pub profiles: Vec<MapProfile>,
}

/// One build's marks: modifier texts with "#" for numbers ("monsters deal #% of damage as extra fire").
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MapProfile {
    pub name: String,
    /// The map can't be run with this build ("bricked").
    pub brick: Vec<String>,
    pub danger: Vec<String>,
    pub wanted: Vec<String>,
    /// Item check: the tiers wanted on each modifier family.
    pub items: ItemRules,
}

/// Item check rules: "global" (one rule per modifier), "exceptions" (global, and some by item
/// type) or "perType" (by item type only).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ItemRules {
    pub mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preset: Option<String>,
    pub rules: Vec<ItemRule>,
}

impl Default for ItemRules {
    fn default() -> Self {
        Self { mode: "global".into(), preset: None, rules: Vec::new() }
    }
}

/// Tier ranges coloured green (good), orange (fair) and red (low), each optional (empty: every
/// tier), for one
/// modifier (its text) on one item type ("" = every item).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ItemRule {
    pub r#type: String,
    pub item_class: String,
    /// [from, to], or empty for every tier.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub good: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fair: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low: Option<Vec<u32>>,
    /// Gear score: points of the best tier (T1); lower tiers get 10% of it less each.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub score: Option<f64>,
    /// Points typed for some tiers (index 0 = T1), over the automatic ones.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scores: Option<Vec<Option<f64>>>,
}

/// Item check: modifiers coloured by the active build profile's tier rules.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ItemCheck {
    pub enabled: bool,
    /// The item's gear score and verdict above its modifiers (when a rule has points).
    pub show_score: bool,
    /// "Set as my gear" and "Compare" buttons on equipment.
    pub compare: bool,
    /// Minimum stat value percentage used when searching for gear upgrades on trade (default 105).
    #[serde(default = "default_upgrade_min_percent")]
    pub upgrade_min_percent: u32,
    /// Verdicts, worst first: a score from `min` to `max` (either empty: no limit) gets this label.
    pub levels: Vec<ScoreLevel>,
    /// Price check listings coloured by their verdict (the worst one dimmed).
    pub trade_verdicts: bool,
    /// The overlay's title bar or border ("title", "border", "none") in the colour of the
    /// item's most frequent tier mark.
    pub grade_frame: String,
    /// Same, in the colour of the gear score's verdict.
    pub score_frame: String,
    /// Item types without a gear score (item classes as shown, "Unique" for every unique).
    pub score_skip: Vec<String>,
    /// Item types whose price check listings are neither scored nor coloured.
    pub trade_skip: Vec<String>,
    /// Tablets added once to both lists of types left out (settings saved before they were listed).
    /// Missing from a saved file: false (not the struct's default), so they're added at the next load.
    #[serde(default)]
    pub tablets_left_out: bool,
    /// Relics added once; missing saved fields must trigger migration.
    #[serde(default)]
    pub relics_left_out: bool,
    /// Waystones (all tiers) added once; missing saved fields must trigger migration.
    #[serde(default)]
    pub waystones_left_out: bool,
}

/// Item types left out of the gear score and of the price check's colours by default: uniques
/// (hard to scale), charms, flasks, coins, tablets, relics and waystones.
fn default_skip() -> Vec<String> {
    ["Unique", "Charms", "Life Flasks", "Mana Flasks", "Coins", "Tablets", "Relics", "Waystones"].map(String::from).to_vec()
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ScoreLevel {
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub label: String,
    /// "#rrggbb"; empty: red, orange or green by its place.
    pub color: String,
    /// Its price check listings: "highlight", "normal" or "dim" (empty: the best verdict
    /// highlighted, the worst dimmed).
    pub listing: String,
}

impl ItemCheck {
    /// Verdicts set before every tier had 100 points by default (0, 20, 40…): far too low now,
    /// back to the defaults. Run at each load; does nothing once the bounds are on the new scale.
    fn migrate(&mut self) {
        let legacy_v1 = self.levels.len() == 3 && self.levels.iter().zip([
            (Some(0.0), Some(19.0), "Bad gear"),
            (Some(20.0), Some(39.0), "Good gear"),
            (Some(40.0), None, "Awesome gear"),
        ]).all(|(level, (min, max, label))| level.min == min && level.max == max && level.label == label && level.color.is_empty() && level.listing.is_empty());
        let legacy_v2 = self.levels.len() == 3 && self.levels.iter().zip([
            (None, Some(300.0), "Bad gear"),
            (Some(300.0), Some(420.0), "Good gear"),
            (Some(420.0), None, "Awesome gear"),
        ]).all(|(level, (min, max, label))| level.min == min && level.max == max && level.label == label);
        let legacy_v3 = self.levels.len() == 4 && self.levels.iter().zip([
            (None, Some(260.0), "Brick", "#ff8a8a"),
            (Some(260.0), Some(440.0), "Good", "#7fb7ff"),
            (Some(440.0), Some(650.0), "Great", "#8fd6a8"),
            (Some(650.0), None, "Legendary", "#e5c06b"),
        ]).all(|(level, (min, max, label, color))| {
            level.min == min && level.max == max && level.label == label && level.color.eq_ignore_ascii_case(color)
        });
        if legacy_v1 || legacy_v2 || legacy_v3 { self.levels = ItemCheck::default().levels; }
        // Tablets, listed since 0.3.24: left out by default, as charms and flasks.
        if !self.tablets_left_out {
            for list in [&mut self.score_skip, &mut self.trade_skip] {
                if !list.iter().any(|s| s == "Tablets") {
                    list.push("Tablets".into());
                }
            }
            self.tablets_left_out = true;
        }
        if !self.relics_left_out {
            for list in [&mut self.score_skip, &mut self.trade_skip] {
                if !list.iter().any(|s| s == "Relics") { list.push("Relics".into()); }
            }
            self.relics_left_out = true;
        }
        if !self.waystones_left_out {
            for list in [&mut self.score_skip, &mut self.trade_skip] {
                if !list.iter().any(|s| s == "Waystones") { list.push("Waystones".into()); }
            }
            self.waystones_left_out = true;
        }
    }
}

fn default_upgrade_min_percent() -> u32 {
    105
}

impl Default for ItemCheck {
    fn default() -> Self {
        let level = |min: Option<f64>, max: Option<f64>, label: &str, color: &str, listing: &str| ScoreLevel {
            min,
            max,
            label: label.into(),
            color: color.into(),
            listing: listing.into(),
        };
        Self {
            enabled: true,
            show_score: true,
            compare: true,
            upgrade_min_percent: default_upgrade_min_percent(),
            levels: vec![
                level(None, Some(260.0), "Brick", "#c97a7a", "dim"),
                level(Some(260.0), Some(440.0), "Good", "#7aa2cf", "normal"),
                level(Some(440.0), Some(650.0), "Great", "#78b38d", "highlight"),
                level(Some(650.0), None, "Legendary", "#d4885c", "highlight"),
            ],
            trade_verdicts: true,
            grade_frame: "none".into(),
            score_frame: "none".into(),
            score_skip: default_skip(),
            trade_skip: default_skip(),
            tablets_left_out: true,
            relics_left_out: true,
            waystones_left_out: true,
        }
    }
}

impl Default for MapProfile {
    fn default() -> Self {
        Self { name: "Default".into(), brick: Vec::new(), danger: Vec::new(), wanted: Vec::new(), items: ItemRules::default() }
    }
}

impl Default for MapCheck {
    fn default() -> Self {
        Self { enabled: true, active: 0, profiles: vec![MapProfile::default()] }
    }
}

/// "Search on the trade site" (Alt + F, the magnifier in the overlay).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TradeSettings {
    /// Only the item's base (true) or any item of its kind ("Body Armour"…).
    pub same_base: bool,
    /// Each modifier is searched from this share of the item's value, in percent (50 to 100).
    pub min_percent: u32,
    /// Which listings: the trade site's "status" ("securable" = Instant Buyout, "available" =
    /// Instant Buyout and In Person, "onlineleague", "online" = In Person (Online), "any").
    pub sale_type: String,
    /// Pre-ticked: the modifiers from this tier…
    pub tick_tier_min: u32,
    /// …to this one (T1–T2 by default)…
    pub tick_tier: u32,
    /// …or, when the item has none, the modifiers in its N best tiers.
    pub best_tiers: u32,
    /// Listings shown in the overlay's price check: 10 (one request) or 20 (two).
    pub listings: u32,
    /// Life, mana, resistances, attributes ticked as "total" (the trade site's sums), "mods" or "both".
    pub totals: String,
    /// A unique's lines ticked at first: "rolled", "all" or "none".
    pub unique_ticks: String,
    /// Rows ticked whatever their modifiers' tiers: "defences", "resistances", "life", "attributes", "dps", "pdps", "edps".
    pub always_tick: Vec<String>,
    /// Rows ticked at first: "settings" (as the options say), "all" or "none" (overriding them).
    pub start_ticks: String,
    /// The user's account ("Name#1234"): their own listings are highlighted with a YOU badge.
    pub account: String,
    /// Optional POESESSID session cookie for GGG's authenticated PoE2 trade searches (local only, never exported).
    pub poesessid: String,
    /// One-time first-run prompt for entering PoE Account Name has been dismissed or completed.
    pub account_prompt_dismissed: bool,
    /// The rarity searched at first: "normal-magic" (Normal/Magic own rarity, Rare any), "none" (any), or "item" (own rarity).
    pub rarity_filter: String,
    /// Relax button step in percent (default 10 = -10%).
    pub relax_step: u32,
    /// Show the Estimated Value / Range / Reliability card above price check results.
    pub show_estimate: bool,
    /// Automatically run a trade search when opening the price check overlay (off = manual Search).
    pub auto_search: bool,
    /// Automatically open the trade site in the browser when an overlay query is too complex (off = show button).
    pub auto_open_complex: bool,
    /// Automatically tick premium stats from the active build profile when price checking.
    pub auto_tick_premium: bool,
    /// Minimum stat rank auto-ticked on Similar price checks ("S+", "S", "A", or "off").
    pub auto_tick_rank: String,
    /// Currency highlighted in the Estimated Value hover popover ("chaos", "exalted", "annul", or "none").
    pub highlight_conversion: String,
    /// Which leveled granted skills start ticked: "all" (except shields), "high" (Level 19+), "all-with-shields", or "off".
    pub granted_skill_ticks: String,
}

impl Default for TradeSettings {
    fn default() -> Self {
        Self { same_base: false, min_percent: 90, sale_type: "securable".into(), tick_tier_min: 1, tick_tier: 2, best_tiers: 2, listings: 10, totals: "both".into(), unique_ticks: "rolled".into(), always_tick: vec!["defences".into(), "resistances".into(), "life".into(), "dps".into()], start_ticks: "settings".into(), account: String::new(), poesessid: String::new(), account_prompt_dismissed: false, rarity_filter: "item".into(), relax_step: 10, show_estimate: true, auto_search: false, auto_open_complex: false, auto_tick_premium: true, auto_tick_rank: "A".into(), highlight_conversion: "chaos".into(), granted_skill_ticks: "all".into() }
    }
}

/// Stash Value: on-demand specialty stash tab scanner priced with poe.ninja.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StashValueSettings {
    /// Enable Stash Value scanning shortcut and tab.
    pub enabled: bool,
    /// Open and pin the overlay on the Stash tab beside the stash after each scan.
    pub open_and_pin: bool,
    /// On-tab click-through price badges: "unit" (default), "total", or "off".
    pub badges: String,
    /// Minimum item value in Chaos Orbs shown in the Stash list and on-tab badges (0 = show all).
    pub min_chaos: f64,
}

impl Default for StashValueSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            open_and_pin: true,
            badges: "unit".into(),
            min_chaos: 1.0,
        }
    }
}

/// One user-defined regex highlight preset pasted into PoE2's vendor/stash search box via shortcut.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RegexPreset {
    pub name: String,
    pub pattern: String,
    pub shortcut: Binding,
}

impl Default for RegexPreset {
    fn default() -> Self {
        Self {
            name: String::new(),
            pattern: String::new(),
            shortcut: Binding::none(),
        }
    }
}

fn default_regex_presets() -> Vec<RegexPreset> {
    vec![RegexPreset::default()]
}

/// Currencies ticked by default on each new item: the basic crafting orbs that only add (no Chaos Orb).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    #[serde(default)]
    pub theme_migrated: bool,
    /// Amethyst was the default until 0.3.38: moved to Stained glass once, after which a choice of it stays.
    #[serde(default)]
    pub glass_migrated: bool,
    /// Midnight Copper became DabloonPoe's default look in 0.3.42: applied once, after which any choice stays.
    #[serde(default)]
    pub midnight_migrated: bool,
    /// Slate and gold became DabloonPoe's default look in 0.3.45: applied once, after which any choice stays.
    #[serde(default)]
    pub slate_migrated: bool,
    /// Ashen Reliquary became DabloonPoe's default look: applied once, after which any choice stays.
    #[serde(default)]
    pub ashen_migrated: bool,
    /// Important stats (defences, resistances, life, Total DPS, Elemental DPS) became ticked by default once, after which any choice stays.
    #[serde(default)]
    pub always_tick_migrated: bool,
    /// Resistances and life totals joined the default always-ticked stats in 0.3.47: applied once, after which any choice stays.
    #[serde(default)]
    pub always_tick_v2_migrated: bool,
    /// Elemental DPS removed from default always-ticked stats once (Total DPS covers weapons without penalizing hybrid/stray rolls); future manual choices stay.
    #[serde(default)]
    pub always_tick_v3_migrated: bool,
    /// Shift + Space to open DabloonPoe and Ctrl + E for Mod check (stays open) became defaults in 0.3.49: applied once.
    #[serde(default)]
    pub shortcuts_v2_migrated: bool,
    /// Stat ranking v1: auto-tick S+/S/A ranked stats enabled once by default; future manual choices stay.
    #[serde(default)]
    pub stat_ranking_v1_migrated: bool,
    /// Manual Search default: auto_search turned off once to save GGG trade API rate limit; future manual choices stay.
    #[serde(default)]
    pub auto_search_v1_migrated: bool,
    /// Expedition cheatsheet default shortcut (Ctrl + G) applied once if unset; future manual choices stay.
    #[serde(default)]
    pub expedition_shortcut_v1_migrated: bool,
    /// Stash Value default shortcut (Alt + S) applied once if unset; future manual choices stay.
    #[serde(default)]
    pub stash_value_v1_migrated: bool,
    /// Stash Value default shortcut moved from Alt + S to Ctrl + Shift + Q once; custom bindings stay.
    #[serde(default)]
    pub stash_value_shortcut_v2_migrated: bool,
    /// Settings overhaul v1: disables removed Hot corner and clears removed Keep overlay open shortcut once.
    #[serde(default)]
    pub settings_overhaul_v1_migrated: bool,
    /// Crafting-base rarity filter ("normal-magic") became the default once; future manual choices stay.
    #[serde(default)]
    pub rarity_migrated: bool,
    /// Item's own rarity filter ("item") became the default once; future manual choices stay.
    #[serde(default)]
    pub rarity_v2_migrated: bool,
    /// Relax button step default moved from 5% to 10% once; future manual choices stay.
    #[serde(default)]
    pub relax_step_v1_migrated: bool,
    /// Similar minimum bound default moved from 100% to 90% once; future manual choices stay.
    #[serde(default)]
    pub min_percent_v1_migrated: bool,
    pub shortcuts: Shortcuts,
    /// A second key for each shortcut (Options → Shortcuts, "Alternate"); none by default.
    #[serde(default = "Shortcuts::none")]
    pub alt_shortcuts: Shortcuts,
    /// User-defined regex highlight presets pasted into PoE2's vendor/stash search box.
    #[serde(default = "default_regex_presets")]
    pub regex_presets: Vec<RegexPreset>,
    pub overlay: OverlaySettings,
    pub hot_corner: HotCorner,
    /// Interface language: "en".
    pub language: String,
    /// Experimental: the screen read shortcut (OCR). Off: its key isn't taken from the game.
    pub screen_read: bool,
    /// The most expensive line's price label stands out, in this colour ("#rrggbb").
    pub screen_read_best: bool,
    pub screen_read_best_color: String,
    /// Stash Value specialty tab scanner settings.
    pub stash_value: StashValueSettings,
    pub text_colors: TextColors,
    pub prices: PriceSettings,
    pub trade: TradeSettings,
    /// Holds the build profiles (used by the item check).
    pub map_check: MapCheck,
    pub item_check: ItemCheck,
    /// The user's own gear, saved by hand from a copy in game (slot → item text), to compare with.
    pub my_gear: std::collections::HashMap<String, String>,
    /// Order of the option sections (ids), as the user arranged them; missing ones go last.
    pub options_order: Vec<String>,
    /// Option sections the user collapsed.
    pub options_collapsed: Vec<String>,
    /// Hidden options UI only; features and shortcuts remain active.
    pub options_hidden: Vec<String>,
    /// Quits DabloonPoe once Path of Exile 2, seen running this session, has been closed for a while.
    pub quit_with_game: bool,
    /// The version whose "What's new" the user has seen. Empty in settings from before it existed
    /// (so an update shows it); a new install starts at its own version (nothing to show).
    pub last_seen_version: String,
    /// Automatically check GitHub Releases for updates when DabloonPoe launches.
    pub auto_check_updates: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "ashen".into(),
            theme_migrated: true,
            glass_migrated: true,
            midnight_migrated: true,
            slate_migrated: true,
            ashen_migrated: true,
            always_tick_migrated: true,
            always_tick_v2_migrated: true,
            always_tick_v3_migrated: true,
            shortcuts_v2_migrated: true,
            stat_ranking_v1_migrated: true,
            auto_search_v1_migrated: true,
            expedition_shortcut_v1_migrated: true,
            stash_value_v1_migrated: true,
            stash_value_shortcut_v2_migrated: true,
            settings_overhaul_v1_migrated: true,
            rarity_migrated: true,
            rarity_v2_migrated: true,
            relax_step_v1_migrated: true,
            min_percent_v1_migrated: true,
            shortcuts: Shortcuts::default(),
            alt_shortcuts: Shortcuts::none(),
            regex_presets: default_regex_presets(),
            overlay: OverlaySettings::default(),
            hot_corner: HotCorner::default(),
            language: "en".into(),
            screen_read: true,
            screen_read_best: true,
            screen_read_best_color: "#2fd6a6".into(),
            stash_value: StashValueSettings::default(),
            text_colors: TextColors::default(),
            prices: PriceSettings::default(),
            trade: TradeSettings::default(),
            map_check: MapCheck::default(),
            item_check: ItemCheck::default(),
            my_gear: Default::default(),
            options_order: Vec::new(),
            options_collapsed: Vec::new(),
            options_hidden: Vec::new(),
            quit_with_game: false,
            last_seen_version: String::new(),
            auto_check_updates: true,
        }
    }
}

#[derive(Default)]
/// The settings in memory: None until first read. The windows are created (and can ask for the
/// settings) before the app's setup runs, so whoever reads them first loads them from the file:
/// never the defaults, which a save would then write over the user's settings.
pub struct SettingsState {
    /// Held only to read or replace the copy: the keyboard and mouse hooks read it at each key.
    current: Mutex<Option<Settings>>,
    /// One change at a time, from reading the settings to their file written and the copy replaced.
    saving: Mutex<()>,
}

impl SettingsState {
    fn get(&self, load: impl FnOnce() -> Settings) -> Settings {
        self.current.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(load).clone()
    }

    /// Changes the settings as they are now. Nothing changes when `change` or `write` fails.
    /// `saved` is called before the next change starts, so the windows hear of them in order.
    fn update(
        &self, load: impl FnOnce() -> Settings, change: impl FnOnce(&mut Settings) -> Result<(), String>,
        write: impl FnOnce(&Settings) -> Result<(), String>, saved: impl FnOnce(&Settings),
    ) -> Result<Settings, String> {
        let _saving = self.saving.lock().unwrap_or_else(|e| e.into_inner());
        let mut next = self.get(load);
        change(&mut next)?;
        write(&next)?;
        *self.current.lock().unwrap_or_else(|e| e.into_inner()) = Some(next.clone());
        saved(&next);
        Ok(next)
    }
}

/// Applies changes sent by a window (a JSON merge patch, RFC 7396): objects are merged field by
/// field, lists replaced whole, and null removes a key (a setting then takes its empty value).
/// Same rules as applyChanges in src/settings.ts.
fn merge_json(target: &mut serde_json::Value, changes: serde_json::Value) {
    let serde_json::Value::Object(changes) = changes else {
        *target = changes;
        return;
    };
    if !target.is_object() {
        *target = serde_json::json!({});
    }
    let Some(fields) = target.as_object_mut() else { return };
    for (key, value) in changes {
        if value.is_null() {
            fields.remove(&key);
        } else {
            merge_json(fields.entry(key).or_insert(serde_json::Value::Null), value);
        }
    }
}

fn apply_changes(settings: &mut Settings, changes: serde_json::Value) -> Result<(), String> {
    if !changes.is_object() {
        return Err("no changed settings given".into());
    }
    let mut value = serde_json::to_value(&*settings).map_err(|e| e.to_string())?;
    merge_json(&mut value, changes);
    let mut next: Settings = serde_json::from_value(value).map_err(|e| e.to_string())?;
    // The version seen in "What's new" is never forgotten.
    if next.last_seen_version.is_empty() {
        next.last_seen_version = std::mem::take(&mut settings.last_seen_version);
    }
    *settings = next;
    Ok(())
}

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("settings.json"))
}

/// Settings file of the app's former name (OverlayPoe2), copied over on first run.
fn legacy_settings_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_config_dir().ok()?;
    Some(dir.parent()?.join("com.overlaypoe2.app").join("settings.json"))
}

/// Reads and parses a settings file. A read that fails (file briefly locked, by an antivirus or
/// the installer) is tried again a few times.
/// The weapon slots ("Weapon 1", "Offhand 1") an item type can take.
/// Same lists as src/item/gear-slots.ts.
fn weapon_slots(class: &str) -> Option<&'static [&'static str]> {
    const TWO_HANDED: [&str; 8] = ["Two Hand Swords", "Two Hand Axes", "Two Hand Maces", "Quarterstaves", "Staves", "Bows", "Crossbows", "Talismans"];
    const ONE_HANDED: [&str; 10] = ["One Hand Swords", "One Hand Axes", "One Hand Maces", "Spears", "Claws", "Daggers", "Flails", "Wands", "Sceptres", "Traps"];
    const OFF_HAND: [&str; 4] = ["Shields", "Bucklers", "Foci", "Quivers"];
    if TWO_HANDED.contains(&class) {
        Some(&["Weapon 1"])
    } else if ONE_HANDED.contains(&class) {
        Some(&["Weapon 1", "Offhand 1"])
    } else if OFF_HAND.contains(&class) {
        Some(&["Offhand 1"])
    } else {
        None
    }
}

impl Settings {
    /// See `migrate_shortcuts`; also run on imported settings.
    pub fn migrate_keys(&mut self) -> bool {
        migrate_shortcuts(&mut self.shortcuts, &mut self.alt_shortcuts, layout_char)
    }

    /// True when something changed. Only Ashen Reliquary and Vellum & Silver are supported; legacy or unknown themes become Ashen Reliquary.
    fn migrate_theme(&mut self) -> bool {
        let known = matches!(self.theme.as_str(), "ashen" | "vellum");
        let before = (
            self.theme.clone(),
            self.theme_migrated,
            self.glass_migrated,
            self.midnight_migrated,
            self.slate_migrated,
            self.ashen_migrated,
        );
        if !self.theme_migrated || !known || !self.ashen_migrated {
            self.theme = "ashen".into();
        }
        self.theme_migrated = true;
        self.glass_migrated = true;
        self.midnight_migrated = true;
        self.slate_migrated = true;
        self.ashen_migrated = true;
        before != (self.theme.clone(), true, true, true, true, true)
    }
    /// True when something changed. Important stats (defences, resistances, life, Total DPS) become ticked by default once,
    /// and v3 removes Elemental DPS once; afterwards any choice stays.
    fn migrate_always_tick(&mut self) -> bool {
        if self.always_tick_migrated && self.always_tick_v2_migrated && self.always_tick_v3_migrated {
            return false;
        }
        if !self.always_tick_migrated || !self.always_tick_v2_migrated {
            let defaults: &[&str] = if !self.always_tick_migrated {
                &["defences", "resistances", "life", "dps"]
            } else {
                &["resistances", "life"]
            };
            for kind in defaults {
                if !self.trade.always_tick.iter().any(|k| k == kind) {
                    self.trade.always_tick.push((*kind).into());
                }
            }
        }
        if !self.always_tick_v3_migrated {
            self.trade.always_tick.retain(|k| k != "edps");
        }
        self.always_tick_migrated = true;
        self.always_tick_v2_migrated = true;
        self.always_tick_v3_migrated = true;
        true
    }

    /// True when something changed. Sets Shift + Space for Open DabloonPoe (if unset) and moves
    /// default Ctrl + E from Mod check to Mod check (stays open) once; afterwards any choice stays.
    fn migrate_shortcuts_v2(&mut self) -> bool {
        if self.shortcuts_v2_migrated {
            return false;
        }
        if !self.shortcuts.show_window.is_set() {
            self.shortcuts.show_window = default_show_window();
        }
        if self.shortcuts.mod_check.code == "KeyE"
            && self.shortcuts.mod_check.modifiers == ["Ctrl"]
            && !self.shortcuts.mod_check_sticky.is_set()
        {
            self.shortcuts.mod_check_sticky = std::mem::replace(&mut self.shortcuts.mod_check, Binding::none());
        }
        self.shortcuts_v2_migrated = true;
        true
    }

    /// True when something changed. Enables S+/S/A stat-rank auto-ticking once for existing users
    /// alongside the default Market Value preset; afterwards any manual choice stays.
    fn migrate_stat_ranking_v1(&mut self) -> bool {
        if self.stat_ranking_v1_migrated {
            return false;
        }
        self.trade.auto_tick_premium = true;
        if self.trade.auto_tick_rank.is_empty() {
            self.trade.auto_tick_rank = "A".into();
        }
        self.stat_ranking_v1_migrated = true;
        true
    }

    /// True when something changed. Turns off auto_search once for existing users so opening
    /// price check doesn't immediately burn GGG trade API rate-limit quota; future choices stay.
    fn migrate_auto_search_v1(&mut self) -> bool {
        if self.auto_search_v1_migrated {
            return false;
        }
        self.trade.auto_search = false;
        self.auto_search_v1_migrated = true;
        true
    }

    /// True when something changed. Sets Ctrl + G for Expedition cheatsheet once if unset;
    /// future manual changes (including clearing it) stay.
    fn migrate_expedition_shortcut_v1(&mut self) -> bool {
        if self.expedition_shortcut_v1_migrated {
            return false;
        }
        if !self.shortcuts.expedition_cheatsheet.is_set() {
            self.shortcuts.expedition_cheatsheet = default_expedition_cheatsheet();
        }
        self.expedition_shortcut_v1_migrated = true;
        true
    }

    /// True when something changed. Disables removed Hot corner and clears removed Keep overlay open
    /// shortcut once for existing users.
    fn migrate_settings_overhaul_v1(&mut self) -> bool {
        if self.settings_overhaul_v1_migrated {
            return false;
        }
        self.hot_corner.enabled = false;
        self.shortcuts.keep_open = Binding::none();
        self.alt_shortcuts.keep_open = Binding::none();
        self.settings_overhaul_v1_migrated = true;
        true
    }

    /// True when something changed. Moves the former default rarity filter ("none") to
    /// "normal-magic" once for existing users; preserves explicit "item" choices and future edits.
    fn migrate_rarity(&mut self) -> bool {
        if self.rarity_migrated {
            return false;
        }
        if self.trade.rarity_filter == "none" || self.trade.rarity_filter.is_empty() {
            self.trade.rarity_filter = "normal-magic".into();
        }
        self.rarity_migrated = true;
        true
    }

    /// True when something changed. Moves the former default rarity filter ("normal-magic") to
    /// "item" once for existing users; preserves explicit "none" choices and future edits.
    fn migrate_rarity_v2(&mut self) -> bool {
        if self.rarity_v2_migrated {
            return false;
        }
        if self.trade.rarity_filter == "normal-magic" || self.trade.rarity_filter.is_empty() {
            self.trade.rarity_filter = "item".into();
        }
        self.rarity_v2_migrated = true;
        true
    }

    /// True when something changed. Moves the former default relax step (5%) to 10%
    /// once for existing users; preserves explicit custom steps and future edits.
    fn migrate_relax_step_v1(&mut self) -> bool {
        if self.relax_step_v1_migrated {
            return false;
        }
        if self.trade.relax_step == 5 || self.trade.relax_step == 0 {
            self.trade.relax_step = 10;
        }
        self.relax_step_v1_migrated = true;
        true
    }

    /// True when something changed. Moves the former default Similar minimum bound (100%) to 90%
    /// once for existing users; preserves explicit custom bounds and future edits.
    fn migrate_min_percent_v1(&mut self) -> bool {
        if self.min_percent_v1_migrated {
            return false;
        }
        if self.trade.min_percent == 100 || self.trade.min_percent == 0 {
            self.trade.min_percent = 90;
        }
        self.min_percent_v1_migrated = true;
        true
    }

    /// True when something changed. Sets default Scan stash tab shortcut once if unset;
    /// future manual changes (including clearing it) stay.
    fn migrate_stash_value_v1(&mut self) -> bool {
        if self.stash_value_v1_migrated {
            return false;
        }
        if !self.shortcuts.stash_scan.is_set() {
            self.shortcuts.stash_scan = default_stash_scan();
        }
        self.stash_value_v1_migrated = true;
        true
    }

    /// True when something changed. Moves the former default Scan stash tab shortcut (Alt + S)
    /// to Ctrl + Shift + Q once for existing users; preserves custom bindings and cleared shortcuts.
    fn migrate_stash_value_shortcut_v2(&mut self) -> bool {
        if self.stash_value_shortcut_v2_migrated {
            return false;
        }
        if self.shortcuts.stash_scan.code == "KeyS"
            && self.shortcuts.stash_scan.modifiers.len() == 1
            && self.shortcuts.stash_scan.has("Alt")
        {
            self.shortcuts.stash_scan = default_stash_scan();
        }
        self.stash_value_shortcut_v2_migrated = true;
        true
    }
}

/// Weapons saved by 0.3.19 and 0.3.20 under their own type ("Daggers", "Daggers #2") move to the
/// main/offhand slots, and legacy Weapon Set II entries ("Weapon 2", "Offhand 2") are removed.
fn migrate_gear(gear: &mut std::collections::HashMap<String, String>) -> bool {
    let mut changed = false;
    for legacy in ["Weapon 2", "Offhand 2"] {
        if gear.remove(legacy).is_some() {
            changed = true;
        }
    }
    let mut old: Vec<String> = gear.keys().filter(|k| weapon_slots(k.trim_end_matches(" #2")).is_some()).cloned().collect();
    old.sort();
    for key in old {
        let Some(text) = gear.remove(&key) else { continue };
        changed = true;
        let slots = weapon_slots(key.trim_end_matches(" #2")).unwrap_or(&[]);
        if let Some(free) = slots.iter().find(|s| !gear.contains_key(**s)) {
            gear.insert((*free).to_string(), text);
        }
    }
    changed
}

fn read_settings(path: &Path) -> Result<Settings, String> {
    let mut last = String::new();
    for attempt in 0..5 {
        if attempt > 0 {
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        match fs::read_to_string(path) {
            Ok(text) => {
                let mut settings: Settings = serde_json::from_str(&text).map_err(|e| format!("unreadable ({e})"))?;
                let theme_changed = settings.migrate_theme();
                let always_tick_changed = settings.migrate_always_tick();
                let shortcuts_v2_changed = settings.migrate_shortcuts_v2();
                let stat_ranking_changed = settings.migrate_stat_ranking_v1();
                let auto_search_changed = settings.migrate_auto_search_v1();
                let expedition_shortcut_changed = settings.migrate_expedition_shortcut_v1();
                let stash_value_changed = settings.migrate_stash_value_v1();
                let stash_value_shortcut_v2_changed = settings.migrate_stash_value_shortcut_v2();
                let overhaul_changed = settings.migrate_settings_overhaul_v1();
                let rarity_changed = settings.migrate_rarity();
                let rarity_v2_changed = settings.migrate_rarity_v2();
                let relax_step_changed = settings.migrate_relax_step_v1();
                let min_percent_changed = settings.migrate_min_percent_v1();
                settings.item_check.migrate();
                let gear_changed = migrate_gear(&mut settings.my_gear);
                let keys_changed = settings.migrate_keys();
                // Read correctly: used even if the converted copy can't be written (done again at the next start).
                if (theme_changed || always_tick_changed || shortcuts_v2_changed || stat_ranking_changed || auto_search_changed || expedition_shortcut_changed || stash_value_changed || stash_value_shortcut_v2_changed || overhaul_changed || rarity_changed || rarity_v2_changed || relax_step_changed || min_percent_changed || gear_changed || keys_changed) && let Err(e) = write_settings(path, &settings) {
                    log::line(format!("Settings: converted settings not saved yet ({e})."));
                }
                return Ok(settings);
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err("missing".into()),
            Err(e) => last = format!("can't be read ({e})"),
        }
    }
    Err(last)
}

/// Loads the settings. They are never lost silently: a settings.json that can't be used is kept
/// as settings.broken.json, and the copy of the last good one (settings.backup.json, made at
/// each start) is used instead. Every step goes to the log.
pub fn load(app: &AppHandle) -> Settings {
    // Can run before the app's setup (a window asked first): the log must be ready.
    log::init(app);
    if let (Some(path), Some(legacy)) = (settings_path(app), legacy_settings_path(app))
        && !path.exists()
        && legacy.exists()
    {
        let _ = path.parent().map(fs::create_dir_all);
        let _ = fs::copy(&legacy, &path);
    }
    let Some(path) = settings_path(app) else {
        log::line("Settings: no config folder, defaults used.");
        return Settings::default();
    };
    let new_install = !path.exists();
    let backup = path.with_file_name("settings.backup.json");
    match read_settings(&path) {
        Ok(settings) => {
            let _ = fs::copy(&path, &backup);
            log::line("Settings loaded.");
            return settings;
        }
        Err(e) => {
            log::line(format!("Settings: settings.json {e}."));
            if path.exists() {
                let _ = fs::copy(&path, path.with_file_name("settings.broken.json"));
                log::line("Settings: settings.json kept as settings.broken.json.");
            }
        }
    }
    // An interrupted save leaves its temporary file; then the last good copy.
    for (name, file) in [("settings.json.tmp", path.with_extension("json.tmp")), ("settings.backup.json", backup)] {
        if let Ok(settings) = read_settings(&file) {
            log::line(format!("Settings restored from {name}."));
            return settings;
        }
    }
    log::line("Settings: defaults used.");
    let mut settings = Settings::default();
    if new_install {
        settings.last_seen_version = app.package_info().version.to_string();
    }
    settings
}

pub fn current(app: &AppHandle) -> Settings {
    app.state::<SettingsState>().get(|| load(app))
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> Settings {
    current(&app)
}

/// Saves the settings a window changed (only those, see `merge_json`); returns them all.
#[tauri::command]
pub fn save_settings(app: AppHandle, changes: serde_json::Value) -> Result<Settings, String> {
    update(&app, |settings| apply_changes(settings, changes))
}

/// Changes the settings as they are now: saved to disk, then the in-memory copy updated and the
/// windows told. The only way to change them, so that no change undoes another.
pub fn update(app: &AppHandle, change: impl FnOnce(&mut Settings) -> Result<(), String>) -> Result<Settings, String> {
    update_with_write(app, change, |settings| write_settings(&settings_path(app).ok_or("no config folder")?, settings))
}

pub(crate) fn update_with_write(app: &AppHandle, change: impl FnOnce(&mut Settings) -> Result<(), String>, write: impl FnOnce(&Settings) -> Result<(), String>) -> Result<Settings, String> {
    let result = app.state::<SettingsState>().update(
        || load(app),
        change,
        write,
        |settings| {
            let _ = app.emit("settings-changed", settings);
        },
    );
    match &result {
        Ok(_) if !SAVED_ONCE.swap(true, std::sync::atomic::Ordering::Relaxed) => log::line("Settings saved."),
        Ok(_) => {}
        Err(e) => log::line(format!("Settings NOT saved: {e}")),
    }
    if crate::debug::on() {
        match &result {
            Ok(_) => crate::debug::line("[settings] saved"),
            Err(e) => crate::debug::line(format!("[settings] NOT saved: {e}")),
        }
    }
    result
}

/// First save of this run already logged (the next ones aren't, only failures).
static SAVED_ONCE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn write_settings(path: &Path, settings: &Settings) -> Result<(), String> {
    write_file(path, &serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?)
}

/// Writes a JSON file of the settings folder, whole or not at all.
pub(crate) fn write_file(path: &Path, json: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    // Write then rename, so a crash mid-write never leaves a truncated file.
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    // An antivirus scanning the new file can hold it a moment: try the rename again.
    let mut renamed = fs::rename(&tmp, path);
    for _ in 0..10 {
        if renamed.is_ok() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
        renamed = fs::rename(&tmp, path);
    }
    renamed.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The DPS and the possible mods are what the overlay is for: shown unless the user hides them.
    #[test]
    fn overlay_shows_every_section_by_default() {
        assert!(Settings::default().overlay.hidden_sections.is_empty());
        let old: Settings = serde_json::from_str("{}").unwrap();
        assert!(old.overlay.hidden_sections.is_empty());
    }

    #[test]
    fn relics_left_out_once() {
        let fresh = ItemCheck::default();
        for list in [&fresh.score_skip, &fresh.trade_skip] {
            assert!(list.iter().any(|s| s == "Relics"));
            assert!(list.iter().any(|s| s == "Waystones"));
        }
        let mut old: ItemCheck = serde_json::from_str(r#"{"scoreSkip":["Custom"],"tradeSkip":[],"tabletsLeftOut":true}"#).unwrap();
        old.migrate();
        assert_eq!(old.score_skip, ["Custom", "Relics", "Waystones"]);
        assert_eq!(old.trade_skip, ["Relics", "Waystones"]);
        old.score_skip.retain(|s| s != "Relics" && s != "Waystones");
        old.trade_skip.clear();
        let mut saved: ItemCheck = serde_json::from_str(&serde_json::to_string(&old).unwrap()).unwrap();
        saved.migrate();
        assert_eq!(saved.score_skip, ["Custom"]);
        assert!(saved.trade_skip.is_empty());
    }

    #[test]
    fn tablets_left_out_once() {
        let mut check: ItemCheck = serde_json::from_str(r#"{"scoreSkip":["Charms"],"tradeSkip":[]}"#).unwrap();
        check.migrate();
        assert_eq!(check.score_skip, ["Charms", "Tablets", "Relics", "Waystones"]);
        assert_eq!(check.trade_skip, ["Tablets", "Relics", "Waystones"]);
        // Ticked back by the user afterwards: not added again.
        check.trade_skip.clear();
        check.migrate();
        assert!(check.trade_skip.is_empty());
    }

    #[test]
    fn weapons_move_to_weapon_sets() {
        let mut gear: std::collections::HashMap<String, String> =
            [("Daggers", "a"), ("Daggers #2", "b"), ("Gloves", "g"), ("Bows", "c"), ("Weapon 2", "old2"), ("Offhand 2", "oldoh2")]
                .map(|(k, v)| (k.to_string(), v.to_string()))
                .into();
        assert!(migrate_gear(&mut gear));
        assert_eq!(gear.get("Weapon 1").map(String::as_str), Some("c"));
        assert_eq!(gear.get("Offhand 1").map(String::as_str), Some("a"));
        assert_eq!(gear.get("Gloves").map(String::as_str), Some("g"));
        assert!(!gear.contains_key("Weapon 2") && !gear.contains_key("Offhand 2"));
        assert_eq!(gear.len(), 3);
        assert!(!migrate_gear(&mut gear));
    }

    /// A settings file written by 0.1.0 (fewer fields) keeps every value after an update.
    #[test]
    fn old_settings_file_loads() {
        let v010 = r##"{
          "shortcuts": {
            "modCheck": { "code": "KeyD", "vk": 68, "modifiers": ["Alt"], "label": "Alt + D" },
            "keepOpen": { "code": "ShiftLeft", "vk": 160, "modifiers": [], "label": "Shift" },
            "closeOverlay": { "code": "Escape", "vk": 27, "modifiers": [], "label": "Escape" },
            "showWindow": { "code": "F6", "vk": 117, "modifiers": [], "label": "F6" }
          },
          "overlay": { "scale": 1.3, "position": { "x": 40, "y": 80 }, "opacity": 0.8 },
          "language": "fr",
          "unknownFutureField": 1
        }"##;
        let s: Settings = serde_json::from_str(v010).expect("0.1.0 settings must load");
        assert_eq!(s.shortcuts.mod_check.label, "Alt + D");
        assert_eq!(s.shortcuts.show_window.code, "F6");
        assert_eq!(s.overlay.scale, 1.3);
        assert_eq!(s.overlay.position.map(|p| (p.x, p.y)), Some((40, 80)));
        assert_eq!(s.overlay.opacity, 0.8);
        assert_eq!(s.language, "fr");
        // Fields added later take their defaults.
        assert!(!s.quit_with_game);
        assert!(s.overlay.two_columns);
        assert_eq!(s.text_colors.can_roll, TextColors::default().can_roll);
    }

    #[test]
    fn migration_preserves_custom_small_thresholds() {
        let mut custom: ItemCheck = serde_json::from_str(r#"{"levels":[{"max":15,"label":"Low"},{"min":15,"max":35,"label":"Medium"},{"min":35,"label":"High"}]}"#).unwrap();
        let before = serde_json::to_value(&custom.levels).unwrap();
        custom.migrate();
        assert_eq!(serde_json::to_value(&custom.levels).unwrap(), before);
        custom.migrate();
        assert_eq!(serde_json::to_value(&custom.levels).unwrap(), before);
    }

    #[test]
    fn read_settings_cases() {
        let dir = std::env::temp_dir().join(format!("dabloonpoe-settings-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("settings.json");
        assert_eq!(read_settings(&file).unwrap_err(), "missing");
        fs::write(&file, "").unwrap();
        assert!(read_settings(&file).unwrap_err().starts_with("unreadable"));
        fs::write(&file, r#"{"language":"fr","overlay":{"scale":1.2}}"#).unwrap();
        let s = read_settings(&file).unwrap();
        assert_eq!(s.language, "fr");
        // Verdicts on the old scale (before 100 points per T1 or 3-tier 300/420 default): migrated to 4-tier Brick/Good/Great/Legendary.
        fs::write(&file, r#"{"itemCheck":{"levels":[{"min":0,"max":19,"label":"Bad gear"},{"min":20,"max":39,"label":"Good gear"},{"min":40,"label":"Awesome gear"}]}}"#).unwrap();
        let migrated_v1 = read_settings(&file).unwrap().item_check.levels;
        assert_eq!((migrated_v1.len(), migrated_v1[1].min, migrated_v1[3].label.as_str()), (4, Some(260.0), "Legendary"));
        fs::write(&file, r##"{"itemCheck":{"levels":[{"min":null,"max":300,"label":"Bad gear","color":"#ff8a8a","listing":"dim"},{"min":300,"max":420,"label":"Good gear","color":"#f0a65a","listing":"normal"},{"min":420,"max":null,"label":"Awesome gear","color":"#8fd6a8","listing":"highlight"}]}}"##).unwrap();
        let migrated_v2 = read_settings(&file).unwrap().item_check.levels;
        assert_eq!((migrated_v2.len(), migrated_v2[0].label.as_str(), migrated_v2[3].min), (4, "Brick", Some(650.0)));
        // Untouched 4-tier bright defaults migrate to the mellow Option A + PoE Unique Copper palette.
        fs::write(&file, r##"{"itemCheck":{"levels":[{"min":null,"max":260,"label":"Brick","color":"#ff8a8a","listing":"dim"},{"min":260,"max":440,"label":"Good","color":"#7fb7ff","listing":"normal"},{"min":440,"max":650,"label":"Great","color":"#8fd6a8","listing":"highlight"},{"min":650,"max":null,"label":"Legendary","color":"#e5c06b","listing":"highlight"}]}}"##).unwrap();
        let migrated_v3 = read_settings(&file).unwrap().item_check.levels;
        assert_eq!((migrated_v3[0].color.as_str(), migrated_v3[3].color.as_str()), ("#c97a7a", "#d4885c"));
        fs::write(&file, r#"{"itemCheck":{"levels":[{"min":0,"max":500,"label":"Bad gear"}]}}"#).unwrap();
        assert_eq!(read_settings(&file).unwrap().item_check.levels[0].max, Some(500.0));
        fs::write(&file, r#"{"language":"fr","overlay":{"scale":1.2}}"#).unwrap();
        let s = read_settings(&file).unwrap();
        assert_eq!(s.overlay.scale, 1.2);
        let _ = fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod update_tests {
    use super::*;
    use serde_json::json;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dabloonpoe-update-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn save(state: &SettingsState, path: &Path, changes: serde_json::Value) -> Result<Settings, String> {
        state.update(Settings::default, |s| apply_changes(s, changes), |s| write_settings(path, s), |_| {})
    }

    #[test]
    fn changes_to_different_fields_are_all_kept() {
        let dir = folder("fields");
        let path = dir.join("settings.json");
        let state = SettingsState::default();
        save(&state, &path, json!({"language": "fr"})).unwrap();
        save(&state, &path, json!({"overlay": {"scale": 1.5}})).unwrap();
        save(&state, &path, json!({"overlay": {"opacity": 0.5}})).unwrap();
        for s in [state.get(|| panic!("already loaded")), read_settings(&path).unwrap()] {
            assert_eq!((s.language.as_str(), s.overlay.scale, s.overlay.opacity), ("fr", 1.5, 0.5));
            assert_eq!(s.overlay.two_columns, Settings::default().overlay.two_columns);
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn simultaneous_changes_are_all_kept() {
        let dir = folder("threads");
        let path = dir.join("settings.json");
        let state = SettingsState::default();
        std::thread::scope(|scope| {
            for n in 0..8 {
                let (state, path) = (&state, &path);
                scope.spawn(move || {
                    for i in 0..5 {
                        save(state, path, json!({"myGear": {format!("slot {n}.{i}"): "item"}})).unwrap();
                    }
                });
            }
        });
        assert_eq!(state.get(Settings::default).my_gear.len(), 40);
        assert_eq!(read_settings(&path).unwrap().my_gear.len(), 40);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn null_removes_and_lists_are_replaced() {
        let mut s = Settings { last_seen_version: "0.3.26".into(), ..Default::default() };
        apply_changes(&mut s, json!({
            "myGear": {"Gloves": "a", "Ring 1": "b"}, "overlay": {"position": {"x": 1, "y": 2}}, "optionsHidden": ["maps", "chat"],
            "itemCheck": {"levels": [{"min": null, "max": 10, "label": "Low", "color": "", "listing": ""}]},
        })).unwrap();
        assert!(s.overlay.position.is_some());
        assert_eq!((s.item_check.levels.len(), s.item_check.levels[0].min, s.item_check.levels[0].max), (1, None, Some(10.0)));
        apply_changes(&mut s, json!({"myGear": {"Gloves": null}, "overlay": {"position": null}, "optionsHidden": ["about"], "lastSeenVersion": ""})).unwrap();
        assert_eq!(s.my_gear.keys().collect::<Vec<_>>(), ["Ring 1"]);
        assert!(s.overlay.position.is_none());
        assert_eq!(s.options_hidden, ["about"]);
        assert_eq!(s.last_seen_version, "0.3.26");
        apply_changes(&mut s, json!({"optionsHidden": []})).unwrap();
        assert!(s.options_hidden.is_empty());
    }

    #[test]
    fn no_change_leaves_the_settings_as_they_are() {
        let mut s = Settings::default();
        let before = serde_json::to_value(&s).unwrap();
        apply_changes(&mut s, json!({})).unwrap();
        assert_eq!(serde_json::to_value(&s).unwrap(), before);
        assert!(apply_changes(&mut s, json!(["not", "fields"])).is_err());
        assert!(apply_changes(&mut s, json!({"overlay": {"scale": "wide"}})).is_err());
        assert_eq!(serde_json::to_value(&s).unwrap(), before);
    }

    #[test]
    fn a_failed_write_keeps_the_old_settings() {
        let dir = folder("failure");
        let path = dir.join("settings.json");
        let state = SettingsState::default();
        save(&state, &path, json!({"language": "fr"})).unwrap();
        // A folder in place of the temporary file: the new settings can't be written.
        fs::create_dir(path.with_extension("json.tmp")).unwrap();
        let failed = state.update(Settings::default, |s| apply_changes(s, json!({"language": "en"})), |s| write_settings(&path, s), |_| panic!("told as saved"));
        assert!(failed.is_err());
        assert_eq!(state.get(Settings::default).language, "fr");
        assert_eq!(read_settings(&path).unwrap().language, "fr");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_failed_write_during_the_conversion_keeps_the_settings_read() {
        let dir = folder("conversion");
        let path = dir.join("settings.json");
        let old = r#"{"theme":"obsidian","language":"fr"}"#;
        fs::create_dir_all(path.with_extension("json.tmp")).unwrap();
        fs::write(&path, old).unwrap();
        let s = read_settings(&path).unwrap();
        assert_eq!((s.theme.as_str(), s.language.as_str()), ("ashen", "fr"));
        assert_eq!(fs::read_to_string(&path).unwrap(), old);
        // Written once it can be.
        fs::remove_dir(path.with_extension("json.tmp")).unwrap();
        read_settings(&path).unwrap();
        assert!(fs::read_to_string(&path).unwrap().contains("\"themeMigrated\": true"));
        let _ = fs::remove_dir_all(&dir);
    }

    /// The hooks read the settings at each key: never while waiting for the disk or the windows.
    #[test]
    fn settings_can_be_read_while_they_are_saved() {
        let state = SettingsState::default();
        let readable = || assert!(state.current.try_lock().is_ok());
        state.update(Settings::default, |_| { readable(); Ok(()) }, |_| { readable(); Ok(()) }, |_| readable()).unwrap();
    }
}

#[cfg(test)]
mod options_visibility_tests {
    use super::Settings;

    #[test]
    fn visibility_defaults_and_round_trip_preserve_features() {
        let mut settings: Settings = serde_json::from_str("{}").unwrap();
        assert!(settings.options_hidden.is_empty());
        let shortcuts = serde_json::to_value(&settings.shortcuts).unwrap();
        settings.options_hidden = ["shortcuts", "window", "overlay", "prices", "trade", "profiles", "items", "experimental", "backup", "about"].iter().map(|id| (*id).into()).collect();
        let restored: Settings = serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(restored.options_hidden, settings.options_hidden);
        assert_eq!(serde_json::to_value(&restored.shortcuts).unwrap(), shortcuts);
        settings.options_hidden.clear();
        let restored: Settings = serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert!(restored.options_hidden.is_empty());
    }
}

#[cfg(test)]
mod theme_tests {
    use super::Settings;
    #[test]
    fn migration_maps_legacy_themes_to_ashen_and_preserves_vellum() {
        for old in ["original", "obsidian", "minimal", "slate", "midnight", "glass", "amethyst", "future"] {
            let mut settings: Settings = serde_json::from_value(serde_json::json!({"theme":old,"language":"en"})).unwrap();
            settings.migrate_theme();
            assert_eq!(settings.theme, "ashen");
            assert!(settings.theme_migrated && settings.glass_migrated && settings.midnight_migrated && settings.slate_migrated && settings.ashen_migrated);
            // Vellum & Silver: kept across reloads.
            settings.theme = "vellum".into();
            let mut saved: Settings = serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
            assert!(!saved.migrate_theme());
            assert_eq!(saved.theme, "vellum");
            saved.theme = "invalid".into();
            assert!(saved.migrate_theme());
            assert_eq!(saved.theme, "ashen");
        }
    }
    #[test]
    fn legacy_themes_migrate_to_ashen_without_losing_custom_colours() {
        let colours = serde_json::json!({"currentMods":"#ff00aa","possibleMods":"#112233","canRoll":"#445566","destructive":"#778899","priceBars":"#abcdef"});
        let old = |theme: &str| -> Settings { serde_json::from_value(serde_json::json!({"theme":theme,"themeMigrated":true,"slateMigrated":true,"ashenMigrated":true,"textColors":colours})).unwrap() };
        for legacy in ["slate", "midnight", "minimal"] {
            let mut settings = old(legacy);
            assert!(settings.migrate_theme());
            assert_eq!(settings.theme, "ashen");
            assert_eq!(serde_json::to_value(&settings).unwrap()["textColors"], colours);
        }
    }
    #[test]
    fn theme_defaults_and_round_trips_without_losing_other_settings() {
        let mut settings: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(settings.theme, "ashen");
        settings.theme = "vellum".into();
        let restored: Settings = serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
        assert_eq!(restored.theme, "vellum");
        // Future values remain readable; frontend normalization selects Ashen Reliquary.
        let unknown: Settings = serde_json::from_str(r#"{"theme":"future"}"#).unwrap();
        assert_eq!(unknown.theme, "future");
    }
}

#[cfg(test)]
mod shortcut_tests {
    use super::*;

    fn bind(code: &str, vk: u32, modifiers: &[&str], label: &str) -> Binding {
        Binding::key(code, vk, modifiers, label)
    }
    /// The characters of an AZERTY keyboard's punctuation keys.
    fn azerty(vk: u32) -> Option<char> {
        match vk {
            0xBC => Some(','),
            0xDD => Some('^'),
            _ => None,
        }
    }
    fn migrate(main: &mut Shortcuts, alt: &mut Shortcuts) -> bool {
        migrate_shortcuts(main, alt, azerty)
    }
    fn value(main: &Shortcuts, alt: &Shortcuts) -> serde_json::Value {
        serde_json::json!([main, alt])
    }

    #[test]
    fn codes_and_keys_match_both_ways() {
        for vk in (0x30..=0x39).chain(0x41..=0x5A).chain(PUNCTUATION.map(|(vk, _)| vk)) {
            assert_eq!(typed_vk(&typed_code(vk).unwrap()), Some(vk));
        }
        for vk in [0, 0x01, 0x12, 0x1B, 0x61, 0x74, 229, 0xFFFF] {
            assert_eq!(typed_code(vk), None);
        }
    }

    #[test]
    fn defaults_qwerty_and_other_keys_stay_as_they_are() {
        let mut main = Shortcuts::default();
        let mut alt = Shortcuts {
            mod_check: bind("KeyD", 0x44, &["Alt"], "Alt + D"),
            mod_check_sticky: bind("Semicolon", 0xBA, &["Ctrl"], "Ctrl + ;"),
            trade_search: bind("MouseBack", 0x05, &["Ctrl"], "Ctrl + Mouse back"),
            trade_site: bind("Digit1", 0x31, &["Alt"], "Alt + 1"),
            // Numpad with Num Lock off, an unknown key, one typed through an input method: kept.
            compare: bind("Numpad1", 0x23, &[], "Num 1"),
            expedition_cheatsheet: bind("LaunchApp1", 0xB6, &["Alt"], "Alt + LaunchApp1"),
            keep_open: bind("AltRight", 0x12, &[], "Alt"),
            ..Shortcuts::none()
        };
        let before = value(&main, &alt);
        assert!(!migrate(&mut main, &mut alt));
        assert_eq!(value(&main, &alt), before);
        alt.keep_open = bind("ShiftLeft", 160, &[], "Shift");
        main.keep_open = bind("MouseMiddle", 0x04, &[], "Middle click");
        assert!(!migrate(&mut main, &mut alt));
    }

    #[test]
    fn the_key_typed_wins_on_azerty_and_qwertz_once() {
        let mut main = Shortcuts {
            // AZERTY: A and Q swapped, M, a comma, an accent key, and the ! key.
            mod_check: bind("KeyQ", 0x41, &["Alt"], "Alt + Q"),
            trade_search: bind("KeyA", 0x51, &["Alt"], "Alt + A"),
            trade_site: bind("Semicolon", 0x4D, &["Ctrl", "Shift"], "Ctrl + Shift + M"),
            compare: bind("KeyM", 0xBC, &["Alt"], "Alt + M"),
            expedition_cheatsheet: bind("BracketLeft", 0xDD, &["Alt"], "Alt + BracketLeft"),
            screen_read: bind("Slash", 0xDF, &["Alt"], "Alt + !"),
            // Held alone.
            keep_open: bind("KeyW", 0x5A, &[], "W"),
            ..Shortcuts::none()
        };
        // QWERTZ: Z, and the ö key.
        let mut alt = Shortcuts {
            mod_check: bind("KeyY", 0x5A, &["Alt"], "Alt + Y"),
            compare: bind("Semicolon", 0xC0, &["Alt"], "Alt + Ö"),
            ..Shortcuts::none()
        };
        assert!(migrate(&mut main, &mut alt));
        assert_eq!(main.mod_check, bind("KeyA", 0x41, &["Alt"], "Alt + A"));
        assert_eq!(main.trade_search, bind("KeyQ", 0x51, &["Alt"], "Alt + Q"));
        assert_eq!(main.trade_site, bind("KeyM", 0x4D, &["Ctrl", "Shift"], "Ctrl + Shift + M"));
        assert_eq!(main.compare, bind("Comma", 0xBC, &["Alt"], "Alt + ,"));
        assert_eq!(main.expedition_cheatsheet, bind("BracketRight", 0xDD, &["Alt"], "Alt + ^"));
        assert_eq!(main.screen_read, bind("Oem8", 0xDF, &["Alt"], "Alt + !"));
        assert_eq!(main.keep_open, bind("KeyZ", 0x5A, &[], "Z"));
        assert_eq!(alt.mod_check, bind("KeyZ", 0x5A, &["Alt"], "Alt + Z"));
        assert_eq!(alt.compare, bind("Backquote", 0xC0, &["Alt"], "Alt + Ö"));
        let once = value(&main, &alt);
        assert!(!migrate(&mut main, &mut alt));
        assert_eq!(value(&main, &alt), once);
    }

    #[test]
    fn two_shortcuts_never_end_on_the_same_key() {
        let there = bind("KeyA", 0x41, &["Alt"], "Alt + A");
        let azerty_a = bind("KeyQ", 0x41, &["Alt"], "Alt + Q");
        // Already on Alt + A: stays, whatever its place in the list; the other keeps the Q it worked with.
        let (mut main, mut alt) = (Shortcuts { mod_check: azerty_a.clone(), ..Shortcuts::none() }, Shortcuts { compare: there.clone(), ..Shortcuts::none() });
        assert!(migrate(&mut main, &mut alt));
        assert_eq!((&main.mod_check, &alt.compare), (&bind("KeyQ", 0x51, &["Alt"], "Alt + Q"), &there));
        assert!(!migrate(&mut main, &mut alt));
        // Its old key is taken as well: removed rather than doubled.
        let mut main = Shortcuts { mod_check: azerty_a.clone(), trade_search: there.clone(), trade_site: bind("KeyA", 0x51, &["Alt"], "Alt + A"), ..Shortcuts::none() };
        let mut alt = Shortcuts::none();
        assert!(migrate(&mut main, &mut alt));
        assert!(!main.mod_check.is_set());
        assert_eq!((main.trade_search.vk, main.trade_site.vk), (0x41, 0x51));
        // Other modifiers, or the held key: not the same shortcut.
        let mut main = Shortcuts { mod_check: azerty_a, trade_search: bind("KeyA", 0x41, &["Ctrl"], "Ctrl + A"), keep_open: there, ..Shortcuts::none() };
        assert!(migrate(&mut main, &mut alt));
        assert_eq!(main.mod_check.label, "Alt + A");
    }

    #[test]
    fn migrated_shortcuts_are_saved_at_the_first_read() {
        let dir = std::env::temp_dir().join(format!("dabloonpoe-keys-{}", std::process::id()));
        let path = dir.join("settings.json");
        let mut saved = Settings { language: "fr".into(), ..Default::default() };
        saved.shortcuts.mod_check = bind("KeyQ", 0x41, &["Alt"], "Alt + Q");
        write_settings(&path, &saved).unwrap();
        assert_eq!(read_settings(&path).unwrap().shortcuts.mod_check.label, "Alt + A");
        let on_disk: Settings = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!((on_disk.shortcuts.mod_check.code.as_str(), on_disk.language.as_str()), ("KeyA", "fr"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn auto_search_v1_migrated_once_then_preserves_manual_choice() {
        let mut legacy: Settings = serde_json::from_str(r#"{"trade":{"autoSearch":true}}"#).unwrap();
        assert!(!legacy.auto_search_v1_migrated);
        assert!(legacy.trade.auto_search);
        assert!(legacy.migrate_auto_search_v1());
        assert!(!legacy.trade.auto_search);
        assert!(legacy.auto_search_v1_migrated);
        // If user manually re-enables autoSearch afterwards, migration must not overwrite it.
        legacy.trade.auto_search = true;
        assert!(!legacy.migrate_auto_search_v1());
        assert!(legacy.trade.auto_search);
    }

    #[test]
    fn settings_overhaul_v1_disables_hot_corner_and_clears_keep_open_once() {
        let mut legacy: Settings = serde_json::from_str(
            r#"{"hotCorner":{"enabled":true,"corner":"topRight","delayMs":2000,"inGame":true},"shortcuts":{"keepOpen":{"code":"AltLeft","vk":18,"modifiers":[],"label":"Alt"}}}"#,
        )
        .unwrap();
        assert!(!legacy.settings_overhaul_v1_migrated);
        assert!(legacy.hot_corner.enabled);
        assert!(legacy.shortcuts.keep_open.is_set());
        assert!(legacy.migrate_settings_overhaul_v1());
        assert!(!legacy.hot_corner.enabled);
        assert!(!legacy.shortcuts.keep_open.is_set());
        assert!(legacy.settings_overhaul_v1_migrated);
        assert!(!legacy.migrate_settings_overhaul_v1());
    }

    #[test]
    fn rarity_migrated_once_then_preserves_manual_choice() {
        // Legacy user on old default ("none") moves once to "normal-magic".
        let mut legacy: Settings = serde_json::from_str(r#"{"trade":{"rarityFilter":"none"}}"#).unwrap();
        assert!(!legacy.rarity_migrated);
        assert!(legacy.migrate_rarity());
        assert_eq!(legacy.trade.rarity_filter, "normal-magic");
        assert!(legacy.rarity_migrated);
        // If user manually switches back to "none" later, migration must not overwrite it.
        legacy.trade.rarity_filter = "none".into();
        assert!(!legacy.migrate_rarity());
        assert_eq!(legacy.trade.rarity_filter, "none");

        // Legacy user who explicitly chose "item" keeps "item".
        let mut explicit_item: Settings = serde_json::from_str(r#"{"trade":{"rarityFilter":"item"}}"#).unwrap();
        assert!(explicit_item.migrate_rarity());
        assert_eq!(explicit_item.trade.rarity_filter, "item");
        assert!(explicit_item.rarity_migrated);
    }

    #[test]
    fn rarity_v2_migrated_once_then_preserves_manual_choice() {
        // Existing user on previous default ("normal-magic") moves once to "item".
        let mut prev: Settings = serde_json::from_str(r#"{"rarityMigrated":true,"trade":{"rarityFilter":"normal-magic"}}"#).unwrap();
        assert!(!prev.rarity_v2_migrated);
        assert!(prev.migrate_rarity_v2());
        assert_eq!(prev.trade.rarity_filter, "item");
        assert!(prev.rarity_v2_migrated);
        // Manual switch back to "normal-magic" later is preserved.
        prev.trade.rarity_filter = "normal-magic".into();
        assert!(!prev.migrate_rarity_v2());
        assert_eq!(prev.trade.rarity_filter, "normal-magic");

        // User who explicitly chose "none" after v1 keeps "none".
        let mut explicit_none: Settings = serde_json::from_str(r#"{"rarityMigrated":true,"trade":{"rarityFilter":"none"}}"#).unwrap();
        assert!(explicit_none.migrate_rarity_v2());
        assert_eq!(explicit_none.trade.rarity_filter, "none");
        assert!(explicit_none.rarity_v2_migrated);
    }

    #[test]
    fn relax_step_v1_migrated_once_then_preserves_manual_choice() {
        // Legacy user on old default (5%) moves once to 10%.
        let mut legacy: Settings = serde_json::from_str(r#"{"trade":{"relaxStep":5}}"#).unwrap();
        assert!(!legacy.relax_step_v1_migrated);
        assert!(legacy.migrate_relax_step_v1());
        assert_eq!(legacy.trade.relax_step, 10);
        assert!(legacy.relax_step_v1_migrated);
        // If user manually switches back to 5% later, migration must not overwrite it.
        legacy.trade.relax_step = 5;
        assert!(!legacy.migrate_relax_step_v1());
        assert_eq!(legacy.trade.relax_step, 5);

        // Legacy user who explicitly chose 15% keeps 15%.
        let mut custom: Settings = serde_json::from_str(r#"{"trade":{"relaxStep":15}}"#).unwrap();
        assert!(custom.migrate_relax_step_v1());
        assert_eq!(custom.trade.relax_step, 15);
        assert!(custom.relax_step_v1_migrated);
    }

    #[test]
    fn min_percent_v1_migrated_once_then_preserves_manual_choice() {
        // Legacy user on old default (100%) moves once to 90%.
        let mut legacy: Settings = serde_json::from_str(r#"{"trade":{"minPercent":100}}"#).unwrap();
        assert!(!legacy.min_percent_v1_migrated);
        assert!(legacy.migrate_min_percent_v1());
        assert_eq!(legacy.trade.min_percent, 90);
        assert!(legacy.min_percent_v1_migrated);
        // If user manually switches back to 100% later, migration must not overwrite it.
        legacy.trade.min_percent = 100;
        assert!(!legacy.migrate_min_percent_v1());
        assert_eq!(legacy.trade.min_percent, 100);

        // Legacy user who explicitly chose 85% keeps 85%.
        let mut custom: Settings = serde_json::from_str(r#"{"trade":{"minPercent":85}}"#).unwrap();
        assert!(custom.migrate_min_percent_v1());
        assert_eq!(custom.trade.min_percent, 85);
        assert!(custom.min_percent_v1_migrated);
    }

    #[test]
    fn stash_value_shortcut_v2_migrated_once_then_preserves_manual_choice() {
        // Existing user on old default (Alt + S) moves once to Ctrl + Shift + Q.
        let mut legacy: Settings = serde_json::from_str(
            r#"{"stashValueV1Migrated":true,"shortcuts":{"stashScan":{"code":"KeyS","vk":83,"modifiers":["Alt"],"label":"Alt + S"}}}"#,
        )
        .unwrap();
        assert!(!legacy.stash_value_shortcut_v2_migrated);
        assert!(legacy.migrate_stash_value_shortcut_v2());
        assert_eq!(legacy.shortcuts.stash_scan.code, "KeyQ");
        assert_eq!(legacy.shortcuts.stash_scan.modifiers, vec!["Ctrl", "Shift"]);
        assert_eq!(legacy.shortcuts.stash_scan.label, "Ctrl + Shift + Q");
        assert!(legacy.stash_value_shortcut_v2_migrated);

        // Switching back to Alt + S later is preserved.
        legacy.shortcuts.stash_scan = Binding::key("KeyS", 0x53, &["Alt"], "Alt + S");
        assert!(!legacy.migrate_stash_value_shortcut_v2());
        assert_eq!(legacy.shortcuts.stash_scan.code, "KeyS");

        // User with a custom shortcut keeps it.
        let mut custom: Settings = serde_json::from_str(
            r#"{"stashValueV1Migrated":true,"shortcuts":{"stashScan":{"code":"KeyF","vk":70,"modifiers":["Alt"],"label":"Alt + F"}}}"#,
        )
        .unwrap();
        assert!(custom.migrate_stash_value_shortcut_v2());
        assert_eq!(custom.shortcuts.stash_scan.code, "KeyF");
        assert!(custom.stash_value_shortcut_v2_migrated);

        // User who explicitly cleared the shortcut keeps it unset.
        let mut cleared: Settings = serde_json::from_str(
            r#"{"stashValueV1Migrated":true,"shortcuts":{"stashScan":{"code":"","vk":0,"modifiers":[],"label":"Not set"}}}"#,
        )
        .unwrap();
        assert!(cleared.migrate_stash_value_shortcut_v2());
        assert!(!cleared.shortcuts.stash_scan.is_set());
        assert!(cleared.stash_value_shortcut_v2_migrated);
    }

    #[test]
    fn regex_presets_default_and_round_trip() {
        // Legacy settings JSON without regexPresets initializes with one empty preset row.
        let legacy: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(legacy.regex_presets.len(), 1);
        assert!(legacy.regex_presets[0].name.is_empty());
        assert!(legacy.regex_presets[0].pattern.is_empty());
        assert!(!legacy.regex_presets[0].shortcut.is_set());

        // Custom presets round-trip through JSON cleanly.
        let json = r#"{"regexPresets":[{"name":"Vendor","pattern":"movement speed|spirit","shortcut":{"code":"Digit1","vk":49,"modifiers":["Alt"],"label":"Alt + 1"}}]}"#;
        let parsed: Settings = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.regex_presets.len(), 1);
        assert_eq!(parsed.regex_presets[0].name, "Vendor");
        assert_eq!(parsed.regex_presets[0].pattern, "movement speed|spirit");
        assert_eq!(parsed.regex_presets[0].shortcut.label, "Alt + 1");
    }

    #[test]
    fn always_tick_v3_removes_edps_once_then_preserves_manual_choice() {
        let mut legacy: Settings = serde_json::from_str(
            r#"{"alwaysTickMigrated":true,"alwaysTickV2Migrated":true,"trade":{"alwaysTick":["defences","resistances","life","dps","edps"]}}"#,
        )
        .unwrap();
        assert!(!legacy.always_tick_v3_migrated);
        assert!(legacy.migrate_always_tick());
        assert_eq!(legacy.trade.always_tick, vec!["defences", "resistances", "life", "dps"]);
        assert!(legacy.always_tick_v3_migrated);

        // Manually re-enabling edps later is preserved.
        legacy.trade.always_tick.push("edps".into());
        assert!(!legacy.migrate_always_tick());
        assert!(legacy.trade.always_tick.iter().any(|k| k == "edps"));
    }
}
