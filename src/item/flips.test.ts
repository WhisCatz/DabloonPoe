import { describe, expect, it } from "vitest";
import { findCurrencyFlips } from "./flips";
import { exchangeMetaId, type ExchangeDigest } from "./exchange-pairs";

const CHAOS = exchangeMetaId("Chaos Orb")!;
const DIV = exchangeMetaId("Divine Orb")!;
const GEM = exchangeMetaId("Uncut Skill Gem (Level 19)")!;
const RIB = exchangeMetaId("Preserved Rib")!;
const AUG = exchangeMetaId("Greater Orb of Augmentation")!;
const LIEGE = exchangeMetaId("Omen of the Liege")!;
const JEWELLER = exchangeMetaId("Lesser Jeweller's Orb")!;
const HASTE = exchangeMetaId("Perfect Essence of Haste")!;
const ARTIFICER = exchangeMetaId("Artificer's Orb")!;

const sampleDigest: ExchangeDigest = {
  league: "Conquerors of Wraeclast",
  hour: 1_767_052_800,
  rates: {
    // 1 Chaos = 5 Ex, 1 Divine = 373 Ex (so 1 Div = 74.6 Chaos)
    [CHAOS]: [5, 0, 1 / 74.6],
    [DIV]: [373, 74.6, 0],
    // Uncut Skill Gem (Level 19): buy VWAP 18 Ex, sell VWAP 0.0859 Div (~32.04 Ex -> ~78% max / ~50% fast)
    [GEM]: [18, 4.5, 0.0859],
    // Preserved Rib: buy VWAP 10 Ex, sell VWAP 3.4 Chaos (17 Ex -> +70% max / ~+50% fast)
    [RIB]: [10, 3.4, 0],
    // Perfect Essence of Haste: buy VWAP 22 Ex (wide-ish normal band 20..30), sell VWAP 0.10 Div (~37.3 Ex)
    [HASTE]: [22, 0, 0.1],
    // Artificer's Orb: distorted fat-finger leg (high/low = 10x -> rejected by spread sanity check)
    [ARTIFICER]: [2, 0, 0.01],
    // Low-volume trap: only 8/hr on Divine leg
    [AUG]: [1, 0, 0.05],
    // No-stock + fat-finger outlier (+4157% on Omen of the Liege, 0 resting Divine stock)
    [LIEGE]: [0.54, 0.022, 0.065],
    // Tiny Divine volume / high Fill Risk + huge stack trap (300 Lesser Jeweller's for 2 Div)
    [JEWELLER]: [0.5, 0, 0.004],
  },
  low_rates: {
    [CHAOS]: [4.8, 0, 1 / 76],
    [DIV]: [368, 73, 0],
    [GEM]: [16, 4.0, 0.075],
    [RIB]: [9.2, 3.1, 0],
    [HASTE]: [20, 0, 0.088],
    [ARTIFICER]: [1, 0, 0.002],
  },
  high_rates: {
    [CHAOS]: [5.2, 0, 1 / 73],
    [DIV]: [378, 76, 0],
    [GEM]: [21, 5.0, 0.095],
    [RIB]: [11, 3.7, 0],
    [HASTE]: [30, 0, 0.11],
    [ARTIFICER]: [10, 0, 0.02], // 10x spread distortion -> rejected
  },
  volumes: {
    [CHAOS]: [10000, 0, 500],
    [DIV]: [1200, 600, 0],
    [GEM]: [524, 200, 610],
    [RIB]: [1800, 420, 0],
    [HASTE]: [180, 0, 120],
    [ARTIFICER]: [7000, 0, 7000],
    [AUG]: [5000, 0, 8],
    [LIEGE]: [900, 500, 185],
    [JEWELLER]: [1200, 0, 300],
  },
  unit_volumes: {
    [CHAOS]: [50000, 0, 7],
    [DIV]: [447600, 44760, 0],
    [GEM]: [9432, 900, 52],
    [RIB]: [18000, 1428, 0],
    [HASTE]: [3960, 0, 12],
    [ARTIFICER]: [14000, 0, 70],
    [AUG]: [5000, 0, 1],
    [LIEGE]: [486, 11, 12],
    [JEWELLER]: [600, 0, 2],
  },
  unit_stocks: {
    [CHAOS]: [4000, 0, 50],
    [DIV]: [50000, 4000, 0],
    [GEM]: [800, 120, 18],
    [RIB]: [2000, 320, 0],
    [HASTE]: [1200, 0, 10],
    [ARTIFICER]: [5000, 0, 40],
    [AUG]: [1000, 0, 1],
    [LIEGE]: [200, 50, 0], // No Stock on Divine leg
    [JEWELLER]: [400, 0, 2],
  },
  item_stocks: {
    [CHAOS]: [800, 0, 200],
    [DIV]: [120, 80, 0],
    [GEM]: [140, 60, 90],
    [RIB]: [300, 110, 0],
    [HASTE]: [150, 0, 80],
    [ARTIFICER]: [2000, 0, 2000],
    [AUG]: [900, 0, 20],
    [LIEGE]: [300, 200, 0],
    [JEWELLER]: [500, 0, 100],
  },
};

