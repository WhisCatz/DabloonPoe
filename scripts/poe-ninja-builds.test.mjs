import { describe, expect, it } from "vitest";
import {
  analyzeNinjaBuilds,
  blendTradeAndNinjaSlot,
  buildBaseClassMap,
  extractCharacterSnapshot,
  parseBuildOverview,
  selectStratifiedSample,
} from "./poe-ninja-builds-lib.mjs";

const KNOWN = new Set([
  "# to level of all lightning spell skills",
  "#% increased cast speed",
  "# to maximum mana",
  "#% increased spell damage",
  "#% increased physical damage",
  "adds # to # physical damage",
  "#% increased attack speed",
  "#% to fire resistance",
  "# to maximum life",
]);

describe("poe.ninja builds overview parsing & stratified sampling", () => {
  it("parses both array-of-objects and columnar dictionary-indexed overview payloads", () => {
    const columnar = {
      accounts: ["acc1", "acc2", "acc3"],
      names: ["CharA", "CharB", "CharC"],
      levels: [98, 97, 96],
      classNames: ["Stormweaver", "Deadeye"],
      classes: [0, 0, 1],
      skillNames: ["Spark", "Lightning Arrow"],
      skills: [[0], [0], [1]],
    };
    const parsed = parseBuildOverview(columnar);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toEqual({
      account: "acc1",
      name: "CharA",
      ascendancy: "Stormweaver",
      mainSkill: "Spark",
      level: 98,
    });
    expect(parsed[2].ascendancy).toBe("Deadeye");
    expect(parsed[2].mainSkill).toBe("Lightning Arrow");
  });

  it("stratifies sampling across archetypes ordered by level", () => {
    const roster = [
      ...Array.from({ length: 12 }, (_, i) => ({
        account: `sw${i}`,
        name: `Spark${i}`,
        ascendancy: "Stormweaver",
        mainSkill: "Spark",
        level: 85 + i,
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        account: `de${i}`,
        name: `Bow${i}`,
        ascendancy: "Deadeye",
        mainSkill: "Lightning Arrow",
        level: 90 + i,
      })),
    ];
    const { archetypes, sample } = selectStratifiedSample(roster, {
      maxArchetypes: 5,
      maxPerArchetype: 4,
      minArchetypeCount: 3,
    });
    expect(archetypes).toHaveLength(2);
    expect(archetypes[0].id).toBe("stormweaver-spark");
    expect(archetypes[0].share).toBeCloseTo(12 / 18, 3);
    expect(sample).toHaveLength(8);
    // Highest level sampled first per archetype.
    expect(sample[0].level).toBe(96);
  });
});

describe("character extraction, unique-locked slot normalization & co-occurrence", () => {
  it("normalizes rare mod adoption over rare-wearing characters even when a slot is mostly unique-locked", () => {
    const baseClassMap = buildBaseClassMap({
      bases: {
        "Siphoning Wand": { itemClass: "Wands" },
        "Stellar Amulet": { itemClass: "Amulets" },
        "Breach Ring": { itemClass: "Rings" },
      },
    });

    // 10 Spark Stormweavers: 7 wear a Unique Amulet (Everlasting Gaze), 3 wear a Rare Amulet with +Spell & Mana.
    // All 10 wear a Rare Wand with +Lightning Spell Skills & Cast Speed.
    const characters = Array.from({ length: 10 }, (_, i) =>
      extractCharacterSnapshot(
        {
          items: [
            {
              itemData: {
                frameType: 2,
                baseType: "Siphoning Wand",
                ilvl: 82,
                explicitMods: [
                  "+4 to Level of all Lightning Spell Skills",
                  "28% increased Cast Speed",
                  "+120 to maximum Mana",
                ],
              },
            },
            i < 7
              ? {
                  itemData: {
                    frameType: 3,
                    name: "Everlasting Gaze",
                    baseType: "Stellar Amulet",
                    ilvl: 82,
                  },
                }
              : {
                  itemData: {
                    frameType: 2,
                    baseType: "Stellar Amulet",
                    ilvl: 82,
                    explicitMods: ["+110 to maximum Mana", "24% increased Cast Speed"],
                  },
                },
          ],
        },
        baseClassMap,
        {
          ascendancy: "Stormweaver",
          mainSkill: "Spark",
          archetypeId: "stormweaver-spark",
          archetypeName: "Spark Stormweaver",
          archetypeShare: 0.25,
          level: 95,
        },
      ),
    );

    const analysis = analyzeNinjaBuilds(characters, KNOWN, new Map(), {
      minArchetypeChars: 3,
      minSlotRareItems: 3,
      minPairSupport: 4,
      minPairLift: 1.0,
    });

    // Amulet adoption must be normalized by rareCount (3), NOT totalCount (10), so adoption = 1.0 and rareShare = 0.3.
    const amuletMana = analysis.perSlotAdoption.get("Amulets")?.get("# to maximum mana");
    expect(amuletMana).toBeDefined();
    expect(amuletMana.adoption).toBeCloseTo(1.0, 2);
    expect(amuletMana.rareShare).toBeCloseTo(0.3, 2);

    // Archetype profile captures top unique & Wand rare mods.
    expect(analysis.archetypes).toHaveLength(1);
    expect(analysis.archetypes[0].topUniques).toContain("Everlasting Gaze");
    expect(analysis.archetypes[0].byClass.Wands["# to level of all lightning spell skills"]).toBe(1);
    expect(analysis.archetypes[0].topBases.Wands).toContain("Siphoning Wand");
  });
});

