// Beginner-friendly 5-tier stat ranking (S+ / S / A / B / C / Ignore), bundled starter
// presets (Market Value + core archetypes + Ascendancy quick-picks), profile share codes
// (DBP1:...), and optional PoB2 smart-preset import.

import metaPresetsRaw from "../data/stat-presets.json";
import { ruleKey, type ItemRule, type ItemRules, type RuleRanges, type TierRange } from "./item-rules";

/** 5-tier priority scale + Ignore, mapped onto ItemRule scores and tier marks. */
export type StatRank = "S+" | "S" | "A" | "B" | "C" | "ignore";

/** Price-check auto-tick cutoff for ranked stats ("off" disables auto-ticking ranked stats). */
export type AutoTickRank = "off" | "S+" | "S" | "A";

export interface StatRankInfo {
  id: StatRank;
  short: string;
  label: string;
  description: string;
  score: number;
  good?: TierRange;
  fair?: TierRange;
  low?: TierRange;
}

export const STAT_RANKS: readonly StatRankInfo[] = [
  { id: "S+", short: "S+", label: "S+ Chase", description: "Build-defining / biggest price drivers (+Skills, Move Speed, Spirit)", score: 200, good: [1, 3] },
  { id: "S", short: "S", label: "S Core", description: "High-value core stats (Crit, Speed, Chaos Res, Rarity, top DPS)", score: 150, good: [1, 3] },
  { id: "A", short: "A", label: "A Strong", description: "Strong supporting stats (Life, ES, Ele Res, Attributes, Flat Damage)", score: 100, good: [1, 2], fair: [3, 5] },
  { id: "B", short: "B", label: "B Useful", description: "Nice-to-have filler stats (Leech, Regen, Secondary Defences)", score: 60, fair: [1, 4] },
  { id: "C", short: "C", label: "C Low", description: "Low-impact or situational stats (default for unranked mods)", score: 25 },
  { id: "ignore", short: "—", label: "Ignore", description: "Dead stat for this build (0 pts)", score: 0, low: [] },
];

const RANK_BY_ID: Record<StatRank, StatRankInfo> = Object.fromEntries(STAT_RANKS.map((r) => [r.id, r])) as Record<StatRank, StatRankInfo>;

/** Ordering from highest to lowest value, used for sorting and merging presets. */
const RANK_ORDER: Record<StatRank, number> = { "S+": 5, S: 4, A: 3, B: 2, C: 1, ignore: 0 };

export const rankInfo = (rank: StatRank): StatRankInfo => RANK_BY_ID[rank];

/** Converts a StatRank into RuleRanges (score + matching tier marks). */
export function ruleFromRank(rank: StatRank): RuleRanges {
  const info = RANK_BY_ID[rank];
  return {
    score: info.score,
    good: info.good ?? null,
    fair: info.fair ?? null,
    low: info.low ?? null,
  };
}

/** Infers the StatRank of an existing ItemRule (works for both Simple Builder and Advanced rules). */
export function rankOfRule(rule: ItemRule | undefined): StatRank | undefined {
  if (!rule) return undefined;
  if (typeof rule.score === "number") {
    if (rule.score >= 180) return "S+";
    if (rule.score >= 130) return "S";
    if (rule.score >= 85) return "A";
    if (rule.score >= 45) return "B";
    if (rule.score > 0) return "C";
    return "ignore";
  }
  if (rule.good) return "A";
  if (rule.fair) return "B";
  if (rule.low) return "ignore";
  return undefined;
}

/** True when a stat's rank meets or exceeds the user's auto-tick cutoff (e.g. cutoff "A" matches S+, S, A). */
export function rankMeetsCutoff(rank: StatRank | undefined, cutoff: AutoTickRank): boolean {
  if (!rank || cutoff === "off") return false;
  return RANK_ORDER[rank] >= RANK_ORDER[cutoff];
}

/** Compares two ranks; returns the higher-priority rank (used when merging presets). */
export function higherRank(a: StatRank | undefined, b: StatRank): StatRank {
  if (!a) return b;
  return RANK_ORDER[a] >= RANK_ORDER[b] ? a : b;
}

