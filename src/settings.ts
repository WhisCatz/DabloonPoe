// User settings, stored by the Rust backend (settings.rs) in the app config folder.

import type { Theme } from "./theme";
import { invoke } from "@tauri-apps/api/core";
import { LIT_PANE, readable } from "./readable-color";
import type { ItemRules } from "./item/item-rules";
import type { AlwaysTick, GrantedSkillTicks, RarityFilter, StartTicks, TotalsMode, UniqueTicks } from "./item/trade";

export interface Binding {
  /**
   * W3C key code ("KeyV", "F5", "AltLeft"…) or "MouseLeft/Right/Middle/Back/Forward". For letters,
   * digits and punctuation: the key typed (its place on a QWERTY keyboard), not the place pressed.
   */
  code: string;
  /** Windows virtual-key code (mouse buttons included). */
  vk: number;
  modifiers: Modifier[];
  label: string;
}

export type Modifier = "Ctrl" | "Alt" | "Shift";

/** Parts of the item view that can be hidden in the overlay (all shown by default). */
export type ItemSection = "dps" | "possible" | "enchants" | "essences" | "source";
export const ITEM_SECTIONS: { id: ItemSection; name: string }[] = [
  { id: "dps", name: "Weapon DPS" },
  { id: "possible", name: "Possible mods (Can roll…)" },
  { id: "enchants", name: "Vaal Orb enchantments" },
  { id: "essences", name: "Essences" },
  { id: "source", name: "Note on the values shown" },
];

/** The values saved for someone who never chose a colour: each window then uses its theme's own (theme.css). */
export const DEFAULT_TEXT_COLORS = { currentMods: "#8888ff", possibleMods: "#c9c2ad", canRoll: "#7bc67b", destructive: "#e05a4f", priceBars: "#4f8f7b" };
export type TextColor = keyof typeof DEFAULT_TEXT_COLORS;
const COLOR_VARIABLES: Record<TextColor, string> = { currentMods: "--current-mods", possibleMods: "--possible-mods", canRoll: "--can-roll", destructive: "--destructive", priceBars: "--price-bars" };
/** Saved for someone who never chose the colour of the best price label. */
export const DEFAULT_BEST_COLOR = "#2fd6a6";

/** The colour the user chose; undefined when it is still the one they started with. */
export function chosenColor(key: TextColor, value: string | undefined): string | undefined {
  return value && value.toLowerCase() !== DEFAULT_TEXT_COLORS[key] ? value : undefined;
}
/** The colour a text really has: the user's, or the theme's. For the options' swatches. */
export function shownColor(key: TextColor, value: string | undefined): string {
  return chosenColor(key, value) ?? themeColor(COLOR_VARIABLES[key]);
}
/** A colour of the theme in use, by its variable of theme.css. */
export const themeColor = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** As chosenColor, for the best price label. */
export const chosenBestColor = (value: string | undefined) => (value && value.toLowerCase() !== DEFAULT_BEST_COLOR ? value : undefined);

/** Puts the user's text colours in the CSS variables of theme.css; what they never chose stays the theme's. */
export function applyTextColors(colors: Settings["textColors"] | undefined) {
  const { style } = document.documentElement;
  const put = (name: string, value: string | undefined) => (value ? style.setProperty(name, value) : style.removeProperty(name));
  for (const key of Object.keys(COLOR_VARIABLES) as TextColor[]) {
    const own = chosenColor(key, colors?.[key]);
    // A bar isn't read: it keeps the exact colour.
    put(COLOR_VARIABLES[key], own && key !== "priceBars" ? readable(own) : own);
    if (key === "currentMods") put("--current-mods-lit", own && readable(own, LIT_PANE));
  }
}

/** One build profile: holds item check tier rules. */
export interface MapProfile {
  name: string;
  brick?: string[];
  danger: string[];
  wanted: string[];
  /** Item check: tiers wanted by modifier family. Missing in settings saved before it existed. */
  items?: ItemRules;
}
export interface MapCheck {
  enabled: boolean;
  /** Index of the profile used. */
  active: number;
  profiles: MapProfile[];
}

/** Where the overlay shows a colour: its title bar, its border, or nowhere. */
export type FrameSpot = "none" | "title" | "border";

/** A gear score verdict: scores from `min` to `max` (null: no limit). */
export interface ScoreLevel {
  min: number | null;
  max?: number | null;
  label: string;
  /** "#rrggbb"; empty: red, orange or green by its place. */
  color?: string;
  /** Its price check listings (empty: the best verdict highlighted, the worst dimmed). */
  listing?: ListingLook | "";
}

export type ListingLook = "highlight" | "normal" | "dim";

