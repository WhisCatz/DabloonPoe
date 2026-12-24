import { describe, expect, it } from "vitest";
import { listingItem, plainText } from "./listing-item";

describe("listing item", () => {
  it("drops the trade site's markup", () => {
    expect(plainText("45% increased [Evasion|Evasion] Rating")).toBe("45% increased Evasion Rating");
    expect(plainText("[Physical] Damage")).toBe("Physical Damage");
  });

  it("reads a fetched item: properties, mods with their tiers, both mod shapes", () => {
    const item = listingItem({
      name: "Loath Hunger",
      typeLine: "Imperial Sword",
      ilvl: 81,
      properties: [
        { name: "[Sword|One Hand Sword]", values: [] },
        { name: "[Quality]", values: [["+12%", 1]] },
        { name: "[Physical] Damage", values: [["81-121", 1]] },
        { name: "Requires {0} or {1}", values: [["A", 0], ["B", 0]], displayMode: 3 },
      ],
      implicitMods: ["Rallies for 10% of Weapon Damage"],
      explicitMods: [
        { description: "45% increased [Evasion|Evasion] Rating", mods: [{ tier: "P6" }] },
        { description: "+36 to maximum Life", mods: [{}] },
      ],
      corrupted: true,
    })!;
    expect(item.name).toBe("Loath Hunger");
    expect(item.base).toBe("Imperial Sword");
    expect(item.properties).toEqual(["One Hand Sword", "Quality: +12%", "Physical Damage: 81-121", "Requires A or B"]);
    expect(item.sections).toEqual([
      { kind: "implicit", lines: [{ text: "Rallies for 10% of Weapon Damage" }] },
      { kind: "explicit", lines: [{ text: "45% increased Evasion Rating", tier: "P6" }, { text: "+36 to maximum Life" }] },
    ]);
    expect(item.corrupted).toBe(true);
  });
});
