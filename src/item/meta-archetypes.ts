// Archetype-fit coherence scoring for DabloonPoe's "Market Value (League Meta)" preset.
// Uses top PoE2 build archetypes (seeded and refreshed from poe.ninja ladder snapshots)
// to reward coherent single-build items and dampen "Franken-items" whose high-tier mods
// belong to mutually incompatible builds.

import metaPresetsRaw from "../data/stat-presets.json";
import { ruleKey } from "./stat-synergy";

export interface MetaArchetype {
  id: string;
  name: string;
  ascendancy: string;
  mainSkill: string;
  /** Fraction of top-ladder characters playing this archetype (0..1). */
  share: number;
  sampleSize?: number;
  /** Core stat keys commonly equipped across slots by this archetype. */
  coreStats: string[];
  /** Per-item-class mod adoption weights (0..1) from equipped rares. */
  byClass: Record<string, Record<string, number>>;
  topBases?: Record<string, string[]>;
  topUniques?: string[];
}

export interface ArchetypeFit {
  /** Multiplier applied to raw additive gear score (typically 0.78 .. 1.12). */
  multiplier: number;
  /** Whether the item's mods align cleanly with a top build, conflict across builds, or are neutral. */
  status: "aligned" | "mixed" | "neutral";
  /** Best-matching meta archetype when at least 2–3 mods align. */
  archetype?: {
    id: string;
    name: string;
    share: number;
    matchedMods: number;
  };
  /** Human-readable explanation for tooltips. */
  reason?: string;
}

const rawData = metaPresetsRaw as unknown as {
  archetypes?: MetaArchetype[];
  synergyPairs?: Record<string, [string, string][]>;
};

export const META_ARCHETYPES: readonly MetaArchetype[] = rawData.archetypes ?? [];
export const META_SYNERGY_PAIRS: Readonly<Record<string, readonly [string, string][]>> = rawData.synergyPairs ?? {};

/**
 * Universal defensive/utility stats wanted by almost every build; these should not
 * trigger a "mixed build" penalty when paired with a focused offensive package.
 */
const UNIVERSAL_STAT = new Set([
  "# to maximum life",
  "#% increased maximum life",
  "#% increased movement speed",
  "#% to fire resistance",
  "#% to cold resistance",
  "#% to lightning resistance",
  "#% to chaos resistance",
  "#% to all elemental resistances",
  "#% increased rarity of items found",
  "# to all attributes",
  "# to strength",
  "# to dexterity",
  "# to intelligence",
  "# to spirit",
  "#% increased mana regeneration rate",
  "# to armour",
  "#% increased armour",
  "# to evasion rating",
  "#% increased evasion rating",
  "# to maximum energy shield",
  "#% increased energy shield",
  "#% increased maximum energy shield",
  "#% increased armour and evasion",
  "#% increased armour and energy shield",
  "#% increased evasion and energy shield",
  "#% increased block chance",
  "#% to block chance",
]);

export function isUniversalStat(key: string): boolean {
  return UNIVERSAL_STAT.has(key);
}

export type OffensiveDomain = "spell" | "attack" | "minion";

/**
 * Classifies unambiguous build-exclusive offensive stat keys into mutually incompatible domains
 * so Franken-item penalties only fire on genuine cross-build conflicts (e.g. Spell + Attack or
 * Minion + Attack) rather than falsely penalizing valid off-meta or pure-defense gear.
 */
export function offensiveDomainOf(key: string): OffensiveDomain | null {
  const k = ruleKey(key);
  if (/\b(minions?|allies in your presence)\b/.test(k)) return "minion";
  if (/\b(cast speed|spell skills?|spell damage|for spells|critical spell)\b/.test(k)) return "spell";
  if (/\b(attack speed|attack skills?|to attacks|attack damage|melee skills?|with bows|with crossbows|accuracy rating)\b/.test(k)) {
    return "attack";
  }
  return null;
}

/**
 * Evaluates how coherently an item's scored modifiers fit a single top PoE2 meta archetype.
 *
 * Designed to be called identically by both `itemScore` and `listingScore` when using
 * the `"market"` preset so item and trade-listing scores remain in strict parity.
 */
