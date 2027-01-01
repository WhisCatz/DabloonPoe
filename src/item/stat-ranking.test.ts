import { describe, expect, it } from "vitest";
import { ruleFor } from "./item-rules";
import {
  ASCENDANCY_PICKS,
  STAT_PRESETS,
  STAT_RANKS,
  applyPreset,
  decodeProfileCode,
  defaultMarketPresetRules,
  encodeProfileCode,
  importPob2Code,
  rankMeetsCutoff,
  rankOfRule,
  ruleFromRank,
} from "./stat-ranking";
import { isDefaultMarketProfile, resolveProfileRules } from "../profiles";

describe("stat ranking scale", () => {
  it("maps every StatRank to scores/marks and infers the same rank back", () => {
    for (const info of STAT_RANKS) {
      const ranges = ruleFromRank(info.id);
      const rule = {
        type: "# to maximum life",
        itemClass: "",
        score: ranges.score,
        good: ranges.good ?? undefined,
        fair: ranges.fair ?? undefined,
        low: ranges.low ?? undefined,
      };
      expect(rankOfRule(rule)).toBe(info.id);
    }
    expect(rankOfRule(undefined)).toBeUndefined();
  });

  it("checks auto-tick cutoffs cleanly", () => {
    expect(rankMeetsCutoff("S+", "S+")).toBe(true);
    expect(rankMeetsCutoff("S", "S+")).toBe(false);
    expect(rankMeetsCutoff("S", "S")).toBe(true);
    expect(rankMeetsCutoff("A", "S")).toBe(false);
    expect(rankMeetsCutoff("A", "A")).toBe(true);
    expect(rankMeetsCutoff("B", "A")).toBe(false);
    expect(rankMeetsCutoff("S+", "off")).toBe(false);
    expect(rankMeetsCutoff(undefined, "A")).toBe(false);
  });
});

describe("starter presets & merging", () => {
  it("loads the bundled Market Value preset with slot-aware S+ chase mods", () => {
    const market = defaultMarketPresetRules();
    expect(market.mode).toBe("exceptions");
    expect(market.preset).toBe("market");
    expect(rankOfRule(ruleFor(market, "#% increased movement speed", "Boots"))).toBe("S+");
    expect(rankOfRule(ruleFor(market, "# to spirit", "Amulets"))).toBe("S+");
    expect(rankOfRule(ruleFor(market, "# to level of all spell skills", "Wands"))).toBe("S+");
    expect(rankOfRule(ruleFor(market, "# to level of all attack skills", "Crossbows"))).toBe("S+");
  });

  it("merges multiple archetype presets keeping the higher rank on overlaps", () => {
    const es = applyPreset({ mode: "exceptions", rules: [] }, "es-ci", "replace");
    expect(rankOfRule(ruleFor(es, "# to maximum life", ""))).toBe("ignore");
    expect(rankOfRule(ruleFor(es, "# to maximum energy shield", ""))).toBe("S+");

    const stacked = applyPreset(es, "attack-crit", "merge");
    expect(rankOfRule(ruleFor(stacked, "# to maximum energy shield", ""))).toBe("S+");
    expect(rankOfRule(ruleFor(stacked, "#% increased attack speed", ""))).toBe("S+");
    // Life upgraded from ignore (0) to A (100) when merged with attack-crit.
    expect(rankOfRule(ruleFor(stacked, "# to maximum life", ""))).toBe("A");
  });

  it("supports Ascendancy quick-picks with signature boosts", () => {
    const sw = applyPreset({ mode: "exceptions", rules: [] }, "stormweaver", "replace");
    expect(sw.preset).toBe("stormweaver");
    expect(rankOfRule(ruleFor(sw, "# to maximum mana", ""))).toBe("S+");
    expect(rankOfRule(ruleFor(sw, "# to level of all spell skills", ""))).toBe("S+");
    expect(ASCENDANCY_PICKS.length).toBeGreaterThan(10);
    expect(STAT_PRESETS.length).toBeGreaterThanOrEqual(8);
  });
});

