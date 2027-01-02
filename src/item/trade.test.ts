import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import {
  DEFAULT_TRADE_OPTIONS,
  canAutoTickTotal,
  clampUpgradeMinPercent,
  presetPicks,
  startSameBase,
  tickedTiers,
  tradeQuery,
  tradeRows,
  tradeSearch,
  tradeUrl,
  uniqueRollMinimum,
  upgradeMinimum,
  upgradeSearch,
  type AlwaysTick,
  type TradeOptions,
  type TradeRow,
} from "./trade";

/** These tests were written for 90 %, "by total", and empty alwaysTick: kept here, whatever the install defaults are. */
const OPTIONS = { ...DEFAULT_TRADE_OPTIONS, minPercent: 90, totals: "total" as const, alwaysTick: [] as AlwaysTick[] };
import magicCoin from "./fixtures/magic-coin.txt?raw";
import uniqueBelt from "./fixtures/unique-belt.txt?raw";
import uniqueBody from "./fixtures/unique-body.txt?raw";
import uniqueHelmet from "./fixtures/unique-helmet.txt?raw";
import rareGloves from "./fixtures/rare-gloves.txt?raw";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import rareCrossbow from "./fixtures/rare-crossbow.txt?raw";
import rareWaystoneCurrent from "./fixtures/rare-waystone-current.txt?raw";
import rareWaystoneT1 from "./fixtures/rare-waystone-t1.txt?raw";

const data = modData as unknown as ModData;
type Query = { query: Record<string, any> };

describe("tradeRows", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const row = (key: string) => found.rows.find((r) => r.key === key)!;
  const byLabel = (label: string) => found.rows.find((r) => r.label.startsWith(label))!;

  it("searches attack speed and accuracy on gloves as global stats, the defences as local", () => {
    const text = rareGloves
      .replace("+24(21-25)% to Fire Resistance", "+24(21-25)% to Fire Resistance\n8% increased Attack Speed\n+120 to Accuracy Rating");
    const rows = tradeRows(parseItem(text)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("8% increased Attack Speed")).toEqual({ kind: "stat", id: "explicit.stat_681332047" });
    expect(id("+120 to Accuracy Rating")).toEqual({ kind: "stat", id: "explicit.stat_803737631" });
    expect(id("+72(65-78) to Evasion Rating")).toEqual({ kind: "stat", id: "explicit.stat_53045048" });
  });

  it("searches a rune's local stats with the local id, its other stats with the global one", () => {
    const gloveRunes = rareGloves.replace("+18% to Lightning Resistance (rune)", "+30 to Evasion Rating (rune)\n+50 to Accuracy Rating (rune)");
    const gRows = tradeRows(parseItem(gloveRunes)!, data).rows;
    const g = (label: string) => gRows.find((r) => r.label.startsWith(label))?.target;
    expect(g("+30 to Evasion Rating")).toEqual({ kind: "stat", id: "rune.stat_53045048" });
    expect(g("+50 to Accuracy Rating")).toEqual({ kind: "stat", id: "rune.stat_803737631" });
    const bowRunes = rareCrossbow.replace(/Item Level: 77\r?\n--------/, "Item Level: 77\n--------\n+50 to Accuracy Rating (rune)\n--------");
    const bRows = tradeRows(parseItem(bowRunes)!, data).rows;
    expect(bRows.find((r) => r.label.startsWith("+50 to Accuracy Rating"))?.target).toEqual({ kind: "stat", id: "rune.stat_691932474" });
  });

  it("searches a shield's block and armour as local stats", () => {
    const shield = [
      "Item Class: Shields", "Rarity: Rare", "Grim Wall", "Splintered Tower Shield", "--------",
      "Block chance: 26%", "Armour: 120 (augmented)", "--------", "Item Level: 70", "--------",
      "{ Prefix Modifier \"Reinforced\" (Tier: 3) — Defences, Armour }", "40% increased Armour",
      "{ Suffix Modifier \"of the Wall\" (Tier: 2) — Block }", "20% increased Block chance",
    ].join("\n");
    const rows = tradeRows(parseItem(shield)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("20% increased Block chance")).toEqual({ kind: "stat", id: "explicit.stat_2481353198" });
    expect(id("40% increased Armour")).toEqual({ kind: "stat", id: "explicit.stat_1062208444" });
  });

  it("searches items needing at most the item's level when asked", () => {
    const bow = parseItem(rareCrossbow)!;
    expect(bow.requiredLevel).toBe(75);
    const found = tradeRows(bow, data);
    const picks = presetPicks(found, "similar", OPTIONS);
    const filters = (q: object) => (q as Query).query.filters;
    expect(filters(tradeQuery(found, picks, OPTIONS, bow)).req_filters).toBeUndefined();
    expect(filters(tradeQuery(found, picks, { ...OPTIONS, maxRequiredLevel: 68 }, bow)).req_filters).toEqual({ filters: { lvl: { max: 68 } } });
    expect(parseItem(rareGloves.replace("Requires: Level 61, 42 Dex, 42 Int", "Requirements:\nLevel: 61\nDex: 42"))!.requiredLevel).toBe(61);
  });

  it("searches defences on a weapon as global stats", () => {
    const text = rareCrossbow.replace("Leeches 5.49(5-5.9)% of Physical Damage as Mana", "Leeches 5.49(5-5.9)% of Physical Damage as Mana\n+40 to Armour\n+20 to maximum Energy Shield");
    const rows = tradeRows(parseItem(text)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("+40 to Armour")).toEqual({ kind: "stat", id: "explicit.stat_809229260" });
    expect(id("+20 to maximum Energy Shield")).toEqual({ kind: "stat", id: "explicit.stat_3489782002" });
  });

  it("knows every modifier line of the gloves", () => {
    expect(found.unknown).toEqual([]);
    expect(found.category).toBe("armour.gloves");
  });

  it("gives the defences (as the trade site counts them) and the modifiers counted in them", () => {
    expect(gloves.defences).toEqual({ evasion: 402, energyShield: 127 });
    const ev = row("d-ev");
    expect(ev.value).toBe(402); // already 20% quality
    expect(ev.target).toEqual({ kind: "equipment", id: "ev" });
    // 37% + 88% increased Evasion and Energy Shield are one row, counted in both defences.
    const both = byLabel("37(33-38)% increased Evasion and Energy Shield");
    expect(both.value).toBe(125);
    expect(both.partOf).toEqual(["d-ev", "d-es"]);
    expect(byLabel("+72(65-78) to Evasion Rating").partOf).toEqual(["d-ev"]);
  });

  it("counts a defence at 20% quality with quality as its own multiplier, as the trade site does", () => {
    // Seen on the trade site: 422 Evasion at 12% quality with 45% increased Evasion is indexed as 452.
    const at12 = parseItem(rareGloves.replace(/\r/g, "").replace("Quality: +20% (augmented)", "Quality: +12% (augmented)"))!;
    const ev = tradeRows(at12, data).rows.find((r) => r.key === "d-ev")!;
    expect(ev.value).toBe(Math.round((402 * 120) / 112));
    expect(ev.note).toBe("Q20");
  });

  it("adds up life and resistances like the trade site", () => {
    const life = row("t-pseudo.pseudo_total_life");
    expect(life.value).toBe(36);
    expect(life.label).toBe("total maximum Life");
    // Fire (24) and the socketed Lightning rune (18): one elemental total, as the trade site adds them.
    expect(row("t-pseudo.pseudo_total_elemental_resistance").value).toBe(42);
  });

  it("counts 2 Mana per Intelligence in the total Mana, like the trade site", () => {
    // Seen on the trade site: +31 Mana and +10 Intelligence make a total Mana of 51.
    const boots = tradeRows(parseItem(rareBoots)!, data).rows;
    expect(boots.find((r) => r.key === "t-pseudo.pseudo_total_mana")!.value).toBe(77 + 2 * 29);
    expect(boots.find((r) => r.key === "t-pseudo.pseudo_total_life")!.value).toBe(108);
  });

  it("reads the tier's roll range", () => {
    expect(byLabel("+36(33-41) to maximum Life").range).toEqual([33, 41]);
  });
});

