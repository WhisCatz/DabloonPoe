import { describe, expect, it } from "vitest";
import { parseItem } from "./item/parser";
import { MAX_RECENT_ITEMS, pushRecentItem, recentItemKey, recentItemLabel, type RecentItemEntry } from "./recent-items";
import rareBoots from "./item/fixtures/rare-boots.txt?raw";
import rareCrossbow from "./item/fixtures/rare-crossbow.txt?raw";
import rareGloves from "./item/fixtures/rare-gloves.txt?raw";
import uniqueBelt from "./item/fixtures/unique-belt.txt?raw";
import uniqueBody from "./item/fixtures/unique-body.txt?raw";
import uniqueHelmet from "./item/fixtures/unique-helmet.txt?raw";

describe("recent items history", () => {
  const fixtures = [rareCrossbow, rareGloves, rareBoots, uniqueBelt, uniqueBody, uniqueHelmet];
  const parsed = fixtures.map((text) => ({ text, item: parseItem(text)! }));

  it("prepends newly checked items, deduplicates by normalized text, and caps at MAX_RECENT_ITEMS", () => {
    let list: RecentItemEntry[] = [];
    for (const { item, text } of parsed) {
      list = pushRecentItem(list, item, text);
    }
    expect(list).toHaveLength(MAX_RECENT_ITEMS);
    expect(list[0]!.label).toBe(recentItemLabel(parsed[5]!.item));
    // Oldest item (index 0) was evicted after pushing 6 distinct items.
    expect(list.some((e) => e.key === recentItemKey(parsed[0]!.text))).toBe(false);

    // Re-checking an existing entry moves it back to the front without duplicating it.
    const moved = pushRecentItem(list, parsed[2]!.item, `  ${parsed[2]!.text}\n`);
    expect(moved).toHaveLength(MAX_RECENT_ITEMS);
    expect(moved[0]!.key).toBe(recentItemKey(parsed[2]!.text));
    expect(moved.filter((e) => e.key === recentItemKey(parsed[2]!.text))).toHaveLength(1);
  });

  it("ignores blank text without mutating the existing list", () => {
    const initial = pushRecentItem([], parsed[0]!.item, parsed[0]!.text);
    const unchanged = pushRecentItem(initial, parsed[0]!.item, "   \n  ");
    expect(unchanged).toEqual(initial);
  });
});
