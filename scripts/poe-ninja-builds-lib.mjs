/**
 * Pure, dependency-free library for sampling and analyzing `poe.ninja` PoE2 ladder builds.
 *
 * Extracts:
 * - Stratified top-build roster across ascendancies & main skills
 * - Per-slot rare mod adoption (normalized by rare-wearing characters so unique-locked slots don't distort weights)
 * - Compact `MetaArchetype` profiles (top builds + their per-slot stat demand, top bases, top uniques)
 * - Equipped rare mod co-occurrence pairs (data-driven synergy discovery)
 */

import {
  RANK_ORDER,
  computeModQuality,
  modLineText,
  ruleKey,
} from "./meta-weights-lib.mjs";

/** Canonical PoE2 item class labels matching `scripts/update-meta-weights.mjs` and `src/item/stat-key.ts`. */
const SLOT_FALLBACK_CLASS = {
  ring: "Rings",
  ring2: "Rings",
  amulet: "Amulets",
  belt: "Belts",
  boots: "Boots",
  gloves: "Gloves",
  helm: "Helmets",
  helmet: "Helmets",
  bodyarmour: "Body Armours",
  body: "Body Armours",
  jewel: "Jewels",
  quiver: "Quivers",
};

const CLASS_ALIAS = {
  "Body Armour": "Body Armours",
  Helmet: "Helmets",
  Helm: "Helmets",
  Glove: "Gloves",
  Boot: "Boots",
  Ring: "Rings",
  Amulet: "Amulets",
  Belt: "Belts",
  Focus: "Foci",
  Shield: "Shields",
  Buckler: "Bucklers",
  Bow: "Bows",
  Crossbow: "Crossbows",
  Dagger: "Daggers",
  Quarterstaff: "Quarterstaves",
  Warstaff: "Quarterstaves",
  Spear: "Spears",
  "One Hand Mace": "One Hand Maces",
  "Two Hand Mace": "Two Hand Maces",
  Talisman: "Talismans",
  Wand: "Wands",
  Staff: "Staves",
  Sceptre: "Sceptres",
  Quiver: "Quivers",
  Jewel: "Jewels",
  // mod-data.json internal class names -> display labels
  BodyArmours: "Body Armours",
  OneHandMaces: "One Hand Maces",
  TwoHandMaces: "Two Hand Maces",
  OneHandSwords: "One Hand Swords",
  TwoHandSwords: "Two Hand Swords",
  OneHandAxes: "One Hand Axes",
  TwoHandAxes: "Two Hand Axes",
  Warstaves: "Quarterstaves",
};

export function canonicalItemClass(raw) {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  return CLASS_ALIAS[trimmed] || trimmed;
}

/**
 * Builds a `Map<lowercasedBaseName, canonicalItemClass>` from `src/data/mod-data.json`
 * so `poe.ninja` equipment items map accurately to DabloonPoe item classes.
 */
export function buildBaseClassMap(modData) {
  const map = new Map();
  for (const [baseName, info] of Object.entries(modData?.bases || {})) {
    if (!info?.itemClass) continue;
    map.set(baseName.toLowerCase(), canonicalItemClass(info.itemClass));
  }
  return map;
}

