import { afterEach, describe, expect, it } from "vitest";
import { language } from "./i18n";
import type { TierMatch } from "./item/screen-families";
import { screenMessage } from "./screen-message";
import { NO_BINDING, type Binding, type Settings } from "./settings";

const key = (label: string): Binding => ({ code: "Key", vk: 1, modifiers: [], label });
const settings = (modCheck: Binding, alt?: Binding) =>
  ({ shortcuts: { modCheck, modCheckSticky: NO_BINDING, screenRead: key("Alt + B") }, altShortcuts: { modCheck: alt ?? NO_BINDING } }) as unknown as Settings;
const unsure = [{ unsure: true }] as TierMatch[];
const say = (s: Settings) => screenMessage({ from: "unknown" }, unsure, s)?.text;

afterEach(() => void (language.value = "en"));

describe("screenMessage", () => {
  it("names the item the tiers are for", () => {
    expect(screenMessage({ from: "last", base: "Cavalry Boots" }, unsure, null)).toEqual({ kind: "item", text: "Tiers for: Cavalry Boots" });
  });

  it("says what to do with the player's own keys", () => {
    expect(say(settings(key("Alt + V")))).toBe("Item not recognised. Hover it and press Alt + V, then press Alt + B again.");
    expect(say(settings(NO_BINDING, key("Mouse Back")))).toContain("press Mouse Back,");
    expect(say(settings(NO_BINDING))).toContain("Options → Shortcuts");
  });

  it("says nothing when the tiers are the same on any item", () => {
    expect(screenMessage({ from: "unknown" }, [{ rank: 1 }] as TierMatch[], null)).toBeNull();
  });
});