export interface RegexPreset {
  name: string;
  pattern: string;
  shortcut: Binding;
}

export interface Settings {
  theme: Theme;
  themeMigrated: boolean;
  /** The former default look was moved to Stained Glass, once (settings.rs). */
  glassMigrated: boolean;
  /** The former default rarity filter ("none") was moved to "normal-magic", once (settings.rs). */
  rarityMigrated?: boolean;
  /** The former default rarity filter ("normal-magic") was moved to "item", once (settings.rs). */
  rarityV2Migrated?: boolean;
  /** The former default minPercent (100%) was moved to 90%, once (settings.rs). */
  minPercentV1Migrated?: boolean;
  shortcuts: {
    modCheck: Binding;
    modCheckSticky: Binding;
    /** Copies the hovered item and opens its search on the trade site. */
    tradeSearch: Binding;
    /** Copies the hovered item and opens its search straight on the trade site. */
    tradeSite: Binding;
    /** Reads the modifiers on screen (OCR): the Well of Souls' options… */
    screenRead: Binding;
    /** Copies the hovered item and compares it with the saved gear; code "" = not set. */
    compare: Binding;
    /** Toggles the Expedition cheatsheet overlay; code "" = not set. */
    expeditionCheatsheet: Binding;
    /** Toggles the Pricing Quick Guide reminder overlay; code "" = not set. */
    pricingGuide: Binding;
    /** Scans the open specialty stash tab for Stash Value; code "" = not set. */
    stashScan: Binding;
    keepOpen: Binding;
    closeOverlay: Binding;
    /** Opens the DabloonPoe window from anywhere; code "" = not set. */
    showWindow: Binding;
  };
  /** A second key for each shortcut ("Alternate"); code "" = none (the default). */
  altShortcuts: Settings["shortcuts"];
  /** User-defined regex highlight presets pasted into PoE2's vendor/stash search box. */
  regexPresets: RegexPreset[];
  /** Opening the window by keeping the mouse in a screen corner. */
  hotCorner: {
    enabled: boolean;
    corner: "topLeft" | "topRight";
    delayMs: number;
    /** Also while the game is in front. */
    inGame: boolean;
  };
  overlay: {
    /** Overlay size relative to the default, set by resizing a pinned overlay. */
    scale: number;
    /** Last position chosen by the user, relative to the game window (physical pixels). */
    position: { x: number; y: number } | null;
    /** Background opacity, 0.3 to 1. */
    opacity: number;
    /** Parts of the item view the overlay hides. */
    hiddenSections: ItemSection[];
    /** Too tall for the game window: prefixes and suffixes side by side (true) or one column that scrolls. */
    twoColumns: boolean;
    /** A check while the overlay is pinned opens another overlay (true, default) or replaces the pinned one's item. */
    pinnedStays: boolean;
  };
  /** Interface language. */
  language: "auto" | "en" | "fr" | "es";
  /** Build profiles (kept under mapCheck for settings compatibility). */
  mapCheck: MapCheck;
  /** Item check: modifiers coloured by the build profile's tier rules. */
  itemCheck: {
    enabled: boolean;
    /** The item's gear score and verdict above its modifiers (when a rule has points). */
    showScore: boolean;
    /** "This is my gear" and "Compare" buttons on equipment. */
    compare: boolean;
    /** Minimum stat value percentage used when searching for gear upgrades on trade (default 105%). */
    upgradeMinPercent?: number;
    /** Verdicts, worst first: a score from `min` to `max` (null: no limit) gets this label. */
    levels: ScoreLevel[];
    /** Price check listings coloured by their verdict (the worst one dimmed). */
    tradeVerdicts: boolean;
    /** The overlay's title bar or border in the colour of the item's most frequent tier mark. */
    gradeFrame: FrameSpot;
    /** Same, in the colour of the gear score's verdict. */
    scoreFrame: FrameSpot;
    /** Item types without a gear score (item classes as shown, "Unique" for every unique). */
    scoreSkip?: string[];
    /** Item types whose price check listings are neither scored nor coloured. */
    tradeSkip?: string[];
    /** Tablets added once to the lists of types left out (kept as read; set by the app). */
    tabletsLeftOut?: boolean;
    relicsLeftOut?: boolean;
  };
  /** The user's own gear, saved by hand from a copy in game (slot → item text), to compare with. */
  myGear: Record<string, string>;
  /** Experimental: the screen read shortcut (OCR); off, its key is left to the game. */
  screenRead: boolean;
  /** The most expensive line's price label stands out, in this colour ("#rrggbb"). */
  screenReadBest: boolean;
  screenReadBestColor: string;
  /** Stash Value: on-demand specialty stash tab scanner priced with poe.ninja. */
  stashValue: {
    enabled: boolean;
    openAndPin: boolean;
    badges: "unit" | "total" | "off";
    minChaos: number;
  };
  /** Text colours of the item view ("#rrggbb"). */
  textColors: { currentMods: string; possibleMods: string; canRoll: string; destructive: string; priceBars: string };
  /** Currency prices from poe.ninja: league ("" = current softcore league) and units shown. */
  prices: { enabled: boolean; league: string; units: ("exalted" | "chaos" | "divine")[] };
  /** "Search on the trade site": same base or any item of its kind, lowest value searched (% of the item's), which listings. */
  trade: { sameBase: boolean; minPercent: number; saleType: SaleType; tickTierMin: number; tickTier: number; bestTiers: number; listings: number; totals: TotalsMode; uniqueTicks: UniqueTicks; grantedSkillTicks?: GrantedSkillTicks; alwaysTick: AlwaysTick[]; startTicks: StartTicks; account: string; poesessid?: string; accountPromptDismissed?: boolean; rarityFilter: RarityFilter; relaxStep?: number; showEstimate?: boolean; autoSearch?: boolean; autoOpenComplex?: boolean; autoTickPremium?: boolean; autoTickRank?: "off" | "S+" | "S" | "A"; highlightConversion?: "chaos" | "exalted" | "annul" | "none" };
  /** Order of the option sections (ids); missing ones go last. */
  optionsOrder: string[];
  /** Option sections the user collapsed. */
  optionsCollapsed: string[];
  optionsHidden?: string[];
  /** Quit DabloonPoe once Path of Exile 2, seen running this session, has stayed closed for 10 s. */
  quitWithGame: boolean;
  /** The version whose "What's new" was seen ("" in settings from before it existed). */
  lastSeenVersion: string;
  /** Automatically check for updates when DabloonPoe launches. */
  autoCheckUpdates: boolean;
}

