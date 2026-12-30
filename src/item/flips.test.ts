import { describe, expect, it } from "vitest";
import { findCurrencyFlips } from "./flips";
import { exchangeMetaId, type ExchangeDigest } from "./exchange-pairs";

const CHAOS = exchangeMetaId("Chaos Orb")!;
const DIV = exchangeMetaId("Divine Orb")!;
const GEM = exchangeMetaId("Uncut Skill Gem (Level 19)")!;
const RIB = exchangeMetaId("Preserved Rib")!;
const AUG = exchangeMetaId("Greater Orb of Augmentation")!;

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
    // Low-volume trap: huge spread but only 8/hr on Divine leg
    [AUG]: [1, 0, 0.05],
  },
  volumes: {
    [CHAOS]: [10000, 0, 500],
    [DIV]: [1200, 600, 0],
    [GEM]: [524, 200, 610],
    [RIB]: [1800, 420, 0],
    [AUG]: [5000, 0, 8],
  },
};

describe("findCurrencyFlips", () => {
  it("finds top flips across both Divine and Chaos targets and filters low-volume traps", () => {
    const res = findCurrencyFlips(sampleDigest, { league: "Conquerors of Wraeclast", minVolume: 50, target: "all" })!;
    expect(res).not.toBeNull();
    expect(res.hasVolumes).toBe(true);
    expect(res.flips.map((f) => f.itemName)).toEqual(["Uncut Skill Gem (Level 19)", "Preserved Rib"]);

    const gem = res.flips[0]!;
    expect(gem.buyUnit).toBe("exalted");
    expect(gem.sellUnit).toBe("divine");
    expect(gem.routeLabel).toBe("Ex → Div");
    expect(gem.lowestLegVolume).toBe(524);
    expect(gem.liquidity).toBe("high");
    expect(gem.playbook.sellQty).toBe(2);
    expect(gem.playbook.itemQty).toBe(23);
    expect(gem.playbook.buyQty).toBe(259);
    expect(gem.playbook.realizedProfitPct).toBeGreaterThan(180);
    expect(gem.playbook.buyStepText).toContain("259 Exalted");
    expect(gem.playbook.sellStepText).toContain("2 Divine");

    const rib = res.flips[1]!;
    expect(rib.buyUnit).toBe("exalted");
    expect(rib.sellUnit).toBe("chaos");
    expect(rib.routeLabel).toBe("Ex → Chaos");
    expect(rib.lowestLegVolume).toBe(420);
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

  it("includes low-volume items when minVolume is lowered and skips reference currencies", () => {
    const res = findCurrencyFlips(sampleDigest, { minVolume: 5 })!;
    expect(res.flips.some((f) => f.itemName === "Greater Orb of Augmentation")).toBe(true);
    expect(res.flips.some((f) => f.itemName === "Divine Orb" || f.itemName === "Chaos Orb" || f.itemName === "Exalted Orb")).toBe(false);
    const aug = res.flips.find((f) => f.itemName === "Greater Orb of Augmentation")!;
    expect(aug.liquidity).toBe("low");
  });

  it("returns null on league mismatch", () => {
    expect(findCurrencyFlips(sampleDigest, { league: "Hardcore" })).toBeNull();
  });
});
