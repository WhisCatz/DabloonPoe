import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import tradeData from "../data/trade-data.json";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import { startFromItem, startFromPriceCheck } from "./advanced-trade";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeQuery, tradeRows, type Preset, type TradeOptions } from "./trade";

const data = modData as unknown as ModData;
const boots = { ...parseItem(rareBoots)!, augmentSockets: 2 };
const found = tradeRows(boots, data);
const sockets = found.rows.filter((r) => r.group === "socket");
const equipment = (picks: ReturnType<typeof presetPicks>) => (tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, boots) as any).query.filters.equipment_filters?.filters ?? {};

describe("the item's sockets in the price check", () => {
  it("are shown with the site's own two filters", () => {
    expect(sockets.map((r) => [r.target.id, r.value])).toEqual([["total_augment_sockets", 2], ["rune_sockets", 2]]);
    const site = JSON.stringify(tradeData);
    for (const r of sockets) expect(site).toContain(`"${r.target.id}"`);
    expect(tradeRows({ ...boots, augmentSockets: undefined }, data).rows.some((r) => r.group === "socket")).toBe(false);
  });
  it("leaves ordinary sockets unticked, and auto-ticks exceptional augmentable sockets except in Base or startTicks=none", () => {
    const ordinaryFound = tradeRows(parseItem(rareBoots)!, data);
    const ordinarySockets = ordinaryFound.rows.filter((r) => r.group === "socket");
    for (const preset of ["similar", "exact", "base"] as Preset[])
      for (const startTicks of ["settings", "all", "none"] as TradeOptions["startTicks"][]) {
        const ordPicks = presetPicks(ordinaryFound, preset, { ...DEFAULT_TRADE_OPTIONS, startTicks });
        expect(ordinarySockets.map((r) => ordPicks[r.key])).toEqual([{ checked: false, min: 1 }, { checked: false, min: 1 }]);
        const excPicks = presetPicks(found, preset, { ...DEFAULT_TRADE_OPTIONS, startTicks });
        const expectExceptionalTick = preset !== "base" && startTicks !== "none";
        expect(sockets.map((r) => excPicks[r.key])).toEqual([
          { checked: false, min: 2 },
          { checked: expectExceptionalTick, min: 2 },
        ]);
      }
  });
  it("are searched once ticked, with the bounds typed", () => {
    const picks = presetPicks(found, "base", DEFAULT_TRADE_OPTIONS);
    expect(equipment(picks)).toEqual({});
    picks["s-total_augment_sockets"] = { checked: true, min: 1, max: 2 };
    expect(equipment(picks)).toEqual({ total_augment_sockets: { min: 1, max: 2 } });
  });
  it("the same value is offered in Advanced Trading, and a ticked one goes there", () => {
    const ordinaryStart = startFromItem(parseItem(rareBoots)!, data);
    expect(JSON.stringify(ordinaryStart.search)).not.toContain("_sockets");
    const start = startFromItem(boots, data);
    expect([start.hints["equipment_filters.total_augment_sockets"], start.hints["equipment_filters.rune_sockets"]]).toEqual([2, 2]);
    expect(JSON.stringify(start.search)).toContain("rune_sockets");
    const picks = presetPicks(found, "base", DEFAULT_TRADE_OPTIONS);
    picks["s-rune_sockets"] = { checked: true, min: 2 };
    expect(JSON.stringify(startFromPriceCheck(boots, found, picks, tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, boots)).search)).toContain("rune_sockets");
  });
});