export interface MetaPresetFile {
  version: number;
  league: string;
  updatedAt: string;
  source: string;
  global: Record<string, StatRank>;
  byClass: Record<string, Record<string, StatRank>>;
}

export const META_PRESET_DATA = metaPresetsRaw as unknown as MetaPresetFile;

export interface StatPreset {
  id: string;
  name: string;
  shortDesc: string;
  global: Record<string, StatRank>;
  byClass?: Record<string, Record<string, StatRank>>;
}

/** Builds a clean ItemRules object from a preset's global + byClass rank maps. */
export function presetToRules(preset: StatPreset): ItemRules {
  const rules: ItemRule[] = [];
  const push = (type: string, itemClass: string, rank: StatRank) => {
    const r = ruleFromRank(rank);
    const entry: ItemRule = { type: ruleKey(type), itemClass, score: r.score };
    if (r.good) entry.good = r.good;
    if (r.fair) entry.fair = r.fair;
    if (r.low) entry.low = r.low;
    rules.push(entry);
  };
  for (const [type, rank] of Object.entries(preset.global)) push(type, "", rank);
  for (const [itemClass, map] of Object.entries(preset.byClass ?? {})) {
    for (const [type, rank] of Object.entries(map)) push(type, itemClass, rank);
  }
  return { mode: "exceptions", preset: preset.id, rules };
}