describe("default profile resolution", () => {
  it("auto-applies Market Value to empty profiles without overwriting custom or cleared ones", () => {
    expect(isDefaultMarketProfile({ name: "Default", danger: [], wanted: [] })).toBe(true);
    expect(resolveProfileRules({ name: "Default", danger: [], wanted: [] }).preset).toBe("market");

    const cleared = { name: "Default", danger: [], wanted: [], items: { mode: "global" as const, preset: "none", rules: [] } };
    expect(isDefaultMarketProfile(cleared)).toBe(false);
    expect(resolveProfileRules(cleared).rules).toEqual([]);

    const custom = { name: "Mine", danger: [], wanted: [], items: { mode: "global" as const, rules: [{ type: "# to maximum life", itemClass: "", score: 150 }] } };
    expect(isDefaultMarketProfile(custom)).toBe(false);
    expect(resolveProfileRules(custom).rules).toHaveLength(1);
  });
});

describe("profile share codes & PoB2 import", () => {
  it("encodes and decodes DBP1 share codes losslessly", () => {
    const rules = applyPreset({ mode: "exceptions", rules: [] }, "spell-caster", "replace");
    const code = encodeProfileCode("My Caster", rules);
    expect(code.startsWith("DBP1:")).toBe(true);
    const decoded = decodeProfileCode(code);
    expect(decoded.name).toBe("My Caster");
    expect(decoded.rules.mode).toBe(rules.mode);
    expect(decoded.rules.rules).toEqual(rules.rules);
    expect(() => decodeProfileCode("not-a-code")).toThrow(/DBP1:/);
  });

  it("infers a starter stat ranking from Path of Building 2 XML", async () => {
    const sampleXml = `
      <PathOfBuilding>
        <Build className="Monk" ascendClassName="Invoker" level="92" />
        <Items>
          <Item id="1">
            Rarity: RARE
            +30% increased Movement Speed
            +40 to Spirit
            +28% to Chaos Resistance
          </Item>
          <Item id="2">
            Rarity: RARE
            +45 to Spirit
            +31% to Chaos Resistance
          </Item>
        </Items>
      </PathOfBuilding>
    `;
    const imported = await importPob2Code(sampleXml);
    expect(imported.name).toBe("Invoker (PoB2)");
    expect(imported.rules.preset).toBe("pob2");
    expect(rankOfRule(ruleFor(imported.rules, "# to spirit", ""))).toBe("S+");
    expect(rankOfRule(ruleFor(imported.rules, "#% to chaos resistance", ""))).toBe("S");
  });
});