describe("presets", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const checked = (picks: ReturnType<typeof presetPicks>) => found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);

  it("similar: ticks defences and key pseudo totals by default, leaving prefixes and suffixes unchecked", () => {
    const picks = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 90 });
    expect(checked(picks).sort()).toEqual(
      ["Energy Shield", "Evasion Rating", "total Elemental Resistance", "total maximum Life"].sort(),
    );
    expect(picks["d-ev"].min).toBe(361); // 90% of 402
    expect(picks["t-pseudo.pseudo_total_life"].min).toBe(32);
    expect(found.rows.filter((r) => r.group === "prefix" || r.group === "suffix").every((r) => !picks[r.key].checked)).toBe(true);
  });

  it("falls back to the item's best tiers when none is good enough", () => {
    const rows = [5, 4, 9, 4].map((tier, i) => ({ key: `k${i}`, group: "prefix", tier }) as TradeRow);
    expect([...tickedTiers(rows, { ...OPTIONS, tickTier: 2, bestTiers: 2 })].sort()).toEqual([4, 5]);
    expect([...tickedTiers(rows, { ...OPTIONS, tickTier: 4 })]).toEqual([4]);
    // T5–T9 only: the T4 modifiers aren't ticked.
    expect([...tickedTiers(rows, { ...OPTIONS, tickTierMin: 5, tickTier: 9 })].sort()).toEqual([5, 9]);
    expect([...tickedTiers(rows, { ...OPTIONS, bestTiers: 3 })].sort()).toEqual([4, 5, 9]);
  });

  it("ticks the modifiers instead of their totals, or both, when asked", () => {
    const life = "t-pseudo.pseudo_total_life";
    const lifeMod = found.rows.find((r) => r.label.startsWith("+36(33-41) to maximum Life"))!.key;
    const mods = presetPicks(found, "exact", { ...OPTIONS, totals: "mods" });
    expect([mods[life].checked, mods[lifeMod].checked]).toEqual([false, true]);
    const both = presetPicks(found, "exact", { ...OPTIONS, totals: "both" });
    expect([both[life].checked, both[lifeMod].checked]).toEqual([true, true]);
    // Defences too: "+72 to Evasion Rating" (T1) with Evasion Rating, or alone.
    const evasion = found.rows.find((r) => r.label.startsWith("+72(65-78) to Evasion Rating"))!.key;
    expect([both["d-ev"].checked, both[evasion].checked]).toEqual([true, true]);
    expect([mods["d-ev"].checked, mods[evasion].checked]).toEqual([false, true]);
    expect(presetPicks(found, "exact", OPTIONS)[evasion].checked).toBe(false);
  });

  it("exact ticks everything at its value; base only ticks nothing", () => {
    const exact = presetPicks(found, "exact", OPTIONS);
    expect(exact["t-pseudo.pseudo_total_elemental_resistance"]).toEqual({ checked: true, min: 42 });
    expect(checked(presetPicks(found, "base", OPTIONS))).toEqual([]);
  });
});

describe("unique", () => {
  it("ticks the lines whose value was rolled", () => {
    const found = tradeRows(parseItem(uniqueHelmet)!, data);
    // The lines alone (totals and defences: the belt test).
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "mods" });
    const ticked = found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    expect(ticked).toEqual([
      "295(200-300)% increased Armour",
      "30(30-40)% increased Critical Hit Chance",
      "+15(10-20) to all Attributes",
    ]);
    expect(presetPicks(found, "base", OPTIONS)[found.rows[0].key].checked).toBe(false);
  });
});

describe("unique with runes and a granted skill", () => {
  const found = tradeRows(parseItem(uniqueBody)!, data);
  const row = (start: string) => found.rows.find((r) => r.label.startsWith(start))!;
  const ticked = (o: Partial<TradeOptions>) => {
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "mods", ...o });
    return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
  };

  it("shows the runes and the skill, with their own trade ids", () => {
    expect(row("+75 to maximum Life")).toMatchObject({ group: "rune", target: { id: "rune.stat_3299347043" }, value: 75 });
    expect(row("+18% to Lightning Resistance").group).toBe("rune");
    expect(row("Grants Skill")).toMatchObject({ group: "skill", target: { id: "skill.withering_presence" }, value: 17 });
  });

  it("knows the unique's fixed lines (\"— Unscalable Value\"), searched as present", () => {
    expect(found.unknown).toEqual([]);
    expect(row("Curses you inflict can affect Hexproof Enemies")).toMatchObject({ group: "unique", target: { id: "explicit.stat_1367119630" }, flag: true });
    expect(row("Withered you inflict has infinite Duration").target.id).toBe("explicit.stat_1354656031");
    // Fixed: not ticked by "rolled", ticked by "all".
    expect(ticked({})).not.toContain("Curses you inflict have infinite Duration — Unscalable Value");
    expect(ticked({ uniqueTicks: "all" })).toContain("Curses you inflict have infinite Duration — Unscalable Value");
  });

  it("ticks the rolled lines, all of them, or none, as the options say", () => {
    const rolled = ["181(150-200)% increased Evasion and Energy Shield", "+24(23-29)% to Chaos Resistance"];
    const granted = "Grants Skill: Level 17 Withering Presence";
    expect(ticked({})).toEqual([...rolled, granted]);
    expect(ticked({ grantedSkillTicks: "off" })).toEqual(rolled);
    expect(ticked({ uniqueTicks: "none" })).toEqual([]);
    // "All": every modifier line the trade site knows and leveled granted skills, never the runes.
    expect(ticked({ uniqueTicks: "all" })).toEqual(expect.arrayContaining([...rolled, granted]));
    expect(ticked({ uniqueTicks: "all" }).some((l) => l.includes("(rune)") || l.startsWith("+75"))).toBe(false);
  });

  it("ticks the defences and totals of the rolled lines, as on other items", () => {
    expect(ticked({ totals: "both" })).toEqual(expect.arrayContaining(["Evasion Rating", "Energy Shield", "total to Chaos Resistance"]));
    expect(ticked({ totals: "both" })).not.toContain("total maximum Life");
  });

  it("keeps granted skill min at its exact integer level even when minPercent < 100", () => {
    const skillRow = row("Grants Skill");
    const picks = presetPicks(found, "similar", { ...OPTIONS, minPercent: 85 });
    expect(picks[skillRow.key]).toEqual({ checked: true, min: 17 });
  });
});

describe("always ticked rows", () => {
  it("ticks the chosen DPS rows whatever the tiers, never with Base only", () => {
    const found = tradeRows(parseItem(uniqueBody)!, data);
    const ticked = (alwaysTick: AlwaysTick[], preset: "similar" | "base" = "similar") => {
      const picks = presetPicks(found, preset, { ...OPTIONS, totals: "mods", uniqueTicks: "none", alwaysTick });
      return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    };
    expect(ticked([])).toEqual([]);
    expect(ticked(["defences"])).toEqual(["Evasion Rating", "Energy Shield"]);
    expect(ticked(["resistances"])).toEqual(expect.arrayContaining(["total to Chaos Resistance"]));
    expect(ticked(["resistances"])).not.toContain("total maximum Life");
    expect(ticked(["life"])).toEqual(["total maximum Life"]);
    expect(ticked(["defences"], "base")).toEqual([]);
    // "All" / "None" override every other setting, never Base only.
    const start = (startTicks: "all" | "none", preset: "similar" | "base" = "similar") => {
      const picks = presetPicks(found, preset, { ...OPTIONS, alwaysTick: ["defences"], startTicks });
      return found.rows.filter((r) => picks[r.key].checked).length;
    };
    // Sockets are only ticked by hand.
    expect(start("all")).toBe(found.rows.filter((r) => r.group !== "socket").length);
    expect(start("none")).toBe(0);
    expect(start("all", "base")).toBe(0);
  });
});

describe("a base RePoE doesn't know yet", () => {
  it("is found in the name with the trade site's bases (Prospero's Coin)", () => {
    const found = tradeRows(parseItem(magicCoin)!, data);
    expect(found.base).toBe("Prospero's Coin");
  });
});

describe("unique belt (Zerphi's Genesis)", () => {
  it("ticks every rolled line, implicits included, and knows the unique-only stats", () => {
    const found = tradeRows(parseItem(uniqueBelt)!, data);
    expect(found.unknown).toEqual([]);
    const ticked = (totals: "total" | "mods" | "both") => {
      const picks = presetPicks(found, "similar", { ...OPTIONS, totals });
      return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    };
    // "Both": the total of the rolled Strength too.
    expect(ticked("both")).toContain("total to Strength");
    expect(ticked("mods")).not.toContain("total to Strength");
    const attributes = presetPicks(found, "similar", { ...OPTIONS, totals: "mods", uniqueTicks: "none", alwaysTick: ["attributes"] });
    expect(found.rows.filter((r) => attributes[r.key].checked).map((r) => r.label)).toEqual(["total to Strength"]);
    // "Total": the total instead of the line.
    expect(ticked("total")).toContain("total to Strength");
    expect(ticked("total")).not.toContain("+13(10-30) to Strength");
    expect(ticked("both")).toEqual([
      "total to Strength",
      "30(20-30)% increased Stun Threshold",
      "Has 1(1-2) Charm Slot",
      "39(25-50)% increased Corrupted Charms effect duration",
      "+13(10-30) to Strength",
      "Skills from Corrupted Gems have 23(15-25)% increased Cost Efficiency during any Flask Effect",
    ]);
  });
});

describe("tradeQuery", () => {
  const gloves = parseItem(rareGloves)!;

  it("searches any gloves, with the defences as equipment filters, Instant Buyout", () => {
    const q = (tradeSearch(gloves, data, { ...DEFAULT_TRADE_OPTIONS, minPercent: 90 }).query as Query).query;
    expect(q.type).toBeUndefined();
    expect(q.status.option).toBe("securable");
    expect(q.filters.type_filters.filters.category.option).toBe("armour.gloves");
    expect(q.filters.equipment_filters.filters).toEqual({ ev: { min: 361 }, es: { min: 114 } });
    expect(q.stats[0].filters).toContainEqual({ id: "pseudo.pseudo_total_life", value: { min: 32 }, disabled: false });
  });

  it("same base: the base type instead of the category", () => {
    const found = tradeRows(gloves, data);
    const opts = { ...OPTIONS, sameBase: true, saleType: "any" as const };
    const q = (tradeQuery(found, presetPicks(found, "base", opts), opts, gloves) as Query).query;
    expect(q.type).toBe("Utility Wraps");
    expect(q.status.option).toBe("any");
    expect(q.stats[0].filters).toEqual([]);
  });

  it("gives a weapon its DPS rows", () => {
    const found = tradeRows(parseItem(rareCrossbow)!, data);
    expect(found.unknown).toEqual([]);
    expect(found.rows.some((r) => r.group === "weapon" && r.target.id === "pdps")).toBe(true);
  });

  it("opens the search on the trade site for the league", () => {
    const url = tradeUrl(tradeSearch(gloves, data).query, "Conquerors of Wraeclast");
    expect(url.startsWith("https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast?q=")).toBe(true);
  });
});

