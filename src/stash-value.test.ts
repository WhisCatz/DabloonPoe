import { beforeEach, describe, expect, it } from "vitest";
import {
  buildOnTabBadges,
  clearAllSnapshots,
  clearLearnedSlots,
  editSlotCount,
  evaluateAllTabs,
  evaluateTab,
  formatCurrencyName,
  formatTotalPair,
  recordStashScan,
  stashState,
  tryLearnSlotFromCopy,
  type PriceSnapshotLike,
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

    // Cursor inside unnamed slot "3,0" at x=340..408, y=200..268
    const learned = await tryLearnSlotFromCopy("Standard", "Greater Chaos Orb", [360, 220]);
    expect(learned).toBe(true);
    expect(stashState.store.learned.currency?.["3,0"]).toBe("Greater Chaos Orb");

    const evalTab = evaluateTab(stashState.store.leagues.Standard!.currency!, stashState.store.learned, PRICES, 1);
    expect(evalTab.unnamedCount).toBe(0);
    expect(evalTab.rows.find((r) => r.key === "3,0")?.totalPrimary).toBeCloseTo(0.42, 5);
  });
});
