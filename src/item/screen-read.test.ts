import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { parseItem } from "./parser";
import { desecratedMods, type ModData } from "./possible-mods";
import { matchNames, unpricedRewards, matchScreen, ranges, similarity, skeleton, values, type ScreenLine, noteAnchor, inList } from "./screen-read";
import rareCrossbow from "./fixtures/rare-crossbow.txt?raw";

const data = modData as unknown as ModData;
const line = (text: string, y: number): ScreenLine => ({ text, x: 100, y, width: 300, height: 20 });

describe("screen read", () => {
  it("reduces a line to its shape and values", () => {
    expect(skeleton("111(110-134)% increased Physical Damage")).toBe("#% increased physical damage");
    expect(skeleton("+(25-27) to Dexterity")).toBe("# to dexterity");
    expect(values("111(110-134)% increased Physical Damage")).toEqual([111]);
    expect(values("Adds 18 to 31 Physical Damage")).toEqual([18, 31]);
    expect(ranges("Adds (16-21) to (28-35) Physical Damage")).toEqual([
      [16, 21],
      [28, 35],
    ]);
    expect(similarity("abc", "abc")).toBe(1);
  });

  it("finds the modifiers and their tier among the lines read, OCR slips included", () => {
    const item = parseItem(rareCrossbow)!;
    const families = desecratedMods(item, data)!;
    const all = [...families.prefixes, ...families.suffixes];
    // A real tier of a family the crossbow can get, written as the game would show it.
    const family = all.find((f) => /increased Physical Damage$/.test(f.allTiers[0].text) && !f.allTiers[0].text.includes("\n"))!;
    const tier = family.allTiers[1];
    const [lo] = ranges(tier.text)[0];
    const shown = tier.text.replace(/\((\d+)-\d+\)/, String(lo));
    const found = matchScreen(
      [
        line("Well of Souls", 10),
        line(shown.replace("increased", "lncreased").replace("Physical", "Physlcal"), 50),
        line("Choose one", 90),
      ],
      all,
    );
    expect(found).toHaveLength(1);
    expect(found[0].family).toBe(family);
    expect(found[0].rank).toBe(2);
    expect(found[0].roll).toBe(0);
  });

  it("ignores lines that are no modifier", () => {
    const item = parseItem(rareCrossbow)!;
    const families = desecratedMods(item, data)!;
    expect(matchScreen([line("Support DabloonPoe", 0), line("Inventory", 30)], [...families.prefixes, ...families.suffixes])).toEqual([]);
  });

  it("reads the Well of Souls' three options, a lord modifier above the item level included", () => {
    // Seen in game: an ilvl 61 Bloodletting Dagger offered Kurgal's level 65 Cost Efficiency.
    const dagger = parseItem(
      ["Item Class: Daggers", "Rarity: Rare", "Hypnotic Scratch", "Bloodletting Dagger", "--------", "Item Level: 61", "--------", "Unrevealed Desecrated Suffix"].join("\n"),
    )!;
    const pool = desecratedMods({ ...dagger, itemLevel: 100 }, data)!;
    const found = matchScreen(
      [line("+2 TO LEVEL OF ALL MELEE SKILLS", 700), line("15% INCREASED COST EFFICIENCY OF ATTACKS", 810), line("LEECHES 5.13% OF PHYSICAL DAMAGE AS MANA", 920)],
      [...pool.prefixes, ...pool.suffixes],
    );
    expect(found.map((m) => [m.rank, m.family.lord ?? ""])).toEqual([
      [3, ""],
      [1, "Kurgal"],
      [4, ""],
    ]);
  });

  it("lists desecration-only modifiers above the item level, as the game offers them", () => {
    const dagger = parseItem(
      ["Item Class: Daggers", "Rarity: Rare", "Hypnotic Scratch", "Bloodletting Dagger", "--------", "Item Level: 61"].join("\n"),
    )!;
    const pool = desecratedMods(dagger, data)!;
    const texts = pool.suffixes.map((f) => f.tiers[0].text);
    expect(texts).toContain("(8-15)% increased Cost Efficiency of Attacks");
    // Regular modifiers still follow the item level.
    expect(pool.suffixes.concat(pool.prefixes).filter((f) => !f.abyssal).every((f) => f.tiers.every((t) => t.level <= 61))).toBe(true);
  });

  it("lists the same desecration-only modifiers at item level 1 and 100, on every base", () => {
    let checked = 0;
    for (const [name, base] of Object.entries(data.bases)) {
      const item = (level: number) =>
        parseItem([`Item Class: ${base.itemClass}`, "Rarity: Rare", "Test", name, "--------", `Item Level: ${level}`].join("\n"));
      const low = item(1);
      const high = item(100);
      if (!low || !high) continue;
      const abyssal = (level: ReturnType<typeof item>) => {
        const pool = desecratedMods(level!, data);
        return pool ? [...pool.prefixes, ...pool.suffixes].filter((f) => f.abyssal).map((f) => f.type).sort() : [];
      };
      expect(abyssal(low), name).toEqual(abyssal(high));
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });

  it("finds priced items by name, OCR slips and stacks included", () => {
    const names = ["Greater Rune of Leadership", "Rune of Leadership", "Exalted Orb", "Divine Orb"];
    const found = matchNames(
      [line("GREATER RUNE OF LEADERSHlP", 10), line("3x Exalted Orb", 40), line("Choose a rune", 70), line("Rune of Leadership", 100)],
      names,
    );
    expect(found.map((f) => [f.name, f.count])).toEqual([
      ["Greater Rune of Leadership", 1],
      ["Exalted Orb", 3],
      ["Rune of Leadership", 1],
    ]);
  });

  it("prefers the longer name in a stack line, OCR slips included", () => {
    const names = ["Exalted Orb", "Greater Exalted Orb", "Perfect Exalted Orb", "Divine Orb"];
    const found = matchNames([line("3x Greater Exalted Orb", 10), line("3x Greatcr Exaited Orb", 40), line("2x Exalted Orb", 70)], names);
    expect(found.map((f) => [f.name, f.count])).toEqual([
      ["Greater Exalted Orb", 3],
      ["Greater Exalted Orb", 3],
      ["Exalted Orb", 2],
    ]);
  });

  it("finds the reward lines without a price", () => {
    const lines = [line("1x Uncut Skill Gem (Level 19)", 10), line("Skill: Rain of Blades", 40), line("Support: Fist Of Kalguur", 70), line("Gems", 100), line("2x Mystery Thing", 130)];
    const priced = matchNames(lines, ["Uncut Skill Gem (Level 19)"]);
    expect(unpricedRewards(lines, priced).map((l) => l.text)).toEqual(["Skill: Rain of Blades", "Support: Fist Of Kalguur", "2x Mystery Thing"]);
  });

  it("finds names the OCR split or joined", () => {
    const names = ["Thane Myrk's Rune of Summer", "Thane Leld's Rune of Spring", "Rune of Summer"];
    const found = matchNames([line("1x Thane Myrk s Rune of Summer", 10), line("1x Thane MyrksRune 0f Summer", 40), line("1x Thane Leld's Rune of Spring", 70)], names);
    expect(found.map((f) => f.name)).toEqual(["Thane Myrk's Rune of Summer", "Thane Myrk's Rune of Summer", "Thane Leld's Rune of Spring"]);
  });
});

describe("noteAnchor", () => {
  it("goes above the main column, not a lone name read higher elsewhere", () => {
    const line = (x: number, y: number, width: number) => ({ x, y, width, height: 20 });
    const minimap = line(1700, 60, 150);
    const stash = [line(270, 170, 280), line(360, 220, 190), line(420, 270, 130), line(275, 320, 275)];
    expect(noteAnchor([minimap, ...stash])).toBe(stash[0]);
  });
});

describe("inList", () => {
  it("leaves out a lone name read away from the list", () => {
    const line = (x: number, y: number, width: number) => ({ x, y, width, height: 20 });
    const minimap = line(1700, 60, 150);
    const list = [line(270, 170, 280), line(360, 220, 190), line(420, 270, 130)];
    expect(inList([minimap, ...list])).toEqual(list);
    expect(inList([minimap, list[0]])).toHaveLength(2);
  });
});

describe("matchNames with numbers", () => {
  it("takes the gem level read, not another level", () => {
    const line = { text: "lx Uncut Skill Gem (Level 19)", x: 360, y: 146, width: 321, height: 22 };
    const names = ["Uncut Skill Gem (Level 1)", "Uncut Skill Gem (Level 12)", "Uncut Skill Gem (Level 9)", "Uncut Skill Gem (Level 19)"];
    expect(matchNames([line], names).map((m) => m.name)).toEqual(["Uncut Skill Gem (Level 19)"]);
  });
});

describe("negative values on screen", () => {
  it("keeps a minus, not the dash of a range", () => {
    expect(values("-13(-15--10)% to Cold Resistance")).toEqual([-13]);
    expect(values("Adds 10-20 Fire Damage")).toEqual([10, 20]);
    expect(ranges("(-15--10)% to Cold Resistance")).toEqual([[-15, -10]]);
    expect(ranges("Adds (10-15) to (20-25) Fire Damage")).toEqual([[10, 15], [20, 25]]);
    expect(skeleton("-13(-15--10)% to Cold Resistance")).toBe(skeleton("-13% to Cold Resistance"));
  });
});