describe("negative values", () => {
  it("keeps the minus of a negative roll and searches it as a minimum", () => {
    const text = rareGloves.replace("+24(21-25)% to Fire Resistance", "-13(-15--10)% to Fire Resistance");
    const found = tradeRows(parseItem(text)!, data);
    const row = found.rows.find((r) => r.label.startsWith("-13"))!;
    expect(row.value).toBe(-13);
    expect(row.range).toEqual([-15, -10]);
    const pick = presetPicks(found, "exact", OPTIONS)[row.key];
    expect(pick.min).toBe(-13);
    expect(pick.max).toBeUndefined();
  });
});

describe("rarity filter", () => {
  const item = parseItem(uniqueBelt)!;
  const rare = { ...item, rarity: "Rare" as const, name: "" };
  const found = tradeRows(rare, modData as unknown as ModData);
  const rarityOf = (rarity?: TradeOptions["rarity"]) =>
    (tradeQuery(found, {}, { ...DEFAULT_TRADE_OPTIONS, rarity }, rare) as { query: { filters: { type_filters: { filters: { rarity: { option: string } } } } } }).query.filters
      .type_filters.filters.rarity.option;
  it("searches the rarity picked, or every rarity but unique", () => {
    expect(rarityOf("magic")).toBe("magic");
    expect(rarityOf("any")).toBe("nonunique");
    expect(rarityOf(undefined)).toBe("nonunique");
  });
  it("starts with the item's own rarity by default, or as the options say", () => {
    const option = (q: object) => (q as { query: { filters: { type_filters: { filters: { rarity: { option: string } } } } } }).query.filters.type_filters.filters.rarity.option;
    const start = (rarity: "Normal" | "Magic" | "Rare", rarityFilter?: TradeOptions["rarityFilter"]) =>
      option(tradeSearch({ ...rare, rarity }, modData as unknown as ModData, rarityFilter ? { rarityFilter } : {}).query);
    for (const filter of [undefined, "item"] as const)
      expect([start("Normal", filter), start("Magic", filter), start("Rare", filter)]).toEqual(["normal", "magic", "rare"]);
    expect([start("Normal", "normal-magic"), start("Magic", "normal-magic"), start("Rare", "normal-magic")]).toEqual(["normal", "magic", "nonunique"]);
    expect([start("Normal", "none"), start("Magic", "none"), start("Rare", "none")]).toEqual(["nonunique", "nonunique", "nonunique"]);
    expect(option(tradeSearch(item, modData as unknown as ModData).query)).toBe("unique");
    expect(option(tradeSearch({ ...rare, rarity: "Normal" }, modData as unknown as ModData, { rarity: "any" }).query)).toBe("nonunique");
  });
});

describe("minimum item level", () => {
  const item = parseItem(`Item Class: Two Hand Swords
Rarity: Normal
Greatsword
--------
Requires: Level 73, 171 Str, 62 Dex
--------
Item Level: 81
--------
25% increased Melee Strike Range with this weapon`)!;
  const query = (options: Partial<TradeOptions>) => (tradeSearch(item, data, options).query as Query).query;
  it("keeps equip requirements independent and excludes ilvl 79 by its lower bound", () => {
    const q = query({ minItemLevel: item.itemLevel });
    expect(q.filters.type_filters.filters.ilvl).toEqual({ min: 81 });
    expect(79 >= q.filters.type_filters.filters.ilvl.min).toBe(false);
    expect(q.filters.req_filters).toBeUndefined();
    expect(query({ minItemLevel: 81, maxRequiredLevel: 73 }).filters.req_filters.filters.lvl).toEqual({ max: 73 });
    expect(query({ minItemLevel: undefined, maxRequiredLevel: 73 }).filters.type_filters.filters.ilvl).toBeUndefined();
    expect(JSON.parse(new URL(tradeUrl({ query: q }, "Standard")).searchParams.get("q")!).query).toEqual(q);
  });
  it("omits disabled and invalid minimum levels", () => {
    for (const minItemLevel of [undefined, NaN, 0, -1, 1.5, 101, Infinity]) {
      expect(query({ minItemLevel }).filters.type_filters.filters.ilvl).toBeUndefined();
    }
  });
});

describe("waystone # modifiers pseudo filter", () => {
  const waystone = parseItem(`Item Class: Waystones
Rarity: Rare
Cinder Compass
Waystone (Tier 15)
--------
Item Level: 83
--------
{ Prefix Modifier "Frenzied" (Tier: 1) }
Monsters have 13(10-15)% increased Attack, Cast and Movement Speed
{ Prefix Modifier "Fecund" (Tier: 1) }
25(20-25)% more Monster Life
{ Suffix Modifier "of Insulation" (Tier: 1) }
Monsters take 27(26-30)% reduced Extra Damage from Critical Hits
{ Suffix Modifier "of Ice" (Tier: 1) }
Area has patches of Chilled Ground`)!;

  it("emits pseudo_number_of_affix_mods and ticks only it by default in similar preset", () => {
    const found = tradeRows(waystone, data);
    const modCountRow = found.rows.find((r) => r.key === "t-pseudo_number_of_affix_mods");
    expect(modCountRow).toBeDefined();
    expect(modCountRow?.value).toBe(4);
    const picks = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(picks["t-pseudo_number_of_affix_mods"]?.checked).toBe(true);
    expect(picks["t-pseudo_number_of_affix_mods"]?.min).toBe(4);
    expect(found.rows.filter((r) => r.group === "prefix" || r.group === "suffix").every((r) => !picks[r.key]?.checked)).toBe(true);
  });
});

describe("fractured and desecrated mod origin toggles", () => {
  const item = parseItem(`Item Class: Rings
Rarity: Rare
Test Band
Ruby Ring
--------
Item Level: 80
--------
{ Prefix Modifier "Flaming" (Tier: 1) — Fractured }
+75(70-79) to maximum Life (fractured)
{ Suffix Modifier "of the Abyss" (Tier: 1) — Desecrated }
+35(31-35)% to Fire Resistance (desecrated)`)!;

  it("switches between generic explicit and origin-specific stat IDs based on useOrigin", () => {
    const found = tradeRows(item, data);
    const frac = found.rows.find((r) => r.origin === "fractured");
    const desc = found.rows.find((r) => r.origin === "desecrated");
    expect(frac).toBeDefined();
    expect(desc).toBeDefined();
    const picks = presetPicks(found, "exact", DEFAULT_TRADE_OPTIONS);
    expect(picks[frac!.key]?.useOrigin).toBe(false);
    expect(picks[desc!.key]?.useOrigin).toBe(false);
    const qExplicit = tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, item) as Query;
    const idsExplicit = qExplicit.query.stats[0].filters.map((f: { id: string }) => f.id);
    expect(idsExplicit.some((id: string) => id.startsWith("fractured.stat_"))).toBe(false);
    expect(idsExplicit.some((id: string) => id.startsWith("desecrated.stat_"))).toBe(false);

    // Turning useOrigin on restricts to fractured.stat_* / desecrated.stat_*
    picks[frac!.key] = { ...picks[frac!.key], useOrigin: true };
    picks[desc!.key] = { ...picks[desc!.key], useOrigin: true };
    const qOrigin = tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, item) as Query;
    const idsOrigin = qOrigin.query.stats[0].filters.map((f: { id: string }) => f.id);
    expect(idsOrigin.some((id: string) => id.startsWith("fractured.stat_"))).toBe(true);
    expect(idsOrigin.some((id: string) => id.startsWith("desecrated.stat_"))).toBe(true);
  });
});

