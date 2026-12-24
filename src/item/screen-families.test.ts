import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { parseItem } from "./parser";
import { matchScreen } from "./screen-read";
import { hasModPool, screenFamilies, screenItem } from "./screen-families";
import type { ModData } from "./possible-mods";

const data = modData as unknown as ModData;
const lines = [
  { text: "FARIDUN MASK", x: 950, y: 10, width: 200, height: 26 },
  { text: "1.2 LIFE REGENERATION PER SECOND", x: 336, y: 670, width: 376, height: 24 },
  { text: "10% INCREASED MANA COST EFFICIENCY", x: 314, y: 778, width: 420, height: 24 },
  { text: "+5 TO INTELLIGENCE", x: 418, y: 886, width: 210, height: 24 },
];
/** Currency checked right before the Well of Souls (an omen to use there): no modifier pool. */
const omen = parseItem(["Item Class: Omen", "Rarity: Currency", "Omen of Light", "--------", "Stack Size: 1/10"].join("\n"))!;
const mask = parseItem(["Item Class: Helmets", "Rarity: Rare", "Grim Visage", "Faridun Mask", "--------", "Item Level: 75"].join("\n"))!;

describe("screenFamilies", () => {
  it("finds the Well of Souls' tiers from the base named on screen, no item checked", () => {
    const found = matchScreen(lines, screenFamilies(null, lines, data));
    expect(found.map((m) => m.rank)).toEqual([8, 1, 9]);
    expect(found[2].x + found[2].width).toBe(628);
  });

  it("falls back to the base on screen when the item checked has no modifier pool (an omen)", () => {
    expect(omen.itemClass).toBe("Omen");
    expect(hasModPool(omen, data)).toBe(false);
    const found = matchScreen(lines, screenFamilies(omen, lines, data));
    expect(found.map((m) => m.rank)).toEqual([8, 1, 9]);
  });
});

describe("screenItem", () => {
  it("keeps the last item that can get modifiers when currency is checked after it", () => {
    expect(hasModPool(mask, data)).toBe(true);
    expect(screenItem(omen, mask, data)).toBe(mask);
    expect(screenItem(mask, null, data)).toBe(mask);
    expect(screenItem(omen, omen, data)).toBeNull();
    expect(screenItem(null, null, data)).toBeNull();
  });
});
