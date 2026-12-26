import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./debug", () => ({ debugLog: vi.fn() }));

describe("economy snapshot refresh", () => {
  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
    vi.stubGlobal("window", { addEventListener: vi.fn() });
  });

  function respond(failed = "") {
    invoke.mockImplementation(async (command, args) => {
      if (command === "price_leagues") return [{ name: "New", indexed: true, hardcore: false }];
      if (args.category === failed) throw new Error("offline");
      return {
        items: [{ id: "exalted", name: "Exalted Orb" }, { id: "bad", name: "Invalid quote" }],
        lines: [{ id: "exalted", primaryValue: 1 }, { id: "bad", primaryValue: NaN }],
      };
    });
  }

  const old = (league: string) => ({ league, fetchedAt: 10, values: { "Old quote": 2 }, units: { exalted: 1 }, categories: 15 });

  it("preserves complete same-league quotes and their age on a partial failure", async () => {
    respond("Ritual");
    const { prices, refreshPrices } = await import("./prices");
    prices.snapshot = old("New");
    await refreshPrices({ enabled: true, league: "New" } as never, true);
    expect(prices.snapshot).toEqual(old("New"));
    expect(prices.error).toContain("Ritual");
  });

  it("does not retain other-league quotes after a failed switch", async () => {
    respond("Ritual");
    const { prices, refreshPrices, priceLabel } = await import("./prices");
    prices.snapshot = old("Old");
    localStorage.setItem("dabloonpoe-prices", JSON.stringify(old("Old")));
    await refreshPrices({ enabled: true, league: "New" } as never, true);
    // What arrived of the new league is shown, nothing of the old one.
    expect(prices.snapshot).toMatchObject({ league: "New", values: { "Exalted Orb": 1 }, missing: ["Ritual"], categories: 14 });
    expect(priceLabel("Old quote", ["exalted"])).toBe("");
    expect(JSON.parse(localStorage.getItem("dabloonpoe-prices")!).league).toBe("New");
  });

  describe("a category that doesn't answer", () => {
    const LEAGUE = { enabled: true, league: "New" } as never;
    /** Each category answers one item of its own, and the rates as poe.ninja repeats them. */
    function market(failed: () => string[]) {
      invoke.mockImplementation(async (command, args) => {
        if (command === "price_leagues") return [{ name: "New", indexed: true, hardcore: false }];
        if (failed().includes(args.category)) throw new Error("offline");
        const currency = args.category === "Currency";
        return {
          core: { primary: "divine", rates: { exalted: 200, chaos: 20 } },
          items: [{ id: args.category, name: `${args.category} item` }, ...(currency ? [{ id: "divine", name: "Divine Orb" }] : [])],
          lines: [{ id: args.category, primaryValue: 0.5 }, ...(currency ? [{ id: "divine", primaryValue: 1 }] : [])],
        };
      });
    }
    const asked = () => invoke.mock.calls.filter(([c]) => c === "price_overview").map(([, a]) => a.category);
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000_000); });
    afterEach(() => vi.useRealTimers());

    it("first launch: shows the others, converted without the Currency category", async () => {
      market(() => ["Currency", "Runes"]);
      const { prices, priceLabel, refreshPrices } = await import("./prices");
      await refreshPrices(LEAGUE);
      expect(prices.snapshot?.missing).toEqual(["Currency", "Runes"]);
      expect(priceLabel("Ritual item", ["exalted", "divine"])).toBe("100 ex · 0.5 div");
      expect(prices.snapshot?.values["Runes item"]).toBeUndefined();
      expect(priceLabel("Runes item", ["exalted"])).toBe("");
    });
    it("asks again for the missing ones only, once the delay is over, less and less often", async () => {
      let down = ["Runes"];
      market(() => down);
      const { prices, refreshPrices } = await import("./prices");
      await refreshPrices(LEAGUE);
      const first = prices.snapshot!.fetchedAt;
      invoke.mockClear();
      for (let i = 0; i < 5; i++) await refreshPrices(LEAGUE);
      expect(asked()).toEqual([]);
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 2000);
      expect(asked()).toEqual(["Runes"]);
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(asked()).toEqual(["Runes"]);
      down = [];
      await vi.advanceTimersByTimeAsync(2 * 60_000 + 2000);
      expect(asked()).toEqual(["Runes", "Runes"]);
      expect(prices.snapshot).toMatchObject({ categories: 15, fetchedAt: first, values: { "Runes item": 0.5, "Ritual item": 0.5 } });
      expect([prices.snapshot!.missing, prices.error, prices.failed]).toEqual([undefined, "", []]);
      invoke.mockClear();
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      expect(asked()).toEqual([]);
    });
    it("complete prices stay whole, with their age, when a later refresh is incomplete", async () => {
      let down: string[] = [];
      market(() => down);
      const { prices, refreshPrices } = await import("./prices");
      await refreshPrices(LEAGUE);
      const before = JSON.stringify(prices.snapshot);
      down = ["Runes"];
      vi.setSystemTime(1_000_000_000 + 2 * 3_600_000);
      await refreshPrices(LEAGUE);
      expect(JSON.stringify(prices.snapshot)).toBe(before);
      expect(prices.failed).toEqual(["Runes"]);
      expect(JSON.parse(localStorage.getItem("dabloonpoe-prices")!)).toEqual(JSON.parse(before));
    });
    it("nothing at all: no price is made up, and the service isn't asked at every call", async () => {
      market(() => ["Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores", "Idols", "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks"]);
      const { prices, refreshPrices } = await import("./prices");
      await refreshPrices(LEAGUE);
      expect(prices.snapshot).toBeNull();
      expect(prices.failed).toHaveLength(15);
      invoke.mockClear();
      await refreshPrices(LEAGUE);
      expect(asked()).toEqual([]);
      // The user's own button doesn't wait.
      await refreshPrices(LEAGUE, true);
      expect(asked()).toHaveLength(15);
    });
  });

  it("publishes only a complete snapshot with positive finite quotes", async () => {
    respond();
    const { prices, refreshPrices } = await import("./prices");
    await refreshPrices({ enabled: true, league: "New" } as never, true);
    expect(prices.snapshot?.values).toEqual({ "Exalted Orb": 1 });
    expect(prices.snapshot?.categories).toBe(15);
    expect(prices.error).toBe("");
  });

  it("does not render invalid cached quotes or conversion rates as prices", async () => {
    const { prices, priceLabel, valueLabel } = await import("./prices");
    prices.snapshot = old("New");
    for (const invalid of [0, -1, NaN, Infinity]) {
      prices.snapshot.values["Old quote"] = invalid;
      expect(priceLabel("Old quote", ["exalted"])).toBe("");
      expect(valueLabel(invalid, ["exalted"])).toBe("");
      prices.snapshot.values["Old quote"] = 2;
      prices.snapshot.units.exalted = invalid;
      expect(priceLabel("Old quote", ["exalted"])).toBe("");
      expect(valueLabel(2, ["exalted"])).toBe("");
    }
  });
  it.each([false, true])("ignores obsolete league completion (failure=%s)", async (failOld) => {
    let finishOld!: () => void;
    const gate = new Promise<void>((resolve) => { finishOld = resolve; });
    invoke.mockImplementation(async (command, args) => {
      if (command === "price_leagues") return [];
      if (args.league === "Old") {
        await gate;
        if (failOld) throw new Error("obsolete failure");
      }
      return { items: [{ id: "exalted", name: args.league }], lines: [{ id: "exalted", primaryValue: 1 }] };
    });
    const { prices, refreshPrices } = await import("./prices");
    const first = refreshPrices({ enabled: true, league: "Old" } as never, true);
    await Promise.resolve();
    await refreshPrices({ enabled: true, league: "New" } as never, true);
    expect(prices.snapshot?.league).toBe("New");
    finishOld();
    await first;
    expect(prices.snapshot?.league).toBe("New");
    expect(prices.error).toBe("");
    expect(JSON.parse(localStorage.getItem("dabloonpoe-prices")!).league).toBe("New");
  });

  it("parses poe.ninja unique item overviews (uncorrupted, corrupted, variants, URL)", async () => {
    const { prices, readUniqueOverviews, uniqueQuote, uniqueNinjaUrl } = await import("./prices");
    const uniques = readUniqueOverviews([
      {
        page: "unique-accessories",
        lines: [
          { name: "Headhunter", primaryValue: 45, listingCount: 120, detailsId: "headhunter-heavy-belt", sparkLine: { totalChange: 12, data: [0, 5, 12] } },
          { name: "Headhunter", primaryValue: 38, listingCount: 40, corrupted: true, detailsId: "headhunter-heavy-belt-corrupted" },
          { name: "Grand Spectrum", primaryValue: 2.5, listingCount: 80, variant: "Ruby", detailsId: "grand-spectrum-ruby" },
          { name: "Grand Spectrum", primaryValue: 6.0, listingCount: 30, variant: "Emerald", detailsId: "grand-spectrum-emerald" },
        ],
      },
    ]);
    expect(uniques["Headhunter"]).toMatchObject({
      value: 45,
      listings: 120,
      corruptedValue: 38,
      corruptedListings: 40,
      page: "unique-accessories/headhunter-heavy-belt",
      trend: { change: 12, days: [0, 5, 12] },
    });
    expect(uniques["Headhunter"]?.hasVariants).toBeUndefined();
    expect(uniques["Grand Spectrum"]).toMatchObject({ value: 2.5, listings: 80, hasVariants: true });

    prices.snapshot = { ...old("New"), leagueUrl: "new", uniques };
    expect(uniqueQuote("Headhunter", "New")?.value).toBe(45);
    expect(uniqueQuote("Headhunter", "Other")).toBeUndefined();
    expect(uniqueNinjaUrl("Headhunter")).toBe("https://poe.ninja/poe2/economy/new/unique-accessories/headhunter-heavy-belt");
  });

});
