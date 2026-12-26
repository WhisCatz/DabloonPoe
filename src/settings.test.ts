import { describe, expect, it } from "vitest";
import rust from "../src-tauri/src/settings.rs?raw";
import shortcutSettings from "./components/ShortcutSettings.vue?raw";
import { DEFAULT_SHORTCUTS, applyChanges, bindingFromKey, bindingFromMouse, changesBetween } from "./settings";

describe("settings changes", () => {
  const before = { language: "en", overlay: { scale: 1, position: { x: 1, y: 2 } as { x: number; y: number } | null }, hidden: ["a", "b"], gear: { Gloves: "g", Helmets: "h" } as Record<string, string> };

  it("merges objects, replaces lists, and null removes a key", () => {
    const after = applyChanges(before, { overlay: { scale: 2 }, hidden: ["c"], gear: { Gloves: null, Boots: "b" } });
    expect(after).toEqual({ ...before, overlay: { scale: 2, position: { x: 1, y: 2 } }, hidden: ["c"], gear: { Helmets: "h", Boots: "b" } });
    expect(before.gear.Gloves).toBe("g");
  });
  it("gives only what changed, and applying it gives the same result", () => {
    const after = { ...before, overlay: { ...before.overlay, scale: 2 }, hidden: [], gear: { Helmets: "h" } };
    const changes = changesBetween(before, after);
    expect(changes).toEqual({ overlay: { scale: 2 }, hidden: [], gear: { Gloves: null } });
    expect(applyChanges(before, changes)).toEqual(after);
    expect(changesBetween(before, { ...before })).toEqual({});
  });
  it("keeps the changes waiting to be saved together", () => {
    const pending = applyChanges<object>({ overlay: { scale: 2 } }, { overlay: { opacity: 0.5 }, textColors: { canRoll: "#fff" } });
    expect(pending).toEqual({ overlay: { scale: 2, opacity: 0.5 }, textColors: { canRoll: "#fff" } });
  });
});

it("resets and lists every shortcut the app has", () => {
  const fields = rust.match(/pub struct Shortcuts \{([\s\S]*?)\n\}/)![1]!;
  const ids = [...fields.matchAll(/pub (\w+): Binding/g)].map((m) => m[1]!.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())).sort();
  expect(Object.keys(DEFAULT_SHORTCUTS).sort()).toEqual(ids);
  const rows = shortcutSettings.slice(shortcutSettings.indexOf("const ROWS"), shortcutSettings.indexOf("const settings ="));
  expect([...rows.matchAll(/\bid: "(\w+)"/g)].map((m) => m[1]).sort()).toEqual(ids.filter((id) => id !== "keepOpen"));
});

describe("recorded shortcuts", () => {
  const press = (code: string, keyCode: number, key: string, mods: Partial<KeyboardEvent> = { altKey: true }) => ({ code, keyCode, key, ...mods }) as KeyboardEvent;
  const layout = new Map([["BracketLeft", "^"]]);

  it.each([
    ["QWERTY A", press("KeyA", 0x41, "a"), "KeyA", "Alt + A"],
    ["QWERTY ;", press("Semicolon", 0xba, ";"), "Semicolon", "Alt + ;"],
    ["AZERTY A", press("KeyQ", 0x41, "a"), "KeyA", "Alt + A"],
    ["AZERTY M", press("Semicolon", 0x4d, "m"), "KeyM", "Alt + M"],
    ["AZERTY ,", press("KeyM", 0xbc, ","), "Comma", "Alt + ,"],
    ["AZERTY &", press("Digit1", 0x31, "&"), "Digit1", "Alt + 1"],
    ["AZERTY ^", press("BracketLeft", 0xdd, "Dead"), "BracketRight", "Alt + ^"],
    ["AZERTY !", press("Slash", 0xdf, "!"), "Oem8", "Alt + !"],
    ["QWERTZ Z", press("KeyY", 0x5a, "z"), "KeyZ", "Alt + Z"],
    ["QWERTZ ß", press("Minus", 0xdb, "ß"), "BracketLeft", "Alt + ß"],
    ["numpad", press("Numpad1", 0x61, "1"), "Numpad1", "Alt + Num 1"],
    ["function key", press("F5", 0x74, "F5", {}), "F5", "F5"],
    ["input method", press("KeyA", 229, "Process"), "KeyA", "Alt + A"],
  ])("%s: the key typed is saved and shown", (_, e, code, label) => {
    expect(bindingFromKey(e, false, layout)).toEqual({ code, vk: e.keyCode, modifiers: e.altKey ? ["Alt"] : [], label });
  });
  it("keeps lone modifiers and mouse buttons as they are", () => {
    expect(bindingFromKey(press("AltRight", 0x12, "AltGraph"), true)).toEqual({ code: "AltRight", vk: 0x12, modifiers: [], label: "Alt" });
    expect(bindingFromKey(press("AltLeft", 0x12, "Alt"), false)).toBeNull();
    expect(bindingFromMouse({ button: 3, ctrlKey: true } as MouseEvent, false)).toEqual({ code: "MouseBack", vk: 5, modifiers: ["Ctrl"], label: "Ctrl + Mouse back" });
  });
});
