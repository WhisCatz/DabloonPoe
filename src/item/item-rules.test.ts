import { describe, expect, it } from "vitest";
import { DEFAULT_SKIP, scoreTypes, scoreSkipped } from "./item-rules";
import modData from "../data/mod-data.json";
import rareGloves from "./fixtures/rare-gloves.txt?raw";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { autoScore, gradeOf, listingScore, ruleKey, tierScore, verdict, itemGrades, modTypes, ruleClasses, ruleFamilies, ruleFor, withRule, type ItemRules } from "./item-rules";

const data = modData as unknown as ModData;
const gloves = parseItem(rareGloves)!;

describe("item rules", () => {
  it("grades a tier by the range it falls in; none: no colour", () => {
    const rule = { type: "# to maximum life", itemClass: "", good: [1, 1] as [number, number], low: [8, 9] as [number, number] };
    expect([1, 2, 5, 8, 9, 10].map((t) => gradeOf(rule, t))).toEqual(["good", undefined, undefined, "low", "low", undefined]);
    expect(gradeOf({ ...rule, fair: [2, 7] }, 4)).toBe("fair");
    // A mark without a range: every tier.
    expect([1, 9].map((t) => gradeOf({ type: "x", itemClass: "", low: [] }, t))).toEqual(["low", "low"]);
    expect(gradeOf({ type: "x", itemClass: "", low: [], good: [1, 1] }, 1)).toBe("good");
    expect(gradeOf(undefined, 1)).toBeUndefined();
    expect(gradeOf(rule, undefined)).toBeUndefined();
  });

  it("picks the rule as the mode says: global, exceptions or by item type", () => {
    const rules: ItemRules = {
      mode: "global",
      rules: [
        { type: "# to maximum life", itemClass: "", good: [1, 2] },
        { type: "# to maximum life", itemClass: "Helmets", good: [1, 4] },
      ],
    };
    expect(ruleFor(rules, "# to maximum life", "Helmets")?.good).toEqual([1, 2]);
    expect(ruleFor({ ...rules, mode: "exceptions" }, "# to maximum life", "Helmets")?.good).toEqual([1, 4]);
    expect(ruleFor({ ...rules, mode: "exceptions" }, "# to maximum life", "Gloves")?.good).toEqual([1, 2]);
    expect(ruleFor({ ...rules, mode: "perType" }, "# to maximum life", "Gloves")).toBeUndefined();
    expect(ruleFor({ ...rules, mode: "perType" }, "# to maximum life", "Helmets")?.good).toEqual([1, 4]);
  });

  it("sets, replaces and removes a rule; ranges kept in order", () => {
    let rules: ItemRules = { mode: "global", rules: [] };
    rules = withRule(rules, "# to maximum life", "", { good: [1, 1], low: [9, 8] });
    expect(rules.rules).toEqual([{ type: "# to maximum life", itemClass: "", good: [1, 1], low: [8, 9] }]);
    rules = withRule(rules, "# to maximum life", "", { low: [7, 9], good: null });
    expect(rules.rules).toEqual([{ type: "# to maximum life", itemClass: "", low: [7, 9] }]);
    expect(withRule(rules, "# to maximum life", "", { low: null }).rules).toEqual([]);
    expect(withRule(rules, "# to maximum life", "", { fair: [] }).rules).toEqual([{ type: "# to maximum life", itemClass: "", fair: [] }]);
    expect(withRule(rules, "# to maximum life", "", null).rules).toEqual([]);
  });

  it("finds each modifier's family on a real item and colours it", () => {
    const types = modTypes(gloves, data);
    const life = gloves.mods.findIndex((m) => m.lines.some((l) => l.includes("maximum Life")));
    // Minstrel's: a hybrid (life, evasion, energy shield), a family of its own.
    expect(types[life]).toBe("#% increased evasion and energy shield / # to maximum life");
    // The fire resistance is Tier 5.
    const fire = gloves.mods.findIndex((m) => m.lines.some((l) => l.includes("Fire Resistance")));
    expect(types[fire]).toBe("#% to fire resistance");
    const grades = itemGrades(gloves, data, { mode: "global", rules: [{ type: "#% to fire resistance", itemClass: "", good: [1, 2], low: [5, 8] }] });
    expect(grades[fire]).toBe("low");
    expect(grades.filter(Boolean)).toHaveLength(1);
  });

  it("lists every equipment family with the item types it rolls on", () => {
    const families = ruleFamilies(data);
    const life = families.find((f) => f.type === "# to maximum life")!;
    expect(life.text).toBe("# to maximum Life");
    expect(life.classes).toContain("Helmets");
    expect(life.classes).toContain("Gloves");
    expect(life.tiers).toBeGreaterThan(5);
    expect(ruleClasses(data)).toContain("Body Armours");
    expect(ruleClasses(data)).not.toContain("Glovess");
  });

  it("merges modifiers with the same text: one row, one rule", () => {
    const families = ruleFamilies(data);
    const accuracy = families.filter((f) => f.text === "# to Accuracy Rating");
    expect(accuracy).toHaveLength(1);
    expect(accuracy[0].classes).toEqual(expect.arrayContaining(["Gloves", "Bows"]));
    expect(new Set(families.map((f) => f.type)).size).toBe(families.length);
  });

  it("exposes Tablet modifier families for Stat Ranking and resolves unnamed Temple Tablet suffixes by text", () => {
    expect(ruleClasses(data)).toContain("Tablet");
    const families = ruleFamilies(data);
    const crystal = families.find((f) => f.type === "#% chance to gain an additional crystal from vaal beacons in map");
    expect(crystal?.classes).toContain("Tablet");
    const extraMod = families.find((f) => f.type === "map has # additional random modifier");
    expect(extraMod?.classes).toContain("Tablet");

    const tablet = parseItem(`Item Class: Tablet
Rarity: Rare
Eerie Directive
Temple Tablet
--------
Item Level: 79
--------
{ Implicit Modifier }
Adds Vaal Beacons to a Map
10 uses remaining
--------
{ Prefix Modifier "Teeming" (Tier: 1) }
Map has 34(30-40)% increased Magic Monsters
{ Suffix Modifier "" (Tier: 1) }
5(5-10)% chance to gain an additional Crystal from Vaal Beacons in Map`)!;

    const types = modTypes(tablet, data);
    expect(types).toContain("#% chance to gain an additional crystal from vaal beacons in map");
  });
});