/** Bundled starter presets: Market Value (broad/meta) + 7 core PoE2 archetypes. */
export const STAT_PRESETS: readonly StatPreset[] = [
  {
    id: "market",
    name: "Market Value (League Meta)",
    shortDesc: "Broad trade value across all meta builds — ideal default for selling, crafting & beginners.",
    global: META_PRESET_DATA.global,
    byClass: META_PRESET_DATA.byClass,
  },
  {
    id: "life-res",
    name: "Life & Resistances",
    shortDesc: "Tanky life-based builds: maximum Life, Armour/Evasion, Chaos & Elemental Resistances.",
    global: {
      "# to maximum life": "S+",
      "#% increased maximum life": "S+",
      "#% increased movement speed": "S+",
      "#% to chaos resistance": "S",
      "#% to all elemental resistances": "S",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "#% increased armour": "A",
      "# to armour": "A",
      "#% increased evasion rating": "A",
      "# to evasion rating": "A",
      "#% increased armour and evasion": "A",
      "#% additional physical damage reduction": "A",
      "#% of armour also applies to elemental damage": "A",
      "# to strength": "A",
      "# to all attributes": "A",
      "# to spirit": "S",
      "#% increased rarity of items found": "B",
      "# to maximum energy shield": "ignore",
      "#% increased energy shield": "ignore",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
      "Body Armours": { "# to maximum life": "S+", "#% increased armour": "S", "#% increased evasion rating": "S" },
    },
  },
  {
    id: "es-ci",
    name: "Energy Shield / CI",
    shortDesc: "High Energy Shield, Spirit, Intelligence & Mana; ignores Life mods.",
    global: {
      "# to maximum energy shield": "S+",
      "#% increased energy shield": "S+",
      "#% increased maximum energy shield": "S+",
      "#% increased energy shield / # to maximum energy shield": "S+",
      "#% increased movement speed": "S+",
      "# to spirit": "S+",
      "#% to all elemental resistances": "S",
      "# to intelligence": "S",
      "# to maximum mana": "A",
      "#% increased maximum mana": "A",
      "#% increased energy shield recharge rate": "A",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "# to all attributes": "A",
      "#% increased mana regeneration rate": "B",
      "#% increased rarity of items found": "B",
      "# to maximum life": "ignore",
      "#% increased maximum life": "ignore",
      "#% to chaos resistance": "B",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
      "Body Armours": { "#% increased energy shield": "S+", "# to maximum energy shield": "S+", "# to spirit": "S+" },
      Foci: { "#% increased energy shield": "S+", "# to maximum energy shield": "S+" },
    },
  },
  {
    id: "evasion-hybrid",
    name: "Evasion / Hybrid",
    shortDesc: "Fast Evasion + ES/Life hybrid builds with Deflection, Move Speed & Dexterity.",
    global: {
      "#% increased movement speed": "S+",
      "#% increased evasion rating": "S",
      "# to evasion rating": "S",
      "#% increased evasion and energy shield": "S",
      "#% increased evasion and energy shield / # to evasion rating / # to maximum energy shield": "S+",
      "gain deflection rating equal to #% of evasion rating": "S",
      "# to maximum life": "S",
      "# to maximum energy shield": "A",
      "#% to chaos resistance": "S",
      "#% to all elemental resistances": "S",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "# to dexterity": "A",
      "# to all attributes": "A",
      "# to spirit": "S",
      "#% reduced movement speed penalty from using skills while moving": "A",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
    },
  },
  {
    id: "attack-crit",
    name: "Attack & Crit",
    shortDesc: "Bows, Crossbows, Melee & Quarterstaff builds: Phys/Ele DPS, Attack Speed, Crit & +Skills.",
    global: {
      "# to level of all attack skills": "S+",
      "# to level of all melee skills": "S+",
      "# to level of all projectile skills": "S+",
      "#% increased physical damage": "S+",
      "#% increased physical damage / # to accuracy rating": "S+",
      "adds # to # physical damage": "S+",
      "adds # to # physical damage to attacks": "S",
      "adds # to # lightning damage": "S",
      "adds # to # cold damage": "S",
      "adds # to # fire damage": "S",
      "adds # to # lightning damage to attacks": "S",
      "adds # to # cold damage to attacks": "S",
      "adds # to # fire damage to attacks": "S",
      "#% increased attack speed": "S+",
      "#% increased critical hit chance": "S",
      "#% increased critical hit chance for attacks": "S",
      "#% increased critical damage bonus": "S",
      "#% increased critical damage bonus for attack damage": "S",
      "#% to critical damage bonus": "S",
      "#% increased movement speed": "S+",
      "#% to chaos resistance": "A",
      "#% to all elemental resistances": "A",
      "# to maximum life": "A",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "leeches #% of physical damage as life": "B",
      "leeches #% of physical damage as mana": "B",
      "#% increased spell damage": "ignore",
      "#% increased cast speed": "ignore",
      "# to level of all spell skills": "ignore",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
      Bows: { "# to level of all projectile skills": "S+", "#% increased physical damage": "S+", "adds # to # physical damage": "S+" },
      Quivers: { "# to level of all projectile skills": "S+", "#% increased attack speed": "S+", "#% increased critical hit chance for attacks": "S" },
    },
  },
  {
    id: "spell-caster",
    name: "Spell & Caster",
    shortDesc: "Wands, Staves & Foci: +Spell Skills, Cast Speed, Spell/Ele Damage, Crit & Mana/ES.",
    global: {
      "# to level of all spell skills": "S+",
      "# to level of all fire spell skills": "S+",
      "# to level of all cold spell skills": "S+",
      "# to level of all lightning spell skills": "S+",
      "# to level of all physical spell skills": "S+",
      "#% more spell damage": "S+",
      "#% more spell damage / # to maximum mana": "S+",
      "#% increased cast speed": "S+",
      "#% increased spell damage": "S",
      "#% increased fire damage": "S",
      "#% increased cold damage": "S",
      "#% increased lightning damage": "S",
      "gain #% of damage as extra cold damage": "S",
      "gain #% of damage as extra fire damage": "S",
      "gain #% of damage as extra lightning damage": "S",
      "#% increased critical hit chance for spells": "S",
      "#% increased critical spell damage bonus": "S",
      "# to spirit": "S",
      "#% increased movement speed": "S+",
      "# to maximum energy shield": "A",
      "#% increased energy shield": "A",
      "# to maximum mana": "A",
      "#% increased maximum mana": "A",
      "#% increased mana regeneration rate": "A",
      "#% to chaos resistance": "A",
      "#% to all elemental resistances": "A",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "# to intelligence": "A",
      "#% increased attack speed": "ignore",
      "#% increased physical damage": "ignore",
      "adds # to # physical damage to attacks": "ignore",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
      Wands: { "# to level of all spell skills": "S+", "#% increased cast speed": "S+" },
      Staves: { "# to level of all spell skills": "S+", "#% increased cast speed": "S+" },
      Foci: { "# to level of all spell skills": "S+", "#% increased spell damage": "S", "#% increased energy shield": "S" },
    },
  },
  {
    id: "minion-spirit",
    name: "Minion & Spirit",
    shortDesc: "Sceptres & Summoners: +Minion Skills, Spirit, Allies in Presence & Minion Life.",
    global: {
      "# to level of all minion skills": "S+",
      "# to spirit": "S+",
      "#% increased spirit / # to maximum mana": "S+",
      "allies in your presence deal # to # added attack cold damage": "S",
      "allies in your presence deal # to # added attack fire damage": "S",
      "allies in your presence deal # to # added attack lightning damage": "S",
      "allies in your presence deal # to # added attack physical damage": "S",
      "allies in your presence have #% increased attack speed": "S",
      "allies in your presence have #% increased cast speed": "S",
      "allies in your presence have #% increased critical hit chance": "S",
      "allies in your presence have #% increased critical damage bonus": "S",
      "allies in your presence have #% to all elemental resistances": "A",
      "minions have #% increased maximum life": "A",
      "#% increased movement speed": "S+",
      "# to maximum energy shield": "A",
      "#% increased energy shield": "A",
      "# to maximum life": "A",
      "#% to chaos resistance": "S",
      "#% to all elemental resistances": "S",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "# to intelligence": "A",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
      Sceptres: { "# to spirit": "S+", "#% increased spirit / # to maximum mana": "S+", "# to level of all minion skills": "S+" },
      Amulets: { "# to spirit": "S+", "# to level of all minion skills": "S+" },
      "Body Armours": { "# to spirit": "S+" },
    },
  },
  {
    id: "dot-chaos",
    name: "Chaos & DoT",
    shortDesc: "Chaos spell & damage-over-time builds: +Chaos/Spell Skills, Chaos Damage, Cast Speed & ES.",
    global: {
      "# to level of all chaos spell skills": "S+",
      "# to level of all spell skills": "S+",
      "#% increased chaos damage": "S+",
      "#% increased spell damage": "S",
      "#% increased cast speed": "S",
      "#% increased movement speed": "S+",
      "# to spirit": "S",
      "#% to chaos resistance": "S",
      "#% to all elemental resistances": "S",
      "# to maximum energy shield": "A",
      "#% increased energy shield": "A",
      "# to maximum life": "A",
      "# to maximum mana": "A",
      "#% increased mana regeneration rate": "A",
      "#% to fire resistance": "A",
      "#% to cold resistance": "A",
      "#% to lightning resistance": "A",
      "# to intelligence": "A",
      "#% increased critical hit chance": "B",
      "#% increased critical damage bonus": "B",
    },
    byClass: {
      Boots: { "#% increased movement speed": "S+" },
    },
  },
];