export type StashBadgeMode = Settings["stashValue"]["badges"];

/** The trade site's listing types ("status"): Instant Buyout, Instant Buyout and In Person, In Person… */
export type SaleType = "securable" | "available" | "onlineleague" | "online" | "any";

export type ShortcutId = keyof Settings["shortcuts"];

export const NO_BINDING: Binding = { code: "", vk: 0, modifiers: [], label: "Not set" };

/** "Reset shortcuts": the defaults of settings.rs. The type asks for every shortcut, a new one included. */
export const DEFAULT_SHORTCUTS: Settings["shortcuts"] = {
  modCheck: NO_BINDING,
  modCheckSticky: { code: "KeyE", vk: 0x45, modifiers: ["Ctrl"], label: "Ctrl + E" },
  screenRead: { code: "KeyB", vk: 0x42, modifiers: ["Ctrl"], label: "Ctrl + B" },
  tradeSearch: { code: "KeyD", vk: 0x44, modifiers: ["Ctrl"], label: "Ctrl + D" },
  tradeSite: { code: "KeyT", vk: 0x54, modifiers: ["Ctrl"], label: "Ctrl + T" },
  compare: NO_BINDING,
  expeditionCheatsheet: { code: "KeyG", vk: 0x47, modifiers: ["Ctrl"], label: "Ctrl + G" },
  pricingGuide: NO_BINDING,
  stashScan: { code: "KeyQ", vk: 0x51, modifiers: ["Ctrl", "Shift"], label: "Ctrl + Shift + Q" },
  keepOpen: NO_BINDING,
  closeOverlay: { code: "Escape", vk: 0x1b, modifiers: [], label: "Escape" },
  showWindow: { code: "Space", vk: 0x20, modifiers: ["Shift"], label: "Shift + Space" },
};

export const getSettings = () => invoke<Settings>("get_settings");

/** Only what changes: objects by field, lists whole, null to remove a key (or empty a setting). */
export type Changes<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: Changes<T[K]> | null } : T;

/** Saves these settings over the ones as they are now (never a whole copy, which may be old); returns them all. */
export const saveSettings = (changes: Changes<Settings>) => invoke<Settings>("save_settings", { changes });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The settings with these changes, as the app saves them (merge_json in settings.rs): to show them at once. */
export function applyChanges<T>(target: T, changes: Changes<NoInfer<T>>): T {
  const out: Record<string, unknown> = isObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(changes as object)) {
    if (value === null) delete out[key];
    else if (value !== undefined) out[key] = isObject(value) ? applyChanges(out[key], value as Changes<unknown>) : value;
  }
  return out as T;
}

