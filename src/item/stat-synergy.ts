// Shared stat-key normalization and item-level synergy adjustments.
// Kept as a leaf module so both item-rules.ts (itemScore / listingScore) and
// stat-ranking.ts (UI badges / auto-ticking) share identical synergy logic without circular imports.

export type SynergyRank = "S+" | "S" | "A" | "B" | "C" | "ignore";

export interface SynergyResult {
  rank: SynergyRank;
  /** Beginner-friendly explanation shown in the rank badge tooltip when adjusted. */
  reason?: string;
}

const RANK_SCORES: Record<SynergyRank, number> = {
  "S+": 200,
  S: 150,
  A: 100,
  B: 60,
  C: 25,
  ignore: 0,
};

const CASTER_SLOTS = /^(?:wands?|staves|staff|foci|focus|sceptres?)$/i;
const ARMOUR_SLOTS = /^(?:body armours?|helmets?|gloves|boots|shields?|bucklers?|foci|focus)$/i;
const WEAPON_SLOTS = /(?:sword|axe|mace|bow|crossbow|spear|dagger|claw|quarterstaff|warstaff|flail|talisman)/i;

/** A modifier's rule key: its English text, lowercased, numbers and roll ranges as "#", lines joined by " / ". */
export function ruleKey(text: string): string {
  return displayText(text).toLowerCase();
}

