import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { parsePlace, sameSpot, scrollFor, spotOf, type Box } from "./options-place";

const at = (scroll: number, heights: [string, number][], lead = 200): Box[] => {
  let top = lead - scroll;
  return heights.map(([id, height]) => {
    const box = { id, top, height };
    top += height;
    return box;
  });
};

describe("the spot in the options", () => {
  it("comes back to the same line when sections above changed height", () => {
    const left = spotOf(at(1500, [["a", 1000], ["items", 2000]]), 1500);
    expect(left).toEqual({ section: "items", offset: 300 });
    // Reopened at the top, with section a not laid out yet: an estimated height.
    expect(scrollFor(left, at(0, [["a", 400], ["items", 2000]]), 0)).toBe(900);
  });
  it("follows its section when the user moved it", () => {
    expect(scrollFor({ section: "items", offset: 300 }, at(0, [["items", 2000], ["a", 1000]]), 0)).toBe(500);
  });
  it("keeps the part above the first section", () => {
    const left = spotOf(at(50, [["a", 1000]]), 50);
    expect(left).toEqual({ section: "a", offset: -150 });
    expect(scrollFor(left, at(0, [["a", 1000]]), 0)).toBe(50);
  });
  it("shows the title of a section now collapsed, and the top without its section", () => {
    const spot = { section: "items", offset: 300 };
    expect(scrollFor(spot, at(0, [["a", 1000], ["items", 40]]), 0)).toBe(1200);
    expect(scrollFor(spot, at(700, [["a", 1000]]), 700)).toBe(0);
  });
  it("is the top at the very top", () => {
    expect(spotOf(at(0, [["a", 1000]]), 0)).toEqual({ section: "", offset: 0 });
  });
});

it("does not creep by the pixel lost in rounding", () => {
  const spot = { section: "a", offset: 10, lists: { items: 50 } };
  expect(sameSpot(spot, { section: "a", offset: 11, lists: { items: 49 } })).toBe(true);
  expect(sameSpot(spot, { section: "a", offset: 12, lists: { items: 50 } })).toBe(false);
  expect(sameSpot(spot, { section: "a", offset: 10, lists: {} })).toBe(false);
  expect(sameSpot(spot, { section: "b", offset: 10, lists: { items: 50 } })).toBe(false);
});

describe("what is stored", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("drops anything of another shape", () => {
    for (const raw of [null, "", "{", "5", "[]", '{"spot":{"section":3,"offset":1}}', '{"spot":{"section":"a","offset":"x"}}']) {
      expect(parsePlace(raw)).toEqual({ spot: null, view: {} });
    }
    expect(parsePlace('{"spot":{"section":"a","offset":2,"lists":{"x":9,"y":"z"}},"view":{"s":"life","n":3,"b":true}}')).toEqual({
      spot: { section: "a", offset: 2, lists: { x: 9 } },
      view: { s: "life", b: true },
    });
  });
  it("survives a restart, the spot and the filters", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
    vi.resetModules();
    const before = await import("./options-place");
    before.remembered("items.onlyRuled", false).value = true;
    before.saveSpot({ section: "items", offset: 300, lists: { items: 1200 } });
    await nextTick();
    vi.resetModules();
    const after = await import("./options-place");
    expect(after.savedSpot()).toEqual({ section: "items", offset: 300, lists: { items: 1200 } });
    expect(after.remembered("items.onlyRuled", false).value).toBe(true);
    // A value of another type (an older version's) falls back.
    expect(after.remembered("items.onlyRuled", "").value).toBe("");
  });
  it("still works without storage", async () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    vi.resetModules();
    const place = await import("./options-place");
    place.saveSpot({ section: "a", offset: 1, lists: {} });
    expect(place.savedSpot()?.section).toBe("a");
  });
});
