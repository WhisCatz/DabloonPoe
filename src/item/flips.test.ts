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

const sampleDigest: ExchangeDigest = {
  league: "Conquerors of Wraeclast",
  hour: 1_767_052_800,
  rates: {
    // 1 Chaos = 5 Ex, 1 Divine = 373 Ex (so 1 Div = 74.6 Chaos)
    [CHAOS]: [5, 0, 1 / 74.6],
    [DIV]: [373, 74.6, 0],
    // Uncut Skill Gem (Level 19): buy at 11.28 Ex, sell at 0.0859 Div (~32.04 Ex -> ~184% profit)
    [GEM]: [11.28, 3.0, 0.0859],
    // Preserved Rib: buy at 10 Ex, sell at 4 Chaos (20 Ex -> +100% profit into Chaos!)
    [RIB]: [10, 4, 0],
    // Low-volume trap: only 8/hr on Divine leg
    [AUG]: [1, 0, 0.05],
    // No-stock + fat-finger outlier (+4157% on Omen of the Liege, 0 resting Divine stock)
    [LIEGE]: [0.54, 0.022, 0.065],
    // Tiny Divine volume / high Fill Risk + huge stack trap (300 Lesser Jeweller's for 2 Div)
    [JEWELLER]: [0.5, 0, 0.004],
  },
  volumes: {
    [CHAOS]: [10000, 0, 500],
    [DIV]: [1200, 600, 0],
    [GEM]: [524, 200, 610],
    [RIB]: [1800, 420, 0],
    [AUG]: [5000, 0, 8],
    [LIEGE]: [900, 500, 185],
    [JEWELLER]: [1200, 0, 300],
  },
  unit_volumes: {
    [CHAOS]: [50000, 0, 7],
    [DIV]: [447600, 44760, 0],
    [GEM]: [5911, 600, 52],
    [RIB]: [18000, 1680, 0],
    [AUG]: [5000, 0, 1],
    [LIEGE]: [486, 11, 12],
    [JEWELLER]: [600, 0, 2],
  },
  unit_stocks: {
    [CHAOS]: [4000, 0, 50],
    [DIV]: [50000, 4000, 0],
    [GEM]: [800, 120, 18],
    [RIB]: [2000, 320, 0],
    [AUG]: [1000, 0, 1],
    [LIEGE]: [200, 50, 0], // No Stock on Divine leg
    [JEWELLER]: [400, 0, 2],
  },
  item_stocks: {
    [CHAOS]: [800, 0, 200],
    [DIV]: [120, 80, 0],
    [GEM]: [140, 60, 90],
    [RIB]: [300, 110, 0],
    [AUG]: [900, 0, 20],
    [LIEGE]: [300, 200, 0],
    [JEWELLER]: [500, 0, 100],
  },
};

describe("findCurrencyFlips", () => {
  it("finds top fillable flips across Divine and Chaos and filters No-Stock, fat-finger, and tiny-volume traps", () => {
    const res = findCurrencyFlips(sampleDigest, { league: "Conquerors of Wraeclast", minVolume: 50, target: "all" })!;
    expect(res).not.toBeNull();
    expect(res.hasVolumes).toBe(true);
    expect(res.hasStocks).toBe(true);
    expect(res.flips.map((f) => f.itemName)).toEqual(["Uncut Skill Gem (Level 19)", "Preserved Rib"]);

    const gem = res.flips[0]!;
    expect(gem.buyUnit).toBe("exalted");
    expect(gem.sellUnit).toBe("divine");
    expect(gem.routeLabel).toBe("Ex → Div");
    expect(gem.lowestLegVolume).toBe(524);
    expect(gem.sellUnitVolume).toBe(52);
    expect(gem.fillRisk).toBe("low");
    expect(gem.fillRiskPct).toBe(6); // 3 / 52 = 5.77% -> 6%
    expect(gem.fillRiskText).toBe("Low (6%)");
    expect(gem.liquidity).toBe("high");
    expect(gem.playbook.sellQty).toBe(3);
    expect(gem.playbook.itemQty).toBe(35);
    expect(gem.playbook.buyQty).toBe(395);
    expect(gem.playbook.realizedProfitPct).toBeGreaterThan(180);

    const rib = res.flips[1]!;
    expect(rib.buyUnit).toBe("exalted");
    expect(rib.sellUnit).toBe("chaos");
    expect(rib.routeLabel).toBe("Ex → Chaos");
    expect(rib.lowestLegVolume).toBe(420);
    expect(rib.fillRisk).toBe("low");
    expect(rib.playbook.realizedProfitPct).toBeGreaterThan(95);
    expect(rib.playbook.netProfitText).toContain("Chaos");
  });

  it("supports filtering strictly to Divine or Chaos target routes", () => {
    const divOnly = findCurrencyFlips(sampleDigest, { target: "divine", minVolume: 50 })!;
    expect(divOnly.flips.map((f) => f.itemName)).toEqual(["Uncut Skill Gem (Level 19)"]);

    const chaosOnly = findCurrencyFlips(sampleDigest, { target: "chaos", minVolume: 50 })!;
    expect(chaosOnly.flips.map((f) => f.itemName)).toEqual(["Preserved Rib", "Uncut Skill Gem (Level 19)"]);
    expect(chaosOnly.flips.every((f) => f.sellUnit === "chaos")).toBe(true);
  });

  it("rejects No-Stock ghost pairs and high-Fill-Risk / fat-finger outliers even at low minVolume", () => {
    const res = findCurrencyFlips(sampleDigest, { minVolume: 5 })!;
    expect(res.flips.some((f) => f.itemName === "Omen of the Liege")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Lesser Jeweller's Orb")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Greater Orb of Augmentation")).toBe(false);
    expect(res.flips.some((f) => f.itemName === "Divine Orb" || f.itemName === "Chaos Orb" || f.itemName === "Exalted Orb")).toBe(false);
  });

  it("returns null on league mismatch", () => {
    expect(findCurrencyFlips(sampleDigest, { league: "Hardcore" })).toBeNull();
  });
});