describe("findCurrencyFlips", () => {
  it("uses Fast Fill by default, filters distorted/No-Stock/tiny-volume traps, and formats Faustus I Want/I Have playbooks", () => {
    const nowMs = (sampleDigest.hour + 3600 + 45 * 60) * 1000;
    const res = findCurrencyFlips(sampleDigest, {
      league: "Conquerors of Wraeclast",
      minVolume: 50,
      target: "all",
      nowMs,
    })!;
    expect(res).not.toBeNull();
    expect(res.mode).toBe("fast");
    expect(res.ageLabel).toBe("~45m ago");
    expect(res.hasVolumes).toBe(true);
    expect(res.hasStocks).toBe(true);
    expect(res.hasRatioBounds).toBe(true);
    expect(res.flips.map((f) => f.itemName)).toEqual([
      "Uncut Skill Gem (Level 19)",
      "Preserved Rib",
      "Perfect Essence of Haste",
    ]);
    // Artificer's Orb has a 10x hourly ratio distortion and must be rejected.
    expect(res.flips.some((f) => f.itemName === "Artificer's Orb")).toBe(false);

    const gem = res.flips[0]!;
    expect(gem.buyUnit).toBe("exalted");
    expect(gem.sellUnit).toBe("divine");
    expect(gem.routeLabel).toBe("Ex → Div");
    // Fast Fill nudges buy above VWAP (18 -> ~19.05) and sell below VWAP (0.0859 -> ~0.0821).
    expect(gem.buyRate).toBeGreaterThan(18);
    expect(gem.sellRate).toBeLessThan(0.0859);
    expect(gem.playbook.buyStepText).toMatch(/^I Want: \d+ Uncut Skill Gem \(Level 19\) · I Have: \d+ Exalted$/);
    expect(gem.playbook.sellStepText).toMatch(/^I Want: \d+ Divine · I Have: \d+ Uncut Skill Gem \(Level 19\)$/);
    expect(gem.playbook.breakEvenBuyRate).toBeGreaterThan(gem.buyRate);
    expect(gem.playbook.breakEvenBuyText).toContain("Exalted");
  });

  it("Max Profit mode uses full VWAP rates and yields higher profit % than Fast Fill", () => {
    const fast = findCurrencyFlips(sampleDigest, { mode: "fast", minVolume: 50 })!;
    const max = findCurrencyFlips(sampleDigest, { mode: "max", minVolume: 50 })!;
    const fastHaste = fast.flips.find((f) => f.itemName === "Perfect Essence of Haste")!;
    const maxHaste = max.flips.find((f) => f.itemName === "Perfect Essence of Haste")!;

    expect(maxHaste.buyRate).toBeCloseTo(22, 6);
    expect(maxHaste.sellRate).toBeCloseTo(0.1, 6);
    expect(fastHaste.buyRate).toBeGreaterThan(maxHaste.buyRate);
    expect(fastHaste.sellRate).toBeLessThan(maxHaste.sellRate);
    expect(maxHaste.playbook.realizedProfitPct).toBeGreaterThan(fastHaste.playbook.realizedProfitPct);
  });

  it("flags items whose live poe.ninja reference price moved >30% above suggested buy price", () => {
    const res = findCurrencyFlips(sampleDigest, {
      mode: "fast",
      minVolume: 50,
      referencePrices: {
        "Perfect Essence of Haste": 34, // Live ask is 34 Ex vs ~24.8 Ex suggested buy (>30% higher)
        "Preserved Rib": 11, // Close to suggested buy (~10.35 Ex) -> not flagged
      },
    })!;
    const haste = res.flips.find((f) => f.itemName === "Perfect Essence of Haste")!;
    const rib = res.flips.find((f) => f.itemName === "Preserved Rib")!;
    expect(haste.priceMoved).toBe(true);
    expect(haste.referenceBuyText).toBe("poe.ninja ≈ 34 Exalted");
    expect(rib.priceMoved).toBe(false);
  });

  it("supports filtering strictly to Divine or Chaos target routes", () => {
    const divOnly = findCurrencyFlips(sampleDigest, { target: "divine", minVolume: 50 })!;
    expect(divOnly.flips.every((f) => f.sellUnit === "divine")).toBe(true);
    expect(divOnly.flips.map((f) => f.itemName)).toEqual([
      "Uncut Skill Gem (Level 19)",
      "Perfect Essence of Haste",
    ]);

    const chaosOnly = findCurrencyFlips(sampleDigest, { target: "chaos", minVolume: 50 })!;
    expect(chaosOnly.flips.every((f) => f.sellUnit === "chaos")).toBe(true);
    expect(chaosOnly.flips.map((f) => f.itemName)).toContain("Preserved Rib");
  });

  it("rejects No-Stock ghost pairs and high-Fill-Risk / fat-finger outliers even at low minVolume", () => {
    const res = findCurrencyFlips(sampleDigest, { minVolume: 5 })!;
    expect(res.flips.some((f) => f.itemName === "Omen of the Liege")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Lesser Jeweller's Orb")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Greater Orb of Augmentation")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Artificer's Orb")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Divine Orb" || f.itemName === "Chaos Orb" || f.itemName === "Exalted Orb")).toBe(false);
  });

  it("returns null on league mismatch", () => {
    expect(findCurrencyFlips(sampleDigest, { league: "Hardcore" })).toBeNull();
  });
});
