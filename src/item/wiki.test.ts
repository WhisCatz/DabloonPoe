import { describe, expect, it } from "vitest";
import { poe2WikiUrl } from "./wiki";

describe("poe2WikiUrl", () => {
  it("uses the unique name for Unique items", () => {
    expect(poe2WikiUrl({ rarity: "Unique", name: "Headhunter", baseType: "Heavy Belt" })).toBe(
      "https://www.poe2wiki.net/wiki/Headhunter",
    );
  });

  it("uses the base type for Rare/Magic/Normal items and encodes spaces and apostrophes", () => {
    expect(poe2WikiUrl({ rarity: "Rare", name: "Sorrow Glance", baseType: "Archdemon Crown" })).toBe(
      "https://www.poe2wiki.net/wiki/Archdemon_Crown",
    );
    expect(poe2WikiUrl({ rarity: "Normal", baseType: "Expert Dualstring Bow" })).toBe(
      "https://www.poe2wiki.net/wiki/Expert_Dualstring_Bow",
    );
  });
});
