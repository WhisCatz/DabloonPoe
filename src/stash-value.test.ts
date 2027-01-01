import { beforeEach, describe, expect, it } from "vitest";
import {
  buildOnTabBadges,
  clearAllSnapshots,
  clearLeagueSnapshots,
  clearLearnedSlots,
  editSlotCount,
  ensureHistoryBaseline,
  evaluateAllTabs,
  evaluateTab,
  formatCurrencyName,
  formatSignedCurrencyDelta,
  formatTotalPair,
  getStashHistorySeries,
  HISTORY_COALESCE_MS,
  recordStashScan,
  stashState,
  tryLearnSlotFromCopy,
  type PriceSnapshotLike,
  type StashHistoryPoint,
} from "./stash-value";
import type { StashScanResult } from "./events";

// Prices expressed in Divine Orbs (primary = divine): 1 Divine = 20 Chaos = 200 Exalted.
const PRICES: PriceSnapshotLike = {
  units: { divine: 1, chaos: 0.05, exalted: 0.005 },
  values: {
    "Divine Orb": 1,
    "Chaos Orb": 0.05,
    "Exalted Orb": 0.005,
    "Mirror of Kalandra": 1750,
    "Orb of Annulment": 0.27,
    "Scroll of Wisdom": 0.0005,
    "Greater Chaos Orb": 0.14,
  },
};

function makeScan(overrides: Partial<StashScanResult> = {}): StashScanResult {
  return {
    tab: "currency",
    score: 1,
    precision: 1,
    cellsDetected: 4,
    method: "fixed",
    scale: 0.75,
    stashRightPx: 680,
    elapsedMs: 12,
    slots: [
      { key: "0,0", name: "Divine Orb", count: 5, unreadable: false, covered: false, approx: false, x: 100, y: 200, size: 68 },
      { key: "1,0", name: "Chaos Orb", count: 40, unreadable: false, covered: false, approx: false, x: 180, y: 200, size: 68 },
      { key: "2,0", name: "Scroll of Wisdom", count: 10, unreadable: false, covered: false, approx: false, x: 260, y: 200, size: 68 },
      { key: "3,0", name: null, count: 3, unreadable: false, covered: false, approx: false, x: 340, y: 200, size: 68 },
    ],
    ...overrides,
  };
}

beforeEach(async () => {
  await clearAllSnapshots();
  await clearLearnedSlots();
  stashState.lastScanNotice = null;
  stashState.lastLearnedNote = null;
});

describe("currency formatting with names", () => {
  it("formats values using currency names rather than icons", () => {
    expect(formatCurrencyName(2.5, PRICES)).toBe("2.5 Divine");
    expect(formatCurrencyName(0.25, PRICES)).toBe("5 Chaos");
    expect(formatCurrencyName(0.015, PRICES)).toBe("3 Exalted");
    expect(formatTotalPair(5, PRICES)).toEqual({ primary: "5 Divine", secondary: "100 Chaos" });
  });
});

describe("tab valuation and dust filtering", () => {
  it("computes totals including hidden dust items, hides unnamed slots by default, and reveals them on show all", async () => {
    const seqBefore = stashState.lastScanSeq;
    await recordStashScan("Standard", makeScan(), 1000);
    expect(stashState.lastScanSeq).toBe(seqBefore + 1);
    const snap = stashState.store.leagues.Standard!.currency!;
    const evalTab = evaluateTab(snap, stashState.store.learned, PRICES, 1);

    // 5 Divine (5) + 40 Chaos (2) + 10 Scrolls (0.005) = 7.005 Divine
    expect(evalTab.totalPrimary).toBeCloseTo(7.005, 5);
    expect(evalTab.unnamedCount).toBe(1);
    expect(evalTab.hiddenCount).toBe(1); // Scroll of Wisdom stack (0.1 Chaos < 1 Chaos)
    expect(evalTab.visibleRows.map((r) => r.name)).toEqual(["Divine Orb", "Chaos Orb"]);

    // Show all reveals both low-value items and unnamed slots.
    const evalAll = evaluateTab(snap, stashState.store.learned, PRICES, 0, true);
    expect(evalAll.visibleRows.map((r) => r.name)).toEqual(["Divine Orb", "Chaos Orb", "Scroll of Wisdom", null]);
  });

  it("increments lastScanSeq when rescanning the same tab", async () => {
    await recordStashScan("Standard", makeScan(), 1000);
    const firstSeq = stashState.lastScanSeq;
    await recordStashScan("Standard", makeScan(), 2000);
    expect(stashState.lastScanTab).toBe("currency");
    expect(stashState.lastScanSeq).toBe(firstSeq + 1);
  });

  it("aggregates multiple scanned tabs into a grand total", async () => {
    await recordStashScan("Standard", makeScan(), 1000);
    await recordStashScan(
      "Standard",
      makeScan({
        tab: "essence",
        slots: [
          { key: "0,0", name: "Orb of Annulment", count: 10, unreadable: false, covered: false, approx: false, x: 100, y: 200, size: 68 },
        ],
      }),
      2000,
    );
    const all = evaluateAllTabs(stashState.store.leagues.Standard, stashState.store.learned, PRICES, 1);
    expect(all.tabs.map((t) => t.tab)).toEqual(["currency", "essence"]);
    expect(all.grandTotalPrimary).toBeCloseTo(7.005 + 2.7, 5);
  });
});