/** Resolves a `poe.ninja` equipped item's DabloonPoe itemClass using baseType first, then explicit class/slot fallback. */
export function resolveNinjaItemClass(item, baseClassMap) {
  const baseType = String(item?.baseType || item?.typeLine || "").trim();
  if (baseType && baseClassMap?.has(baseType.toLowerCase())) {
    return baseClassMap.get(baseType.toLowerCase());
  }
  if (item?.itemClass) {
    return canonicalItemClass(item.itemClass);
  }
  const slotKey = String(item?.inventoryId || item?.slot || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return SLOT_FALLBACK_CLASS[slotKey] || "";
}

/** Normalizes a `poe.ninja` item's rarity (`Rare`, `Unique`, `Magic`, `Normal`). */
export function resolveNinjaRarity(item) {
  if (typeof item?.rarity === "string" && item.rarity.trim()) {
    const r = item.rarity.trim().toLowerCase();
    if (r === "rare") return "Rare";
    if (r === "unique") return "Unique";
    if (r === "magic") return "Magic";
    if (r === "normal") return "Normal";
  }
  // GGG / poe.ninja frameType convention: 0=Normal, 1=Magic, 2=Rare, 3=Unique
  if (item?.frameType === 2) return "Rare";
  if (item?.frameType === 3) return "Unique";
  if (item?.frameType === 1) return "Magic";
  if (item?.frameType === 0) return "Normal";
  return "";
}

/** Creates a stable slug id for an archetype (e.g., `stormweaver-spark`). */
export function archetypeId(ascendancy, mainSkill) {
  const slug = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const a = slug(ascendancy);
  const m = slug(mainSkill);
  return m ? `${a}-${m}` : a || "unknown";
}

/**
 * Parses `poe.ninja` build overview payloads into a flat character roster.
 * Supports both:
 * 1. Array-of-objects format (`[{ account, name, class/ascendancy, mainSkill, level }]`)
 * 2. Columnar/dictionary-indexed format (`{ accounts, names, classes, classNames, levels, skills, skillNames }`)
 */
export function parseBuildOverview(payload) {
  if (!payload) return [];

  if (Array.isArray(payload)) {
    return payload
      .map((row) => ({
        account: String(row?.account || row?.accountName || "").trim(),
        name: String(row?.name || row?.characterName || "").trim(),
        ascendancy: String(row?.ascendancy || row?.class || row?.className || "").trim(),
        mainSkill: String(row?.mainSkill || row?.skill || (Array.isArray(row?.skills) ? row.skills[0] : "") || "").trim(),
        level: Number(row?.level) || 0,
      }))
      .filter((c) => c.ascendancy && (c.name || c.account));
  }

  // Columnar format used by poe.ninja search index payloads
  const names = payload.names || payload.characterNames || [];
  const accounts = payload.accounts || payload.accountNames || [];
  const levels = payload.levels || [];
  const classDict = payload.classNames || payload.classes?.names || [];
  const classIdx = Array.isArray(payload.classes) ? payload.classes : payload.classIndices || [];
  const skillDict = payload.skillNames || payload.allSkillNames || [];
  const skillLists = payload.skills || payload.mainSkills || [];

  const n = Math.max(names.length, accounts.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const rawClass = classIdx[i];
    const ascendancy =
      typeof rawClass === "number" ? String(classDict[rawClass] || "") : String(rawClass || "");
    const rawSkill = skillLists[i];
    let mainSkill = "";
    if (Array.isArray(rawSkill) && rawSkill.length) {
      const first = rawSkill[0];
      mainSkill = typeof first === "number" ? String(skillDict[first] || "") : String(first || "");
    } else if (typeof rawSkill === "number") {
      mainSkill = String(skillDict[rawSkill] || "");
    } else if (typeof rawSkill === "string") {
      mainSkill = rawSkill;
    }
    const account = String(accounts[i] || "").trim();
    const name = String(names[i] || "").trim();
    if (!ascendancy || (!name && !account)) continue;
    out.push({
      account,
      name,
      ascendancy: ascendancy.trim(),
      mainSkill: mainSkill.trim(),
      level: Number(levels[i]) || 0,
    });
  }
  return out;
}

/**
 * Parses `poe.ninja`'s public `build-index-state` response to extract the active league's
 * snapshot metadata and live per-ascendancy population shares (`classShares: Record<string, number>`).
 */
export function parseBuildIndexState(payload, explicitLeague = "") {
  const leagues = Array.isArray(payload?.leagueBuilds) ? payload.leagueBuilds : [];
  const snapshots = Array.isArray(payload?.snapshotVersions) ? payload.snapshotVersions : [];

  const matchLeague = (entry) => {
    const name = String(entry?.leagueName || entry?.name || "").toLowerCase();
    const url = String(entry?.leagueUrl || entry?.url || "").toLowerCase();
    if (explicitLeague) {
      const target = explicitLeague.toLowerCase();
      return name === target || url === target || url === target.replace(/\s+/g, "-");
    }
    return !/hardcore|ssf|standard|ruthless/i.test(name);
  };

  const leagueBuild =
    leagues.find((l) => matchLeague(l) && (!l.type || l.type === "exp")) ||
    leagues.find(matchLeague) ||
    leagues[0] ||
    null;

  const snap =
    snapshots.find((s) => s.type === "exp" && matchLeague(s)) ||
    snapshots.find((s) => s.type === "exp") ||
    snapshots[0] ||
    null;

  // Extract live ascendancy population shares from `statistics` (supports both count and percentage fields).
  const rawStats = Array.isArray(leagueBuild?.statistics)
    ? leagueBuild.statistics
    : Array.isArray(payload?.statistics)
      ? payload.statistics
      : [];

  const classShares = {};
  let totalCount = 0;
  for (const s of rawStats) {
    const cls = String(s?.class || s?.ascendancy || s?.name || "").trim();
    if (!cls) continue;
    if (typeof s.percentage === "number" && Number.isFinite(s.percentage) && s.percentage > 0) {
      classShares[cls] = s.percentage > 1 ? s.percentage / 100 : s.percentage;
    } else if (typeof s.count === "number" && Number.isFinite(s.count) && s.count > 0) {
      classShares[cls] = s.count;
      totalCount += s.count;
    }
  }
  if (totalCount > 0) {
    for (const cls of Object.keys(classShares)) {
      classShares[cls] = Math.round((classShares[cls] / totalCount) * 10000) / 10000;
    }
  }

  return {
    league: explicitLeague || leagueBuild?.leagueName || snap?.name || "Standard",
    overview: leagueBuild?.leagueUrl || snap?.url || (explicitLeague ? explicitLeague.toLowerCase().replace(/\s+/g, "-") : "standard"),
    version: snap?.version || "",
    snapshotName: snap?.snapshotName || "",
    totalCharacters: Number(leagueBuild?.total || totalCount) || 0,
    classShares,
  };
}

/**
 * Updates bundled archetype `share` values using live per-ascendancy population shares
 * from `poe.ninja`'s public `build-index-state` API, splitting evenly if multiple archetypes
 * share the same ascendancy.
 */
export function applyLiveArchetypeShares(archetypes, classShares) {
  if (!Array.isArray(archetypes) || !archetypes.length || !classShares || !Object.keys(classShares).length) {
    return archetypes;
  }
  const byLower = new Map(Object.entries(classShares).map(([k, v]) => [k.toLowerCase(), v]));
  const ascCounts = new Map();
  for (const a of archetypes) {
    const key = String(a.ascendancy || "").toLowerCase();
    ascCounts.set(key, (ascCounts.get(key) || 0) + 1);
  }
  return archetypes
    .map((a) => {
      const key = String(a.ascendancy || "").toLowerCase();
      const liveShare = byLower.get(key);
      if (typeof liveShare !== "number" || !Number.isFinite(liveShare) || liveShare <= 0) return a;
      const split = ascCounts.get(key) || 1;
      return { ...a, share: Math.round((liveShare / split) * 1000) / 1000 };
    })
    .sort((a, b) => (b.share || 0) - (a.share || 0));
}

/**
 * Groups a ladder roster into `Ascendancy + Main Skill` archetypes and selects a stratified
 * sample of top characters per archetype (highest level first) to avoid over-sampling one build.
 */
export function selectStratifiedSample(
  roster,
  { maxArchetypes = 14, maxPerArchetype = 30, minArchetypeShare = 0.015, minArchetypeCount = 3 } = {},
) {
  const total = roster.length;
  if (!total) return { archetypes: [], sample: [] };

  const groups = new Map();
  for (const c of roster) {
    const asc = c.ascendancy || "Unknown";
    const skill = c.mainSkill || "General";
    const id = archetypeId(asc, skill);
    if (!groups.has(id)) {
      groups.set(id, {
        id,
        name: skill && skill !== "General" ? `${skill} ${asc}` : asc,
        ascendancy: asc,
        mainSkill: skill,
        members: [],
      });
    }
    groups.get(id).members.push(c);
  }

  const ranked = [...groups.values()]
    .map((g) => ({
      ...g,
      count: g.members.length,
      share: g.members.length / total,
    }))
    .filter((g) => g.count >= minArchetypeCount && g.share >= minArchetypeShare)
    .sort((a, b) => b.count - a.count)
    .slice(0, maxArchetypes);

  const sample = [];
  const archetypes = [];
  for (const g of ranked) {
    const sortedMembers = [...g.members].sort((a, b) => (b.level || 0) - (a.level || 0));
    const picked = sortedMembers.slice(0, maxPerArchetype);
    archetypes.push({
      id: g.id,
      name: g.name,
      ascendancy: g.ascendancy,
      mainSkill: g.mainSkill,
      share: Math.round(g.share * 10000) / 10000,
      ladderCount: g.count,
      sampleTarget: picked.length,
    });
    for (const m of picked) {
      sample.push({
        ...m,
        archetypeId: g.id,
        archetypeName: g.name,
        archetypeShare: g.share,
      });
    }
  }
  return { archetypes, sample };
}

/**
 * Extracts a privacy-minimal equipped-gear snapshot from a `poe.ninja` character JSON payload.
 * Supports both `{ items: [{ itemData: {...}, itemSlot }] }` (poe.ninja format) and flat `{ items: [...] }`.
 */
export function extractCharacterSnapshot(charPayload, baseClassMap, meta = {}) {
  const rawItems = Array.isArray(charPayload?.items)
    ? charPayload.items
    : Array.isArray(charPayload?.equipment)
      ? charPayload.equipment
      : [];

  const ascendancy = String(meta.ascendancy || charPayload?.ascendancy || charPayload?.class || "").trim();
  const mainSkill = String(meta.mainSkill || charPayload?.mainSkill || "").trim();
  const id = meta.archetypeId || archetypeId(ascendancy, mainSkill);
  const name = meta.archetypeName || (mainSkill ? `${mainSkill} ${ascendancy}`.trim() : ascendancy);

  const items = [];
  for (const raw of rawItems) {
    const item = raw?.itemData || raw;
    if (!item || typeof item !== "object") continue;
    const rarity = resolveNinjaRarity(item);
    if (rarity !== "Rare" && rarity !== "Unique") continue;

    const itemClass = resolveNinjaItemClass(
      { ...item, slot: raw?.itemSlot ?? item.inventoryId },
      baseClassMap,
    );
    if (!itemClass) continue;

    const baseType = String(item.baseType || item.typeLine || "").trim();
    const uniqueName = rarity === "Unique" ? String(item.name || "").trim() : "";
    const mods =
      rarity === "Rare"
        ? [
            ...(item.explicitMods || []),
            ...(item.fracturedMods || []),
            ...(item.desecratedMods || []),
          ]
            .map(modLineText)
            .filter(Boolean)
        : [];

    items.push({
      itemClass,
      rarity,
      baseType,
      ...(uniqueName ? { uniqueName } : {}),
      ilvl: typeof item.ilvl === "number" ? item.ilvl : 0,
      mods,
    });
  }

  return {
    archetypeId: id,
    archetypeName: name,
    ascendancy,
    mainSkill,
    archetypeShare: typeof meta.archetypeShare === "number" ? meta.archetypeShare : null,
    level: Number(meta.level || charPayload?.level) || 0,
    items,
  };
}

/**
 * Maps a `poe.ninja` equipped rare adoption rate (`weightedAdoption` in `[0, 1]`) and rare item support
 * into a DabloonPoe stat rank (`S+` / `S` / `A` / `B` / `null`).
 */
export function rankFromNinjaAdoption(weightedAdoption, count, rareCount) {
  if (count < 4 || rareCount < 6 || weightedAdoption < 0.14) return null;
  if (weightedAdoption >= 0.58 && count >= 8) return "S+";
  if (weightedAdoption >= 0.38 && count >= 6) return "S";
  if (weightedAdoption >= 0.24 && count >= 5) return "A";
  if (weightedAdoption >= 0.14 && count >= 4) return "B";
  return null;
}

/**
 * Analyzes sampled `poe.ninja` character snapshots into:
 * 1. `perSlotAdoption`: per-itemClass weighted mod adoption (normalized over rare-wearing items in that slot)
 * 2. `archetypes`: compact `MetaArchetype[]` profiles ready to embed in `src/data/stat-presets.json`
 * 3. `synergyPairs`: high-lift equipped mod co-occurrence pairs per itemClass
 */
export function analyzeNinjaBuilds(characters, knownKeys, rangeIndex, opts = {}) {
  const {
    minArchetypeChars = 3,
    minSlotRareItems = 3,
    minModAdoptionForArchetype = 0.22,
    maxModsPerArchetypeSlot = 8,
    maxArchetypes = 12,
    minPairSupport = 4,
    minPairLift = 1.45,
    maxPairsPerSlot = 12,
  } = opts;

  // Group characters by archetype so we can weight each character by (archetypeShare / sampledInArchetype).
  const byArch = new Map();
  for (const ch of characters || []) {
    const id = ch.archetypeId || archetypeId(ch.ascendancy, ch.mainSkill);
    if (!byArch.has(id)) {
      byArch.set(id, {
        id,
        name: ch.archetypeName || (ch.mainSkill ? `${ch.mainSkill} ${ch.ascendancy}`.trim() : ch.ascendancy || id),
        ascendancy: ch.ascendancy || "",
        mainSkill: ch.mainSkill || "",
        explicitShare: typeof ch.archetypeShare === "number" && ch.archetypeShare > 0 ? ch.archetypeShare : null,
        chars: [],
      });
    }
    byArch.get(id).chars.push(ch);
  }

  const totalChars = (characters || []).length || 1;
  for (const arch of byArch.values()) {
    arch.share = arch.explicitShare ?? arch.chars.length / totalChars;
    // Per-character weight so an archetype with 20% ladder share contributes 0.20 total weight regardless of sample size.
    arch.charWeight = arch.share / Math.max(1, arch.chars.length);
  }

  // Global per-slot accumulators (normalized by rare-wearing items, NOT unique-locked items).
  const slotTotals = new Map(); // itemClass -> { totalW, rareW, totalCount, rareCount, mods: Map, pairs: Map }
  const ensureSlot = (cls) => {
    if (!slotTotals.has(cls)) {
      slotTotals.set(cls, {
        totalW: 0,
        rareW: 0,
        totalCount: 0,
        rareCount: 0,
        mods: new Map(),
        pairs: new Map(),
      });
    }
    return slotTotals.get(cls);
  };

  const archetypesOut = [];

  for (const arch of byArch.values()) {
    const archSlots = new Map(); // itemClass -> { total, rare, mods: Map<k, count>, bases: Map<base, count> }
    const archUniques = new Map();
    const archGlobalMods = new Map();

    for (const ch of arch.chars) {
      const w = arch.charWeight;
      for (const item of ch.items || []) {
        const cls = item.itemClass;
        if (!cls) continue;

        const gSlot = ensureSlot(cls);
        gSlot.totalW += w;
        gSlot.totalCount += 1;

        if (!archSlots.has(cls)) {
          archSlots.set(cls, { total: 0, rare: 0, mods: new Map(), bases: new Map() });
        }
        const aSlot = archSlots.get(cls);
        aSlot.total += 1;

        if (item.rarity === "Unique") {
          if (item.uniqueName) {
            archUniques.set(item.uniqueName, (archUniques.get(item.uniqueName) || 0) + 1);
          }
          continue;
        }
        if (item.rarity !== "Rare") continue;

        gSlot.rareW += w;
        gSlot.rareCount += 1;
        aSlot.rare += 1;
        if (item.baseType) {
          aSlot.bases.set(item.baseType, (aSlot.bases.get(item.baseType) || 0) + 1);
        }

        // Deduplicate keys within a single item, keeping best roll quality.
        const itemQualities = new Map();
        for (const rawLine of item.mods || []) {
          const line = modLineText(rawLine);
          if (!line) continue;
          const key = ruleKey(line);
          if (!key || (knownKeys && !knownKeys.has(key))) continue;
          const q = computeModQuality(line, key, rangeIndex);
          const prev = itemQualities.get(key) || 0;
          if (q > prev) itemQualities.set(key, q);
        }

        const keys = [...itemQualities.keys()].sort();
        for (const k of keys) {
          const q = itemQualities.get(k);
          if (!gSlot.mods.has(k)) gSlot.mods.set(k, { wPresence: 0, wQuality: 0, count: 0 });
          const m = gSlot.mods.get(k);
          m.wPresence += w;
          m.wQuality += w * q;
          m.count += 1;

          aSlot.mods.set(k, (aSlot.mods.get(k) || 0) + 1);
          archGlobalMods.set(k, (archGlobalMods.get(k) || 0) + 1);
        }

        // Pairwise co-occurrence on equipped rares for synergy discovery.
        for (let i = 0; i < keys.length; i++) {
          for (let j = i + 1; j < keys.length; j++) {
            const pk = `${keys[i]}\0${keys[j]}`;
            if (!gSlot.pairs.has(pk)) gSlot.pairs.set(pk, { a: keys[i], b: keys[j], wBoth: 0, count: 0 });
            const pair = gSlot.pairs.get(pk);
            pair.wBoth += w;
            pair.count += 1;
          }
        }
      }
    }

    if (arch.chars.length >= minArchetypeChars) {
      const byClass = {};
      const topBases = {};
      for (const [cls, s] of archSlots.entries()) {
        if (s.rare < minSlotRareItems) continue;
        const rankedMods = [...s.mods.entries()]
          .map(([k, c]) => [k, Math.round((c / s.rare) * 100) / 100])
          .filter(([, rate]) => rate >= minModAdoptionForArchetype)
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, maxModsPerArchetypeSlot);
        if (rankedMods.length) {
          byClass[cls] = Object.fromEntries(rankedMods);
        }
        const bases = [...s.bases.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 3)
          .map(([b]) => b);
        if (bases.length) topBases[cls] = bases;
      }

      const coreStats = [...archGlobalMods.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 12)
        .map(([k]) => k);

      const topUniques = [...archUniques.entries()]
        .filter(([, c]) => c / arch.chars.length >= 0.25)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 6)
        .map(([u]) => u);

      if (Object.keys(byClass).length > 0) {
        archetypesOut.push({
          id: arch.id,
          name: arch.name,
          ascendancy: arch.ascendancy,
          mainSkill: arch.mainSkill,
          share: Math.round(arch.share * 1000) / 1000,
          sampleSize: arch.chars.length,
          coreStats,
          byClass,
          ...(Object.keys(topBases).length ? { topBases } : {}),
          ...(topUniques.length ? { topUniques } : {}),
        });
      }
    }
  }

  archetypesOut.sort((a, b) => b.share - a.share || b.sampleSize - a.sampleSize);

  const perSlotAdoption = new Map();
  const synergyPairs = {};

  for (const [cls, s] of slotTotals.entries()) {
    if (s.rareCount < minSlotRareItems || s.rareW <= 0) continue;
    const rareShare = s.totalW > 0 ? s.rareW / s.totalW : 1;
    const slotMap = new Map();

    for (const [k, m] of s.mods.entries()) {
      const adoption = m.wPresence / s.rareW;
      const qualityAvg = m.wPresence > 0 ? m.wQuality / m.wPresence : 1;
      // Quality-weighted adoption rewards mods that top builds roll high tiers of.
      const weightedAdoption = adoption * (0.65 + 0.35 * qualityAvg);
      const rank = rankFromNinjaAdoption(weightedAdoption, m.count, s.rareCount);
      slotMap.set(k, {
        adoption,
        weightedAdoption,
        qualityAvg,
        count: m.count,
        rareCount: s.rareCount,
        rareShare,
        rank,
      });
    }
    perSlotAdoption.set(cls, slotMap);

    // Compute lift = P(A and B) / (P(A) * P(B)) for equipped rare pairs.
    const pairs = [];
    for (const p of s.pairs.values()) {
      if (p.count < minPairSupport) continue;
      const pAB = p.wBoth / s.rareW;
      const pA = (s.mods.get(p.a)?.wPresence || 0) / s.rareW;
      const pB = (s.mods.get(p.b)?.wPresence || 0) / s.rareW;
      if (pA <= 0 || pB <= 0) continue;
      const lift = pAB / (pA * pB);
      if (lift >= minPairLift) {
        pairs.push({
          a: p.a,
          b: p.b,
          support: p.count,
          lift: Math.round(lift * 100) / 100,
        });
      }
    }
    pairs.sort((x, y) => y.lift - x.lift || y.support - x.support);
    if (pairs.length) {
      synergyPairs[cls] = pairs.slice(0, maxPairsPerSlot).map((p) => [p.a, p.b]);
    }
  }

  return {
    perSlotAdoption,
    archetypes: archetypesOut.slice(0, maxArchetypes),
    synergyPairs,
  };
}

