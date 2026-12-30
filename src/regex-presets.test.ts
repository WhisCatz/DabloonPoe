import { describe, expect, it } from "vitest";
import {
  emptyRegexPreset,
  findShortcutConflict,
  REGEX_MAX_CHARS,
  REGEX_WARN_CHARS,
  regexLengthState,
  regexPresetDisplayName,
  regexShortcutWarning,
} from "./regex-presets";
import { DEFAULT_SHORTCUTS, NO_BINDING, type Binding, type Settings } from "./settings";

const ALT_1: Binding = { code: "Digit1", vk: 0x31, modifiers: ["Alt"], label: "Alt + 1" };
const ALT_2: Binding = { code: "Digit2", vk: 0x32, modifiers: ["Alt"], label: "Alt + 2" };
const CTRL_D: Binding = { code: "KeyD", vk: 0x44, modifiers: ["Ctrl"], label: "Ctrl + D" };

function baseSettings(): Pick<Settings, "shortcuts" | "altShortcuts" | "regexPresets"> {
  const emptyAlt = Object.fromEntries(
    Object.keys(DEFAULT_SHORTCUTS).map((k) => [k, NO_BINDING]),
  ) as Settings["shortcuts"];
  return {
    shortcuts: { ...DEFAULT_SHORTCUTS },
    altShortcuts: emptyAlt,
    regexPresets: [
      { name: "Vendor", pattern: "movement speed|spirit", shortcut: ALT_1 },
      { name: "", pattern: "rarity", shortcut: ALT_2 },
    ],
  };
}

describe("regex-presets", () => {
  it("classifies regex length against PoE2's 250-char limit", () => {
    expect(regexLengthState("")).toBe("ok");
    expect(regexLengthState("a".repeat(REGEX_WARN_CHARS - 1))).toBe("ok");
    expect(regexLengthState("a".repeat(REGEX_WARN_CHARS))).toBe("near");
    expect(regexLengthState("a".repeat(REGEX_MAX_CHARS))).toBe("near");
    expect(regexLengthState("a".repeat(REGEX_MAX_CHARS + 1))).toBe("over");
  });

  it("formats fallback display name when name is empty", () => {
    expect(regexPresetDisplayName({ name: "Vendor" }, 0)).toBe("Vendor");
    expect(regexPresetDisplayName({ name: "   " }, 1)).toBe("Regex #2");
  });

  it("detects shortcut conflicts across built-in and regex presets", () => {
    const settings = baseSettings();

    // Regex conflicting with built-in shortcut
    expect(findShortcutConflict(settings, CTRL_D, { kind: "regex", index: 0 })).toBe("Price check");

    // Regex conflicting with another regex preset
    expect(findShortcutConflict(settings, ALT_2, { kind: "regex", index: 0 })).toBe("Regex #2");

    // Same slot ignored (re-saving its own key)
    expect(findShortcutConflict(settings, ALT_1, { kind: "regex", index: 0 })).toBeNull();

    // Built-in conflicting with a regex preset
    expect(findShortcutConflict(settings, ALT_1, { kind: "builtin", id: "compare", slot: "main" })).toBe("Vendor");

    // Unset binding never conflicts
    expect(findShortcutConflict(settings, NO_BINDING, { kind: "regex", index: 0 })).toBeNull();
  });

  it("warns on Windows reserved chords and bare keys", () => {
    expect(regexShortcutWarning({ code: "KeyF", vk: 0x46, modifiers: ["Ctrl"], label: "Ctrl + F" })).toContain("find");
    expect(regexShortcutWarning({ code: "KeyC", vk: 0x43, modifiers: ["Ctrl", "Alt"], label: "Ctrl + Alt + C" })).toContain("item copy");
    expect(regexShortcutWarning({ code: "KeyR", vk: 0x52, modifiers: [], label: "R" })).toContain("Add Ctrl, Alt, or Shift");
    expect(regexShortcutWarning(ALT_1)).toBe("");
    expect(regexShortcutWarning({ code: "MouseBack", vk: 0x05, modifiers: [], label: "Mouse Back" })).toBe("");
    expect(regexShortcutWarning(emptyRegexPreset().shortcut)).toBe("");
  });
});