describe("on-tab price badges", () => {
  it("defaults to unit prices, supports stack totals, and respects off", () => {
    const scan = makeScan();
    expect(buildOnTabBadges(scan, {}, PRICES, "off", 1)).toEqual([]);

    const unitBadges = buildOnTabBadges(scan, {}, PRICES, "unit", 1);
    expect(unitBadges).toHaveLength(2); // Divine (20c) & Chaos (1c); Scroll (0.01c) filtered out
    expect(unitBadges[0]).toMatchObject({ text: "1 Div", best: true, cell: 68 });
    expect(unitBadges[1]).toMatchObject({ text: "1 Chaos", best: false, cell: 68 });

    const totalBadges = buildOnTabBadges(scan, {}, PRICES, "total", 1);
    expect(totalBadges[0]).toMatchObject({ text: "5 Div", best: true });
    expect(totalBadges[1]).toMatchObject({ text: "2 Div", best: false });
  });
});

describe("covered slots, manual edits, and unknown-slot learning", () => {
  it("preserves prior count when a slot is covered by a tooltip on rescan", async () => {
    await recordStashScan("Standard", makeScan(), 1000);
    await recordStashScan(
      "Standard",
      makeScan({
        slots: [
          { key: "0,0", name: "Divine Orb", count: null, unreadable: false, covered: true, approx: false, x: 100, y: 200, size: 68 },
        ],
      }),
      2000,
    );
    const slot = stashState.store.leagues.Standard!.currency!.slots[0]!;
    expect(slot.count).toBe(5);
    expect(slot.covered).toBe(true);
  });

  it("edits a slot count manually and learns an unnamed slot when price-checked under cursor", async () => {
    await recordStashScan("Standard", makeScan(), 1000);
    await editSlotCount("Standard", "currency", "0,0", 12);
    expect(stashState.store.leagues.Standard!.currency!.slots[0]!.count).toBe(12);
    expect(stashState.store.leagues.Standard!.currency!.slots[0]!.edited).toBe(true);

    // Non-economy rare gear under the cursor is rejected when prices are available.
    const rejected = await tryLearnSlotFromCopy("Standard", "Torment Needle", [360, 220], PRICES);
    expect(rejected).toBe(false);
    expect(stashState.store.learned.currency?.["3,0"]).toBeUndefined();

    // Previously mislearned rare gear names are ignored during evaluation when prices are loaded.
    stashState.store.learned.currency = { "3,0": "Demon Slicer" };
    const evalIgnored = evaluateTab(stashState.store.leagues.Standard!.currency!, stashState.store.learned, PRICES, 1);
    expect(evalIgnored.unnamedCount).toBe(1);
    expect(evalIgnored.visibleRows.some((r) => r.name === "Demon Slicer")).toBe(false);

    // Cursor inside unnamed slot "3,0" at x=340..408, y=200..268 with a real currency item succeeds.
    const learned = await tryLearnSlotFromCopy("Standard", "Greater Chaos Orb", [360, 220], PRICES);
    expect(learned).toBe(true);
    expect(stashState.store.learned.currency?.["3,0"]).toBe("Greater Chaos Orb");

    const evalTab = evaluateTab(stashState.store.leagues.Standard!.currency!, stashState.store.learned, PRICES, 1);
    expect(evalTab.unnamedCount).toBe(0);
    expect(evalTab.rows.find((r) => r.key === "3,0")?.totalPrimary).toBeCloseTo(0.42, 5);
  });
});

