import { describe, expect, it } from "vitest";
import { evaluateArchetypeFit, META_ARCHETYPES } from "./meta-archetypes";
import { itemScore, listingScore, ruleKey } from "./item-rules";
import { defaultMarketPresetRules } from "./stat-ranking";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import type { ParsedItem } from "./parser";

const data = modData as unknown as ModData;

describe("archetype-fit gear scoring", () => {
  it("loads bundled PoE2 meta archetypes from stat-presets.json", () => {
    expect(META_ARCHETYPES.length).toBeGreaterThanOrEqual(5);
    expect(META_ARCHETYPES.some((a) => a.id === "stormweaver-spark")).toBe(true);
  });

  it("rewards coherent single-build meta items with a synergy boost and archetype match", () => {
    const fit = evaluateArchetypeFit("Wands", [
      { key: "# to level of all lightning spell skills", score: 200 },
      { key: "#% increased cast speed", score: 150 },
      { key: "#% increased spell damage", score: 150 },
      { key: "# to maximum mana", score: 100 },
    ]);
    expect(fit.status).toBe("aligned");
    expect(fit.multiplier).toBeGreaterThan(1.05);
    expect(fit.archetype?.id).toBe("stormweaver-spark");
    expect(fit.reason).toContain("Spark Stormweaver");
  });

  it("penalizes Franken-items whose high-tier build-specific mods split across incompatible builds", () => {
    const fit = evaluateArchetypeFit("Rings", [
      { key: "#% increased spell damage", score: 150 },
      { key: "adds # to # physical damage to attacks", score: 150 },
      { key: "minions deal #% increased damage", score: 150 },
      { key: "#% increased armour", score: 100 },
    ]);
    expect(fit.status).toBe("mixed");
    expect(fit.multiplier).toBeLessThan(0.9);
    expect(fit.reason).toContain("Mixed build stats");
  });

  it("does not penalize universal defensive/utility stats paired with a focused offensive package", () => {
    const fit = evaluateArchetypeFit("Rings", [
      { key: "# to maximum mana", score: 150 },
      { key: "#% increased cast speed", score: 150 },
      { key: "#% increased lightning damage", score: 120 },
      { key: "#% to fire resistance", score: 100 },
      { key: "# to maximum life", score: 100 },
    ]);
    expect(fit.status).toBe("aligned");
    expect(fit.multiplier).toBeGreaterThan(1);
  });

  it("does not falsely penalize pure defensive gear or coherent off-meta single-domain builds", () => {
    const pureEsHelm = evaluateArchetypeFit("Helmets", [
      { key: "# to maximum energy shield", score: 150 },
      { key: "#% increased energy shield", score: 150 },
      { key: "#% increased evasion and energy shield", score: 150 },
      { key: "#% to chaos resistance", score: 150 },
    ]);
    expect(pureEsHelm.status).not.toBe("mixed");
    expect(pureEsHelm.multiplier).toBeGreaterThanOrEqual(1);

    const fireCasterWand = evaluateArchetypeFit("Wands", [
      { key: "# to level of all fire spell skills", score: 200 },
      { key: "#% increased fire damage", score: 150 },
      { key: "#% increased cast speed", score: 150 },
      { key: "#% increased spell damage", score: 150 },
    ]);
    expect(fireCasterWand.status).not.toBe("mixed");
    expect(fireCasterWand.multiplier).toBeGreaterThanOrEqual(1);

    const physSpear = evaluateArchetypeFit("Spears", [
      { key: "#% increased physical damage", score: 200 },
      { key: "adds # to # physical damage", score: 200 },
      { key: "#% increased attack speed", score: 150 },
      { key: "#% increased critical hit chance", score: 150 },
    ]);
    expect(physSpear.status).not.toBe("mixed");
    expect(physSpear.multiplier).toBeGreaterThanOrEqual(1);

    const genericRing = evaluateArchetypeFit("Rings", [
      { key: "adds # to # lightning damage to attacks", score: 150 },
      { key: "# to maximum life", score: 100 },
      { key: "#% to fire resistance", score: 100 },
    ]);
    expect(genericRing.status).toBe("neutral");
    expect(genericRing.multiplier).toBe(1);
  });

  it("keeps itemScore and listingScore in strict parity under the Market Value preset", () => {
    const market = defaultMarketPresetRules();
    const wand: ParsedItem = {
      itemClass: "Wands",
      rarity: "Rare",
      name: "Storm Spire",
      baseType: "Siphoning Wand",
      itemLevel: 82,
      corrupted: false,
      unidentified: false,
      enchants: [],
      mods: [
        { kind: "prefix", name: "", tier: 1, lines: ["+4 to Level of all Lightning Spell Skills"] },
        { kind: "suffix", name: "", tier: 1, lines: ["26% increased Cast Speed"] },
        { kind: "prefix", name: "", tier: 1, lines: ["85% increased Spell Damage"] },
        { kind: "prefix", name: "", tier: 1, lines: ["+115 to maximum Mana"] },
      ],
    } as unknown as ParsedItem;

    const sections = [
      {
        kind: "explicit",
        lines: [
          { text: "+4 to Level of all Lightning Spell Skills", tier: "P1" },
          { text: "26% increased Cast Speed", tier: "S1" },
          { text: "85% increased Spell Damage", tier: "P1" },
          { text: "+115 to maximum Mana", tier: "P1" },
        ],
      },
    ];

    const iScore = itemScore(wand, data, market);
    const lScore = listingScore(sections, "Wands", market);
    expect(iScore.fit?.status).toBe("aligned");
    expect(iScore.total).toBe(lScore);

    // Non-market custom profile should NOT apply market archetype coherence.
    const custom = { ...market, preset: "custom" };
    const customScore = itemScore(wand, data, custom);
    expect(customScore.fit).toBeUndefined();
    expect(customScore.total).toBeLessThan(iScore.total);
    expect(ruleKey("+4 to Level of all Lightning Spell Skills")).toBe("# to level of all lightning spell skills");
  });
});