describe("dual-signal Trade2 + poe.ninja blending", () => {
  it("rescues sniped meta stats with high poe.ninja adoption and preserves mid-market Trade2 staples", () => {
    const tradeSlot = new Map([
      // Mid-market staple: strong Trade2 price driver, absent from mirror-tier ladder
      ["#% to fire resistance", { score: 0.45, beta: 0.45, rank: "S", count: 14 }],
      // Both agree: strong Trade2 + strong Ninja
      ["#% increased cast speed", { score: 0.62, beta: 0.62, rank: "S", count: 12 }],
    ]);
    const ninjaSlot = new Map([
      // Sniped too fast to appear in Trade2 snapshot, but 65% of top builds equip it!
      ["# to level of all lightning spell skills", { weightedAdoption: 0.65, count: 18, rareCount: 25, rank: "S+" }],
      // Both agree
      ["#% increased cast speed", { weightedAdoption: 0.64, count: 20, rareCount: 25, rank: "S+" }],
    ]);

    const blended = blendTradeAndNinjaSlot(tradeSlot, ninjaSlot);
    expect(blended.get("# to level of all lightning spell skills")?.rank).toBe("S+");
    expect(blended.get("# to level of all lightning spell skills")?.source).toBe("ninja-rescue");
    expect(blended.get("#% to fire resistance")?.rank).toBe("S");
    expect(blended.get("#% to fire resistance")?.source).toBe("trade2");
    expect(blended.get("#% increased cast speed")?.rank).toBe("S+");
    expect(blended.get("#% increased cast speed")?.source).toBe("blended");
  });
});

describe("poe.ninja build-index-state live ascendancy shares", () => {
  it("extracts active softcore league classShares and updates bundled archetype shares", async () => {
    const { parseBuildIndexState, applyLiveArchetypeShares } = await import("./poe-ninja-builds-lib.mjs");
    const parsed = parseBuildIndexState({
      leagueBuilds: [
        {
          leagueName: "Hardcore Conquerors",
          leagueUrl: "conquerors-hc",
          total: 500,
          statistics: [{ class: "Titan", count: 500 }],
        },
        {
          leagueName: "Conquerors of Wraeclast",
          leagueUrl: "conquerors",
          total: 1000,
          statistics: [
            { class: "Deadeye", count: 250 },
            { class: "Stormweaver", count: 150 },
            { class: "Titan", count: 100 },
          ],
        },
      ],
    });
    expect(parsed.league).toBe("Conquerors of Wraeclast");
    expect(parsed.classShares.Deadeye).toBeCloseTo(0.5, 3);
    expect(parsed.classShares.Stormweaver).toBeCloseTo(0.3, 3);

    const updated = applyLiveArchetypeShares(
      [
        { id: "stormweaver-spark", ascendancy: "Stormweaver", share: 0.16 },
        { id: "deadeye-la", ascendancy: "Deadeye", share: 0.14 },
      ],
      parsed.classShares,
    );
    expect(updated[0].id).toBe("deadeye-la");
    expect(updated[0].share).toBeCloseTo(0.5, 3);
    expect(updated[1].share).toBeCloseTo(0.3, 3);
  });
});

