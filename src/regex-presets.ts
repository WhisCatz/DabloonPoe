// Shared helpers for user-defined PoE2 vendor/stash regex presets and shortcut conflict checks.
import { NO_BINDING, type Binding, type RegexPreset, type Settings, type ShortcutId } from "./settings";

/** PoE2's vendor and stash highlight search boxes truncate past 250 characters. */
export const REGEX_MAX_CHARS = 250;
/** Show an amber heads-up once the regex is close to PoE2's 250-character limit. */
export const REGEX_WARN_CHARS = 220;

export type RegexLengthState = "ok" | "near" | "over";

export function emptyRegexPreset(): RegexPreset {
  return { name: "", pattern: "", shortcut: { ...NO_BINDING, modifiers: [] } };
}

export function regexLengthState(pattern: string): RegexLengthState {
  const len = pattern.length;
  if (len > REGEX_MAX_CHARS) return "over";
  if (len >= REGEX_WARN_CHARS) return "near";
  return "ok";
}

export function regexPresetDisplayName(preset: Pick<RegexPreset, "name">, index: number): string {
  const trimmed = preset.name.trim();
  return trimmed || `Regex #${index + 1}`;
}

export const BUILTIN_SHORTCUT_NAMES: Record<ShortcutId, string> = {
  modCheck: "Mod check",
  modCheckSticky: "Mod check (stays open)",
  tradeSearch: "Price check",
  tradeSite: "Search on trade site",
  compare: "Compare with my gear",
  screenRead: "Screen read",
  expeditionCheatsheet: "Expedition cheatsheet",
  pricingGuide: "Pricing quick guide",
  stashScan: "Scan stash tab",
  keepOpen: "Keep overlay open",
  closeOverlay: "Close overlay",
  showWindow: "Open DabloonPoe window",
};

export type ConflictIgnore =
  | { kind: "builtin"; id: ShortcutId; slot: "main" | "alt" }
  | { kind: "regex"; index: number };

/** Returns the display name of the conflicting action (built-in or regex preset), or null if free. */
export function findShortcutConflict(
  settings: Pick<Settings, "shortcuts" | "altShortcuts" | "regexPresets">,
  binding: Binding,
  ignore?: ConflictIgnore,
): string | null {
  if (!binding.code) return null;

  for (const id of Object.keys(BUILTIN_SHORTCUT_NAMES) as ShortcutId[]) {
    if (id === "keepOpen") continue;
    for (const slot of ["main", "alt"] as const) {
      if (ignore?.kind === "builtin" && ignore.id === id && ignore.slot === slot) continue;
      const existing = slot === "main" ? settings.shortcuts[id] : settings.altShortcuts?.[id];
      if (existing?.code && existing.label === binding.label) {
        return BUILTIN_SHORTCUT_NAMES[id];
      }
    }
  }

  const presets = settings.regexPresets ?? [];
  for (let i = 0; i < presets.length; i++) {
    if (ignore?.kind === "regex" && ignore.index === i) continue;
    const existing = presets[i]?.shortcut;
    if (existing?.code && existing.label === binding.label) {
      return regexPresetDisplayName(presets[i], i);
    }
  }

  return null;
}

const WINDOWS_KEYS: Record<string, string> = {
  KeyC: "copy",
  KeyV: "paste",
  KeyX: "cut",
  KeyA: "select all",
  KeyZ: "undo",
  KeyY: "redo",
  KeyF: "find",
};

/** Returns a warning if a regex shortcut collides with Windows/game reserved chords or is a bare key. */
export function regexShortcutWarning(binding: Binding): string {
  if (!binding?.code || binding.code.startsWith("Mouse")) return "";
  const mods = [...binding.modifiers].sort().join("+");
  if (mods === "Ctrl" && WINDOWS_KEYS[binding.code]) {
    return `${binding.label} is Windows' "${WINDOWS_KEYS[binding.code]}" shortcut. Pick another key.`;
  }
  if (mods === "Alt+Ctrl" && binding.code === "KeyC") {
    return `${binding.label} is the game's own item copy. Pick another key.`;
  }
  if (!binding.modifiers.length) {
    return `Add Ctrl, Alt, or Shift so ${binding.label} doesn't block the game.`;
  }
  return "";
}