export interface AscendancyPick {
  id: string;
  name: string;
  basePreset: string;
  boosts: Record<string, StatRank>;
}

/** Optional Ascendancy quick-picks: maps an ascendancy to a core archetype + 2–4 signature stats. */
export const ASCENDANCY_PICKS: readonly AscendancyPick[] = [
  { id: "stormweaver", name: "Stormweaver", basePreset: "spell-caster", boosts: { "# to maximum mana": "S+", "#% increased maximum mana": "S+", "#% increased mana regeneration rate": "S", "# to level of all lightning spell skills": "S+" } },
  { id: "chronomancer", name: "Chronomancer", basePreset: "spell-caster", boosts: { "#% increased cast speed": "S+", "# to maximum energy shield": "S", "#% increased mana regeneration rate": "S" } },
  { id: "invoker", name: "Invoker", basePreset: "attack-crit", boosts: { "# to spirit": "S+", "#% increased evasion and energy shield": "S", "#% increased critical hit chance": "S+", "# to level of all melee skills": "S+" } },
  { id: "acolyte", name: "Acolyte of Chayula", basePreset: "dot-chaos", boosts: { "#% to chaos resistance": "S+", "#% increased evasion and energy shield": "S", "leeches #% of physical damage as mana": "A" } },
  { id: "deadeye", name: "Deadeye", basePreset: "attack-crit", boosts: { "# to level of all projectile skills": "S+", "#% increased movement speed": "S+", "#% increased evasion rating": "S", "# to dexterity": "A" } },
  { id: "pathfinder", name: "Pathfinder", basePreset: "evasion-hybrid", boosts: { "#% increased movement speed": "S+", "#% reduced movement speed penalty from using skills while moving": "S", "# to level of all projectile skills": "S+" } },
  { id: "witchhunter", name: "Witchhunter", basePreset: "attack-crit", boosts: { "# to level of all projectile skills": "S+", "#% increased armour and evasion": "A", "# to maximum life": "S" } },
  { id: "gemling", name: "Gemling Legionnaire", basePreset: "life-res", boosts: { "# to all attributes": "S+", "# to strength": "S", "# to dexterity": "S", "# to intelligence": "S" } },
  { id: "titan", name: "Titan", basePreset: "life-res", boosts: { "# to maximum life": "S+", "#% increased armour": "S", "# to strength": "S", "# to level of all melee skills": "S+" } },
  { id: "warbringer", name: "Warbringer", basePreset: "life-res", boosts: { "# to maximum life": "S+", "#% increased armour": "S", "# to level of all melee skills": "S+", "#% additional physical damage reduction": "S" } },
  { id: "smith", name: "Smith of Kitava", basePreset: "life-res", boosts: { "#% to fire resistance": "S+", "#% to maximum fire resistance": "S+", "# to maximum life": "S+", "#% increased armour": "S" } },
  { id: "infernalist", name: "Infernalist", basePreset: "minion-spirit", boosts: { "# to spirit": "S+", "# to level of all minion skills": "S+", "# to level of all fire spell skills": "S+", "# to maximum energy shield": "S" } },
  { id: "bloodmage", name: "Blood Mage", basePreset: "spell-caster", boosts: { "# to maximum life": "S+", "#% increased critical hit chance for spells": "S+", "#% increased critical spell damage bonus": "S+" } },
  { id: "lich", name: "Lich", basePreset: "dot-chaos", boosts: { "# to maximum energy shield": "S+", "#% increased energy shield": "S+", "# to level of all chaos spell skills": "S+", "# to spirit": "S" } },
  { id: "amazon", name: "Amazon", basePreset: "attack-crit", boosts: { "#% increased critical hit chance": "S+", "#% increased critical hit chance for attacks": "S+", "# to accuracy rating": "S", "#% increased evasion rating": "S" } },
  { id: "ritualist", name: "Ritualist", basePreset: "life-res", boosts: { "#% increased rarity of items found": "S", "#% to all elemental resistances": "S+", "# to all attributes": "S" } },
  { id: "tactician", name: "Tactician", basePreset: "minion-spirit", boosts: { "# to spirit": "S+", "# to level of all projectile skills": "S+", "allies in your presence deal # to # added attack physical damage": "S" } },
];

