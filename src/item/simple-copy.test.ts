import { describe, expect, it } from "vitest";
import crossbow from "./fixtures/rare-crossbow.txt?raw";
import flask from "./fixtures/normal-flask.txt?raw";
import { isSimpleCopy, parseItem } from "./parser";


describe("simple copy warning", () => {
  it("is not shown for a Normal item, which has no modifier headers to find", () => {
    expect(isSimpleCopy(parseItem(flask)!)).toBe(false);
  });

  it("is shown for a rare item copied with Ctrl+C", () => {
    const simple = crossbow.replace(/\r/g, "").split("\n").filter((l) => !l.startsWith("{")).join("\n");
    expect(isSimpleCopy(parseItem(simple)!)).toBe(true);
    expect(isSimpleCopy(parseItem(crossbow)!)).toBe(false);
  });
});

describe("unidentified items", () => {
  const gloves = [
    "Item Class: Gloves",
    "Rarity: Rare",
    "Engraved Bracers",
    "--------",
    "Evasion Rating: 139",
    "--------",
    "Requires: Level 76, 76 Dex",
    "--------",
    "Item Level: 79",
    "--------",
    "Unidentified (Tier 2)",
  ].join("\n");

  it("reads the tier shown on some unidentified items", () => {
    const item = parseItem(gloves)!;
    expect(item.unidentified).toBe(true);
    expect(item.unidentifiedTier).toBe(2);
    expect(isSimpleCopy(item)).toBe(false);
  });

  it("still reads a plain Unidentified line", () => {
    const item = parseItem(gloves.replace(" (Tier 2)", ""))!;
    expect(item.unidentified).toBe(true);
    expect(item.unidentifiedTier).toBeUndefined();
  });
});