export function evaluateArchetypeFit(
  itemClass: string,
  scoredMods: readonly { key: string; score: number }[],
  archetypes: readonly MetaArchetype[] = META_ARCHETYPES,
  synergyPairs: Readonly<Record<string, readonly [string, string][]>> = META_SYNERGY_PAIRS,
): ArchetypeFit {
  const neutral: ArchetypeFit = { multiplier: 1, status: "neutral" };
  if (!archetypes.length || scoredMods.length < 3) return neutral;

  const mods = scoredMods.map((m) => {
    const key = ruleKey(m.key);
    return {
      key,
      score: m.score,
      universal: isUniversalStat(key),
      domain: offensiveDomainOf(key),
    };
  });
  const modKeySet = new Set(mods.map((m) => m.key));
  const highSpecificMods = mods.filter((m) => !m.universal && m.score >= 100);
  const conflictingDomains = new Set<OffensiveDomain>();
  for (const m of highSpecificMods) {
    if (m.domain) conflictingDomains.add(m.domain);
  }

  let best: {
    arch: MetaArchetype;
    matchedCount: number;
    matchedSpecific: number;
    offArchetypeHigh: number;
    weightedFit: number;
    rankScore: number;
  } | null = null;

  for (const arch of archetypes) {
    const slotWeights = arch.byClass?.[itemClass];
    const coreSet = new Set((arch.coreStats || []).map((k) => ruleKey(k)));

    let matchedCount = 0;
    let matchedSpecific = 0;
    let offArchetypeHigh = 0;
    let weightedFit = 0;

    for (const m of mods) {
      const slotW = slotWeights?.[m.key];
      const w = typeof slotW === "number" ? slotW : coreSet.has(m.key) ? 0.45 : 0;
      if (w >= 0.2) {
        matchedCount += 1;
        weightedFit += w * (m.score >= 100 ? 1.25 : 0.75);
        if (!m.universal) matchedSpecific += 1;
      } else if (!m.universal && m.score >= 100) {
        offArchetypeHigh += 1;
      }
    }

    if (matchedCount === 0) continue;
    // Slight popularity weighting so ties favor higher-demand meta builds without erasing niche perfect fits.
    const popFactor = 0.85 + 0.3 * Math.min(1, (arch.share || 0) * 3);
    const rankScore = weightedFit * popFactor - offArchetypeHigh * 0.45;

    if (!best || rankScore > best.rankScore) {
      best = { arch, matchedCount, matchedSpecific, offArchetypeHigh, weightedFit, rankScore };
    }
  }

  // Check discovered slot-level co-occurring synergy pairs from equipped endgame rares.
  const pairs = synergyPairs[itemClass] || [];
  let pairHits = 0;
  for (const [a, b] of pairs) {
    if (modKeySet.has(ruleKey(a)) && modKeySet.has(ruleKey(b))) {
      pairHits += 1;
    }
  }

  // Franken-item detection: 3+ high-tier build-specific mods spanning 2+ mutually incompatible
  // offensive domains (Spell / Attack / Minion) that no single meta archetype wants together.
  if (highSpecificMods.length >= 3 && conflictingDomains.size >= 2 && (!best || best.offArchetypeHigh >= 2)) {
    const offCount = best ? best.offArchetypeHigh : highSpecificMods.length;
    const multiplier = conflictingDomains.size >= 3 || offCount >= 3 ? 0.78 : 0.84;
    return {
      multiplier,
      status: "mixed",
      reason: `Mixed build stats (${Math.round((1 - multiplier) * 100)}% penalty): high-tier mods split across incompatible meta builds.`,
    };
  }

  if (!best) return neutral;

  const archetypeSummary =
    best.matchedCount >= 3
      ? {
          id: best.arch.id,
          name: best.arch.name,
          share: best.arch.share,
          matchedMods: best.matchedCount,
        }
      : undefined;

  // Coherent meta fit: 3+ mods (including >= 2 build-specific) align with a single meta archetype with no conflicting build-specific high mods.
  if (best.matchedCount >= 3 && best.offArchetypeHigh === 0 && best.matchedSpecific >= 2) {
    const baseBoost = best.matchedCount >= 4 ? 1.1 : 1.06;
    const pairBoost = pairHits > 0 ? 0.02 : 0;
    const multiplier = Math.min(1.12, Math.round((baseBoost + pairBoost) * 100) / 100);
    const pct = Math.round((multiplier - 1) * 100);
    const sharePct = Math.round(best.arch.share * 100);
    return {
      multiplier,
      status: "aligned",
      archetype: archetypeSummary,
      reason: `Fits ${best.arch.name}${sharePct > 0 ? ` (~${sharePct}% meta)` : ""} (+${pct}% build synergy: ${best.matchedCount} matching mods).`,
    };
  }

  return {
    multiplier: 1,
    status: "neutral",
    ...(archetypeSummary ? { archetype: archetypeSummary } : {}),
  };
}