describe("gear score", () => {
  it("lowers each tier by 10% of T1's points", () => {
    expect(autoScore(10, 1)).toBe(10);
    expect(autoScore(10, 2)).toBe(9);
    expect(autoScore(10, 12)).toBe(0);
  });
  it("takes a typed tier over the automatic one", () => {
    const rule = { type: "x", itemClass: "", score: 10, scores: [null, 5] };
    expect(tierScore(rule, 1)).toBe(10);
    expect(tierScore(rule, 2)).toBe(5);
    expect(tierScore(rule, 3)).toBe(8);
    expect(tierScore({ type: "x", itemClass: "" }, 1)).toBe(25);
    expect(tierScore(undefined, 3)).toBe(20);
  });
  it("keeps a rule with points only", () => {
    const next = withRule({ mode: "global", rules: [] }, "x", "", { score: 6 });
    expect(next.rules).toEqual([{ type: "x", itemClass: "", score: 6 }]);
    expect(withRule(next, "x", "", { score: null }).rules).toEqual([]);
  });
  it("gives the highest verdict reached", () => {
    const levels = [
      { min: 0, label: "Bad" },
      { min: 20, label: "Good" },
      { min: 40, label: "Awesome" },
    ];
    expect(verdict(25, levels)).toEqual({ label: "Good", rank: 1, of: 3, color: "#f0a65a", listing: "normal" });
    expect(verdict(-5, levels)).toBeUndefined();
    // Ranges, either bound empty: no limit.
    const ranges = [
      { min: null, max: 50, label: "Bad" },
      { min: 50, max: 100, label: "Good" },
      { min: 100, max: null, label: "Awesome" },
    ];
    expect(verdict(-10, ranges)?.label).toBe("Bad");
    expect(verdict(50, ranges)?.label).toBe("Good");
    expect(verdict(100, ranges)?.label).toBe("Awesome");
    expect(verdict(500, ranges)?.label).toBe("Awesome");
    expect(verdict(70, [{ min: 0, max: 10, label: "Bad" }])).toBeUndefined();
  });
  it("scores a trade listing by its lines' tiers (rounded to whole numbers)", () => {
    const rules = { mode: "global" as const, rules: [{ type: ruleKey("+(80-89) to maximum Life"), itemClass: "", score: 10 }] };
    const sections = [{ kind: "explicit", lines: [{ text: "+80 to maximum Life", tier: "P3" }, { text: "+20% to Fire Resistance", tier: "S2" }] }];
    // Life: its rule's 10 points (T3: 8); fire resistance: the unranked C-tier default 25 (T2: 22.5) → 30.5 → 31.
    expect(listingScore(sections, "Gloves", rules)).toBe(31);
    expect(listingScore([{ kind: "implicit", lines: [{ text: "+20% to Fire Resistance", tier: "S2" }] }], "Gloves", rules)).toBe(0);
  });
  it("matches hybrid rules first on trade listings and keeps itemScore/listingScore in parity", () => {
    const rules = {
      mode: "global" as const,
      rules: [
        { type: "# to armour / # to evasion rating", itemClass: "", score: 100 },
        { type: "# to armour", itemClass: "", score: 50 },
      ],
    };
    const sections = [
      { kind: "explicit", lines: [{ text: "+66 to Armour", tier: "P2" }, { text: "+53 to Evasion Rating" }] },
      { kind: "fractured", lines: [{ text: "Pinned you inflict on Rare or Unique targets can be Consumed +1 time", tier: "S1" }] },
    ];
    // Hybrid T2 (90) + unlisted fractured T1 (25) = 115.
    expect(listingScore(sections, "Gloves", rules)).toBe(115);
  });
});