export const displayText = (text: string): string =>
  text
    .replace(/[+-]?\d+(?:\.\d+)?\([+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\)/g, "#")
    .replace(/[+-]?\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, "#")
    .replace(/\n/g, " / ");

function demoteOne(rank: SynergyRank): SynergyRank {
  if (rank === "S+") return "S";
  if (rank === "S") return "A";
  if (rank === "A") return "B";
  return rank;
}

function rankFromScore(score: number): SynergyRank {
  if (score >= 180) return "S+";
  if (score >= 130) return "S";
  if (score >= 85) return "A";
  if (score >= 45) return "B";
  if (score > 0) return "C";
  return "ignore";
}

/**
 * Adjusts a stat's rank based on item-level synergy: "% increased X" mods are worth far less
 * when the same item lacks the corresponding flat "Adds / +to X" stat (or spell/cast synergy).
 */
export function synergyAdjust(
  rawStatKey: string,
  itemClass: string,
  rank: SynergyRank,
  itemStatKeys: readonly string[],
): SynergyResult {
  if (rank !== "S+" && rank !== "S" && rank !== "A") return { rank };
  const key = ruleKey(rawStatKey).trim();
  const normalized = itemStatKeys.map((k) => ruleKey(k).trim());

  // 1. Standalone "% increased Cold/Fire/Lightning/Chaos Damage" on non-caster slots (e.g. Rings).
  const elemMatch = /^#% increased (cold|fire|lightning|chaos) damage$/.exec(key);
  if (elemMatch && !CASTER_SLOTS.test(itemClass)) {
    const elem = elemMatch[1]!;
    const hasFlatElem = normalized.some((k) => new RegExp(`^adds # to # ${elem} damage(?: to attacks)?$`).test(k));
    const hasCasterSynergy = normalized.some((k) =>
      k === "#% increased cast speed" ||
      k === "#% increased spell damage" ||
      /^# to level of all .*spell skills$/.test(k),
    );
    if (!hasFlatElem && !hasCasterSynergy) {
      const label = elem[0]!.toUpperCase() + elem.slice(1);
      return {
        rank: "B",
        reason: `Lowered from ${rank} to B: standalone % increased ${label} Damage is much weaker without matching flat Adds ${label} Damage (or Spell/Cast synergy) on this item.`,
      };
    }
  }

  // 2. Local "% increased Armour / Evasion / Energy Shield" on armour without matching flat defence.
  if (ARMOUR_SLOTS.test(itemClass)) {
    const defMatch = /^#% increased (armour|evasion rating|energy shield|armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)$/.exec(key);
    if (defMatch) {
      const text = defMatch[1]!;
      const wantsArmour = text.includes("armour");
      const wantsEvasion = text.includes("evasion");
      const wantsEs = text.includes("energy shield");
      const hasMatchingFlat = normalized.some((k) =>
        (wantsArmour && k === "# to armour") ||
        (wantsEvasion && k === "# to evasion rating") ||
        (wantsEs && k === "# to maximum energy shield"),
      );
      if (!hasMatchingFlat) {
        const next = demoteOne(rank);
        return {
          rank: next,
          reason: `Lowered from ${rank} to ${next}: % increased defence is much stronger when paired with a flat +Armour/Evasion/ES roll on the same item.`,
        };
      }
    }
  } else if (itemClass) {
    // 2b. Armour-intended defence stats rolling globally on non-armour slots (Amulets, Belts, Rings, Jewels).
    if (key === "#% increased armour" || key === "#% increased evasion rating") {
      const label = key === "#% increased armour" ? "Armour" : "Evasion Rating";
      return {
        rank: "B",
        reason: `Lowered from ${rank} to B: global % increased ${label} on non-armour slots is additive with the passive tree and much weaker than local armour rolls.`,
      };
    }
    if (key === "# to armour" || key === "# to evasion rating") {
      const label = key === "# to armour" ? "Armour" : "Evasion Rating";
      return {
        rank: "B",
        reason: `Lowered from ${rank} to B: flat ${label} on non-armour slots is global filler rather than a local armour defence roll.`,
      };
    }
    if (key === "# to maximum energy shield" && (rank === "S+" || rank === "S")) {
      return {
        rank: "A",
        reason: `Lowered from ${rank} to A: flat maximum Energy Shield on non-armour slots is useful for ES builds, but much smaller than local armour/focus ES rolls.`,
      };
    }
  }

  // 3. Weapon "% increased Physical Damage" (pure or Phys/Accuracy hybrid) without flat "Adds # to # Physical Damage".
  if (
    WEAPON_SLOTS.test(itemClass) &&
    (key === "#% increased physical damage" || key === "#% increased physical damage / # to accuracy rating")
  ) {
    const hasFlatPhys = normalized.some((k) => k === "adds # to # physical damage");
    if (!hasFlatPhys) {
      const next = demoteOne(rank);
      return {
        rank: next,
        reason: `Lowered from ${rank} to ${next}: % increased Physical Damage needs flat Adds Physical Damage on the weapon for top pDPS.`,
      };
    }
  }

  // 4. Weapon flat "Adds # to # Physical Damage" on an elemental weapon without "% increased Physical Damage".
  if (WEAPON_SLOTS.test(itemClass) && key === "adds # to # physical damage") {
    const hasPctPhys = normalized.some(
      (k) => k === "#% increased physical damage" || k === "#% increased physical damage / # to accuracy rating",
    );
    const hasEleWeaponMod = normalized.some(
      (k) =>
        /^adds # to # (?:fire|cold|lightning) damage$/.test(k) ||
        k === "#% increased elemental damage with attacks",
    );
    if (!hasPctPhys && hasEleWeaponMod) {
      const next = demoteOne(rank);
      return {
        rank: next,
        reason: `Lowered from ${rank} to ${next}: flat Physical Damage adds minimal DPS on an elemental weapon without % increased Physical Damage.`,
      };
    }
  }

  return { rank };
}

/**
 * Applies synergyAdjust to an ItemRule's T1 score so Gear Score (itemScore & listingScore)
 * stays aligned with the synergy-adjusted rank badge.
 */
export function synergyAdjustedRule<T extends { score?: number | null; scores?: (number | null)[] | null }>(
  rule: T | undefined,
  rawStatKey: string,
  itemClass: string,
  itemStatKeys: readonly string[],
): T | undefined {
  if (!rule || typeof rule.score !== "number") return rule;
  const baseRank = rankFromScore(rule.score);
  const adj = synergyAdjust(rawStatKey, itemClass, baseRank, itemStatKeys);
  if (adj.rank === baseRank) return rule;
  return { ...rule, score: RANK_SCORES[adj.rank], scores: undefined };
}