/**
 * Dual-signal blender: combines Trade2 Ridge regression (`beta`) with `poe.ninja` equipped
 * ladder adoption (`weightedAdoption`) for a single item class.
 *
 * - Both agree: strong promotion to `S+` / `S` / `A`
 * - Sniped-item rescue: very high `poe.ninja` adoption rescues stats that disappear too fast from Trade2
 * - Mid-market preservation: strong Trade2 price drivers are preserved even when mirror-tier builds skip them
 */
export function blendTradeAndNinjaSlot(tradeSlotMap, ninjaSlotMap, opts = {}) {
  const { tradeWeight = 0.55, ninjaWeight = 0.45 } = opts;
  const allKeys = new Set([
    ...(tradeSlotMap ? tradeSlotMap.keys() : []),
    ...(ninjaSlotMap ? ninjaSlotMap.keys() : []),
  ]);

  const blended = new Map();
  for (const k of allKeys) {
    const t = tradeSlotMap?.get(k);
    const n = ninjaSlotMap?.get(k);

    if (t && !n) {
      blended.set(k, {
        score: t.score,
        beta: t.beta ?? t.score,
        adoption: 0,
        rank: t.rank,
        count: t.count,
        source: "trade2",
      });
      continue;
    }

    if (!t && n) {
      // Sniped-item rescue: high equipped adoption on top builds even when absent from Trade2 snapshot.
      let rescueRank = null;
      if (n.weightedAdoption >= 0.6 && n.count >= 8) rescueRank = "S+";
      else if (n.weightedAdoption >= 0.38 && n.count >= 6) rescueRank = "S";
      else if (n.weightedAdoption >= 0.25 && n.count >= 5) rescueRank = "A";
      blended.set(k, {
        score: n.weightedAdoption,
        beta: null,
        adoption: n.weightedAdoption,
        rank: rescueRank,
        count: n.count,
        source: "ninja-rescue",
      });
      continue;
    }

    // Both Trade2 and poe.ninja observed this stat.
    // Normalize Trade2 beta (~0..0.85) and Ninja weightedAdoption (~0..0.75) onto comparable [0, 1+] scale.
    const tNorm = Math.max(0, (t.beta ?? t.score) / 0.7);
    const nNorm = Math.max(0, n.weightedAdoption / 0.58);
    const composite = tradeWeight * tNorm + ninjaWeight * nNorm;

    let rank = null;
    if (composite >= 0.95 && t.count + n.count >= 8) rank = "S+";
    else if (composite >= 0.65 && t.count + n.count >= 6) rank = "S";
    else if (composite >= 0.42 && t.count + n.count >= 5) rank = "A";
    else if (composite >= 0.25 && t.count + n.count >= 4) rank = "B";

    // Mid-market preservation: never drop a strong Trade2 price driver below its Trade2 rank.
    if (t.rank && (!rank || RANK_ORDER[t.rank] > RANK_ORDER[rank])) {
      rank = t.rank;
    }
    // Sniped-item rescue when Trade2 beta was noisy/low but top builds heavily equip it.
    if (n.rank && (!rank || RANK_ORDER[n.rank] > RANK_ORDER[rank]) && n.weightedAdoption >= 0.38 && n.count >= 6) {
      rank = n.rank;
    }

    blended.set(k, {
      score: Math.round(composite * 1000) / 1000,
      beta: t.beta ?? t.score,
      adoption: Math.round(n.weightedAdoption * 1000) / 1000,
      rank,
      count: t.count + n.count,
      source: "blended",
    });
  }

  return blended;
}