describe("synergyAdjust", () => {
  it("demotes standalone % increased elemental damage on Rings without matching flat damage or caster synergy", async () => {
    const { synergyAdjust } = await import("./stat-ranking");
    // Ring with % Cold + % Fire and NO flat Cold/Fire or Cast Speed -> both lowered to B with explanation.
    const alone = synergyAdjust("#% increased cold damage", "Rings", "S", [
      "#% increased cold damage",
      "#% increased fire damage",
      "#% to cold resistance",
    ]);
    expect(alone.rank).toBe("B");
    expect(alone.reason).toContain("Adds Cold Damage");

    // Ring WITH matching flat Cold Damage -> keeps S!
    const paired = synergyAdjust("#% increased cold damage", "Rings", "S", [
      "#% increased cold damage",
      "adds # to # cold damage to attacks",
    ]);
    expect(paired.rank).toBe("S");
    expect(paired.reason).toBeUndefined();

    // Ring WITH Cast Speed (caster synergy) -> keeps S!
    const caster = synergyAdjust("#% increased cold damage", "Rings", "S", [
      "#% increased cold damage",
      "#% increased cast speed",
    ]);
    expect(caster.rank).toBe("S");

    // Wand (caster slot) -> keeps S even without flat attack damage!
    const wand = synergyAdjust("#% increased cold damage", "Wands", "S", ["#% increased cold damage"]);
    expect(wand.rank).toBe("S");
  });

  it("demotes % increased Armour/ES on armour and % Physical on weapons when missing matching flat rolls", async () => {
    const { synergyAdjust } = await import("./stat-ranking");
    const armourAlone = synergyAdjust("#% increased armour", "Body Armours", "S", ["#% increased armour", "# to maximum life"]);
    expect(armourAlone.rank).toBe("A");
    expect(armourAlone.reason).toContain("flat");

    const armourPaired = synergyAdjust("#% increased armour", "Body Armours", "S", ["#% increased armour", "# to armour"]);
    expect(armourPaired.rank).toBe("S");

    const physAlone = synergyAdjust("#% increased physical damage", "Bows", "S+", ["#% increased physical damage", "#% increased attack speed"]);
    expect(physAlone.rank).toBe("S");
    expect(physAlone.reason).toContain("Adds Physical Damage");

    const physPaired = synergyAdjust("#% increased physical damage", "Bows", "S+", ["#% increased physical damage", "adds # to # physical damage"]);
    expect(physPaired.rank).toBe("S+");
  });

  it("demotes armour-intended defence mods on non-armour slots while keeping % max Life and % max ES", async () => {
    const { synergyAdjust } = await import("./stat-ranking");
    // Amulet with 42% increased Evasion Rating (global) and 7% increased maximum Life (global).
    const amuletEva = synergyAdjust("#% increased evasion rating", "Amulets", "S", [
      "#% increased evasion rating",
      "#% increased maximum life",
      "# to level of all projectile skills",
    ]);
    expect(amuletEva.rank).toBe("B");
    expect(amuletEva.reason).toContain("non-armour");

    // Global % max Life and % max ES on Amulets remain untouched.
    expect(synergyAdjust("#% increased maximum life", "Amulets", "S", ["#% increased maximum life"]).rank).toBe("S");
    expect(synergyAdjust("#% increased maximum energy shield", "Amulets", "S", ["#% increased maximum energy shield"]).rank).toBe("S");

    // Belts, Rings, Jewels: global % Armour/Evasion and flat Armour/Evasion demote to B.
    expect(synergyAdjust("#% increased armour", "Belts", "S", ["#% increased armour"]).rank).toBe("B");
    expect(synergyAdjust("# to armour", "Belts", "A", ["# to armour"]).rank).toBe("B");
    expect(synergyAdjust("# to evasion rating", "Rings", "A", ["# to evasion rating"]).rank).toBe("B");
    expect(synergyAdjust("#% increased evasion rating", "Jewels", "S", ["#% increased evasion rating"]).rank).toBe("B");

    // Flat ES on Amulets demotes from S+/S to A (and leaves A alone).
    const amuletFlatEs = synergyAdjust("# to maximum energy shield", "Amulets", "S+", ["# to maximum energy shield"]);
    expect(amuletFlatEs.rank).toBe("A");
    expect(amuletFlatEs.reason).toContain("non-armour");
    expect(synergyAdjust("# to maximum energy shield", "Amulets", "A", ["# to maximum energy shield"]).rank).toBe("A");

    // Local flat ES on armour/focus slots stays S+.
    expect(synergyAdjust("# to maximum energy shield", "Foci", "S+", ["# to maximum energy shield"]).rank).toBe("S+");
  });

  it("handles real PoE2 advanced-copy labels with (min-max) roll ranges (e.g. Gold Ring)", async () => {
    const { ruleKey } = await import("./item-rules");
    const { synergyAdjust } = await import("./stat-ranking");
    expect(ruleKey("37(35-40)% increased Cold Damage")).toBe("#% increased cold damage");
    expect(ruleKey("Adds 12(10-15) to 24(20-28) Cold Damage to Attacks")).toBe("adds # to # cold damage to attacks");
    expect(ruleKey("30.2(29.1-33) Life Regeneration per second")).toBe("# life regeneration per second");

    const ringRows = [
      "14(12-15)% increased Rarity of Items found",
      "37(35-40)% increased Cold Damage",
      "33(29-34)% increased Fire Damage",
      "+36(36-40)% to Cold Resistance",
      "+28(28-30) to Intelligence",
      "17(15-18)% increased Rarity of Items found",
    ];
    const cold = synergyAdjust(ruleKey("37(35-40)% increased Cold Damage"), "Rings", "S", ringRows.map(ruleKey));
    const fire = synergyAdjust(ruleKey("33(29-34)% increased Fire Damage"), "Rings", "S", ringRows.map(ruleKey));
    expect(cold.rank).toBe("B");
    expect(fire.rank).toBe("B");

    const pairedRing = [...ringRows, "Adds 12(10-15) to 24(20-28) Cold Damage to Attacks"];
    expect(synergyAdjust(ruleKey("37(35-40)% increased Cold Damage"), "Rings", "S", pairedRing.map(ruleKey)).rank).toBe("S");

    // Chaos damage on Ring without flat Chaos -> B; Phys/Accuracy hybrid on Bow without flat Phys -> demoted 1 tier.
    expect(synergyAdjust("#% increased chaos damage", "Rings", "S", ["#% increased chaos damage"]).rank).toBe("B");
    expect(
      synergyAdjust("#% increased physical damage / # to accuracy rating", "Bows", "S", [
        "#% increased physical damage / # to accuracy rating",
      ]).rank,
    ).toBe("A");

    // Flat Physical Damage on an elemental weapon without % increased Physical Damage -> demoted 1 tier.
    const flatPhysOnEle = synergyAdjust("adds # to # physical damage", "Daggers", "S+", [
      "adds # to # physical damage",
      "adds # to # lightning damage",
      "#% increased elemental damage with attacks",
    ]);
    expect(flatPhysOnEle.rank).toBe("S");
    expect(flatPhysOnEle.reason).toContain("elemental weapon");

    // Paired with % increased Physical Damage (or on a non-elemental weapon) -> keeps S+.
    expect(
      synergyAdjust("adds # to # physical damage", "Daggers", "S+", [
        "adds # to # physical damage",
        "#% increased physical damage",
        "adds # to # lightning damage",
      ]).rank,
    ).toBe("S+");
    expect(
      synergyAdjust("adds # to # physical damage", "Daggers", "S+", [
        "adds # to # physical damage",
        "#% increased attack speed",
      ]).rank,
    ).toBe("S+");
  });

  it("applies synergy adjustment inside Gear Score (listingScore) and keeps saved market presets live", async () => {
    const { listingScore, tierScore } = await import("./item-rules");
    const market = defaultMarketPresetRules();

    // Saved market profile with stale rules still resolves live to bundled Market Value preset.
    const staleSaved = {
      name: "Default",
      danger: [],
      wanted: [],
      items: { mode: "exceptions" as const, preset: "market", rules: [{ type: "stale", itemClass: "", score: 10 }] },
    };
    expect(resolveProfileRules(staleSaved).rules.length).toBe(market.rules.length);

    // Ring with standalone T1 % Cold Damage gets demoted to B-tier (60 pts); pairing with flat Cold keeps full market T1 value.
    const coldPctT1 = tierScore(ruleFor(market, "#% increased cold damage", "Rings"), 1) ?? 0;
    const flatColdT1 = tierScore(ruleFor(market, "adds # to # cold damage to attacks", "Rings"), 1) ?? 0;
    const aloneScore = listingScore(
      [{ kind: "explicit", lines: [{ text: "37% increased Cold Damage", tier: "P1" }] }],
      "Rings",
      market,
    );
    const pairedScore = listingScore(
      [
        {
          kind: "explicit",
          lines: [
            { text: "37% increased Cold Damage", tier: "P1" },
            { text: "Adds 12 to 24 Cold Damage to Attacks", tier: "P1" },
          ],
        },
      ],
      "Rings",
      market,
    );
    expect(coldPctT1).toBeGreaterThanOrEqual(150);
    expect(flatColdT1).toBeGreaterThanOrEqual(150);
    expect(aloneScore).toBe(60);
    expect(pairedScore).toBe(coldPctT1 + flatColdT1);
  });
});