export const getPreset = (id: string): StatPreset | undefined => STAT_PRESETS.find((p) => p.id === id);

/** Default Market Value rules used out of the box when a profile has no custom rules yet. */
let cachedMarketRules: ItemRules | undefined;
export function defaultMarketPresetRules(): ItemRules {
  if (!cachedMarketRules) cachedMarketRules = presetToRules(STAT_PRESETS[0]);
  return cachedMarketRules;
}

/**
 * Applies a starter preset (or ascendancy quick-pick) to `current` rules.
 * - "replace": replaces all rules with the preset's rules.
 * - "merge": stacks the preset onto existing rules, keeping the higher-priority rank for overlaps.
 */
export function applyPreset(current: ItemRules, presetId: string, mode: "replace" | "merge" = "replace"): ItemRules {
  const asc = ASCENDANCY_PICKS.find((a) => a.id === presetId);
  const base = asc ? getPreset(asc.basePreset) : getPreset(presetId);
  if (!base) return current;

  const incoming = presetToRules(base);
  if (asc) {
    for (const [type, rank] of Object.entries(asc.boosts)) {
      const key = ruleKey(type);
      const r = ruleFromRank(rank);
      const idx = incoming.rules.findIndex((x) => x.type === key && x.itemClass === "");
      const nextRule: ItemRule = { type: key, itemClass: "", score: r.score, ...(r.good ? { good: r.good } : {}), ...(r.fair ? { fair: r.fair } : {}), ...(r.low ? { low: r.low } : {}) };
      if (idx >= 0) incoming.rules[idx] = nextRule;
      else incoming.rules.push(nextRule);
    }
    incoming.preset = asc.id;
  }

  if (mode === "replace") return incoming;

  // Merge: keep existing rules and upgrade any overlapping rule to the higher rank.
  const merged = [...current.rules];
  for (const inc of incoming.rules) {
    const incRank = rankOfRule(inc);
    if (!incRank || incRank === "ignore") continue;
    const idx = merged.findIndex((x) => x.type === inc.type && x.itemClass === inc.itemClass);
    if (idx < 0) {
      merged.push(inc);
    } else {
      const existingRank = rankOfRule(merged[idx]);
      const winner = higherRank(existingRank, incRank);
      if (winner !== existingRank) merged[idx] = inc;
    }
  }
  return { mode: current.mode === "perType" ? "perType" : "exceptions", preset: "custom", rules: merged };
}