describe("corrupted enchantments on armour", () => {
  const helmet = parseItem(`Item Class: Helmets
Rarity: Rare
Honour Corona
Ancestral Tiara
--------
Quality: +20% (augmented)
Energy Shield: 330 (augmented)
--------
Item Level: 82
--------
21% increased Energy Shield (enchant)
+30 to Spirit (enchant)
--------
{ Prefix Modifier "Resplendent" (Tier: 1) }
99(92-100)% increased Energy Shield
--------
Corrupted`)!;

  it("exposes corrupted enchantment stats as trade rows with corrupted origin", () => {
    expect(helmet.enchants).toEqual(["21% increased Energy Shield", "+30 to Spirit"]);
    const found = tradeRows(helmet, data);
    const enchRows = found.rows.filter((r) => r.group === "enchant");
    expect(enchRows.length).toBe(2);
    expect(enchRows.map((r) => r.target.id)).toEqual(["enchant.stat_4015621042", "enchant.stat_3981240776"]);
    expect(enchRows.every((r) => r.origin === "corrupted")).toBe(true);
  });

  it("parses { Corrupted Implicit } headers and Twice Corrupted items", () => {
    const tiara = parseItem(`Item Class: Helmets
Rarity: Rare
Grim Visage
Ancestral Tiara
--------
Energy Shield: 350
--------
Item Level: 82
--------
{ Corrupted Implicit }
+1 to Maximum Power Charges
--------
{ Prefix Modifier "Resplendent" (Tier: 1) }
99(92-100)% increased Energy Shield
--------
Twice Corrupted`)!;

    expect(tiara.corrupted).toBe(true);
    expect(tiara.twiceCorrupted).toBe(true);
    expect(tiara.corruptedEnchants).toEqual(["+1 to Maximum Power Charges"]);
    const singleCorrupted = parseItem(`Item Class: Helmets\nRarity: Rare\nGrim Visage\nAncestral Tiara\n--------\nItem Level: 82\n--------\nCorrupted`)!;
    expect(singleCorrupted.corrupted).toBe(true);
    expect(singleCorrupted.twiceCorrupted).toBeUndefined();
    const found = tradeRows(tiara, data);
    const corrRow = found.rows.find((r) => r.group === "enchant");
    expect(corrRow).toBeDefined();
    expect(corrRow!.origin).toBe("corrupted");
    expect(corrRow!.target.id).toBe("enchant.stat_227523295");

    const picks = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(picks[corrRow!.key]?.useOrigin).toBe(true);
    picks[corrRow!.key] = { ...picks[corrRow!.key], checked: true };
    const q = tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, tiara) as { query: { stats: { filters: { id: string }[] }[] } };
    expect(q.query.stats[0].filters.map((f) => f.id)).toContain("enchant.stat_227523295");
  });

  it("parses PoE2 { Corruption Enhancement } headers for Ancestral Tiara (+1 Power Charges) and Death Mantle (+40 Life + 38 = 78 total Life)", () => {
    const tiara = parseItem(`Item Class: Helmets
Rarity: Rare
Ghoul Visor
Ancestral Tiara
--------
Energy Shield: 118
--------
Sockets: S
--------
Item Level: 82
--------
{ Corruption Enhancement }
+1 to Maximum Power Charges
--------
{ Desecrated Prefix Modifier "Virile" (Tier: 4) — Life }
+101(100-119) to maximum Life
--------
Twice Corrupted`)!;

    expect(tiara.corrupted).toBe(true);
    expect(tiara.corruptedEnchants).toEqual(["+1 to Maximum Power Charges"]);
    const tiaraFound = tradeRows(tiara, data);
    const powerCharge = tiaraFound.rows.find((r) => r.group === "enchant");
    expect(powerCharge).toBeDefined();
    expect(powerCharge!.origin).toBe("corrupted");
    expect(powerCharge!.target.id).toBe("enchant.stat_227523295");
    expect(powerCharge!.value).toBe(1);

    const mantle = parseItem(`Item Class: Body Armours
Rarity: Rare
Entropy Pelt
Death Mantle
--------
Armour: 513 (augmented)
Energy Shield: 146 (augmented)
--------
Item Level: 86
--------
{ Corruption Enhancement — Life }
+40 to maximum Life
--------
{ Implicit Modifier }
+1% to all Maximum Elemental Resistances
--------
{ Desecrated Prefix Modifier "Hale" (Tier: 2) — Life }
+38(33-41) to maximum Life
--------
Corrupted`)!;

    expect(mantle.corruptedEnchants).toEqual(["+40 to maximum Life"]);
    const mantleFound = tradeRows(mantle, data);
    const corrLife = mantleFound.rows.find((r) => r.group === "enchant");
    expect(corrLife).toBeDefined();
    expect(corrLife!.origin).toBe("corrupted");
    expect(corrLife!.target.id).toBe("enchant.stat_3299347043");
    expect(corrLife!.value).toBe(40);
    const totalLife = mantleFound.rows.find((r) => r.key === "t-pseudo.pseudo_total_life");
    expect(totalLife).toBeDefined();
    expect(totalLife!.value).toBe(78);

    // Default options tick defences, life/resistance totals, enchantments, and weapon Total DPS,
    // while leaving Elemental DPS, implicit, prefix, and suffix rows unchecked on Similar.
    const tiaraPicks = presetPicks(tiaraFound, "similar", DEFAULT_TRADE_OPTIONS);
    expect(tiaraPicks[powerCharge!.key]?.checked).toBe(true);
    const mantlePicks = presetPicks(mantleFound, "similar", DEFAULT_TRADE_OPTIONS);
    expect(mantlePicks["d-ar"]?.checked).toBe(true);
    expect(mantlePicks["d-es"]?.checked).toBe(true);
    expect(mantlePicks["t-pseudo.pseudo_total_life"]?.checked).toBe(true);
    // Covered by ticked total maximum Life: not double-ticked on Similar.
    expect(mantlePicks[corrLife!.key]?.checked).toBe(false);
    expect(mantleFound.rows.filter((r) => r.group === "implicit" || r.group === "prefix" || r.group === "suffix").every((r) => !mantlePicks[r.key]?.checked)).toBe(true);
    const bowFound = tradeRows(parseItem(rareCrossbow)!, data);
    const bowPicks = presetPicks(bowFound, "similar", DEFAULT_TRADE_OPTIONS);
    expect(bowPicks["w-dps"]?.checked).toBe(true);
    if (bowPicks["w-edps"]) expect(bowPicks["w-edps"].checked).toBe(false);
  });

  it("parses Tablet 2-line implicits and exposes # uses remaining (Tablets) pseudo stat", () => {
    const tablet = parseItem(`Item Class: Tablet
Rarity: Rare
Legendary Precept
Irradiated Tablet
--------
Item Level: 74
--------
{ Implicit Modifier }
Adds Irradiated to a Map
4 uses remaining
--------
{ Prefix Modifier "Effective" (Tier: 1) }
Monsters have 10(10-15)% increased Effectiveness`)!;

    const found = tradeRows(tablet, data);
    expect(found.unknown).toEqual([]);
    const imp = found.rows.find((r) => r.group === "implicit");
    expect(imp).toBeDefined();
    expect(imp!.target.id).toBe("implicit.stat_4041853756");
    expect(imp!.value).toBe(4);
    const uses = found.rows.find((r) => r.key === "t-pseudo_number_of_uses_remaining");
    expect(uses).toBeDefined();
    expect(uses!.target.id).toBe("pseudo.pseudo_number_of_uses_remaining");
    expect(uses!.value).toBe(4);
    const picks = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(picks["t-pseudo_number_of_uses_remaining"]?.checked).toBe(true);
    expect(picks["t-pseudo_number_of_uses_remaining"]?.min).toBe(4);
    expect(startSameBase(found, false)).toBe(true);
    // 1P/0S Rare tablet has 1 open prefix and 2 open suffixes (Rare tablets cap at 2P/2S).
    expect(found.rows.find((r) => r.key === "t-pseudo_number_of_empty_prefix_mods")?.value).toBe(1);
    expect(found.rows.find((r) => r.key === "t-pseudo_number_of_empty_suffix_mods")?.value).toBe(2);
  });

  it("auto-ticks Only <Tablet type> and emits no empty affix rows on a full 2P/2S Rare Temple Tablet", () => {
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
{ Prefix Modifier "Crystallised" (Tier: 1) }
Map contains an additional Essence — Unscalable Value
{ Suffix Modifier "of Shrines" (Tier: 1) }
Map has 72(70-100)% increased chance to contain Shrines
{ Suffix Modifier "" (Tier: 1) }
5(5-10)% chance to gain an additional Crystal from Vaal Beacons in Map`)!;

    const found = tradeRows(tablet, data);
    expect(found.category).toBe("map.tablet");
    expect(startSameBase(found, false)).toBe(true);
    expect(found.rows.find((r) => r.key === "t-pseudo_number_of_empty_prefix_mods")).toBeUndefined();
    expect(found.rows.find((r) => r.key === "t-pseudo_number_of_empty_suffix_mods")).toBeUndefined();
    expect(found.rows.find((r) => r.key === "t-pseudo_number_of_uses_remaining")?.value).toBe(10);
  });
});

describe("multi-bucket totals (Rarity, Spirit, Movement Speed, Attributes, % max ES)", () => {
  it("sums triple Rarity on a Gold Ring into a weighted-sum total row", () => {
    const goldRing = parseItem(`Item Class: Rings
Rarity: Rare
Fortune Loop
Gold Ring
--------
Item Level: 82
--------
{ Implicit Modifier }
15(6-15)% increased Rarity of Items found (implicit)
--------
{ Prefix Modifier "Dragon's" (Tier: 1) }
24(21-25)% increased Rarity of Items found
{ Suffix Modifier "of Excavation" (Tier: 1) }
26(21-26)% increased Rarity of Items found`)!;

    const found = tradeRows(goldRing, data);
    const totalRarity = found.rows.find((r) => r.key === "t-total_rarity");
    expect(totalRarity).toBeDefined();
    expect(totalRarity!.value).toBe(65);
    expect(totalRarity!.parts).toHaveLength(3);
    const q = tradeQuery(found, { "t-total_rarity": { checked: true, min: 65 } }, DEFAULT_TRADE_OPTIONS, goldRing) as {
      query: { stats: { type: string; value?: { min?: number }; filters: { id: string; value?: { weight?: number } }[] }[] };
    };
    const weightGroup = q.query.stats.find((s) => s.type === "weight");
    expect(weightGroup).toBeDefined();
    expect(weightGroup!.value?.min).toBe(65);
    expect(weightGroup!.filters.map((f) => f.id)).toContain("implicit.stat_3917489142");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_3917489142");
    // In-overlay query prunes unused buckets to stay under GGG's unauthenticated complexity cap.
    expect(weightGroup!.filters.length).toBeLessThanOrEqual(3);
    // Browser trade site query keeps all 7 buckets.
    const siteQ = tradeQuery(found, { "t-total_rarity": { checked: true, min: 65 } }, DEFAULT_TRADE_OPTIONS, goldRing, true) as {
      query: { stats: { type: string; filters: { id: string }[] }[] };
    };
    expect(siteQ.query.stats.find((s) => s.type === "weight")!.filters).toHaveLength(7);
  });

  it("sums 2+ flat elemental attack rolls (including Desecrated) into a weighted-sum t-added_elem_attacks query", () => {
    const ring = parseItem(`Item Class: Rings
Rarity: Rare
Chimeric Knot
Topaz Ring
--------
Item Level: 82
--------
{ Prefix Modifier "Flaming" (Tier: 1) }
Adds 20(20-24) to 35(33-36) Fire damage to Attacks (desecrated)
{ Prefix Modifier "Glaciated" (Tier: 2) }
Adds 20(16-20) to 25(25-31) Cold damage to Attacks`)!;

    const found = tradeRows(ring, data);
    const totalEle = found.rows.find((r) => r.key === "t-added_elem_attacks");
    expect(totalEle).toBeDefined();
    expect(totalEle!.value).toBe(50);
    expect(totalEle!.parts).toHaveLength(2);

    const q = tradeQuery(found, { "t-added_elem_attacks": { checked: true, min: 45 } }, DEFAULT_TRADE_OPTIONS, ring) as {
      query: { stats: { type: string; value?: { min?: number }; filters: { id: string; value?: { weight?: number } }[] }[] };
    };
    const weightGroup = q.query.stats.find((s) => s.type === "weight");
    expect(weightGroup).toBeDefined();
    expect(weightGroup!.value?.min).toBe(45);
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_1573130764");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_4067062424");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_1754445556");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("desecrated.stat_1573130764");
    expect(weightGroup!.filters.length).toBeLessThanOrEqual(4);

    const siteQ = tradeQuery(found, { "t-added_elem_attacks": { checked: true, min: 45 } }, DEFAULT_TRADE_OPTIONS, ring, true) as {
      query: { stats: { type: string; filters: { id: string }[] }[] };
    };
    expect(siteQ.query.stats.find((s) => s.type === "weight")!.filters).toHaveLength(9);
  });

  it("sums 2+ Gain as Extra Elemental Damage rolls (including Desecrated) into t-gain_extra_elem", () => {
    const wand = parseItem(`Item Class: Wands
Rarity: Rare
Storm Branch
Siphoning Wand
--------
Item Level: 82
--------
{ Desecrated Prefix Modifier "of Embers" (Tier: 1) }
Gain 26(25-30)% of Damage as Extra Fire Damage
{ Prefix Modifier "of Frost" (Tier: 1) }
Gain 24(21-25)% of Damage as Extra Cold Damage`)!;

    const found = tradeRows(wand, data);
    const extra = found.rows.find((r) => r.key === "t-gain_extra_elem");
    expect(extra).toBeDefined();
    expect(extra!.value).toBe(50);
    expect(extra!.parts).toHaveLength(2);

    const q = tradeQuery(found, { "t-gain_extra_elem": { checked: true, min: 45 } }, DEFAULT_TRADE_OPTIONS, wand) as {
      query: { stats: { type: string; value?: { min?: number }; filters: { id: string }[] }[] };
    };
    const weightGroup = q.query.stats.find((s) => s.type === "weight");
    expect(weightGroup).toBeDefined();
    expect(weightGroup!.value?.min).toBe(45);
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_3015669065");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_2505884597");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("explicit.stat_3278136794");
    expect(weightGroup!.filters.map((f) => f.id)).toContain("desecrated.stat_3015669065");
    expect(weightGroup!.filters.length).toBeLessThanOrEqual(4);

    const siteQ = tradeQuery(found, { "t-gain_extra_elem": { checked: true, min: 45 } }, DEFAULT_TRADE_OPTIONS, wand, true) as {
      query: { stats: { type: string; filters: { id: string }[] }[] };
    };
    expect(siteQ.query.stats.find((s) => s.type === "weight")!.filters).toHaveLength(15);
  });

  it("includes origin-prefixed Crafted/Desecrated IDs in weightedOverlay for t-total_rarity", () => {
    const ring = parseItem(`Item Class: Rings
Rarity: Rare
Gilded Band
Gold Ring
--------
Item Level: 82
--------
{ Implicit Modifier }
15(6-15)% increased Rarity of Items found (implicit)
--------
{ Suffix Modifier "of Excavation" (Tier: 2) }
19(15-18)% increased Rarity of Items found (crafted)`)!;

    const found = tradeRows(ring, data);
    const q = tradeQuery(found, { "t-total_rarity": { checked: true, min: 30 } }, DEFAULT_TRADE_OPTIONS, ring) as {
      query: { stats: { type: string; filters: { id: string }[] }[] };
    };
    const ids = q.query.stats.find((s) => s.type === "weight")!.filters.map((f) => f.id);
    expect(ids).toContain("implicit.stat_3917489142");
    expect(ids).toContain("crafted.stat_3917489142");
    expect(ids).toContain("explicit.stat_3917489142");
  });

  it("sums Implicit + Explicit Spirit, % max ES, and 2+ Attributes on a Solar Amulet", () => {
    const amulet = parseItem(`Item Class: Amulets
Rarity: Rare
Sol Collar
Solar Amulet
--------
Item Level: 82
--------
{ Implicit Modifier }
+15(10-15) to Spirit (implicit)
--------
{ Prefix Modifier "Celestial" (Tier: 1) }
+45(42-46) to Spirit
{ Prefix Modifier "Warding" (Tier: 1) }
20(18-22)% increased maximum Energy Shield
{ Suffix Modifier "of the Brute" (Tier: 2) }
+25(23-27) to Strength
{ Suffix Modifier "of the Genius" (Tier: 2) }
+28(23-27) to Intelligence`)!;

    const found = tradeRows(amulet, data);
    expect(found.rows.find((r) => r.key === "t-total_spirit")?.value).toBe(60);
    expect(found.rows.find((r) => r.key === "t-pseudo.pseudo_increased_energy_shield")?.value).toBe(20);
    expect(found.rows.find((r) => r.key === "t-pseudo.pseudo_total_attributes")?.value).toBe(53);
  });

  it("sums Movement Speed across Explicit and Enchant into pseudo_increased_movement_speed", () => {
    const boots = parseItem(`Item Class: Boots
Rarity: Rare
Wind Stride
Wrapped Sandals
--------
Item Level: 82
--------
{ Enchant Modifier }
5% increased Movement Speed (enchant)
--------
{ Prefix Modifier "Hellion's" (Tier: 1) }
30% increased Movement Speed`)!;

    const found = tradeRows(boots, data);
    const ms = found.rows.find((r) => r.key === "t-pseudo.pseudo_increased_movement_speed");
    expect(ms).toBeDefined();
    expect(ms!.value).toBe(35);
  });

  it("maps plural 'Has 2(1-2) Charm Slots' to Trade2's singular 'Has # Charm Slot'", () => {
    const belt = parseItem(`Item Class: Belts
Rarity: Rare
Rune Harness
Double Belt
--------
Item Level: 82
--------
{ Implicit Modifier }
Has 2(1-2) Charm Slots (implicit)
--------
{ Prefix Modifier "Vigorous" (Tier: 1) }
+169(160-179) to maximum Life`)!;

    const found = tradeRows(belt, data);
    expect(found.unknown).toEqual([]);
    const charm = found.rows.find((r) => r.group === "implicit");
    expect(charm).toBeDefined();
    expect(charm!.target.id).toBe("implicit.stat_1416292992");
    expect(charm!.value).toBe(2);
  });

  it("exposes Waystone key stats (map_filters) with Option A preset defaults and emits map_filters when ticked", () => {
    const ws = parseItem(rareWaystoneCurrent)!;
    const found = tradeRows(ws, data);
    const wsRows = found.rows.filter((r) => r.group === "waystone");
    expect(wsRows.map((r) => [r.target, r.value])).toEqual([
      [{ kind: "map", id: "map_packsize" }, 20],
      [{ kind: "map", id: "map_rare_monsters" }, 41],
      [{ kind: "map", id: "map_magic_monsters" }, 13],
      [{ kind: "map", id: "map_bonus" }, 80],
      [{ kind: "map", id: "map_revives" }, 0],
      [{ kind: "map", id: "map_tier" }, 15],
    ]);

    // Option A — Similar: waystone rows unticked, explicit mods unticked, # Modifiers ticked.
    const simOpts = { ...DEFAULT_TRADE_OPTIONS, sameBase: true };
    const sim = presetPicks(found, "similar", simOpts);
    expect(sim["t-pseudo_number_of_affix_mods"]?.checked).toBe(true);
    for (const r of wsRows) expect(sim[r.key]?.checked).toBe(false);
    for (const r of found.rows.filter((r) => r.group === "prefix" || r.group === "suffix")) {
      expect(sim[r.key]?.checked).toBe(false);
    }
    const simQuery = tradeQuery(found, sim, simOpts, ws) as Query;
    expect(simQuery.query.filters.map_filters).toBeUndefined();

    // Exact (with sameBase: true): waystone stats ticked at exact values, except map_tier (locked by base) and map_revives === 0.
    const exactSameBase = presetPicks(found, "exact", simOpts);
    expect(exactSameBase["map-map_packsize"]).toEqual({ checked: true, min: 20 });
    expect(exactSameBase["map-map_rare_monsters"]).toEqual({ checked: true, min: 41 });
    expect(exactSameBase["map-map_magic_monsters"]).toEqual({ checked: true, min: 13 });
    expect(exactSameBase["map-map_bonus"]).toEqual({ checked: true, min: 80 });
    expect(exactSameBase["map-map_revives"]?.checked).toBe(false);
    expect(exactSameBase["map-map_tier"]?.checked).toBe(false);
    const exactSameBaseQuery = tradeQuery(found, exactSameBase, simOpts, ws) as Query;
    expect(exactSameBaseQuery.query.type).toBe("Waystone (Tier 15)");
    expect(exactSameBaseQuery.query.filters.map_filters).toEqual({
      filters: {
        map_packsize: { min: 20 },
        map_rare_monsters: { min: 41 },
        map_magic_monsters: { min: 13 },
        map_bonus: { min: 80 },
      },
    });

    // Exact (with sameBase: false): map_tier is ticked and emitted in map_filters.
    const catOpts = { ...DEFAULT_TRADE_OPTIONS, sameBase: false };
    const exactCat = presetPicks(found, "exact", catOpts);
    expect(exactCat["map-map_tier"]).toEqual({ checked: true, min: 15 });
    const exactCatQuery = tradeQuery(found, exactCat, catOpts, ws) as Query;
    expect(exactCatQuery.query.filters.map_filters.filters.map_tier).toEqual({ min: 15 });

    // Base: all waystone rows unticked.
    const base = presetPicks(found, "base", simOpts);
    for (const r of wsRows) expect(base[r.key]?.checked).toBe(false);

    // Revives > 0 IS ticked on Exact.
    const t1 = parseItem(rareWaystoneT1)!;
    const t1Found = tradeRows(t1, data);
    const t1Exact = presetPicks(t1Found, "exact", simOpts);
    expect(t1Exact["map-map_revives"]).toEqual({ checked: true, min: 1 });
  });

  it("emits type_filters.filters.quality only when minQuality is valid and ignores catalyst qualityType", () => {
    const gloves = parseItem(rareGloves)!;
    const found = tradeRows(gloves, data);
    const picks = presetPicks(found, "similar", OPTIONS);

    // Default: unticked (minQuality undefined -> no quality filter).
    expect(DEFAULT_TRADE_OPTIONS.minQuality).toBeUndefined();
    const defaultQ = tradeQuery(found, picks, OPTIONS, gloves) as Query;
    expect(defaultQ.query.filters.type_filters.filters.quality).toBeUndefined();

    // Valid minQuality emits quality: { min }.
    const withQuality = tradeQuery(found, picks, { ...OPTIONS, minQuality: 20 }, gloves) as Query;
    expect(withQuality.query.filters.type_filters.filters.quality).toEqual({ min: 20 });

    // Invalid / out-of-range values are ignored.
    const invalidQ = tradeQuery(found, picks, { ...OPTIONS, minQuality: 0 }, gloves) as Query;
    expect(invalidQ.query.filters.type_filters.filters.quality).toBeUndefined();

    // Catalyst qualityType is ignored even if minQuality is passed.
    const catalyzed = parseItem(rareGloves.replace("Quality: +20% (augmented)", "Quality (Attack Modifiers): +20% (augmented)"))!;
    const catQ = tradeQuery(found, picks, { ...OPTIONS, minQuality: 20 }, catalyzed) as Query;
    expect(catQ.query.filters.type_filters.filters.quality).toBeUndefined();
  });
});

describe("crafting bases, exceptional items, and tier-minimum floors", () => {
  const exceptionalBody = parseItem(`Item Class: Body Armours
Rarity: Normal
Exceptional Umbral Garb
--------
Quality: +25% (augmented)
Evasion Rating: 410 (augmented)
Energy Shield: 150 (augmented)
--------
Requires: Level 65, 67 Dex, 67 Int
--------
Sockets: S S S 
--------
Item Level: 82`)!;

  it("strips Exceptional prefix and auto-enables sameBase, rarity, ilvl, quality, and exceptional sockets on Normal crafting bases", () => {
    const { found, query } = tradeSearch(exceptionalBody, data, { minPercent: 80 });
    const q = (query as Query).query;
    expect(found.base).toBe("Umbral Garb");
    expect(found.craftable).toBe(true);
    expect(found.exceptionalQuality).toBe(20);
    expect(q.type).toBe("Umbral Garb");
    expect(q.filters.type_filters.filters.rarity).toEqual({ option: "normal" });
    expect(q.filters.type_filters.filters.ilvl).toEqual({ min: 82 });
    expect(q.filters.type_filters.filters.quality).toEqual({ min: 25 });
    // Exceptional sockets ticked at exact count (not scaled by minPercent); Normal base skips defence alwaysTick.
    expect(q.filters.equipment_filters.filters).toEqual({ rune_sockets: { min: 3 } });
    const runeRow = found.rows.find((r) => r.key === "s-rune_sockets");
    expect(runeRow?.usual).toBe(2);
    // Base preset unticks exceptional sockets; startTicks "none" suppresses ilvl/quality/sockets.
    expect(presetPicks(found, "base", DEFAULT_TRADE_OPTIONS)["s-rune_sockets"]?.checked).toBe(false);
    const noneQ = (tradeSearch(exceptionalBody, data, { startTicks: "none" }).query as Query).query;
    expect(noneQ.filters.type_filters.filters.ilvl).toBeUndefined();
    expect(noneQ.filters.type_filters.filters.quality).toBeUndefined();
    expect(noneQ.filters.equipment_filters).toBeUndefined();
  });

  it("respects base quality caps (Warbow 40%), skips corrupted bases, and skips ilvl on Jewels/Waystones/Tablets", () => {
    const warbow40 = parseItem(`Item Class: Bows
Rarity: Normal
Warbow
--------
Quality: +40% (augmented)
Item Level: 82`)!;
    expect(tradeRows(warbow40, data).exceptionalQuality).toBeUndefined();
    const warbow41 = parseItem(`Item Class: Bows
Rarity: Normal
Warbow
--------
Quality: +41% (augmented)
Item Level: 82`)!;
    expect(tradeRows(warbow41, data).exceptionalQuality).toBe(40);

    const corruptedBase = { ...exceptionalBody, corrupted: true };
    const corrQ = (tradeSearch(corruptedBase, data).query as Query).query;
    expect(corrQ.filters.type_filters.filters.ilvl).toBeUndefined();
    expect(corrQ.filters.type_filters.filters.quality).toBeUndefined();
    expect(corrQ.filters.equipment_filters?.filters?.rune_sockets).toEqual({ min: 3 });

    const rareCorruptedDagger = parseItem(`Item Class: Daggers
Rarity: Rare
Golem Needle
Plate Piercer
--------
Sockets: S S
--------
Item Level: 81
--------
Corrupted`)!;
    const rareFound = tradeRows(rareCorruptedDagger, data);
    expect(presetPicks(rareFound, "similar", DEFAULT_TRADE_OPTIONS)["s-rune_sockets"]).toEqual({ checked: true, min: 2 });
    expect(presetPicks(rareFound, "base", DEFAULT_TRADE_OPTIONS)["s-rune_sockets"]?.checked).toBe(false);

    const jewel = parseItem(`Item Class: Jewels
Rarity: Magic
Ruby
--------
Item Level: 82`)!;
    expect((tradeSearch(jewel, data).query as Query).query.filters.type_filters.filters.ilvl).toBeUndefined();
  });

  it("uses tier-minimum floor on Magic crafting bases (Similar) and prevents minPercent from dropping below tier min on Rares", () => {
    const magicRing = parseItem(`Item Class: Rings
Rarity: Magic
Ruby Ring
--------
Item Level: 82
--------
{ Prefix Modifier "Vigorous" (Tier: 1) — Life }
+118(110-129) to maximum Life
{ Suffix Modifier "of Ease" (Tier: 1) }
25(20-30)% reduced Attribute Requirements`)!;
    const foundMagic = tradeRows(magicRing, data);
    const simMagic = presetPicks(foundMagic, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 100 });
    const exactMagic = presetPicks(foundMagic, "exact", { ...DEFAULT_TRADE_OPTIONS, minPercent: 100 });
    const lifeKey = foundMagic.rows.find((r) => r.group === "prefix" && r.label.includes("maximum Life"))!.key;
    const totalLifeKey = foundMagic.rows.find((r) => r.group === "total" && r.target.id === "pseudo.pseudo_total_life")!.key;
    const redKey = foundMagic.rows.find((r) => r.group === "suffix" && r.label.includes("reduced Attribute Requirements"))!.key;
    // Magic crafting base on Similar starts at tier minimum (110 / -20); Exact keeps rolled value (118 / -25).
    expect(simMagic[lifeKey]?.min).toBe(110);
    expect(simMagic[totalLifeKey]?.min).toBe(110);
    expect(simMagic[redKey]?.max).toBe(-20);
    expect(exactMagic[lifeKey]?.min).toBe(118);
    expect(exactMagic[totalLifeKey]?.min).toBe(118);
    expect(exactMagic[redKey]?.max).toBe(-25);

    // Rare item: at 100% keeps exact rolled value; at 80% floors at tier minimum instead of dropping below tier.
    const rareRing = { ...magicRing, rarity: "Rare" as const };
    const foundRare = tradeRows(rareRing, data);
    expect(presetPicks(foundRare, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 100 })[lifeKey]?.min).toBe(118);
    expect(presetPicks(foundRare, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 80 })[lifeKey]?.min).toBe(110);
    expect(presetPicks(foundRare, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 50 })[redKey]?.max).toBe(-20);
  });

  it("keeps exact tier min on discrete +Level of Skills mods without auto-filling max on Similar", () => {
    const magicWand = parseItem(`Item Class: Wands
Rarity: Magic
Mage's Galvanic Wand of Legerdemain
--------
Item Level: 81
--------
{ Prefix Modifier "Mage's" (Tier: 3) — Caster, Gem }
+1 to Level of all Spell Skills
{ Suffix Modifier "of Legerdemain" (Tier: 3) — Caster, Speed }
23(22-24)% increased Cast Speed`)!;
    const found = tradeRows(magicWand, data);
    const spellKey = found.rows.find((r) => r.group === "prefix" && r.label.includes("Level of all Spell Skills"))!.key;
    const castKey = found.rows.find((r) => r.group === "suffix" && r.label.includes("Cast Speed"))!.key;

    const sim = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 80 });
    expect(sim[spellKey]?.min).toBe(1);
    expect(sim[spellKey]?.max).toBeUndefined();
    expect(sim[castKey]?.min).toBe(22);
    expect(sim[castKey]?.max).toBeUndefined();

    const t2Wand = parseItem(`Item Class: Wands
Rarity: Magic
Enchanter's Galvanic Wand
--------
Item Level: 81
--------
{ Prefix Modifier "Enchanter's" (Tier: 2) — Caster, Gem }
+2 to Level of all Spell Skills`)!;
    const foundT2 = tradeRows(t2Wand, data);
    const t2SpellKey = foundT2.rows.find((r) => r.group === "prefix" && r.label.includes("Level of all Spell Skills"))!.key;
    const simT2 = presetPicks(foundT2, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 80 });
    expect(simT2[t2SpellKey]?.min).toBe(2);
    expect(simT2[t2SpellKey]?.max).toBeUndefined();
  });

  it("groups non-pinned rare mods into a Trade2 count filter while keeping pinned S+ mods required", async () => {
    const { flexibleModRows } = await import("./trade");
    const rareRing = parseItem(`Item Class: Rings
Rarity: Rare
Grim Coil
Ruby Ring
--------
Item Level: 82
--------
{ Prefix Modifier "Vigorous" (Tier: 1) — Life }
+118(110-129) to maximum Life
{ Prefix Modifier "Flaring" (Tier: 2) — Damage, Physical, Attack }
Adds 12(10-15) to 24(20-26) Physical Damage to Attacks
{ Suffix Modifier "of the Tempest" (Tier: 2) — Elemental, Lightning, Resistance }
+38(36-40)% to Lightning Resistance
{ Suffix Modifier "of the Furnace" (Tier: 2) — Elemental, Fire, Resistance }
+37(36-40)% to Fire Resistance
{ Suffix Modifier "of the Yeti" (Tier: 2) — Elemental, Cold, Resistance }
+36(36-40)% to Cold Resistance`)!;
    const found = tradeRows(rareRing, data);
    const picks = presetPicks(found, "exact", { ...DEFAULT_TRADE_OPTIONS, totals: "mods", alwaysTick: [], minPercent: 100 });
    const lifeKey = found.rows.find((r) => r.group === "prefix" && r.label.includes("maximum Life"))!.key;
    const pinned = new Set([lifeKey]);
    const flex = flexibleModRows(found, picks, pinned);
    expect(flex.length).toBe(4);

    const q = tradeQuery(
      found,
      picks,
      { ...DEFAULT_TRADE_OPTIONS, totals: "mods", flexibleMods: { min: 3, pinnedKeys: [lifeKey] } },
      rareRing,
    ) as { query: { stats: { type: string; value?: { min?: number }; filters: { id: string }[] }[] } };
    const andGroup = q.query.stats.find((s) => s.type === "and")!;
    const countGroup = q.query.stats.find((s) => s.type === "count" && s.value?.min === 3)!;
    expect(andGroup.filters.length).toBe(1);
    expect(countGroup).toBeDefined();
    expect(countGroup.filters.length).toBe(4);
  });

  it("exposes unticked Empty Prefix/Suffix Modifiers rows when Magic or Rare items have open slots", async () => {
    const { relaxPicks } = await import("./ballpark");
    const openMagic = parseItem(`Item Class: Daggers
Rarity: Magic
Ornate Knife of Valour
--------
Item Level: 81
--------
{ Suffix Modifier "of Valour" (Tier: 3) — Life }
Gain 47(41-53) Life per Enemy Killed`)!;
    const foundMagic = tradeRows(openMagic, data);
    const emptyPre = foundMagic.rows.find((r) => r.key === "t-pseudo_number_of_empty_prefix_mods");
    const emptySuf = foundMagic.rows.find((r) => r.key === "t-pseudo_number_of_empty_suffix_mods");
    expect(emptyPre?.value).toBe(1);
    expect(emptyPre?.target).toEqual({ kind: "stat", id: "pseudo.pseudo_number_of_empty_prefix_mods" });
    expect(emptySuf).toBeUndefined();

    const simPicks = presetPicks(foundMagic, "similar", OPTIONS);
    expect(simPicks["t-pseudo_number_of_empty_prefix_mods"]).toEqual({ checked: false, min: 1 });
    const exactPicks = presetPicks(foundMagic, "exact", OPTIONS);
    expect(exactPicks["t-pseudo_number_of_empty_prefix_mods"]).toEqual({ checked: false, min: 1 });

    // Ticking it sends the official pseudo stat and Relax keeps it a whole integer >= 1.
    const ticked = { ...simPicks, "t-pseudo_number_of_empty_prefix_mods": { checked: true, min: 1 } };
    const q = tradeQuery(foundMagic, ticked, OPTIONS, openMagic) as { query: { stats: { filters: { id: string; value?: { min?: number } }[] }[] } };
    const filters = q.query.stats.flatMap((g) => g.filters);
    expect(filters).toContainEqual({ id: "pseudo.pseudo_number_of_empty_prefix_mods", value: { min: 1 }, disabled: false });
    expect(relaxPicks(foundMagic, ticked, 20)["t-pseudo_number_of_empty_prefix_mods"]?.min).toBe(1);

    // Simple copies (Ctrl+C without headers) and Uniques never emit open affix rows.
    const simpleRare = parseItem(`Item Class: Rings
Rarity: Rare
Grim Coil
Ruby Ring
--------
Item Level: 82
--------
+80 to maximum Life`)!;
    expect(tradeRows(simpleRare, data).rows.some((r) => r.key.includes("empty_"))).toBe(false);
    expect(tradeRows(parseItem(uniqueBelt)!, data).rows.some((r) => r.key.includes("empty_"))).toBe(false);
  });
});

describe("upgradeSearch", () => {
  it("clamps upgrade minimum percent to [100, 200] with default 105", () => {
    expect(clampUpgradeMinPercent(undefined)).toBe(105);
    expect(clampUpgradeMinPercent(Number.NaN)).toBe(105);
    expect(clampUpgradeMinPercent(80)).toBe(100);
    expect(clampUpgradeMinPercent(105.4)).toBe(105);
    expect(clampUpgradeMinPercent(250)).toBe(200);
  });

  it("scales numeric upgrade minimums upward while keeping small values exact", () => {
    expect(upgradeMinimum(100, 105)).toBe(105);
    expect(upgradeMinimum(100, 100)).toBe(100);
    expect(upgradeMinimum(40, 105)).toBe(42);
    expect(upgradeMinimum(10, 105)).toBe(11);
    expect(upgradeMinimum(3, 105)).toBe(3);
    expect(upgradeMinimum(1.5, 110)).toBe(1.5);
    expect(upgradeMinimum(-20, 105, true)).toBe(-19);
    expect(upgradeMinimum(-20, 105, false)).toBe(-21);
  });

  it("builds a category-wide upgrade query for rare gear scaled by upgradeMinPercent", () => {
    const gloves = parseItem(rareGloves)!;
    const { query, found } = upgradeSearch(gloves, data, { sameBase: true, saleType: "securable" }, undefined, 105);
    expect(found.searchable).toBe(true);
    const q = (query as Query).query;
    // Never locked to same base on rares so better bases appear in the slot category.
    expect(q.type).toBeUndefined();
    expect(q.filters.type_filters.filters.category).toEqual({ option: "armour.gloves" });
    expect(q.filters.type_filters.filters.rarity).toEqual({ option: "nonunique" });
    expect(q.status).toEqual({ option: "securable" });
    // Defences (Evasion 402 -> ceil(402*1.05)=423, ES 127 -> ceil(127*1.05)=134) scaled by 105%.
    expect(q.filters.equipment_filters.filters.ev).toEqual({ min: 423 });
    expect(q.filters.equipment_filters.filters.es).toEqual({ min: 134 });
    // Total Life (36 -> ceil(36*1.05)=38) scaled by 105%.
    const andFilters = q.stats.find((g: any) => g.type === "and").filters;
    expect(andFilters).toContainEqual({ id: "pseudo.pseudo_total_life", value: { min: 38 }, disabled: false });
    // 100% keeps exact values.
    const exact = upgradeSearch(gloves, data, {}, undefined, 100).query as Query;
    expect(exact.query.filters.equipment_filters.filters.ev).toEqual({ min: 402 });
  });

  it("locks unique name and base type while scaling rolled mods for unique upgrades", () => {
    const belt = parseItem(uniqueBelt)!;
    const { query, found } = upgradeSearch(belt, data, {}, undefined, 105);
    expect(found.searchable).toBe(true);
    const q = (query as Query).query;
    expect(q.name).toBe(belt.name);
    expect(q.type).toBe(found.base);
    expect(q.filters.type_filters.filters.rarity).toEqual({ option: "unique" });
    expect(q.filters.type_filters.filters.category).toBeUndefined();
  });

  it("exposes weapon crit, aps, and reload_time as opt-in equipment rows (reload_time uses max)", () => {
    const bow = parseItem(rareCrossbow)!;
    expect(bow.weapon?.criticalChance).toBe(5);
    expect(bow.weapon?.attacksPerSecond).toBe(1.55);
    expect(bow.weapon?.reloadTime).toBe(1);
    const found = tradeRows(bow, data);
    const picks = presetPicks(found, "similar", OPTIONS);
    expect(found.rows.find((r) => r.key === "w-crit")).toMatchObject({ group: "weapon", target: { kind: "equipment", id: "crit" }, value: 5 });
    expect(found.rows.find((r) => r.key === "w-aps")).toMatchObject({ group: "weapon", target: { kind: "equipment", id: "aps" }, value: 1.55 });
    expect(found.rows.find((r) => r.key === "w-reload_time")).toMatchObject({ group: "weapon", target: { kind: "equipment", id: "reload_time" }, value: 1 });
    // Opt-in on Similar: unticked by default, reload_time uses max instead of min.
    expect(picks["w-crit"]?.checked).toBe(false);
    expect(picks["w-aps"]?.checked).toBe(false);
    expect(picks["w-reload_time"]).toEqual({ checked: false, max: 1 });
    const query = tradeQuery(found, { ...picks, "w-crit": { checked: true, min: 5 }, "w-reload_time": { checked: true, max: 1 } }, OPTIONS, bow) as Query;
    expect(query.query.filters.equipment_filters.filters.crit).toEqual({ min: 5 });
    expect(query.query.filters.equipment_filters.filters.reload_time).toEqual({ max: 1 });
  });

  it("exposes shield Block Chance and Sceptre/Armour base Spirit as opt-in equipment rows", () => {
    const shield = parseItem([
      "Item Class: Shields", "Rarity: Rare", "Grim Wall", "Splintered Tower Shield", "--------",
      "Block chance: 26% (augmented)", "Armour: 120 (augmented)", "--------", "Item Level: 70",
    ].join("\n"))!;
    expect(shield.defences?.block).toBe(26);
    const sFound = tradeRows(shield, data);
    const sPicks = presetPicks(sFound, "similar", { ...OPTIONS, alwaysTick: ["defences"] });
    expect(sFound.rows.find((r) => r.key === "d-block")).toMatchObject({ group: "defence", target: { kind: "equipment", id: "block" }, value: 26 });
    expect(sPicks["d-block"]?.checked).toBe(false);
    expect(sPicks["d-ar"]?.checked).toBe(true);

    const sceptre = parseItem([
      "Item Class: Sceptres", "Rarity: Rare", "Soul Call", "Rattling Sceptre", "--------",
      "Spirit: 145 (augmented)", "--------", "Item Level: 75",
    ].join("\n"))!;
    expect(sceptre.spirit).toBe(145);
    const spFound = tradeRows(sceptre, data);
    const spPicks = presetPicks(spFound, "similar", OPTIONS);
    expect(spFound.rows.find((r) => r.key === "d-spirit")).toMatchObject({ group: "weapon", target: { kind: "equipment", id: "spirit" }, value: 145 });
    expect(spPicks["d-spirit"]?.checked).toBe(false);
    const query = tradeQuery(spFound, { ...spPicks, "d-spirit": { checked: true, min: 145 } }, OPTIONS, sceptre) as Query;
    expect(query.query.filters.equipment_filters.filters.spirit).toEqual({ min: 145 });
  });

  it("scales rolled Unique stats by their [min, max] span and locks perfect rolls to exact", () => {
    // Non-perfect positive roll: 12 in [10, 15] at 80% -> 12 - 5 * 0.2 = 11 (clamped >= 10, never below roll min).
    expect(uniqueRollMinimum(12, [10, 15], 80)).toBe(11);
    expect(uniqueRollMinimum(10, [10, 15], 80)).toBe(10);
    // Perfect max roll locks to exact even when minPercent < 100.
    expect(uniqueRollMinimum(15, [10, 15], 80)).toBe(15);
    // Literal negative roll: -10 in [-20, -10] is perfect -> locked to -10; -14 at 80% -> -16.
    expect(uniqueRollMinimum(-10, [-20, -10], 80, true)).toBe(-10);
    expect(uniqueRollMinimum(-14, [-20, -10], 80, true)).toBe(-16);
    // "reduced" line searched as negative "increased": -20 in [10, 20] is perfect -> -20; -15 at 80% -> -13.
    expect(uniqueRollMinimum(-20, [10, 20], 80, false)).toBe(-20);
    expect(uniqueRollMinimum(-15, [10, 20], 80, false)).toBe(-13);

    // End-to-end through presetPicks on uniqueHelmet fixture:
    // 295(200-300)% -> 285 at 90%; 30(30-40)% -> clamped to 30; +15(10-20) -> 14 at 90%.
    const found = tradeRows(parseItem(uniqueHelmet)!, data);
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "mods", minPercent: 90 });
    const minByLabel = (prefix: string) => picks[found.rows.find((r) => r.label.startsWith(prefix))!.key]?.min;
    expect(minByLabel("295(200-300)%")).toBe(285);
    expect(minByLabel("30(30-40)%")).toBe(30);
    expect(minByLabel("+15(10-20)")).toBe(14);
  });

  it("filters unidentified Uniques by base type, unique rarity, and identified=false", () => {
    const unid = parseItem([
      "Item Class: Belts",
      "Rarity: Unique",
      "Heavy Belt",
      "--------",
      "Item Level: 80",
      "--------",
      "Unidentified",
    ].join("\n"))!;
    expect(unid.rarity).toBe("Unique");
    expect(unid.unidentified).toBe(true);
    const { query } = tradeSearch(unid, data);
    const q = (query as Query).query;
    expect(q.type).toBe("Heavy Belt");
    expect(q.name).toBeUndefined();
    expect(q.filters.type_filters.filters.rarity).toEqual({ option: "unique" });
    expect(q.filters.misc_filters.filters.identified).toEqual({ option: "false" });
  });

  it("gates custom weighted totals on POESESSID while keeping official pseudo totals auto-tickable", () => {
    const ring = parseItem([
      "Item Class: Rings",
      "Rarity: Rare",
      "Chimeric Knot",
      "Topaz Ring",
      "--------",
      "Item Level: 79",
      "--------",
      "{ Implicit Modifier }",
      "+27% to Lightning Resistance (implicit)",
      "--------",
      '{ Prefix Modifier "Flaming" (Tier: 1) }',
      "Adds 20(20-24) to 35(33-36) Fire damage to Attacks",
      '{ Prefix Modifier "Glaciated" (Tier: 2) }',
      "Adds 20(16-20) to 25(25-31) Cold damage to Attacks",
      '{ Prefix Modifier "Zaffre" (Tier: 1) }',
      "+90(85-95) to maximum Mana",
      '{ Suffix Modifier "of the Gorilla" (Tier: 1) }',
      "+25(23-27) to Strength",
      '{ Suffix Modifier "of the Fox" (Tier: 2) }',
      "+20(18-22) to Dexterity",
    ].join("\n"))!;
    const found = tradeRows(ring, data);
    const addedElem = found.rows.find((r) => r.key === "t-added_elem_attacks");
    const totalMana = found.rows.find((r) => r.key === "t-pseudo.pseudo_total_mana");
    const totalStr = found.rows.find((r) => r.key === "t-pseudo.pseudo_total_strength");
    const totalAttr = found.rows.find((r) => r.key === "t-pseudo.pseudo_total_attributes");
    expect(addedElem).toBeDefined();
    expect(totalMana).toBeDefined();
    expect(totalStr).toBeDefined();
    expect(totalAttr).toBeDefined();

    // Custom weight total requires POESESSID to auto-tick on Similar; official 1-filter pseudos do not.
    expect(canAutoTickTotal(addedElem!, false)).toBe(false);
    expect(canAutoTickTotal(addedElem!, true)).toBe(true);
    expect(canAutoTickTotal(totalMana!, false)).toBe(true);
    expect(canAutoTickTotal(totalStr!, false)).toBe(true);
    expect(canAutoTickTotal(totalAttr!, true)).toBe(false);

    // Default Similar minPercent is 90% (Exact remains 100%).
    expect(DEFAULT_TRADE_OPTIONS.minPercent).toBe(90);
    const sim = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    const exact = presetPicks(found, "exact", DEFAULT_TRADE_OPTIONS);
    expect(sim["t-pseudo.pseudo_total_mana"]?.min).toBe(81);
    expect(exact["t-pseudo.pseudo_total_mana"]?.min).toBe(90);
  });
});





