import { describe, expect, it } from "vitest";
import modDataJson from "../data/mod-data.json";
import { grantedSkill, parseItem, stripGrantedSkillNotes } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeRows } from "./trade";

const modData = modDataJson as unknown as ModData;

const FLAME_OF_HOPE = `Item Class: Bows
Rarity: Unique
The Flame of Hope
Tribal Bow
--------
Physical Damage: 37-55
Fire Damage: 180-467 (fire)
Critical Hit Chance: 5.00%
Attacks per Second: 1.31 (augmented)
--------
Requires: Level 50, 89 Dex
--------
Item Level: 81
--------
{ Implicit Modifier }
Targets can be affected by +1 of your Poisons at the same time
--------
Grants Skill: Level 17 Blazing Vortex (Max Level 18)
--------
{ Unique Modifier — Damage, Elemental, Fire, Attack }
Adds 180(152-195) to 467(449-517) Fire Damage
{ Unique Modifier — Attack, Speed }
14(13-18)% increased Attack Speed
{ Unique Modifier — Elemental, Fire, Ailment }
Ignites inflicted with this Weapon Spread to other
Enemies that stay within 2 metres for 0.5 seconds
{ Unique Modifier }
Modifiers which make Ignite deal damage faster also affect how quickly it Spreads — Unscalable Value
{ Unique Modifier — Damage, Elemental, Fire, Ailment }
Ignites you inflict deal Damage 65(50-100)% faster
{ Unique Modifier — Damage, Elemental, Fire }
Avatar of Fire — Unscalable Value`;

const SPIKED_SPEAR = `Item Class: Spears
Rarity: Magic
Devastating Spiked Spear of the Phantom
--------
Physical Damage: 41-77
Critical Hit Chance: 6.00%
Attacks per Second: 1.50
--------
Requires: Level 77, 50 Str, 127 (unmet) Dex
--------
Item Level: 81
--------
{ Implicit Modifier — Damage, Physical, Attack, Ailment }
Bleeding you inflict deals damage 16(10-20)% faster
--------
Grants Skill: Spear Throw
--------
{ Prefix Modifier "Devastating" (Tier: 1) — Damage, Elemental, Fire, Cold, Lightning }
87(87-100)% increased Elemental Damage with Attacks
{ Suffix Modifier "of the Phantom" (Tier: 1) — Attribute }
+33(31-33) to Dexterity`;

const SCEPTRE_L19 = `Item Class: Sceptres
Rarity: Rare
Blight Call
Omen Sceptre
--------
Spirit: 100
--------
Item Level: 81
--------
Grants Skill: Level 19 Malice
--------
{ Prefix Modifier (Tier: 1) }
+25 to maximum Mana`;

const SHIELD_L20 = `Item Class: Shields
Rarity: Rare
Aegis Wall
Tower Shield
--------
Item Level: 82
--------
Grants Skill: Level 20 Raise Shield
--------
{ Prefix Modifier (Tier: 1) }
+80 to maximum Life`;

const BUCKLER_L20 = `Item Class: Bucklers
Rarity: Rare
Swift Guard
Ridged Buckler
--------
Item Level: 82
--------
Grants Skill: Level 20 Parry
--------
{ Prefix Modifier (Tier: 1) }
+80 to maximum Life`;

describe("granted skills parsing and trade auto-ticking", () => {
  it("strips trailing PoE2 annotations like (Max Level 18) and (augmented)", () => {
    expect(stripGrantedSkillNotes("Grants Skill: Level 17 Blazing Vortex (Max Level 18)")).toBe("Grants Skill: Level 17 Blazing Vortex");
    expect(stripGrantedSkillNotes("Grants Skill: Level 19 Malice (augmented)")).toBe("Grants Skill: Level 19 Malice");
    expect(grantedSkill("Grants Skill: Level 17 Blazing Vortex (Max Level 18)")).toEqual({ name: "Blazing Vortex", level: 17 });
  });

  it("matches The Flame of Hope's Blazing Vortex (Max Level 18) and auto-ticks it by default", () => {
    const item = parseItem(FLAME_OF_HOPE)!;
    expect(item.grantedSkillLevels).toEqual([{ name: "Blazing Vortex", level: 17 }]);

    const found = tradeRows(item, modData);
    const skillRow = found.rows.find((r) => r.group === "skill");
    expect(skillRow).toMatchObject({
      group: "skill",
      label: "Grants Skill: Level 17 Blazing Vortex (Max Level 18)",
      target: { kind: "stat", id: "skill.blazing_vortex" },
      value: 17,
    });
    expect(found.unknown).toEqual([]);
    const igniteSpread = found.rows.find((r) => r.target.id === "explicit.stat_2619717864");
    expect(igniteSpread).toMatchObject({
      group: "unique",
      label: "Ignites inflicted with this Weapon Spread to other Enemies that stay within 2 metres for 0.5 seconds",
      flag: true,
      value: 0,
    });

    const picksAll = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all" });
    expect(picksAll[skillRow!.key]).toEqual({ checked: true, min: 17 });
    expect(picksAll[igniteSpread!.key]).toEqual({ checked: false });

    const picksExact = presetPicks(found, "exact", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all" });
    expect(picksExact[igniteSpread!.key]).toEqual({ checked: true });

    const picksHigh = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "high" });
    expect(picksHigh[skillRow!.key]?.checked).toBe(false);

    const picksOff = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "off" });
    expect(picksOff[skillRow!.key]?.checked).toBe(false);

    const picksUniqueNone = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, uniqueTicks: "none", grantedSkillTicks: "all" });
    expect(picksUniqueNone[skillRow!.key]?.checked).toBe(false);
  });

  it("suppresses the unknown warning for level-less innate weapon skills like Spear Throw", () => {
    const item = parseItem(SPIKED_SPEAR)!;
    expect(item.grantedSkills).toEqual(["Grants Skill: Spear Throw"]);
    const found = tradeRows(item, modData);
    expect(found.unknown).toEqual([]);
  });

  it("auto-ticks leveled Sceptre skills according to grantedSkillTicks and respects Base preset", () => {
    const found = tradeRows(parseItem(SCEPTRE_L19)!, modData);
    const skillRow = found.rows.find((r) => r.group === "skill");
    expect(skillRow?.target.id).toBe("skill.malice");
    expect(skillRow?.value).toBe(19);

    expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all" })[skillRow!.key]).toEqual({ checked: true, min: 19 });
    expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "high" })[skillRow!.key]).toEqual({ checked: true, min: 19 });
    expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "off" })[skillRow!.key]?.checked).toBe(false);
    expect(presetPicks(found, "base", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all" })[skillRow!.key]?.checked).toBe(false);
  });

  it("leaves Raise Shield and Parry visible-but-unticked unless grantedSkillTicks is all-with-shields", () => {
    for (const raw of [SHIELD_L20, BUCKLER_L20]) {
      const found = tradeRows(parseItem(raw)!, modData);
      const skillRow = found.rows.find((r) => r.group === "skill");
      expect(skillRow).toBeDefined();

      expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all" })[skillRow!.key]?.checked).toBe(false);
      expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "high" })[skillRow!.key]?.checked).toBe(false);
      expect(presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, grantedSkillTicks: "all-with-shields" })[skillRow!.key]).toEqual({ checked: true, min: 20 });
    }
  });
});
