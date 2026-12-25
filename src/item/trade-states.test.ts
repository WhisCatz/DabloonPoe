// Price check: the item's state (Corrupted, Mirrored, Sanctified, Fractured) and its enchantments.
import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import distorted from "./fixtures/distorted-amulet.txt?raw";
import rareGloves from "./fixtures/rare-gloves.txt?raw";
import { activeFilters, buildQuery, emptyExchange, SECTIONS, searchFromQuery, startFromItem, startFromPriceCheck, STATS, statText } from "./advanced-trade";
import { compareEffects, compareTotals } from "./compare-effects";
import { INSTIL_PASSIVES } from "./instilling";
import { parseItem, type ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";
import { openTrade, packTrade } from "./saved-work";
import { DEFAULT_TRADE_OPTIONS, ITEM_STATES, presetPicks, startStates, tradeQuery, tradeRows, tradeSearch, tradeUrl, type TradeOptions } from "./trade";

const data = modData as unknown as ModData;
const gloves = parseItem(rareGloves)!;
const misc = (item: ParsedItem, options: Partial<TradeOptions> = {}) =>
  (tradeSearch(item, data, options).query as { query: { filters: { misc_filters?: { filters: object } } } }).query.filters.misc_filters?.filters;
const enchanted = (enchants: string[], extra: Partial<ParsedItem> = {}): ParsedItem => ({ ...gloves, enchants, corrupted: true, ...extra });
const rowsOf = (item: ParsedItem) => tradeRows(item, data).rows.filter((r) => r.group === "enchant");

describe("the state of the item searched", () => {
  const no = { option: "false" }, yes = { option: "true" };
  const fractured = { ...gloves, mods: gloves.mods.map((m, i) => (i ? m : { ...m, qualifier: "Fractured" })) };
  const gem = parseItem("Item Class: Skill Gems\nRarity: Gem\nRepulsion\n--------\nLevel: 13")!;
  const inEveryState: ParsedItem[] = [
    gloves, fractured, { ...gloves, corrupted: true }, { ...gloves, mirrored: true }, { ...gloves, sanctified: true },
    { ...fractured, corrupted: true, mirrored: true, sanctified: true }, { ...gloves, rarity: "Unique", name: "Test" }, { ...gloves, unidentified: true },
    gem, { ...gem, corrupted: true },
  ];
  const STATE_FILTER = /corrupted|mirrored|sanctified|fractured/;
  it("no kind of item is left out by itself: query, link and Advanced Trading, whatever the item and the preset", () => {
    for (const item of inEveryState) {
      const found = tradeRows(item, data);
      for (const startTicks of ["settings", "all", "none"] as const)
        for (const preset of ["similar", "exact", "base"] as const) {
          const opts = { ...DEFAULT_TRADE_OPTIONS, startTicks, rarityFilter: "item" as const };
          const picks = presetPicks(found, preset, opts);
          for (const states of [undefined, startStates()]) {
            const query = tradeQuery(found, picks, { ...opts, states }, item);
            expect(JSON.stringify(query)).not.toMatch(STATE_FILTER);
            expect(decodeURIComponent(tradeUrl(query, "Standard"))).not.toMatch(STATE_FILTER);
            const { search } = startFromPriceCheck(item, found, picks, query);
            expect(JSON.stringify([search.filters, buildQuery(search).query.filters])).not.toMatch(STATE_FILTER);
          }
        }
      expect(JSON.stringify(tradeSearch(item, data).query)).not.toMatch(STATE_FILTER);
      expect(JSON.stringify(startFromItem(item, data).search.filters)).not.toMatch(STATE_FILTER);
    }
  });
  it("the user's choice is searched as it is, and the others ask nothing", () => {
    expect(misc({ ...gloves, mirrored: true }, { states: { ...startStates(), mirrored: "false", fractured_item: "true" } })).toEqual({ mirrored: no, fractured_item: yes });
    expect(misc(gem, { states: { ...startStates(), corrupted: "true" } })).toEqual({ gem_level: { min: 13, max: 13 }, corrupted: yes });
  });
  it("uses filters the site has", () => {
    const ids = SECTIONS.find((s) => s.id === "misc_filters")!.filters.map((f) => f.id);
    for (const s of ITEM_STATES) expect(ids).toContain(s.id);
  });
  it("Advanced Trading takes the user's choice from the price check, and a saved trade keeps it", () => {
    const item = { ...gloves, sanctified: true };
    const found = tradeRows(item, data);
    const opts = { ...DEFAULT_TRADE_OPTIONS, states: { ...startStates(), mirrored: "false" as const, sanctified: "true" as const } };
    const picks = presetPicks(found, "similar", opts);
    const { search } = startFromPriceCheck(item, found, picks, tradeQuery(found, picks, opts, item));
    expect(search.filters.misc_filters).toEqual({ mirrored: no, sanctified: yes });
    expect(activeFilters(search).map((a) => a.key)).toContain("misc_filters.mirrored");
    const reopened = (s: typeof search) =>
      openTrade(JSON.parse(JSON.stringify(packTrade({ tab: "items", search: s, exchange: emptyExchange(), league: "" }))), 1, "any")!.form.search.filters.misc_filters ?? {};
    expect(reopened(search)).toEqual({ mirrored: no, sanctified: yes });
    expect(reopened(startFromItem(item, data).search)).toEqual({});
  });
});

describe("enchantments in the price check", () => {
  it("an instilled passive is a row with the site's own choice, in the three languages", () => {
    const p = INSTIL_PASSIVES.find((x) => x.name === "Succour")!;
    for (const line of [`Allocates ${p.name}`, `Attribue ${p.fr}`, `Asigna ${p.es}`]) {
      expect(rowsOf(enchanted([line]))).toMatchObject([{ key: "ench0", label: line, flag: true, target: { kind: "stat", id: `enchant.stat_2954116742|${p.skill}` } }]);
    }
    const amulet = parseItem(distorted)!;
    const found = tradeRows(amulet, data);
    expect(found.unknown).toEqual([]);
    expect(found.rows.filter((r) => r.group === "enchant")).toHaveLength(amulet.enchants.length);
  });
  it("two passives of the same name: either one", () => {
    const item = enchanted(["Allocates Devastation"]);
    const [row] = rowsOf(item);
    expect(row!.target).toEqual({ kind: "stat", id: expect.stringContaining("|"), alts: [expect.stringContaining("|")] });
    const found = tradeRows(item, data);
    const { query } = tradeQuery(found, { ench0: { checked: true } }, DEFAULT_TRADE_OPTIONS, item) as any;
    const either = query.stats[1];
    expect(either).toMatchObject({ type: "count", value: { min: 1 } });
    expect(either.filters.map((f: any) => [f.id, typeof f.value.option])).toEqual(Array(2).fill(["enchant.stat_2954116742", "number"]));
    // And back in Advanced Trading, as rows it knows.
    for (const r of searchFromQuery({ query }).stats[1]!.rows) expect(statText(r.id)).toBe("Allocates Devastation");
  });
  it("every enchantment a Vaal Orb can add is known", () => {
    const ids = new Set(STATS.map((s) => s.id));
    const texts = [...new Set(data.corruptions.map((c) => c.text))];
    expect(texts.length).toBeGreaterThan(80);
    for (const text of texts) {
      const found = tradeRows(enchanted([text]), data);
      expect([text, found.unknown]).toEqual([text, []]);
      for (const r of found.rows.filter((x) => x.group === "enchant" && x.target.kind === "stat"))
        for (const id of [r.target.id, ...(r.target.kind === "stat" ? r.target.alts ?? [] : [])]) expect([text, ids.has(id)]).toEqual([text, true]);
    }
  });
  it("takes the item's own (Local) stat on the item it is local to", () => {
    const id = (item: ParsedItem) => rowsOf(item)[0]!.target.id;
    expect(id(enchanted(["20(15-25)% increased Evasion Rating"]))).toBe("enchant.stat_124859000");
    const bow = parseItem("Item Class: Bows\nRarity: Rare\nX\nShortbow\n--------\nItem Level: 80")!;
    expect(id({ ...bow, enchants: ["7(6-8)% increased Attack Speed"] })).toBe("enchant.stat_210067635");
    expect(id({ ...bow, enchants: ["Bow Attacks fire an additional Arrow"] })).toBe("enchant.stat_3885405204");
  });
  it("reads enchantments, keeps the value, and says what it doesn't know", () => {
    const [row] = rowsOf(enchanted(["+12(10-15)% to Fire Resistance"]));
    expect(row).toMatchObject({ value: 12, target: { id: "enchant.stat_3372524247" } });
    expect(tradeRows(enchanted(["Glows in the dark"]), data).unknown).toContain("Glows in the dark");
  });
  it("Exact ticks all enchantments; Similar skips ones covered by a ticked Total; Base leaves them unticked", () => {
    const found = tradeRows(enchanted(["+12(10-15)% to Fire Resistance"]), data);
    expect(presetPicks(found, "exact", DEFAULT_TRADE_OPTIONS).ench0!.checked).toBe(true);
    // Covered by ticked total to Fire Resistance: not double-ticked on Similar.
    expect(presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS).ench0!.checked).toBe(false);
    expect(presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS).ench0!.min).toBe(12);
    expect(presetPicks(found, "base", DEFAULT_TRADE_OPTIONS).ench0!.checked).toBe(false);
    // Non-total enchantments (e.g. +1 Power Charge) stay ticked on Similar.
    const uniqueEnch = tradeRows(enchanted(["+1 to Maximum Power Charges"]), data);
    expect(presetPicks(uniqueEnch, "similar", DEFAULT_TRADE_OPTIONS).ench0!.checked).toBe(true);
  });
  it("the gear comparison counts each once", () => {
    const here = enchanted(["+10 to maximum Life"]), mine = enchanted([]);
    expect(compareTotals(here, mine, data).find((r) => /Life/.test(r.label))!.diff).toBe(10);
    expect(compareEffects(here, mine, data).filter((e) => /maximum Life/.test(e.line))).toEqual([]);
    expect(compareEffects(enchanted(["Immune to Maim"]), mine, data).map((e) => e.line)).toEqual(["Immune to Maim"]);
  });
});
