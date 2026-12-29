import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ageWeight,
  bootstrapStability,
  buildModRangeIndex,
  computeGlobalRidgeRanks,
  computeModQuality,
  countExtraSockets,
  deduplicateListings,
  evaluateAlgorithm,
  extractSnapshotEntry,
  knownModKeys,
  modLineText,
  normalizePriceEx,
  parseRateLimitDelay,
  ruleKey,
  scoreBaseline,
  scoreEmpiricalBayes,
  scoreRidgeLogPrice,
  solveLinearSystem,
  spearmanCorrelation,
  splitBySeller,
  stripTradeMarkup,
} from "./meta-weights-lib.mjs";

const modData = JSON.parse(readFileSync(new URL("../src/data/mod-data.json", import.meta.url), "utf8"));
const presets = JSON.parse(readFileSync(new URL("../src/data/stat-presets.json", import.meta.url), "utf8"));

describe("meta-weights-lib", () => {
  it("strips PoE2 Trade2 hyperlink markup and extracts text from Trade2 mod objects", () => {
    expect(stripTradeMarkup("+40% to [Resistances|Lightning Resistance]")).toBe("+40% to Lightning Resistance");
    expect(stripTradeMarkup("99% increased [Evasion] and [EnergyShield|Energy Shield]")).toBe("99% increased Evasion and Energy Shield");
    expect(
      modLineText({
        description: "Gain [Deflect|Deflection Rating] equal to 22% of [Evasion|Evasion Rating]",
        domain: "explicit",
      }),
    ).toBe("Gain Deflection Rating equal to 22% of Evasion Rating");
    expect(ruleKey(modLineText({ description: "+40% to [Resistances|Lightning Resistance]" }))).toBe("#% to lightning resistance");
  });

  it("includes equipment (item), jewel (misc), desecrated, and curated preset keys in knownModKeys", () => {
    const keys = knownModKeys(modData, presets);
    expect(keys.has("# to strength")).toBe(true);
    expect(keys.has("#% increased movement speed")).toBe(true);
    expect(keys.has("# to level of all attack skills")).toBe(true);
    expect([...keys].some((k) => k.includes("minion") || k.includes("rage"))).toBe(true);
  });

  it("aggregates per-slot Ridge scores into slot-normalized global ranks (requiring >= 2 slots)", () => {
    const perSlot = {
      Boots: new Map([
        ["#% increased movement speed", { score: 1.3, count: 30, rank: "S+" }],
        ["#% to chaos resistance", { score: 0.65, count: 20, rank: "S" }],
      ]),
      Helmets: new Map([
        ["#% to chaos resistance", { score: 0.55, count: 16, rank: "S" }],
      ]),
    };
    const global = computeGlobalRidgeRanks(perSlot, { minSlots: 2 });
    expect(global.has("#% increased movement speed")).toBe(false);
    expect(global.get("#% to chaos resistance").rank).toBe("S");
    expect(global.get("#% to chaos resistance").slots).toBe(2);
  });

  it("computes continuous roll quality from mod-data.json ranges", () => {
    const rangeIndex = buildModRangeIndex(modData);
    const key = ruleKey("+35 to Strength");
    const highQ = computeModQuality("+35 to Strength", key, rangeIndex);
    const lowQ = computeModQuality("+6 to Strength", key, rangeIndex);
    expect(highQ).toBeGreaterThan(0.85);
    expect(lowQ).toBeLessThan(0.4);
    expect(highQ).toBeGreaterThan(lowQ);
  });

  it("parses GGG rate-limit headers for steady pacing, near-limit backoff, and active penalties", () => {
    const headers = (rules, state) =>
      new Map([
        ["x-rate-limit-ip", rules],
        ["x-rate-limit-ip-state", state],
      ]);

    const steady = parseRateLimitDelay(headers("12:4:60", "2:4:0"), 2000);
    expect(steady).toBeGreaterThanOrEqual(450);
    expect(steady).toBeLessThan(1200);

    const nearLimit = parseRateLimitDelay(headers("5:10:60", "4:10:0"), 2000);
    expect(nearLimit).toBeGreaterThanOrEqual(3500);

    const penalized = parseRateLimitDelay(headers("5:10:60", "5:10:12"), 2000);
    expect(penalized).toBe(13000);
  });

  it("deduplicates repeat sellers per band and drops duplicate mod fingerprints", () => {
    const entries = [
      { id: "1", band: "high", account: "fixer", indexed: "2026-12-28T10:00:00Z", mods: ["+30 to Strength"] },
      { id: "2", band: "high", account: "fixer", indexed: "2026-12-28T11:00:00Z", mods: ["+35 to Strength"] },
      { id: "3", band: "high", account: "fixer", indexed: "2026-12-28T12:00:00Z", mods: ["+40 to Strength", "+50 to Maximum Life"] },
      { id: "4", band: "high", account: "fixer", indexed: "2026-12-28T09:00:00Z", mods: ["+20 to Dexterity"] },
      { id: "5", band: "high", account: "other", indexed: "2026-12-28T08:00:00Z", mods: ["+20 to Dexterity"] },
    ];
    const deduped = deduplicateListings(entries, { maxPerAccount: 2 });
    const fixerEntries = deduped.filter((e) => e.account === "fixer");
    expect(fixerEntries).toHaveLength(2);
    expect(fixerEntries[0].id).toBe("3"); // newest kept first
    expect(deduped.some((e) => e.account === "other")).toBe(true);
  });

  it("applies exponential staleness decay via ageWeight", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    expect(ageWeight("2026-12-28T12:00:00Z", now, 4)).toBeCloseTo(1.0, 4);
    expect(ageWeight("2026-12-24T12:00:00Z", now, 4)).toBeCloseTo(0.5, 4);
    expect(ageWeight("2026-11-01T12:00:00Z", now, 4)).toBe(0.1);
  });

  it("extracts listing metadata, normalized price, and extra sockets", () => {
    const raw = {
      id: "abc",
      listing: {
        indexed: "2026-12-28T10:00:00Z",
        account: { name: "seller1" },
        price: { amount: 3, currency: "divine" },
      },
      item: {
        ilvl: 82,
        baseType: "Expert Silk Slippers",
        sockets: [{}, {}],
        explicitMods: ["35% increased Movement Speed", "+40 to Maximum Life"],
      },
    };
    const entry = extractSnapshotEntry(raw, "Boots", "high");
    expect(entry.priceEx).toBe(360);
    expect(entry.extraSockets).toBe(1);
    expect(entry.ilvl).toBe(82);
    expect(countExtraSockets({ sockets: [{}, {}, {}] }, "Body Armours")).toBe(1);
    expect(normalizePriceEx({ amount: 0, currency: "divine" })).toBeNull();
  });

  it("splits train/test without leaking any seller account across splits", () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      band: i < 20 ? "high" : "mid",
      account: `acct_${i % 10}`,
      priceEx: i < 20 ? 300 : 10,
      mods: [],
    }));
    const { train, test } = splitBySeller(entries, { trainRatio: 0.6, seed: 42 });
    const trainAccts = new Set(train.map((e) => e.account));
    const testAccts = new Set(test.map((e) => e.account));
    for (const a of trainAccts) {
      expect(testAccts.has(a)).toBe(false);
    }
    expect(train.length).toBeGreaterThan(10);
    expect(test.length).toBeGreaterThan(10);
  });

  it("solves dense linear systems accurately", () => {
    const x = solveLinearSystem(
      [
        [4, 1],
        [1, 3],
      ],
      [9, 7],
    );
    expect(x[0]).toBeCloseTo(20 / 11, 6);
    expect(x[1]).toBeCloseTo(19 / 11, 6);
  });

  it("identifies true price drivers and controls for extra_sockets confounding in Ridge", () => {
    const known = new Set([
      "#% increased movement speed",
      "#% to chaos resistance",
      "# to maximum life",
      "# to accuracy rating",
    ]);
    const rangeIndex = new Map([
      ["#% increased movement speed", { min: 10, max: 35, avgMin: 10, avgMax: 35, tiers: 5 }],
      ["#% to chaos resistance", { min: 7, max: 27, avgMin: 7, avgMax: 27, tiers: 5 }],
      ["# to maximum life", { min: 10, max: 120, avgMin: 10, avgMax: 120, tiers: 8 }],
      ["# to accuracy rating", { min: 10, max: 200, avgMin: 10, avgMax: 200, tiers: 5 }],
    ]);

    const nowIso = "2026-12-28T12:00:00Z";
    const entries = [];
    for (let i = 0; i < 60; i++) {
      const hasMs = i % 2 === 0;
      const hasChaos = i % 3 === 0;
      const hasExtraSocket = i < 20;
      const hasFiller = i % 5 === 0;
      const mods = [];
      let logP = Math.log(10);
      if (hasMs) {
        mods.push("35% increased Movement Speed");
        logP += 1.6;
      }
      if (hasChaos) {
        mods.push("+25% to Chaos Resistance");
        logP += 0.9;
      }
      if (hasExtraSocket) {
        logP += 1.4;
      }
      if (hasFiller) {
        mods.push("+20 to Accuracy Rating");
      }
      mods.push("+60 to Maximum Life");
      const priceEx = Math.exp(logP);
      entries.push({
        id: `e${i}`,
        band: priceEx >= 60 ? "high" : "mid",
        account: `seller_${i}`,
        indexed: nowIso,
        priceEx,
        ilvl: 80 + (i % 3),
        extraSockets: hasExtraSocket ? 1 : 0,
        mods,
      });
    }

    const ridge = scoreRidgeLogPrice(entries, known, rangeIndex, { nowMs: Date.parse(nowIso) });
    const eb = scoreEmpiricalBayes(entries, known, rangeIndex, { nowMs: Date.parse(nowIso) });
    const base = scoreBaseline(entries, known);

    expect(ridge.get("#% increased movement speed").score).toBeGreaterThan(
      ridge.get("#% to chaos resistance").score,
    );
    expect(ridge.get("#% increased movement speed").rank).toBe("S+");
    expect(ridge.get("# to accuracy rating").rank).toBeNull();
    expect(eb.get("#% increased movement speed").score).toBeGreaterThan(0.5);
    expect(base.size).toBeGreaterThan(0);

    const { train, test } = splitBySeller(entries, { trainRatio: 0.6, seed: 7 });
    const ev = evaluateAlgorithm(train, test, scoreRidgeLogPrice, known, rangeIndex);
    expect(ev.spearman).toBeGreaterThan(0.6);
    expect(ev.auc).toBeGreaterThan(0.7);

    const stab = bootstrapStability(entries, scoreRidgeLogPrice, known, rangeIndex, { rounds: 5, seed: 7 });
    expect(stab).toBeGreaterThan(0.5);
    expect(spearmanCorrelation([1, 2, 3, 4], [1, 2, 3, 4])).toBeCloseTo(1, 6);
  });
});