/** Beginner-friendly stat groups for the guided priority builder UI. */
export interface StatCategory {
  id: string;
  label: string;
  match: (key: string) => boolean;
}

export const STAT_CATEGORIES: readonly StatCategory[] = [
  { id: "skills", label: "Skills & Spirit", match: (k) => /level of all|to spirit|increased spirit|allies in your presence|minions have/.test(k) },
  { id: "offense", label: "Offense & Crit", match: (k) => /damage|critical|attack speed|cast speed|accuracy|leech|break #%/.test(k) },
  { id: "speed", label: "Speed & Utility", match: (k) => /movement speed|rarity|mana|flask|recoup/.test(k) },
  { id: "defence", label: "Life & Defences", match: (k) => /maximum life|energy shield|evasion|armour|deflection|physical damage reduction|stun/.test(k) },
  { id: "resist", label: "Resistances", match: (k) => /resistance/.test(k) },
  { id: "other", label: "Attributes & Other", match: () => true },
];

export function categoryOfStat(key: string): string {
  for (const cat of STAT_CATEGORIES) {
    if (cat.match(key)) return cat.id;
  }
  return "other";
}

// --- Profile Share Codes (DBP1:...) ---

const SHARE_PREFIX = "DBP1:";

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface DecodedProfileCode {
  name: string;
  rules: ItemRules;
}

/** Encodes a profile name + ItemRules into a compact shareable `DBP1:...` code. */
export function encodeProfileCode(name: string, rules: ItemRules): string {
  const payload = {
    v: 1,
    n: name.slice(0, 60),
    m: rules.mode,
    p: rules.preset ?? "custom",
    r: rules.rules.map((rule) => {
      const compact: Record<string, unknown> = { t: rule.type };
      if (rule.itemClass) compact.c = rule.itemClass;
      if (rule.score != null) compact.s = rule.score;
      if (rule.good) compact.g = rule.good;
      if (rule.fair) compact.f = rule.fair;
      if (rule.low) compact.l = rule.low;
      if (rule.scores?.length) compact.ts = rule.scores;
      return compact;
    }),
  };
  return SHARE_PREFIX + toBase64Url(JSON.stringify(payload));
}

/** Decodes a `DBP1:...` share code back into `{ name, rules }`, or throws a friendly error. */
export function decodeProfileCode(raw: string): DecodedProfileCode {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(SHARE_PREFIX)) {
    throw new Error("Not a valid DabloonPoe share code (must start with DBP1:).");
  }
  let parsed: Record<string, unknown>;
  try {
    const bytes = fromBase64Url(trimmed.slice(SHARE_PREFIX.length));
    parsed = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  } catch {
    throw new Error("Could not decode share code — make sure the full code was copied.");
  }
  if (parsed.v !== 1 || !Array.isArray(parsed.r)) {
    throw new Error("Unsupported or corrupted DabloonPoe share code.");
  }
  const mode = parsed.m === "global" || parsed.m === "exceptions" || parsed.m === "perType" ? parsed.m : "exceptions";
  const rules: ItemRule[] = [];
  for (const item of parsed.r) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.t !== "string" || !rec.t.trim()) continue;
    const rule: ItemRule = {
      type: rec.t.trim().toLowerCase(),
      itemClass: typeof rec.c === "string" ? rec.c : "",
    };
    if (typeof rec.s === "number" && Number.isFinite(rec.s)) rule.score = rec.s;
    if (Array.isArray(rec.g)) rule.good = rec.g as TierRange;
    if (Array.isArray(rec.f)) rule.fair = rec.f as TierRange;
    if (Array.isArray(rec.l)) rule.low = rec.l as TierRange;
    if (Array.isArray(rec.ts)) rule.scores = rec.ts as (number | null)[];
    rules.push(rule);
  }
  return {
    name: typeof parsed.n === "string" && parsed.n.trim() ? parsed.n.trim() : "Imported profile",
    rules: { mode, preset: typeof parsed.p === "string" ? parsed.p : "custom", rules },
  };
}

