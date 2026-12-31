import { describe, expect, it } from "vitest";
import modDataJson from "../data/mod-data.json";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeRows } from "./trade";

const modData = modDataJson as unknown as ModData;

const DOOMFLETCH = `Item Class: Bows
Rarity: Unique
Doomfletch
Runeforged Composite Bow
--------
Quality: +20% (augmented)
Physical Damage: 71-120 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 55, 97 Dex
--------
Sockets: S S 
--------
Item Level: 80
--------
Gain 5% of Damage as Extra Damage of all Elements (rune)
50% increased Attack Damage against Rare or Unique Enemies (rune)
--------
{ Unique Modifier — Damage, Physical, Attack }
Adds 6(5-7) to 12(10-12) Physical Damage
{ Unique Modifier — Attribute }
+10 to Dexterity
{ Unique Modifier — Mana }
43(30-50)% increased Mana Regeneration Rate
{ Unique Modifier — Damage, Physical, Elemental, Attack }
Attacks with this Weapon Gain 100% of Physical damage as extra damage of each Element
--------
"Toasted or frozen
Or twitching in the light
I'm not fussy
And neither is Death."
- Koralus Doomfletch
--------
Corrupted`;

describe("augment (rune) trade filter matching", () => {
  it("matches augment-only stats on Doomfletch directly from Trade2's Augment group and leaves them unticked by default", () => {
    const item = parseItem(DOOMFLETCH)!;
    expect(item.runes).toEqual([
      "Gain 5% of Damage as Extra Damage of all Elements",
      "50% increased Attack Damage against Rare or Unique Enemies",
    ]);

    const found = tradeRows(item, modData);
    expect(found.unknown).toEqual([]);

    const augmentRows = found.rows.filter((r) => r.group === "rune");
    expect(augmentRows).toHaveLength(2);
    expect(augmentRows[0]).toMatchObject({
      group: "rune",
      label: "Gain 5% of Damage as Extra Damage of all Elements",
      target: { kind: "stat", id: "rune.stat_731403740" },
      value: 5,
    });
    expect(augmentRows[1]).toMatchObject({
      group: "rune",
      label: "50% increased Attack Damage against Rare or Unique Enemies",
      target: { kind: "stat", id: "rune.stat_2077615515" },
      value: 50,
    });

    const similar = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(similar[augmentRows[0]!.key]?.checked).toBe(false);
    expect(similar[augmentRows[1]!.key]?.checked).toBe(false);

    const exact = presetPicks(found, "exact", DEFAULT_TRADE_OPTIONS);
    expect(exact[augmentRows[0]!.key]?.checked).toBe(false);
    expect(exact[augmentRows[1]!.key]?.checked).toBe(false);
  });
});
