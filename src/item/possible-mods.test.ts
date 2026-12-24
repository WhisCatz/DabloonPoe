import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { parseItem } from "./parser";
import { possibleMods, type ModData } from "./possible-mods";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import rareGloves from "./fixtures/rare-gloves.txt?raw";

const data = modData as unknown as ModData;

describe("possibleMods", () => {
  it("computes the same tiers as the game for existing mods", () => {
    // Tiers shown in game: Rotund T3, Aqua T4 (boots); of the Kiln T5 (gloves).
    const boots = possibleMods({ ...parseItem(rareBoots)!, mods: [] }, data)!;
    const tierOf = (families: typeof boots.prefixes, name: string) =>
      families.flatMap((f) => f.tiers).find((t) => t.name === name)?.tier;
    expect(tierOf(boots.prefixes, "Rotund")).toBe(3);
    expect(tierOf(boots.prefixes, "Aqua")).toBe(4);

    const gloves = possibleMods({ ...parseItem(rareGloves)!, mods: [] }, data)!;
    expect(tierOf(gloves.suffixes, "of the Kiln")).toBe(5);
  });

  it("excludes families already on the item", () => {
    const boots = parseItem(rareBoots)!;
    const result = possibleMods(boots, data)!;
    expect(result.baseName).toBe("Charmed Shoes");
    const types = [...result.prefixes, ...result.suffixes].map((f) => f.type);
    expect(types).not.toContain("IncreasedLife");
    expect(types).not.toContain("ChaosResistance");
    expect(types).toContain("FireResistance");
  });

  it("only offers tiers allowed by the item level", () => {
    const boots = { ...parseItem(rareBoots)!, itemLevel: 10 };
    const result = possibleMods(boots, data)!;
    for (const family of [...result.prefixes, ...result.suffixes]) {
      for (const tier of family.tiers) expect(tier.level).toBeLessThanOrEqual(10);
    }
  });

  it("finds the base of a magic item from its full name", () => {
    const magic = { ...parseItem(rareBoots)!, rarity: "Magic", name: undefined, baseType: "Rotund Charmed Shoes of Exile" };
    expect(possibleMods(magic, data)?.baseName).toBe("Charmed Shoes");
  });

  it("handles waystones (area mods, tier given by the waystone tier)", () => {
    const text = [
      "Item Class: Waystones",
      "Rarity: Rare",
      "Unholy Panorama",
      "Waystone (Tier 7)",
      "--------",
      '{ Prefix Modifier "Puncturing" (Tier: 1) }',
      "Monsters have 15(10-15)% chance to inflict Bleeding on Hit",
    ].join("\n");
    const result = possibleMods(parseItem(text)!, data)!;
    expect(result.baseName).toBe("Waystone (Tier 7)");
    const all = [...result.prefixes, ...result.suffixes];
    expect(all.length).toBeGreaterThan(5);
    // Only waystone mods, and bleeding is excluded because it is already there.
    expect(all.every((f) => f.tiers.every((t) => !/to maximum Life$/.test(t.text)))).toBe(true);
    expect(all.some((f) => /Bleeding/.test(f.tiers[0].text))).toBe(false);
  });
});