// --- Optional PoB2 Smart-Import ---

export interface Pob2ImportResult {
  name: string;
  summary: string;
  rules: ItemRules;
}

/** Decompresses a zlib-compressed byte stream using the standard Web DecompressionStream API. */
async function inflateZlib(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Decompression is not supported in this environment.");
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Response(stream).text();
}

/**
 * Parses a Path of Building 2 share code (base64url zlib XML) or raw `<PathOfBuilding>` XML
 * and infers a tailored starter stat-ranking profile from the build's Ascendancy and equipped gear.
 */
export async function importPob2Code(raw: string): Promise<Pob2ImportResult> {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Paste a Path of Building 2 export code first.");

  let xml = trimmed;
  if (!trimmed.startsWith("<")) {
    try {
      const bytes = fromBase64Url(trimmed.replace(/\s+/g, ""));
      xml = await inflateZlib(bytes);
    } catch {
      throw new Error("Could not decode PoB2 code — copy the full export string from Path of Building 2.");
    }
  }
  if (!/<PathOfBuilding/i.test(xml)) {
    throw new Error("This does not look like a Path of Building 2 export.");
  }

  const ascMatch = /ascendClassName="([^"]+)"/i.exec(xml);
  const classMatch = /className="([^"]+)"/i.exec(xml);
  const ascName = ascMatch?.[1]?.trim() || "";
  const className = classMatch?.[1]?.trim() || "";

  // Count recurring mod signals across equipped items in the PoB XML.
  const itemBlocks = [...xml.matchAll(/<Item\b[^>]*>([\s\S]*?)<\/Item>/gi)].map((m) => m[1]);
  const counts = new Map<string, number>();
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

  for (const block of itemBlocks) {
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || /^(Rarity:|Item Level:|Sockets:|Quality:|Armour:|Evasion:|Energy Shield:|Variant:|Selected Variant:|Implicits:|Unique ID:|Prefix:|Suffix:|\{)/.test(line)) continue;
      const k = ruleKey(line);
      if (k.includes("#")) bump(k);
    }
  }

  // Pick best starting archetype: Ascendancy match first, else infer from equipped gear stats.
  const matchedAsc = ascName
    ? ASCENDANCY_PICKS.find((a) => a.name.toLowerCase() === ascName.toLowerCase() || ascName.toLowerCase().includes(a.id))
    : undefined;

  let baseId = matchedAsc?.id;
  if (!baseId) {
    const score = (re: RegExp) => [...counts.entries()].filter(([k]) => re.test(k)).reduce((s, [, c]) => s + c, 0);
    const esScore = score(/energy shield/);
    const lifeScore = score(/maximum life/);
    const spellScore = score(/spell|cast speed/);
    const attackScore = score(/attack speed|physical damage|projectile|melee/);
    const minionScore = score(/minion|allies in your presence/);
    const chaosScore = score(/chaos damage|chaos spell/);
    if (minionScore >= 3) baseId = "minion-spirit";
    else if (chaosScore >= 2) baseId = "dot-chaos";
    else if (spellScore > attackScore && spellScore >= 2) baseId = "spell-caster";
    else if (attackScore >= 2) baseId = "attack-crit";
    else if (esScore > lifeScore && esScore >= 3) baseId = "es-ci";
    else baseId = "life-res";
  }

  let rules = applyPreset({ mode: "exceptions", rules: [] }, baseId, "replace");

  // Promote frequently repeated mods on the character's equipped gear (seen on 2+ pieces).
  const promoted: string[] = [];
  for (const [key, count] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (count < 2) break;
    if (/level of all|movement speed|to spirit/.test(key)) {
      const existing = rules.rules.find((r) => r.type === key && r.itemClass === "");
      if (!existing || (rankOfRule(existing) && RANK_ORDER[rankOfRule(existing)!] < RANK_ORDER["S+"])) {
        const rr = ruleFromRank("S+");
        rules = { ...rules, rules: [...rules.rules.filter((r) => !(r.type === key && r.itemClass === "")), { type: key, itemClass: "", score: rr.score, ...(rr.good ? { good: rr.good } : {}) }] };
        promoted.push(key);
      }
    } else if (/critical|attack speed|cast speed|chaos resistance|rarity/.test(key)) {
      const existing = rules.rules.find((r) => r.type === key && r.itemClass === "");
      if (!existing || (rankOfRule(existing) && RANK_ORDER[rankOfRule(existing)!] < RANK_ORDER.S)) {
        const rr = ruleFromRank("S");
        rules = { ...rules, rules: [...rules.rules.filter((r) => !(r.type === key && r.itemClass === "")), { type: key, itemClass: "", score: rr.score, ...(rr.good ? { good: rr.good } : {}) }] };
        promoted.push(key);
      }
    }
  }

  const label = ascName || className || getPreset(baseId)?.name || "PoB2 Build";
  const baseLabel = matchedAsc ? matchedAsc.name : (getPreset(baseId)?.name ?? baseId);
  const summary = promoted.length
    ? `Matched ${baseLabel} + boosted ${promoted.length} recurring gear stat${promoted.length === 1 ? "" : "s"} from ${itemBlocks.length} items.`
    : `Matched ${baseLabel} from ${itemBlocks.length} equipped items.`;

  return {
    name: `${label} (PoB2)`,
    summary,
    rules: { ...rules, preset: "pob2" },
  };
}