describe("item types left out of the gear score", () => {
  it("leaves uniques, charms and flasks out by default, and the types listed", () => {
    expect(scoreSkipped({ itemClass: "Life Flasks", rarity: "Magic" }, undefined)).toBe(true);
    expect(scoreSkipped({ itemClass: "Charms", rarity: "Magic" }, undefined)).toBe(true);
    expect(scoreSkipped({ itemClass: "Coins", rarity: "Magic" }, undefined)).toBe(true);
    expect(scoreSkipped({ itemClass: "Coin", rarity: "Magic" }, ["Coins"])).toBe(true);
    expect(scoreSkipped({ itemClass: "Gloves", rarity: "Unique" }, undefined)).toBe(true);
    expect(scoreSkipped({ itemClass: "Gloves", rarity: "Rare" }, undefined)).toBe(false);
    expect(scoreSkipped({ itemClass: "Charms", rarity: "Magic" }, ["Charms"])).toBe(true);
    expect(scoreSkipped({ itemClass: "Gloves", rarity: "Unique" }, ["Charms"])).toBe(false);
  });
});

 it("lists relics and leaves their score and price colours out by default", () => {
  expect(scoreTypes(data)).toContain("Relics");
  const relic = { ...gloves, itemClass: "Relics" };
  expect(DEFAULT_SKIP).toContain("Relics");
  expect(scoreSkipped(relic, undefined)).toBe(true);
});

it("lists waystones and leaves their score and price colours out by default", () => {
  expect(scoreTypes(data)).toContain("Waystones");
  expect(DEFAULT_SKIP).toContain("Waystones");
  expect(scoreSkipped({ itemClass: "Waystones", rarity: "Rare" }, undefined)).toBe(true);
});
