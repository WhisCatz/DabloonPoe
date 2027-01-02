import { describe, expect, it } from "vitest";
import { convertPrice, createSearchCache, estimateBallpark, primaryItemMetric, primaryListingMetric, relaxPicks, type RateSnapshot } from "./ballpark";
import type { Listing } from "./trade-listing";
import type { ListingItem } from "./listing-item";
import type { ParsedItem } from "./parser";
import type { Picks, TradeRows } from "./trade";

const listing = (amount: number, currency: string): Listing => ({
  id: `${amount}-${currency}`,
  amount,
  currency,
  seller: "Seller",
  account: "Seller#1",
  indexed: "2026-12-23T00:00:00Z",
});

const snapshot: RateSnapshot = {
  values: { "Divine Orb": 1, "Chaos Orb": 0.05, "Exalted Orb": 0.01 },
  units: { divine: 1, chaos: 0.05, exalted: 0.01 },
};

describe("estimateBallpark", () => {
  it("returns high reliability, trimmed IQR, and median for tight mid-tier listings", () => {
    const listings = [2, 5, 8, 8, 9, 10, 11, 12, 13, 14].map((n) => listing(n, "chaos"));
    const est = estimateBallpark(listings, snapshot, 372)!;
    expect(est.count).toBe(10);
    expect(est.lowSample).toBe(false);
    expect(est.range).toBe("8–11 Chaos");
    expect(est.median).toBe("9.5 Chaos");
    expect(est.reliability).toBe("high");
  });

  it("ignores extreme low and high outliers when 5+ listings exist", () => {
    const listings = [
      listing(1, "exalted"),
      listing(4, "divine"),
      listing(5, "divine"),
      listing(6, "divine"),
      listing(8, "divine"),
      listing(300, "divine"),
    ];
    const est = estimateBallpark(listings, snapshot, 20)!;
    expect(est.range).toBe("4.8–6.5 Divine");
    expect(est.median).toBe("5.5 Divine");
    expect(est.reliability).toBe("high");
  });

  it("rates low reliability when fewer than 4 listings or huge price spread", () => {
    const few = estimateBallpark([listing(4, "divine"), listing(8, "divine")], snapshot, 2)!;
    expect(few.lowSample).toBe(true);
    expect(few.reliability).toBe("low");

    const wide = estimateBallpark([4, 8, 75, 300].map((n) => listing(n, "divine")), snapshot, 4)!;
    expect(wide.reliability).toBe("low");
  });

  it("falls back to most common currency when poe.ninja snapshot is missing", () => {
    const est = estimateBallpark([listing(5, "exalted"), listing(7, "exalted"), listing(9, "exalted")], null)!;
    expect(est.range).toBe("6–8 Exalted");
    expect(est.median).toBe("7 Exalted");
  });

  it("keeps the dominant listing currency (e.g. Regal) when listings are overwhelmingly in one currency", () => {
    const regalSnapshot: RateSnapshot = {
      values: { "Divine Orb": 1, "Chaos Orb": 0.05, "Exalted Orb": 0.01, "Regal Orb": 0.008 },
      units: { divine: 1, chaos: 0.05, exalted: 0.01 },
    };
    const est = estimateBallpark(Array.from({ length: 10 }, () => listing(1, "regal")), regalSnapshot, 100)!;
    expect(est.median).toBe("1 Regal");
    expect(est.range).toBe("1 Regal");
  });

  it("computes Exalted, Chaos, and Annulment conversions for hover tooltip", () => {
    const convSnapshot: RateSnapshot = {
      values: { "Divine Orb": 1, "Chaos Orb": 0.05, "Exalted Orb": 0.005, "Orb of Annulment": 0.25 },
      units: { divine: 1, chaos: 0.05, exalted: 0.005 },
    };
    const est = estimateBallpark(Array.from({ length: 6 }, () => listing(10, "divine")), convSnapshot, 50)!;
    expect(est.medianAmount).toBe("10");
    expect(est.medianCurrency).toBe("divine");
    expect(est.conversions).toEqual([
      { currency: "exalted", amount: "2K" },
      { currency: "chaos", amount: "200" },
      { currency: "annul", amount: "40" },
    ]);
  });

  it("weights Estimated Value toward listings with similar Gear Score", () => {
    const listings = [
      listing(4, "chaos"),
      listing(7, "chaos"),
      listing(9, "chaos"),
      listing(10, "chaos"),
      listing(12, "chaos"),
      listing(15, "chaos"),
      listing(1, "divine"),
      listing(1, "divine"),
      listing(1, "divine"),
      listing(2, "divine"),
    ];
    const scores = [530, 530, 520, 580, 510, 610, 590, 550, 620, 650];
    const unweighted = estimateBallpark(listings, snapshot, 25)!;
    const weighted = estimateBallpark(listings, snapshot, 25, { ownScore: 490, listingScores: scores })!;
    expect(weighted.scoreWeighted).toBe(true);
    expect(Number(weighted.medianAmount)).toBeLessThan(Number(unweighted.medianAmount));
  });

  it("weights down higher-tier Divine clusters on matched mods and flags higher-tier skew", () => {
    const cheap = (indexed: string): Listing => ({
      ...listing(1, "chaos"),
      indexed,
      item: {
        name: "",
        base: "Galvanic Wand",
        rarity: "Magic",
        corrupted: false,
        properties: [],
        sections: [{ kind: "explicit", lines: [{ text: "+1 to Level of all Spell Skills", tier: "P3" }, { text: "26% increased Cast Speed", tier: "S2" }] }],
      },
    });
    const better = (amount: number, indexed: string): Listing => ({
      ...listing(amount, "divine"),
      indexed,
      item: {
        name: "",
        base: "Galvanic Wand",
        rarity: "Magic",
        corrupted: false,
        properties: [],
        sections: [{ kind: "explicit", lines: [{ text: "+2 to Level of all Spell Skills", tier: "P2" }, { text: "29% increased Cast Speed", tier: "S1" }] }],
      },
    });
    const now = Date.parse("2026-12-29T00:00:00Z");
    const listings = [
      cheap("2026-12-28T12:00:00Z"),
      cheap("2026-12-23T00:00:00Z"),
      ...Array.from({ length: 10 }, (_, i) => better(i < 4 ? 1 : 2, "2026-12-26T00:00:00Z")),
    ];
    const scores = [340, 340, 380, 380, 380, 380, 360, 360, 360, 380, 380, 380];
    const est = estimateBallpark(listings, snapshot, 18, {
      ownScore: 320,
      listingScores: scores,
      ownModTiers: { "+# to level of all spell skills": 3, "#% increased cast speed": 3 },
      nowMs: now,
    })!;
    expect(est.median).toBe("1 Chaos");
    expect(est.note).toBe("higher-tier");
  });

  it("caps estimate at dominance ceiling when multiple equal/better listings sit far cheaper", () => {
    const listings = [
      listing(1, "chaos"),
      listing(1, "chaos"),
      ...Array.from({ length: 12 }, () => listing(2, "divine")),
    ];
    const scores = [340, 340, ...Array.from({ length: 12 }, () => 350)];
    const est = estimateBallpark(listings, snapshot, 14, {
      ownScore: 320,
      listingScores: scores,
    })!;
    expect(est.median).toBe("1 Chaos");
    expect(est.note).toBe("upper-bound");
  });

  it("flags higher-tier skew when most listings are strictly higher score/tier", () => {
    const listings = [2, 2, 3, 3, 4].map((n) => listing(n, "divine"));
    const est = estimateBallpark(listings, snapshot, 12, {
      ownScore: 300,
      listingScores: [360, 370, 380, 390, 400],
    })!;
    expect(est.note).toBe("higher-tier");
  });

  it("excludes user's own account listings from the estimate when other listings exist", () => {
    const listings: Listing[] = [
      { ...listing(100, "divine"), account: "WhisCatz#1234", seller: "WhisCatz" },
      { ...listing(100, "divine"), account: "WhisCatz#1234", seller: "WhisCatz" },
      listing(5, "chaos"),
      listing(6, "chaos"),
      listing(7, "chaos"),
    ];
    const est = estimateBallpark(listings, snapshot, 5, { ownAccount: "WhisCatz" })!;
    expect(est.count).toBe(3);
    expect(est.median).toBe("6 Chaos");

    // Returns null instead of self-echoing when only the user's own listings exist.
    expect(estimateBallpark([listings[0]!], snapshot, 1, { ownAccount: "WhisCatz" })).toBeNull();
  });

  it("down-weights stale multi-day listings relative to fresh listings", () => {
    const now = Date.parse("2026-12-29T00:00:00Z");
    const fresh = (n: number): Listing => ({ ...listing(n, "chaos"), indexed: "2026-12-28T20:00:00Z" });
    const stale = (n: number): Listing => ({ ...listing(n, "chaos"), indexed: "2026-12-15T00:00:00Z" });
    const listings = [fresh(10), fresh(10), stale(50), stale(50), stale(50)];
    const est = estimateBallpark(listings, snapshot, 5, { nowMs: now })!;
    expect(est.median).toBe("10 Chaos");
  });

  it("flags same-seller lowball stacking and isolated extreme lowballs without flagging genuinely lower-tier gear", () => {
    const mk = (id: string, amount: number, account: string): Listing => ({
      ...listing(amount, "chaos"),
      id,
      account,
      seller: account.replace(/#\d+$/, ""),
    });
    const stacked = [
      mk("fix-1", 20, "Fixer#1"),
      mk("fix-2", 25, "Fixer#1"),
      mk("ok-1", 100, "A#1"),
      mk("ok-2", 105, "B#2"),
      mk("ok-3", 110, "C#3"),
      mk("ok-4", 115, "D#4"),
      mk("ok-5", 120, "E#5"),
    ];
    const estStacked = estimateBallpark(stacked, snapshot, 7)!;
    expect(estStacked.lowballIds).toEqual(["fix-1", "fix-2"]);
    expect(estStacked.median).toBe("110 Chaos");

    const isolated = [
      mk("bait-1", 10, "Bait#1"),
      mk("ok-1", 100, "A#1"),
      mk("ok-2", 105, "B#2"),
      mk("ok-3", 110, "C#3"),
      mk("ok-4", 115, "D#4"),
      mk("ok-5", 120, "E#5"),
    ];
    const estIsolated = estimateBallpark(isolated, snapshot, 6)!;
    expect(estIsolated.lowballIds).toEqual(["bait-1"]);

    // Genuinely lower-scored item at a lower price must NOT be flagged as a bait lowball.
    const lowerTier = estimateBallpark(isolated, snapshot, 6, {
      ownScore: 320,
      listingScores: [300, 380, 380, 380, 380, 380],
    })!;
    expect(lowerTier.lowballIds).toBeUndefined();
  });

  it("returns null for empty or unpriced listings", () => {
    expect(estimateBallpark([], snapshot)).toBeNull();
  });

  it("weights down inflated estimates when cheaper listings beat the item on primary weapon DPS despite lower affix score", () => {
    const listings = [
      listing(1, "divine"),
      listing(1, "divine"),
      listing(2, "divine"),
      listing(6, "divine"),
      listing(10, "divine"),
      listing(15, "divine"),
      listing(15, "divine"),
    ];
    const scores = [803, 669, 695, 590, 775, 720, 783];
    const dps = [360, 395, 410, 437.4, 420, 430, 445];

    const scoreOnly = estimateBallpark(listings, snapshot, 30, {
      ownScore: 780,
      listingScores: scores,
    })!;
    const withMetric = estimateBallpark(listings, snapshot, 30, {
      ownScore: 780,
      listingScores: scores,
      ownMetric: 333.1,
      listingMetrics: dps,
    })!;

    expect(Number(scoreOnly.medianAmount)).toBeGreaterThanOrEqual(10);
    expect(Number(withMetric.medianAmount)).toBeLessThanOrEqual(2);
    expect(withMetric.note).toBe("higher-tier");
  });

  it("caps estimate at upper-bound when 2+ cheaper listings beat primary weapon DPS against a large expensive cluster", () => {
    const listings = [
      listing(2, "divine"),
      listing(2, "divine"),
      ...Array.from({ length: 8 }, () => listing(15, "divine")),
    ];
    const scores = [590, 610, ...Array.from({ length: 8 }, () => 780)];
    const dps = [437.4, 420, ...Array.from({ length: 8 }, () => 340)];

    const est = estimateBallpark(listings, snapshot, 25, {
      ownScore: 780,
      listingScores: scores,
      ownMetric: 333.1,
      listingMetrics: dps,
    })!;

    expect(est.note).toBe("upper-bound");
    expect(Number(est.medianAmount)).toBeLessThanOrEqual(2);
  });

  it("flags higher-tier skew and weights down higher-defence/higher-DPS listings even without Gear Score", () => {
    const listings = [
      listing(2, "divine"),
      listing(3, "divine"),
      listing(8, "divine"),
      listing(10, "divine"),
      listing(12, "divine"),
    ];
    const est = estimateBallpark(listings, snapshot, 20, {
      ownMetric: 500,
      listingMetrics: [510, 520, 720, 760, 810],
    })!;
    expect(est.scoreWeighted).toBe(true);
    expect(Number(est.medianAmount)).toBeLessThanOrEqual(3);

    const mostlyHigher = estimateBallpark(listings, snapshot, 20, {
      ownMetric: 500,
      listingMetrics: [620, 650, 720, 760, 810],
    })!;
    expect(mostlyHigher.note).toBe("higher-tier");
  });

  it("prevents week-old stale listings from inflating Range High when fresh listings exist", () => {
    const now = Date.parse("2026-12-29T00:00:00Z");
    const mk = (id: string, amount: number, daysAgo: number): Listing => ({
      ...listing(amount, "chaos"),
      id,
      indexed: new Date(now - daysAgo * 86_400_000).toISOString(),
    });
    const listings = [
      mk("l1", 5, 1.5),
      mk("l2", 6, 0.5),
      mk("l3", 7, 0.8),
      mk("l4", 8, 10),
      mk("l5", 10, 14),
      mk("l6", 10, 16),
    ];
    const scores = [640, 605, 600, 605, 605, 605];
    const est = estimateBallpark(listings, snapshot, 42, {
      ownScore: 605,
      listingScores: scores,
      nowMs: now,
    })!;
    expect(est.median).toBe("6.6 Chaos");
    expect(est.range).toBe("5.9–7.5 Chaos");
  });

  it("drops a single isolated >3x median high outlier in weighted mode without dropping multi-listing upper clusters", () => {
    const mk = (id: string, amount: number): Listing => ({ ...listing(amount, "chaos"), id });
    const withOutlier = [mk("a", 5), mk("b", 6), mk("c", 7), mk("d", 8), mk("e", 50)];
    const scores = [600, 605, 605, 600, 605];
    const est = estimateBallpark(withOutlier, snapshot, 10, {
      ownScore: 605,
      listingScores: scores,
    })!;
    expect(est.count).toBe(4);
    expect(est.median).toBe("6.5 Chaos");
    expect(est.range).toBe("5.5–7.5 Chaos");

    // Two listings >3x median represent a real upper tier, not a single isolated outlier.
    const withCluster = [mk("a", 5), mk("b", 6), mk("c", 7), mk("d", 8), mk("e", 50), mk("f", 55)];
    const estCluster = estimateBallpark(withCluster, snapshot, 10, {
      ownScore: 605,
      listingScores: [600, 605, 605, 600, 605, 605],
    })!;
    expect(estCluster.count).toBe(6);
  });

  it("reports specific reliabilityReason for tight, low-sample, wide-spread, and anchored-lower cases", () => {
    const tight = estimateBallpark([8, 9, 10, 10, 11, 12].map((n) => listing(n, "chaos")), snapshot, 40)!;
    expect(tight.reliability).toBe("high");
    expect(tight.reliabilityReason).toBe("tight");

    const few = estimateBallpark([listing(4, "divine"), listing(8, "divine")], snapshot, 2)!;
    expect(few.reliability).toBe("low");
    expect(few.reliabilityReason).toBe("low-sample");

    const wide = estimateBallpark([1, 4, 5, 5, 6, 10, 20, 65, 100, 170].map((n) => listing(n, "divine")), snapshot, 10)!;
    expect(wide.reliability).toBe("low");
    expect(wide.reliabilityReason).toBe("wide-spread");

    // Anchored-lower floor with 30+ total matches and 3 tight cheap comps upgrades from Low to Medium ("anchored").
    const anchoredListings = [
      listing(5, "chaos"),
      listing(5, "chaos"),
      listing(9, "chaos"),
      listing(1, "divine"),
      listing(2, "divine"),
      listing(8, "divine"),
      listing(15, "divine"),
    ];
    const anchored = estimateBallpark(anchoredListings, snapshot, 31, {
      ownScore: 750,
      listingScores: [699, 520, 760, 803, 695, 740, 783],
      ownMetric: 333.1,
      listingMetrics: [340, 335, 345, 380, 390, 410, 440],
    })!;
    expect(anchored.note).toBe("upper-bound");
    expect(anchored.reliability).toBe("medium");
    expect(anchored.reliabilityReason).toBe("anchored");
  });
});

describe("primaryItemMetric / primaryListingMetric", () => {
  const baseParsed: ParsedItem = {
    itemClass: "Daggers",
    rarity: "Rare",
    name: "Demon Slicer",
    baseType: "Spectral Kris",
    corrupted: false,
    unidentified: false,
    isAdvancedCopy: true,
    mods: [],
    enchants: [],
    runes: [],
  };

  it("extracts Total DPS for attack weapons in parity between ParsedItem and ListingItem", () => {
    const parsed: ParsedItem = {
      ...baseParsed,
      weapon: {
        physical: [29, 60],
        elemental: [[30, 43], [8, 15], [7, 294]],
        elements: [undefined, undefined, undefined],
        attacksPerSecond: 1.8,
      },
    };
    const listed: ListingItem = {
      name: "Brood Scalpel",
      base: "Plate Piercer",
      corrupted: false,
      properties: ["Physical Damage: 29-60", "Elemental Damage: 30-43, 8-15, 7-294", "Attacks per Second: 1.80"],
      sections: [],
    };
    expect(primaryItemMetric(parsed)).toBe(437.4);
    expect(primaryListingMetric(listed)).toBe(437.4);
  });

  it("extracts weighted defences for armour/foci, Spirit for sceptres, and undefined for jewellery/wands", () => {
    const focus: ParsedItem = { ...baseParsed, itemClass: "Foci", defences: { energyShield: 300 } };
    const focusListing: ListingItem = { name: "", base: "Tasalio Focus", corrupted: false, properties: ["Energy Shield: 300"], sections: [] };
    expect(primaryItemMetric(focus)).toBe(750);
    expect(primaryListingMetric(focusListing)).toBe(750);

    const sceptre: ParsedItem = { ...baseParsed, itemClass: "Sceptres", spirit: 168 };
    const sceptreListing: ListingItem = { name: "", base: "Rattling Sceptre", corrupted: false, properties: ["Spirit: 168"], sections: [] };
    expect(primaryItemMetric(sceptre)).toBe(168);
    expect(primaryListingMetric(sceptreListing)).toBe(168);

    const ring: ParsedItem = { ...baseParsed, itemClass: "Rings" };
    const ringListing: ListingItem = { name: "", base: "Gold Ring", corrupted: false, properties: [], sections: [] };
    expect(primaryItemMetric(ring)).toBeUndefined();
    expect(primaryListingMetric(ringListing)).toBeUndefined();
  });
});

describe("convertPrice", () => {
  it("converts a listing price into the other major currencies", () => {
    const convSnapshot: RateSnapshot = {
      values: { "Divine Orb": 1, "Chaos Orb": 0.05, "Exalted Orb": 0.005, "Orb of Annulment": 0.25 },
      units: { divine: 1, chaos: 0.05, exalted: 0.005 },
    };
    expect(convertPrice(4, "divine", convSnapshot)).toEqual([
      { currency: "exalted", amount: "800" },
      { currency: "chaos", amount: "80" },
      { currency: "annul", amount: "16" },
    ]);
    expect(convertPrice(40, "chaos", convSnapshot)).toEqual([
      { currency: "divine", amount: "2" },
      { currency: "exalted", amount: "400" },
      { currency: "annul", amount: "8" },
    ]);
    expect(convertPrice(4, "divine", null)).toEqual([]);
  });
});

describe("relaxPicks", () => {
  it("lowers ticked numeric min bounds by 10% by default and supports custom step %", () => {
    const found = {
      rows: [
        { key: "dps", group: "weapon", label: "Total DPS", target: { kind: "equipment", id: "dps" }, value: 500 },
        { key: "s", group: "socket", label: "Sockets", target: { kind: "equipment", id: "rune_sockets" }, value: 2 },
        { key: "unticked", group: "suffix", label: "Life", target: { kind: "stat", id: "explicit.stat_1" }, value: 100 },
      ],
    } as unknown as TradeRows;
    const picks: Picks = {
      dps: { checked: true, min: 500, max: 600 },
      s: { checked: true, min: 2 },
      unticked: { checked: false, min: 100 },
    };
    expect(relaxPicks(found, picks).dps).toEqual({ checked: true, min: 450 });
    expect(relaxPicks(found, picks, 15).dps).toEqual({ checked: true, min: 425 });
    expect(relaxPicks(found, picks).s).toEqual({ checked: true, min: 2 });
    expect(relaxPicks(found, picks).unticked).toEqual({ checked: false, min: 100 });
  });

  it("keeps integer stepping on waystone rows (floor 0 for revives, 1 for others)", () => {
    const found = {
      rows: [
        { key: "map-map_packsize", group: "waystone", label: "Pack Size", target: { kind: "map", id: "map_packsize" }, value: 20 },
        { key: "map-map_revives", group: "waystone", label: "Revives Available", target: { kind: "map", id: "map_revives" }, value: 2 },
        { key: "map-map_tier", group: "waystone", label: "Waystone Tier", target: { kind: "map", id: "map_tier" }, value: 5 },
      ],
    } as unknown as TradeRows;
    const picks: Picks = {
      "map-map_packsize": { checked: true, min: 20 },
      "map-map_revives": { checked: true, min: 2 },
      "map-map_tier": { checked: true, min: 5 },
    };
    const once = relaxPicks(found, picks, 5);
    expect(once["map-map_packsize"]).toEqual({ checked: true, min: 19 });
    expect(once["map-map_revives"]).toEqual({ checked: true, min: 1 });
    expect(once["map-map_tier"]).toEqual({ checked: true, min: 4 });
    const twice = relaxPicks(found, { ...once, "map-map_tier": { checked: true, min: 1 } }, 5);
    expect(twice["map-map_revives"]).toEqual({ checked: true, min: 0 });
    expect(twice["map-map_tier"]).toEqual({ checked: true, min: 1 });
  });

  it("keeps discrete integer +Level of Skills mods as whole numbers (never 0.9) and clears max", () => {
    const found = {
      rows: [
        { key: "spell1", group: "prefix", label: "+1 to Level of all Spell Skills", target: { kind: "stat", id: "explicit.stat_1" }, value: 1 },
        { key: "spell2", group: "prefix", label: "+2 to Level of all Spell Skills", target: { kind: "stat", id: "explicit.stat_2" }, value: 2 },
      ],
    } as unknown as TradeRows;
    const picks: Picks = {
      spell1: { checked: true, min: 1, max: 1 },
      spell2: { checked: true, min: 2, max: 2 },
    };
    const relaxed = relaxPicks(found, picks, 8);
    expect(relaxed.spell1).toEqual({ checked: true, min: 1 });
    expect(relaxed.spell2).toEqual({ checked: true, min: 1 });
  });

  it("steps granted skills down by 1 integer level (floor 1, no decimals) and leaves flag allocations untouched", () => {
    const found = {
      rows: [
        { key: "skill0", group: "skill", label: "Grants Skill: Level 19 Malice", target: { kind: "stat", id: "skill.malice" }, value: 19 },
        { key: "skill1", group: "skill", label: "Grants Skill: Level 8 Firebolt", target: { kind: "stat", id: "skill.firebolt" }, value: 8 },
        { key: "skill2", group: "skill", label: "Grants Skill: Level 1 Raise Shield", target: { kind: "stat", id: "skill.shield_block" }, value: 1 },
        { key: "alloc0", group: "skill", label: "Allocates Heartstopping", target: { kind: "stat", id: "explicit.stat_1|123" }, value: 0, flag: true },
      ],
    } as unknown as TradeRows;
    const picks: Picks = {
      skill0: { checked: true, min: 19, max: 20 },
      skill1: { checked: true, min: 8 },
      skill2: { checked: true, min: 1 },
      alloc0: { checked: true },
    };
    const relaxed = relaxPicks(found, picks, 10);
    expect(relaxed.skill0).toEqual({ checked: true, min: 18 });
    expect(relaxed.skill1).toEqual({ checked: true, min: 7 });
    expect(relaxed.skill2).toEqual({ checked: true, min: 1 });
    expect(relaxed.alloc0).toEqual({ checked: true });
  });
});

describe("createSearchCache", () => {
  it("returns cached values within TTL and expires afterwards", () => {
    const cache = createSearchCache<string>(1000, 2);
    cache.set("a", "one", 100);
    expect(cache.get("a", 500)).toBe("one");
    expect(cache.get("a", 1200)).toBeUndefined();
    cache.set("b", "two", 1300);
    cache.set("c", "three", 1400);
    cache.set("d", "four", 1500);
    expect(cache.get("b", 1500)).toBeUndefined();
    expect(cache.get("d", 1500)).toBe("four");
  });
});

describe("formatUniqueNinjaEstimate", () => {
  it("formats poe.ninja unique quotes with currency names, conversions, and corrupted variant", async () => {
    const { formatUniqueNinjaEstimate } = await import("./ballpark");
    const { errorText } = await import("./listing");
    const convSnapshot: RateSnapshot = {
      values: { "Divine Orb": 1, "Chaos Orb": 0.05, "Exalted Orb": 0.005, "Orb of Annulment": 0.25 },
      units: { divine: 1, chaos: 0.05, exalted: 0.005 },
    };
    const est = formatUniqueNinjaEstimate(
      { value: 2.4, listings: 140, trend: { change: 8.6 }, hasVariants: true, corruptedValue: 1.5, corruptedListings: 32 },
      convSnapshot,
      false,
    )!;
    expect(est.value).toBe("2.4 Divine");
    expect(est.listings).toBe(140);
    expect(est.trendChange).toBe(9);
    expect(est.hasVariants).toBe(true);
    expect(est.conversions.find((c) => c.currency === "exalted")?.amount).toBe("480");

    const corr = formatUniqueNinjaEstimate(
      { value: 2.4, listings: 140, corruptedValue: 0.15, corruptedListings: 32 },
      convSnapshot,
      true,
    )!;
    expect(corr.value).toBe("30 Exalted");
    expect(corr.usedCorrupted).toBe(true);
    expect(corr.listings).toBe(32);

    expect(errorText("wait:cf:600")).toContain("Cloudflare");
    expect(errorText("wait:ggg:600")).toContain("GGG trade rate limit");
    expect(errorText("wait:10")).toContain("10 s");
  });
});
