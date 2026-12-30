import { describe, expect, it } from "vitest";
import { compareExchangePairs, exchangeMetaId, formatExchangeRate, type ExchangeDigest } from "./exchange-pairs";

const EX_META = "Metadata/Items/Currency/CurrencyAddModToRare";
const CHAOS_META = "Metadata/Items/Currency/CurrencyRerollRare";
const DIV_META = "Metadata/Items/Currency/CurrencyModValues";

describe("GGG Currency Exchange direct-pair comparison", () => {
  const sample: ExchangeDigest = {
    league: "Conquerors of Wraeclast",
    hour: 1_767_052_800,
    rates: {
      // 1 Divine trades directly for 314 Exalted or 100 Chaos
      [DIV_META]: [314, 100, 0],
      // 1 Chaos trades directly for 3.1 Exalted (so 100 Chaos = 310 Exalted eq -> saves 4 Exalted buying Div with Chaos!)
      [CHAOS_META]: [3.1, 0, 1 / 100],
      [EX_META]: [0, 1 / 3.1, 1 / 314],
    },
  };

  it("identifies cheapest buy currency and highest sell currency across direct pairs", () => {
    const cmp = compareExchangePairs(sample, "Divine Orb", "Conquerors of Wraeclast")!;
    expect(cmp).not.toBeNull();
    expect(cmp.rows.map((r) => r.unit)).toEqual(["exalted", "chaos"]);
    expect(cmp.bestBuy?.unit).toBe("chaos");
    expect(cmp.bestSell?.unit).toBe("exalted");
    expect(cmp.spreadEx).toBeCloseTo(4, 5);
    expect(cmp.spreadText).toBe("4 ex");
    expect(cmp.spreadFullText).toBe("4 Exalted");
  });

  it("does not flag noise spreads below 0.5%", () => {
    const flat: ExchangeDigest = {
      league: "Standard",
      hour: 1_767_052_800,
      rates: {
        [DIV_META]: [310, 100, 0],
        [CHAOS_META]: [3.1, 0, 1 / 100],
      },
    };
    const cmp = compareExchangePairs(flat, "Divine Orb", "Standard")!;
    expect(cmp.bestBuy).toBeUndefined();
    expect(cmp.bestSell).toBeUndefined();
    expect(cmp.spreadText).toBeUndefined();
    expect(cmp.spreadFullText).toBeUndefined();
  });

  it("returns null on league mismatch or unmapped items", () => {
    expect(compareExchangePairs(sample, "Divine Orb", "Hardcore")).toBeNull();
    expect(compareExchangePairs(sample, "Nonexistent Relic", "Conquerors of Wraeclast")).toBeNull();
    expect(exchangeMetaId("Divine Orb")).toBe(DIV_META);
    expect(formatExchangeRate(314.4)).toBe("314");
    expect(formatExchangeRate(14.8)).toBe("14.8");
  });
});
