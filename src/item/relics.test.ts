// Relics (Trial of the Sekhemas). The fixtures are written in the game's known advanced copy format
// (no real copy was at hand): the magic one has the modifiers and values of a reported item, the
// unique one lists lines of the game data (not checked to be that unique's own).
import { describe, expect, it } from "vitest";
import { modData } from "../mod-data";
import magicRelic from "./fixtures/magic-relic.txt?raw";
import magicSword from "./fixtures/magic-sword.txt?raw";
import normalRelic from "./fixtures/normal-relic.txt?raw";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import uniqueRelic from "./fixtures/unique-relic.txt?raw";
import { gearSlotsFor } from "./gear-slots";
import { modTypes, ruleFamilies, scoreSkipped } from "./item-rules";
import { canBeRare, parseItem, type ParsedItem } from "./parser";
import { currentModTiers, isRelic } from "./possible-mods";
import { tradeSearch } from "./trade";

const data = modData;
const read = (text: string): ParsedItem => parseItem(text)!;
const search = (item: ParsedItem, options = {}) => {
  const { query, found } = tradeSearch(item, data, options);
  return { found, query: (query as { query: any }).query };
};

describe("relics", () => {
  it("searches the reported magic relic by category, with the relic stats", () => {
    const { found, query } = search(read(magicRelic), { tickTier: 2, startTicks: "all", sameBase: false });
    expect(found).toMatchObject({ base: "Urn Relic", resolved: true, category: "sanctum.relic", unknown: [] });
    expect(query.type).toBeUndefined();
    expect(query.filters.type_filters.filters.category).toEqual({ option: "sanctum.relic" });
    // The relics' movement speed, not the boots' one, and no gear total (Magic crafting base uses tier minimums).
    expect(query.stats[0].filters.map((f: any) => [f.id, f.value.min])).toEqual([
      ["sanctum.stat_1416455556", 5],
      ["sanctum.stat_231205265", 11],
    ]);
    expect(found.rows.map((r) => [r.tier, r.range])).toEqual([[2, [5, 6]], [1, [11, 15]]]);
    expect(search(read(magicRelic), { sameBase: true }).query.type).toBe("Urn Relic");
  });

  it("knows the tiers of its modifiers", () => {
    const tiers = currentModTiers(read(magicRelic), data);
    expect(tiers.map((t) => t?.length)).toEqual([3, 4]);
    expect(tiers[0]![1]).toMatchObject({ name: "Swift", level: 55, text: "(5-6)% increased Movement Speed" });
    expect(tiers[1]![0]).toMatchObject({ name: "of Saturating", level: 70 });
  });

  it("searches a normal one by its base and a unique one by its name and base", () => {
    expect(search(read(normalRelic), { sameBase: true }).query.type).toBe("Tapestry Relic");
    const { found, query } = search(read(uniqueRelic));
    expect(query).toMatchObject({ name: "The Changing Seasons", type: "Seal Relic" });
    expect(found.unknown).toEqual([]);
    expect(found.rows.every((r) => r.target.id.startsWith("sanctum.stat_"))).toBe(true);
  });

  it("has all seven bases, and a trade stat for every modifier a relic can roll", () => {
    const bases = Object.keys(data.bases).filter((b) => data.bases[b].domain === "sanctum_relic");
    expect(bases.sort()).toEqual(["Amphora", "Coffer", "Incense", "Seal", "Tapestry", "Urn", "Vase"].map((b) => `${b} Relic`));
    const mods = data.mods.filter((m) => m.domain === "sanctum_relic");
    expect(mods.length).toBeGreaterThan(100);
    const item = { ...read(magicRelic), mods: mods.map((m) => ({ kind: "prefix" as const, name: m.name, tags: [], lines: m.text.split("\n") })) };
    expect(search(item as ParsedItem).found.unknown).toEqual([]);
  });

  it("searches a reduced line as a negative increased one, at most", () => {
    const item = read(magicRelic.replace("Monsters have 14(11-15)% chance to drop double Sacred Water", "Monsters deal 8(7-9)% reduced Damage"));
    expect(search(item, { startTicks: "all" }).query.stats[0].filters[1]).toMatchObject({ id: "sanctum.stat_1890519597", value: { max: -7 } });
  });

  it("is never compared, scored or ruled as gear", () => {
    const item = read(magicRelic);
    expect(isRelic(item, data)).toBe(true);
    expect(gearSlotsFor(item.itemClass)).toEqual([]);
    expect(scoreSkipped(item, [])).toBe(true);
    expect(modTypes(item, data)).toEqual([undefined, undefined]);
    expect(canBeRare(item)).toBe(false);
    expect(ruleFamilies(data).some((f) => /sacred water|honour/.test(f.type))).toBe(false);
  });
});

describe("a base nothing knows", () => {
  const unknownSword = magicSword.replace("Crackling Saw Blade of Conflict", "Crackling Newbase of Conflict");

  it("is searched by the kind of item, never by a magic item's whole name", () => {
    for (const sameBase of [false, true]) {
      const { found, query } = search(read(unknownSword), { sameBase });
      expect(found).toMatchObject({ resolved: false, searchable: true });
      expect(query.type).toBeUndefined();
      expect(query.filters.type_filters.filters.category).toEqual({ option: "weapon.twosword" });
    }
  });

  it("isn't searched at all when the kind is unknown too", () => {
    const { found, query } = search(read(unknownSword.replace("Two Hand Swords", "Newthings")));
    expect(found).toMatchObject({ resolved: false, searchable: false });
    expect(query.type).toBeUndefined();
  });

  it("is the copied line itself on an item that isn't magic", () => {
    const normal = read("Item Class: Newthings\nRarity: Normal\nSuperior New Base\n--------\nItem Level: 10");
    expect(search(normal).query.type).toBe("New Base");
  });

  it("changes nothing for a known item", () => {
    const { found, query } = search(read(rareBoots));
    expect(found).toMatchObject({ resolved: true, searchable: true, category: "armour.boots" });
    expect(query.stats[0].filters.some((f: any) => f.id.startsWith("sanctum."))).toBe(false);
  });
});