export interface SynergyResult {
  rank: StatRank;
  /** Beginner-friendly explanation shown in the rank badge tooltip when adjusted. */
  reason?: string;
}

const CASTER_SLOTS = /^(?:wands?|staves|staff|foci|focus|sceptres?)$/i;
const ARMOUR_SLOTS = /^(?:body armours?|helmets?|gloves|boots|shields?|bucklers?|foci|focus)$/i;
const WEAPON_SLOTS = /(?:sword|axe|mace|bow|crossbow|spear|dagger|claw|quarterstaff|warstaff|flail|talisman)/i;

function demoteOne(rank: StatRank): StatRank {
  if (rank === "S+") return "S";
  if (rank === "S") return "A";
  if (rank === "A") return "B";
  return rank;
}

/**
 * Adjusts a stat's rank based on item-level synergy: "% increased X" mods are worth far less
 * when the same item lacks the corresponding flat "Adds / +to X" stat (or spell/cast synergy).
 */
export function synergyAdjust(
  rawStatKey: string,
  itemClass: string,
  rank: StatRank,
  itemStatKeys: readonly string[],
): SynergyResult {
  if (rank !== "S+" && rank !== "S" && rank !== "A") return { rank };
  const key = rawStatKey.trim().toLowerCase();
  const normalized = itemStatKeys.map((k) => k.trim().toLowerCase());

  // 1. Standalone "% increased Cold/Fire/Lightning Damage" on non-caster slots (e.g. Rings).
  const elemMatch = /^#% increased (cold|fire|lightning) damage$/.exec(key);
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
  }

  // 3. Weapon "% increased Physical Damage" without flat "Adds # to # Physical Damage".
  if (WEAPON_SLOTS.test(itemClass) && key === "#% increased physical damage") {
    const hasFlatPhys = normalized.some((k) => k === "adds # to # physical damage");
    if (!hasFlatPhys) {
      const next = demoteOne(rank);
      return {
        rank: next,
        reason: `Lowered from ${rank} to ${next}: % increased Physical Damage needs flat Adds Physical Damage on the weapon for top pDPS.`,
      };
    }
  }

  return { rank };
}