/** The changes that turn `before` into `after`. */
export function changesBetween<T extends object>(before: T, after: T): Changes<T> {
  const [a, b] = [before as Record<string, unknown>, after as Record<string, unknown>];
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[key], b[key]];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    out[key] = y === undefined ? null : isObject(x) && isObject(y) ? changesBetween(x, y) : y;
  }
  return out as Changes<T>;
}

const MOUSE_BUTTONS: Record<number, { code: string; vk: number; label: string }> = {
  0: { code: "MouseLeft", vk: 0x01, label: "Left click" },
  1: { code: "MouseMiddle", vk: 0x04, label: "Middle click" },
  2: { code: "MouseRight", vk: 0x02, label: "Right click" },
  3: { code: "MouseBack", vk: 0x05, label: "Mouse back" },
  4: { code: "MouseForward", vk: 0x06, label: "Mouse forward" },
};

const MODIFIER_CODES = ["ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight"];

export function isModifierCode(code: string): boolean {
  return MODIFIER_CODES.includes(code);
}

function heldModifiers(e: KeyboardEvent | MouseEvent): Modifier[] {
  const mods: Modifier[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return mods;
}

/** Punctuation keys, by Windows virtual-key code (letters and digits follow from theirs). Same as `typed_code` in settings.rs. */
const PUNCTUATION: Record<number, string> = {
  0xba: "Semicolon", 0xbb: "Equal", 0xbc: "Comma", 0xbd: "Minus", 0xbe: "Period", 0xbf: "Slash", 0xc0: "Backquote",
  0xdb: "BracketLeft", 0xdc: "Backslash", 0xdd: "BracketRight", 0xde: "Quote", 0xdf: "Oem8", 0xe2: "IntlBackslash",
};
const LAYOUT_KEY = /^(Key[A-Z]|Digit\d|Intl(Backslash|Ro|Yen))$/;

/**
 * The code of the key typed. e.code is a place on the keyboard: the A of an AZERTY one is "KeyQ".
 * Only the keys a layout moves; the others (F5, numpad, arrows…) keep their own code.
 */
function typedCode(e: KeyboardEvent): string {
  if (!LAYOUT_KEY.test(e.code) && !Object.values(PUNCTUATION).includes(e.code)) return e.code;
  const vk = e.keyCode;
  if (vk >= 0x41 && vk <= 0x5a) return `Key${String.fromCharCode(vk)}`;
  if (vk >= 0x30 && vk <= 0x39) return `Digit${String.fromCharCode(vk)}`;
  return PUNCTUATION[vk] ?? e.code;
}

/** What each place on the keyboard types (navigator.keyboard.getLayoutMap). */
export type KeyboardLayout = { get(code: string): string | undefined };

function keyLabel(e: KeyboardEvent, code: string, layout?: KeyboardLayout): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
  if (code.startsWith("Control")) return "Ctrl";
  if (code.startsWith("Alt")) return "Alt";
  if (code.startsWith("Shift")) return "Shift";
  if (code === "Space") return "Space";
  // "ß" in capitals would be "SS".
  if (e.key.length === 1) return e.key === "ß" ? e.key : e.key.toUpperCase();
  // An accent key (^ on AZERTY) types nothing by itself: named from the layout.
  return (e.key === "Dead" && layout?.get(e.code)?.toUpperCase()) || code;
}

const withModifiers = (mods: Modifier[], label: string) => [...mods, label].join(" + ");

/** Binding from a key press. A lone modifier is only allowed when `allowModifierOnly`. */
export function bindingFromKey(e: KeyboardEvent, allowModifierOnly: boolean, layout?: KeyboardLayout): Binding | null {
  if (isModifierCode(e.code)) {
    if (!allowModifierOnly) return null;
    return { code: e.code, vk: e.keyCode, modifiers: [], label: keyLabel(e, e.code) };
  }
  const modifiers = allowModifierOnly ? [] : heldModifiers(e);
  const code = typedCode(e);
  return { code, vk: e.keyCode, modifiers, label: withModifiers(modifiers, keyLabel(e, code, layout)) };
}

/** Binding from a mouse button. Plain left/right clicks are refused (they would block the game). */
export function bindingFromMouse(e: MouseEvent, allowModifierOnly: boolean): Binding | null {
  const button = MOUSE_BUTTONS[e.button];
  if (!button) return null;
  const modifiers = allowModifierOnly ? [] : heldModifiers(e);
  if (!allowModifierOnly && (e.button === 0 || e.button === 2) && modifiers.length === 0) return null;
  return { code: button.code, vk: button.vk, modifiers, label: withModifiers(modifiers, button.label) };
}