describe("stash value history and trend series", () => {
  it("formats signed currency deltas with currency names", () => {
    expect(formatSignedCurrencyDelta(4.2, PRICES)).toBe("+4.2 Div");
    expect(formatSignedCurrencyDelta(-0.25, PRICES)).toBe("−5 Chaos");
    expect(formatSignedCurrencyDelta(0, PRICES)).toBe("0 Chaos");
  });

  it("coalesces rapid tab scans within 5 minutes and appends new points later", async () => {
    const t0 = 1_700_000_000_000;
    await recordStashScan("Standard", makeScan(), t0, PRICES);
    await recordStashScan(
      "Standard",
      makeScan({
        tab: "essence",
        slots: [
          { key: "0,0", name: "Orb of Annulment", count: 10, unreadable: false, covered: false, approx: false, x: 100, y: 200, size: 68 },
        ],
      }),
      t0 + 60_000, // 1 min later -> coalesces into first point
      PRICES,
    );

    const hist1 = stashState.store.history?.Standard ?? [];
    expect(hist1).toHaveLength(1);
    expect(hist1[0]!.totalPrimary).toBeCloseTo(7.005 + 2.7, 5);
    expect(hist1[0]!.byTab.currency).toBeCloseTo(7.005, 5);
    expect(hist1[0]!.byTab.essence).toBeCloseTo(2.7, 5);

    // Scan after coalesce window from the 2nd scan -> appends a 2nd point (growth on currency).
    const t2 = t0 + 60_000 + HISTORY_COALESCE_MS + 10_000;
    await recordStashScan(
      "Standard",
      makeScan({
        slots: [
          { key: "0,0", name: "Divine Orb", count: 8, unreadable: false, covered: false, approx: false, x: 100, y: 200, size: 68 },
          { key: "1,0", name: "Chaos Orb", count: 40, unreadable: false, covered: false, approx: false, x: 180, y: 200, size: 68 },
        ],
      }),
      t2,
      PRICES,
    );

    const hist2 = stashState.store.history?.Standard ?? [];
    expect(hist2).toHaveLength(2);
    expect(hist2[1]!.byTab.currency).toBeCloseTo(10, 5);

    // Manual edit within coalesce window updates latest point in place.
    await editSlotCount("Standard", "currency", "0,0", 6, PRICES, t2 + 10_000);
    expect(stashState.store.history?.Standard).toHaveLength(2);
    expect(stashState.store.history?.Standard?.[1]!.byTab.currency).toBeCloseTo(8, 5);

    // Clearing league clears its history too.
    await clearLeagueSnapshots("Standard");
    expect(stashState.store.history?.Standard).toBeUndefined();
  });

  it("seeds a single baseline point for pre-existing scanned tabs without overwriting existing history", async () => {
    const t0 = 1_700_000_000_000;
    await recordStashScan("Standard", makeScan(), t0); // no price snapshot -> no history yet
    expect(stashState.store.history?.Standard).toBeUndefined();

    const seeded = await ensureHistoryBaseline("Standard", PRICES);
    expect(seeded).toBe(true);
    expect(stashState.store.history?.Standard).toHaveLength(1);
    expect(stashState.store.history?.Standard?.[0]!.ts).toBe(t0);

    const seededAgain = await ensureHistoryBaseline("Standard", PRICES);
    expect(seededAgain).toBe(false);
    expect(stashState.store.history?.Standard).toHaveLength(1);
  });

  it("filters history by tab and time range with boundary anchor and computes summary metrics", () => {
    const now = 1_700_500_000_000;
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;
    const history: StashHistoryPoint[] = [
      { ts: now - 10 * day, totalPrimary: 20, byTab: { currency: 20 } },
      { ts: now - 3 * day, totalPrimary: 30, byTab: { currency: 25, fragments: 5 } },
      { ts: now - 6 * hour, totalPrimary: 42, byTab: { currency: 38, fragments: 4 } },
      { ts: now - 1 * hour, totalPrimary: 39, byTab: { currency: 37, fragments: 2 } },
    ];

    const all24h = getStashHistorySeries(history, "all", "24h", now);
    expect(all24h.points).toHaveLength(2);
    expect(all24h.delta).toBeCloseTo(-3, 5);
    expect(all24h.high).toBe(42);
    expect(all24h.low).toBe(39);

    // Fragments skips the 10d point where fragments did not exist yet.
    const fragAll = getStashHistorySeries(history, "fragments", "all", now);
    expect(fragAll.points).toHaveLength(3);
    expect(fragAll.first).toBe(5);
    expect(fragAll.last).toBe(2);
    expect(fragAll.delta).toBeCloseTo(-3, 5);
    expect(fragAll.deltaPct).toBeCloseTo(-60, 5);

    // 24h range with only 1 point inside window pulls in the preceding point as an anchor.
    const sparse: StashHistoryPoint[] = [
      { ts: now - 30 * hour, totalPrimary: 50, byTab: { currency: 50 } },
      { ts: now - 2 * hour, totalPrimary: 62, byTab: { currency: 62 } },
    ];
    const anchored = getStashHistorySeries(sparse, "all", "24h", now);
    expect(anchored.points).toHaveLength(2);
    expect(anchored.delta).toBeCloseTo(12, 5);
  });

  it("seeds a baseline from prior snapshots before overwriting on first scan after upgrade", async () => {
    const t0 = 1_700_000_000_000;
    // Simulate a saved pre-upgrade snapshot (no history array yet).
    await recordStashScan("Standard", makeScan(), t0);
    expect(stashState.store.history?.Standard).toBeUndefined();

    // User upgrades and scans in-game BEFORE opening StashView (> 5 min later).
    const t1 = t0 + HISTORY_COALESCE_MS + 60_000;
    await recordStashScan(
      "Standard",
      makeScan({
        slots: [
          { key: "0,0", name: "Divine Orb", count: 8, unreadable: false, covered: false, approx: false, x: 100, y: 200, size: 68 },
          { key: "1,0", name: "Chaos Orb", count: 40, unreadable: false, covered: false, approx: false, x: 180, y: 200, size: 68 },
        ],
      }),
      t1,
      PRICES,
    );

    const hist = stashState.store.history?.Standard ?? [];
    expect(hist).toHaveLength(2);
    expect(hist[0]!.ts).toBe(t0);
    expect(hist[0]!.totalPrimary).toBeCloseTo(7.005, 5);
    expect(hist[1]!.ts).toBe(t1);
    expect(hist[1]!.totalPrimary).toBeCloseTo(10, 5);
  });
});
