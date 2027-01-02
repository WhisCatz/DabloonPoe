// Price check: the item as rows you can tick (its modifiers, the totals the trade site adds up,
// its defences or weapon DPS), pre-ticked by tier, and the official trade site search they make.
// Here only the search is built: TradePanel.vue sends it (trade_search), or opens it in the browser.

import tradeData from "../data/trade-data.json";
import { classLabel, statKey } from "./stat-key";
import { readInstilled } from "./instilling";
import { affixSlots, isSimpleCopy, stripGrantedSkillNotes, type Defences, type ParsedItem } from "./parser";
import { findBaseName, isRelic, type ModData, type TradeStatIds } from "./possible-mods";
import { ELEMENTS, weaponDps, type Element, type Range } from "./weapon";
import type { SaleType } from "../settings";
import { gemQuery } from "./gem-trade";
import { isCraftingBase, normalQuality, normalSockets } from "./exceptional";
import { modTypes, ruleFor, ruleKey, type ItemRules } from "./item-rules";
import { rankMeetsCutoff, rankOfRule, type AutoTickRank, type StatRank } from "./stat-ranking";

export const TRADE_SITE = "https://www.pathofexile.com/trade2/search/poe2";
export const DEFAULT_UPGRADE_MIN_PERCENT = 105;

/** The search options (Options → Price check). */
export interface TradeOptions {
  /** Only the item's base, or any item of its kind ("Body Armour"…). */
  sameBase: boolean;
  /** Only items of this rarity (not uniques: "any"); set in the panel. */
  rarity?: SearchRarity;
  /** Corrupted, Mirrored…: with, without, or either; set in the panel (all "any" at first). */
  states?: ItemStates;
  /** The rarity searched at first: see RarityFilter. */
  rarityFilter: RarityFilter;
  /** Only items needing at most this character level (levelling gear); set in the panel. */
  maxRequiredLevel?: number;
  /** Optional minimum item level, independent of equip requirements. */
  minItemLevel?: number;
  /** Optional minimum item quality (ignored for catalyst qualityType and gems). */
  minQuality?: number;
  /** Each value is searched from this share of the item's, in percent: 100 = the exact value. */
  minPercent: number;
  /** Which listings (the trade site's "status"); Instant Buyout by default. */
  saleType: SaleType;
  /** Pre-ticked: the modifiers from tier `tickTierMin` to tier `tickTier` (T1–T2 by default)… */
  tickTierMin: number;
  tickTier: number;
  /** …or, when the item has none, the modifiers in its N best tiers. */
  bestTiers: number;
  /** Prices shown in the overlay: 10 or 20 cheapest. */
  listings: number;
  /** Totals (life, resistances…), defences and DPS: ticked as such, as the modifiers in them, or both. */
  totals: TotalsMode;
  /** A unique's lines ticked at first: the rolled ones (they tell copies apart), all of them, or none. */
  uniqueTicks: UniqueTicks;
  /** Which leveled granted skills start ticked: all (except shields), Level 19+ only, all including shields, or off. */
  grantedSkillTicks?: GrantedSkillTicks;
  /** Rows ticked whatever the tiers of their modifiers. */
  alwaysTick: AlwaysTick[];
  /** Rows ticked at first: as the settings above say, or all / none of them (overriding them). */
  startTicks: StartTicks;
  /** The user's account ("Name#1234"): highlighted in the price check results. */
  account: string;
  /** Optional POESESSID session cookie for authenticated PoE2 trade searches. */
  poesessid?: string;
  /** Relax button step in percent (default 10 = -10%). */
  relaxStep?: number;
  /** Show the Estimated Value / Range / Reliability card above results. */
  showEstimate?: boolean;
  /** Automatically search when opening the price check (off = manual Search). */
  autoSearch?: boolean;
  /** Automatically tick premium stats from the active build profile on Similar price checks. */
  autoTickPremium?: boolean;
  /** Minimum stat rank to auto-tick on Similar price checks ("S+", "S", "A", or "off"). */
  autoTickRank?: "off" | "S+" | "S" | "A";
  /** Automatically open the official trade site when an in-overlay query hits GGG's complexity limit (off by default). */
  autoOpenComplex?: boolean;
  /** Currency highlighted in the Estimated Value hover conversion popover ("chaos" by default, or "none"). */
  highlightConversion?: "chaos" | "exalted" | "annul" | "none";
  /** Optional flexible rare mod matching (`count` group for non-pinned ticked mods, keeping pinned S+ mods in `and`). */
  flexibleMods?: FlexibleMods;
}

export interface FlexibleMods {
  /** Minimum number of flexible (non-pinned) mods required to match. */
  min: number;
  /** Row keys that remain strictly required (`and`), e.g. S+ chase stats. */
  pinnedKeys?: string[];
}

export type TotalsMode = "total" | "mods" | "both";
export type GrantedSkillTicks = "all" | "high" | "all-with-shields" | "off";
/** Innate defensive weapon/shield skills whose level rarely drives price (left visible-but-unticked by default). */
export const SHIELD_INNATE_SKILLS = new Set(["skill.shield_block", "skill.parry"]);
export type SearchRarity = "any" | "normal" | "magic" | "rare";
/** "normal-magic": the item's own when it is Normal or Magic, else no filter. "none": every rarity but
 *  unique. "item": the item's own, Rare included. */
export type RarityFilter = "normal-magic" | "none" | "item";
/** The rarity searched at first, as the options say. */
export function startRarity(item: ParsedItem, filter: RarityFilter | undefined): SearchRarity {
  if (filter === "item") return itemRarity(item);
  // Only for kinds of items that come in several rarities: currency, gems, keys, coins stay "any".
  if (filter === "none" || !COPIED_CATEGORIES.has(item.itemClass)) return "any";
  return item.rarity === "Normal" || item.rarity === "Magic" ? itemRarity(item) : "any";
}
/** The item's own rarity. */
export const itemRarity = (item: ParsedItem): SearchRarity =>
  item.rarity === "Normal" ? "normal" : item.rarity === "Magic" ? "magic" : item.rarity === "Rare" ? "rare" : "any";

/** Categories whose modifier pools depend on item level (jewels, waystones, tablets roll all mods from ilvl 1). */
const LEVELLED_CATEGORY = /^(?:weapon|armour|accessory|flask)\.|^sanctum\.relic$/;

/** Whether Same Base starts enabled: user setting, waystones, tablets, or resolved Normal/Magic crafting bases. */
export const startSameBase = (found: TradeRows, sameBase: boolean): boolean =>
  sameBase || found.category === "map.waystone" || found.category === "map.tablet" || (found.craftable && found.resolved && !found.unique && !!found.category);

/** Minimum item level enabled at start: the item's own for craftable levelled bases. */
export function startItemLevel(item: ParsedItem, startTicks?: StartTicks): number | undefined {
  if (startTicks === "none" || !isCraftingBase(item) || !LEVELLED_CATEGORY.test(COPIED_CATEGORIES.get(item.itemClass) ?? "")) return undefined;
  return item.itemLevel;
}

/** Minimum quality enabled at start: the item's own for craftable bases with exceptional (> normal cap) quality. */
export function startQuality(item: ParsedItem, found: TradeRows, startTicks?: StartTicks): number | undefined {
  if (startTicks === "none" || !found.craftable || found.exceptionalQuality === undefined) return undefined;
  return item.quality;
}

/** What was done to an item for good, each a filter of the trade site ("misc_filters"). */
export type ItemState = "corrupted" | "twice_corrupted" | "mirrored" | "sanctified" | "fractured_item" | "desecrated";
export type StateChoice = "any" | "true" | "false";
export type ItemStates = Record<ItemState, StateChoice>;
export const ITEM_STATES: { id: ItemState; label: string }[] = [
  { id: "corrupted", label: "Corrupted" },
  { id: "twice_corrupted", label: "Twice Corrupted" },
  { id: "mirrored", label: "Mirrored" },
  { id: "sanctified", label: "Sanctified" },
  { id: "fractured_item", label: "Fractured" },
  { id: "desecrated", label: "Desecrated" },
];
/** The states searched at first: no item is left out, whatever the state of the copied one. Only the
 *  user filters them. */
export const startStates = (): ItemStates => ({ corrupted: "any", twice_corrupted: "any", mirrored: "any", sanctified: "any", fractured_item: "any", desecrated: "any" });
/** The states a gem can be filtered by. */
export const GEM_STATES = ITEM_STATES.filter((s) => s.id === "corrupted");
export type UniqueTicks = "rolled" | "all" | "none";
export type StartTicks = "settings" | "all" | "none";
/** Defences (Armour, Evasion, Energy Shield), resistance, life and attribute totals, Total / Physical / Elemental DPS. */
export type AlwaysTick = "defences" | "resistances" | "life" | "attributes" | "dps" | "pdps" | "edps";

/** Whether a row is one of the kinds the user always ticks. */
export function alwaysTicked(r: TradeRow, kinds: readonly AlwaysTick[]): boolean {
  if (r.group === "defence") return kinds.includes("defences") && (r.target.id === "ar" || r.target.id === "ev" || r.target.id === "es");
  if (r.group === "total") {
    if (/_resistance$/.test(r.target.id)) return kinds.includes("resistances");
    if (r.target.id === "pseudo.pseudo_total_life") return kinds.includes("life");
    if (/_(?:strength|dexterity|intelligence|attributes)$/.test(r.target.id)) return kinds.includes("attributes");
    return false;
  }
  if (r.group === "weapon") return kinds.includes(r.target.id as AlwaysTick);
  return false;
}

export const DEFAULT_TRADE_OPTIONS: TradeOptions = {
  sameBase: false,
  minPercent: 90,
  saleType: "securable",
  tickTierMin: 1,
  tickTier: 2,
  listings: 10,
  totals: "both",
  uniqueTicks: "rolled",
  grantedSkillTicks: "all",
  alwaysTick: ["defences", "resistances", "life", "dps", "edps"],
  startTicks: "settings",
  account: "",
  bestTiers: 2,
  rarityFilter: "item",
  relaxStep: 10,
  showEstimate: true,
  autoSearch: false,
  autoOpenComplex: false,
  autoTickPremium: true,
  autoTickRank: "A",
  highlightConversion: "chaos",
};

/** The listing types, in the trade site's order, with its names. */
export const SALE_TYPES: { id: SaleType; label: string }[] = [
  { id: "available", label: "Instant Buyout and In Person" },
  { id: "securable", label: "Instant Buyout" },
  { id: "onlineleague", label: "In Person (Online in League)" },
  { id: "online", label: "In Person (Online)" },
  { id: "any", label: "Any" },
];

/** Trade site category of each item class (the mod data's classes). */
const CATEGORIES: Record<string, string> = {
  "One Hand Sword": "weapon.onesword",
  "Two Hand Sword": "weapon.twosword",
  "One Hand Axe": "weapon.oneaxe",
  "Two Hand Axe": "weapon.twoaxe",
  "One Hand Mace": "weapon.onemace",
  "Two Hand Mace": "weapon.twomace",
  Spear: "weapon.spear",
  Claw: "weapon.claw",
  Dagger: "weapon.dagger",
  Warstaff: "weapon.warstaff",
  Flail: "weapon.flail",
  Wand: "weapon.wand",
  Staff: "weapon.staff",
  Bow: "weapon.bow",
  Crossbow: "weapon.crossbow",
  Sceptre: "weapon.sceptre",
  TrapTool: "weapon.trap",
  Talisman: "weapon.talisman",
  "Body Armour": "armour.chest",
  Helmet: "armour.helmet",
  Gloves: "armour.gloves",
  Boots: "armour.boots",
  TowerShield: "armour.shield",
  Targe: "armour.shield",
  CrestShield: "armour.shield",
  Buckler: "armour.buckler",
  Focus: "armour.focus",
  Quiver: "armour.quiver",
  Amulet: "accessory.amulet",
  Ring: "accessory.ring",
  Belt: "accessory.belt",
  Jewel: "jewel",
  LifeFlask: "flask.life",
  ManaFlask: "flask.mana",
  UtilityFlask: "flask.charm",
  Map: "map.waystone",
  TowerAugmentation: "map.tablet",
  Relic: "sanctum.relic",
};

/** The same categories by the item class as copied ("Boots", "Relics"), for a base the data doesn't know. */
const COPIED_CATEGORIES = new Map(Object.entries(CATEGORIES).map(([cls, category]) => [classLabel(cls), category]));

/** Shown instead of searching for an item whose base and kind are both unknown. */
export const UNKNOWN_BASE = "DabloonPoe doesn't know this item's base type, so no search was sent.";

export type RowGroup = "waystone" | "weapon" | "defence" | "total" | "socket" | "implicit" | "prefix" | "suffix" | "unique" | "enchant" | "skill" | "rune";
export type ModOrigin = "fractured" | "desecrated" | "crafted" | "corrupted";

/** One thing the search can ask for. */
export interface TradeRow {
  /** Original copied lines, including contributions merged into this row. */
  sourceKeys?: string[];
  key: string;
  group: RowGroup;
  /** What is shown: the modifier line as copied, or a total ("Evasion Rating", "total maximum Life"). */
  label: string;
  /** Trade filter: a stat id ("explicit.stat_…", "pseudo.…"), equipment filter ("ev", "pdps"…), or map filter ("map_packsize"…). */
  /** alts: the same text's other stat ids; weighted: combined stats (weightedOverlay in-overlay to stay under unauthenticated complexity limits, full weighted on site). */
  target:
    | { kind: "stat"; id: string; alts?: string[]; weighted?: string[]; weightedOverlay?: string[]; alwaysWeight?: boolean; explicitId?: string }
    | { kind: "equipment"; id: string }
    | { kind: "map"; id: string };
  /** Special mod origin (Fractured, Desecrated, Crafted, Corrupted) that can be searched specifically or as a generic explicit. */
  origin?: ModOrigin;
  /** The item's value (negative for a "reduced" line searched as "increased"). */
  value: number;
  /** Negative as written on the item ("-13% to Cold Resistance"): searched as a minimum. */
  negative?: boolean;
  /** The tier's roll range, for a modifier from the advanced copy. */
  range?: [number, number];
  tier?: number;
  /** Totals: the rows they add up. Modifiers: the totals they are counted in. */
  parts?: string[];
  partOf?: string[];
  /** Shown next to the value, e.g. "Q20" when the value is the one at 20% quality. */
  note?: string;
  /** With "Q20": the value on the item as it is now (less quality). */
  now?: number;
  /** Exceptional: what this kind of item normally stops at, the value being higher. */
  usual?: number;
  /** No value to compare ("You are Immune to Bleeding"): searched as present or not. */
  flag?: boolean;
}

/** What the user picked on a row. */
export interface RowPick {
  checked: boolean;
  min?: number;
  max?: number;
  /** For fractured/desecrated/crafted/corrupted mods: true searches that specific origin group, false searches any explicit. */
  useOrigin?: boolean;
}
export type Picks = Record<string, RowPick>;

export interface TradeRows {
  rows: TradeRow[];
  /** Modifier lines the trade site doesn't know (left out). */
  unknown: string[];
  /** The base to search, or the copied name line when the base isn't known (`resolved` false: never searched). */
  base: string;
  resolved: boolean;
  /** Something to search by: the base or the kind of item (otherwise no search is sent). */
  searchable: boolean;
  /** Trade category of the base, when known (searching "any item of its kind"). */
  category?: string;
  unique: boolean;
  /** Normal or Magic and still to be crafted: what is Exceptional on it is ticked. */
  craftable: boolean;
  /** Item rarity ("Normal", "Magic", "Rare", "Unique", ...). */
  rarity: ParsedItem["rarity"];
  /** Usual quality cap (20, or 40 for Greatbow/Warbow) when item quality exceeds it. */
  exceptionalQuality?: number;
}

// --- Values ------------------------------------------------------------------------------------

const NUM = String.raw`[+-]?\d+(?:[.,]\d+)?`;
const VALUE = new RegExp(String.raw`(${NUM})(?:\((${NUM})-(${NUM})\))?`, "g");
const num = (s: string) => Number(s.replace(",", "."));

/**
 * The value the trade site compares (the average for "Adds X to Y") and the tier's roll range.
 * A minus sign counts ("-13% to Cold Resistance"), but not the dash of "1-3" after a digit.
 */
function lineValue(line: string): { value?: number; range?: [number, number] } {
  const found = [...line.matchAll(VALUE)].map((m) => {
    const afterDigit = /\d/.test(line[(m.index ?? 0) - 1] ?? "");
    return {
      v: afterDigit ? Math.abs(num(m[1])) : num(m[1]),
      lo: m[2] !== undefined ? num(m[2]) : undefined,
      hi: m[3] !== undefined ? num(m[3]) : undefined,
    };
  });
  if (!found.length) return {};
  const pick = found.length >= 2 && /\badds\b|ajoute|^Agrega de /i.test(line) ? found.slice(0, 2) : found.slice(0, 1);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const value = avg(pick.map((f) => f.v));
  const ranged = pick.every((f) => f.lo !== undefined && f.hi !== undefined);
  const range: [number, number] | undefined = ranged ? [avg(pick.map((f) => f.lo!)), avg(pick.map((f) => f.hi!))] : undefined;
  return { value, range };
}

/** Lowest value to search: the item's, or a share of it (whole numbers unless the value is small). */
export function minimum(value: number, percent: number, negative = false): number {
  if (Math.abs(value) < 10) return Math.round(value * 100) / 100;
  // A negative roll ("-13% to Cold Resistance"): as bad or better, with the share's margin below.
  if (negative) return percent >= 100 ? Math.trunc(value) : Math.floor(value * (2 - percent / 100));
  // Whole numbers from 10 up (83.22 DPS → 83), toward zero so the item itself still matches.
  if (percent >= 100) return Math.trunc(value);
  return Math.floor(value * (percent / 100));
}

/**
 * Roll-span-aware minimum for rolled Unique stats:
 * - Locks perfect rolls (at the best end of `[lo, hi]`) to their exact value even when `minPercent < 100`.
 * - Scales non-perfect rolls by `percent` of the actual roll span `(hi - lo)` instead of a flat % of `value`,
 *   clamped to the unique's `[lo, hi]` bounds so narrow ranges never drop below the minimum possible roll.
 */
export function uniqueRollMinimum(value: number, range: [number, number], percent: number, negative = false): number {
  if (percent >= 100) return minimum(value, 100, negative);
  const lo = Math.min(range[0], range[1]);
  const hi = Math.max(range[0], range[1]);
  const span = hi - lo;
  if (span <= 0) return minimum(value, 100, negative);
  const delta = span * (1 - percent / 100);
  const intRange = Number.isInteger(lo) && Number.isInteger(hi) && Number.isInteger(value);

  if (negative) {
    // Literal negative roll (e.g. -10 in [-20, -10]): higher (closer to 0) is better.
    if (value >= hi) return minimum(value, 100, true);
    const scaled = Math.max(lo, value - delta);
    return intRange ? Math.floor(scaled) : Math.round(scaled * 100) / 100;
  }
  if (value < 0) {
    // "reduced" line searched as negative "increased" (range is stored positive [lo, hi]).
    const mag = Math.abs(value);
    if (mag >= hi) return minimum(value, 100, false);
    const scaledMag = Math.max(lo, mag - delta);
    const rounded = intRange ? Math.floor(scaledMag) : Math.round(scaledMag * 100) / 100;
    return -rounded;
  }
  if (value >= hi) return minimum(value, 100, false);
  const scaled = Math.max(lo, value - delta);
  return intRange ? Math.floor(scaled) : Math.round(scaled * 100) / 100;
}

const round = (n: number) => Math.round(n * 100) / 100;

// --- Rows ------------------------------------------------------------------------------------

interface StatLine {
  sourceKeys?: string[];
  key: string;
  line: string;
  english: string;
  group: RowGroup;
  id?: string;
  alts?: string[];
  explicitId?: string;
  origin?: ModOrigin;
  value: number;
  flag: boolean;
  range?: [number, number];
  tier?: number;
  /** A "reduced" line searched as a negative "increased". */
  reduced?: boolean;
}

/** Explicit/implicit lines the trade site lists under their singular text only. */
const TRADE_SINGULAR: Record<string, string> = {
  "has # charm slots": "has # charm slot",
};

function statId(english: string, kind: "explicit" | "implicit" | "rune", local: boolean, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const trade = data.trade ?? {};
  const lookup = TRADE_SINGULAR[english] ?? english;
  let ids: TradeStatIds | undefined = trade[lookup];
  let sign = 1;
  if (!ids) {
    // The trade site lists "#% increased X" only: a "reduced" line is a negative "increased".
    const opposite = lookup.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more");
    if (opposite !== lookup && trade[opposite]) {
      ids = trade[opposite];
      sign = -1;
    }
  }
  // "Grants Skill: Level # X": the skill's own filter. Runes: the explicit stat, as an augment.
  if (ids?.s) return { id: ids.s, sign };
  if (kind === "rune") {
    // A rune's local stat has the same number as the explicit one ("rune.stat_210067635").
    const rune = (local && ids?.el) || ids?.e;
    return { id: rune && !rune.includes(".") ? `rune.stat_${rune}` : undefined, sign };
  }
  const short = kind === "explicit" ? (local && ids?.el) || ids?.e : (local && ids?.il) || ids?.i;
  // The same text with other ids: any of them may be the item's, so all are searched.
  const alts = kind === "explicit" && short === ids?.e && ids?.ex?.length ? ids.ex.map((x) => `explicit.stat_${x}`) : undefined;
  return { id: short ? (short.includes(".") ? short : `${kind}.stat_${short}`) : undefined, sign, ...(alts ? { alts } : {}) };
}

/** Trade2 stats whose official text has no "#" placeholder (fixed constants, searched as presence flags). */
let flagOnlyStats: Set<string> | undefined;
function isFlagOnlyStat(id: string | undefined): boolean {
  if (!id) return false;
  if (!flagOnlyStats) {
    flagOnlyStats = new Set();
    for (const [short, text] of tradeData.stats as [string, string, number[]][]) {
      if (!text.includes("#")) flagOnlyStats.add(short);
    }
  }
  const short = id.includes(".") ? id.slice(id.indexOf(".") + 1) : id;
  return flagOnlyStats.has(short);
}

/** The trade site's enchantments by text (see statKey), without the passives; `local`: its "(Local)" ones. */
let enchantStats: { global: Map<string, string>; local: Map<string, string> } | undefined;
function readEnchantStats() {
  const group = tradeData.statGroups.findIndex((g) => g.id === "enchant");
  const found = { global: new Map<string, string>(), local: new Map<string, string>() };
  for (const [id, text, groups] of tradeData.stats as [string, string, number[]][]) {
    if (!groups.includes(group) || id.includes("|")) continue;
    const local = / \(Local\)$/.test(text);
    found[local ? "local" : "global"].set(statKey(text.replace(/ \(Local\)$/, "")), `enchant.${id}`);
  }
  return found;
}
/** Enchantments the trade site lists under their other number only. */
const ENCHANT_NUMBER: Record<string, string> = {
  "bow attacks fire an additional arrow": "bow attacks fire # additional arrows",
  "charms gain # charges per second": "charms gain # charge per second",
};
/** An enchantment's stat: an instilled passive (by its number in the tree), or a corruption's. */
function enchantId(line: string, english: string, local: boolean): { id?: string; sign: number; alts?: string[] } {
  const instilled = readInstilled(line);
  if (instilled) {
    // Two passives can have the same name: either one may be the item's.
    const [id, ...alts] = instilled.passives.map((p) => `enchant.stat_2954116742|${p.skill}`);
    return { id, sign: 1, ...(alts.length ? { alts } : {}) };
  }
  const stats = (enchantStats ??= readEnchantStats());
  const find = (key: string) => (local ? stats.local.get(key) ?? stats.global.get(key) : stats.global.get(key) ?? stats.local.get(key));
  const key = ENCHANT_NUMBER[english] ?? english;
  if (find(key)) return { id: find(key), sign: 1 };
  return { id: find(key.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more")), sign: -1 };
}

/** The trade site's Augment (rune/soul core/talisman/idol) stats by text (see statKey); `local`: its "(Local)" ones. */
let runeStats: { global: Map<string, string>; local: Map<string, string> } | undefined;
function readRuneStats() {
  const group = tradeData.statGroups.findIndex((g) => g.id === "rune");
  const found = { global: new Map<string, string>(), local: new Map<string, string>() };
  for (const [id, text, groups] of tradeData.stats as [string, string, number[]][]) {
    if (!groups.includes(group) || id.includes("|")) continue;
    const local = / \(Local\)$/.test(text);
    found[local ? "local" : "global"].set(statKey(text.replace(/ \(Local\)$/, "")).replace(/\u2019/g, "'"), `rune.${id}`);
  }
  return found;
}
/** An augment's stat directly from Trade2's official Augment group, falling back to mod-data explicit lookup. */
function runeId(english: string, local: boolean, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const stats = (runeStats ??= readRuneStats());
  const find = (key: string) => (local ? stats.local.get(key) ?? stats.global.get(key) : stats.global.get(key) ?? stats.local.get(key));
  const key = TRADE_SINGULAR[english] ?? english;
  const direct = find(key);
  if (direct) return { id: direct, sign: 1 };
  const opposite = key.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more");
  if (opposite !== key) {
    const neg = find(opposite);
    if (neg) return { id: neg, sign: -1 };
  }
  return statId(english, "rune", local, data);
}

/** Two-line Tablet implicits ("Adds Irradiated to a Map\n# use remaining"), keyed by first line's statKey. */
let tabletImplicits: Map<string, string> | undefined;
function tabletImplicitId(effectEnglish: string): string | undefined {
  if (!tabletImplicits) {
    tabletImplicits = new Map();
    const group = tradeData.statGroups.findIndex((g) => g.id === "implicit");
    for (const [id, text, groups] of tradeData.stats as [string, string, number[]][]) {
      if (!groups.includes(group) || !/\n# use remaining$/i.test(text)) continue;
      const first = text.split("\n")[0]!.trim();
      tabletImplicits.set(statKey(first), `implicit.${id}`);
    }
  }
  return tabletImplicits.get(effectEnglish);
}

/** Relic lines the trade site lists under their singular text only. */
const RELIC_SINGULAR: Record<string, string> = {
  "# additional rooms are revealed on the trial map": "an additional room is revealed on the trial map",
  "# metres to dodge roll distance": "# metre to dodge roll distance",
};

/** A relic's stat, in the trade site's own relic group. */
function relicStatId(english: string, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const relics = data.tradeRelics ?? {};
  const key = RELIC_SINGULAR[english] ?? english;
  if (relics[key]) return { id: relics[key], sign: 1 };
  return { id: relics[key.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more")], sign: -1 };
}

const DEFENCES: { key: keyof Defences; filter: string; label: string; word: RegExp }[] = [
  { key: "armour", filter: "ar", label: "Armour", word: /\barmour\b/ },
  { key: "evasion", filter: "ev", label: "Evasion Rating", word: /\bevasion\b/ },
  { key: "energyShield", filter: "es", label: "Energy Shield", word: /\benergy shield\b/ },
];

const ATTRIBUTES = ["strength", "dexterity", "intelligence"] as const;

/** A base the trade site knows in a magic item's name line ("Prospero's Coin - Kelari's Malediction"). */
function tradeBaseName(nameLine: string, data: ModData): string | undefined {
  let best: string | undefined;
  for (const b of data.tradeBases ?? []) if (nameLine.includes(b) && (!best || b.length > best.length)) best = b;
  return best;
}

/** The pseudo totals (trade site) an English stat key counts in, with how much of its value. */
function pseudoTargets(english: string, local: boolean): { id: string; label: string; times?: number }[] {
  const out: { id: string; label: string; times?: number }[] = [];
  if (/^# to maximum life$/.test(english)) out.push({ id: "pseudo.pseudo_total_life", label: "total maximum Life" });
  if (/^# to maximum mana$/.test(english)) out.push({ id: "pseudo.pseudo_total_mana", label: "total maximum Mana" });
  if (!local && /^# to maximum energy shield$/.test(english))
    out.push({ id: "pseudo.pseudo_total_energy_shield", label: "total maximum Energy Shield" });
  if (!local && /^#% increased maximum energy shield$/.test(english))
    out.push({ id: "pseudo.pseudo_increased_energy_shield", label: "total increased maximum Energy Shield" });
  if (/^#% increased movement speed$/.test(english))
    out.push({ id: "pseudo.pseudo_increased_movement_speed", label: "total increased Movement Speed" });
  if (/^#% to (?:all )?.*resistances?$/.test(english) && !/maximum/.test(english)) {
    const all = /all elemental resistances/.test(english);
    for (const e of ELEMENTS) {
      if (all || new RegExp(`\\b${e}\\b`).test(english))
        out.push({ id: `pseudo.pseudo_total_${e}_resistance`, label: `total to ${e[0].toUpperCase()}${e.slice(1)} Resistance` });
    }
    if (/\bchaos\b/.test(english)) out.push({ id: "pseudo.pseudo_total_chaos_resistance", label: "total to Chaos Resistance" });
  }
  if (/^# to (?:all attributes|strength|dexterity|intelligence)/.test(english)) {
    const all = /all attributes/.test(english);
    for (const a of ATTRIBUTES) {
      if (all || new RegExp(`\\b${a}\\b`).test(english))
        out.push({ id: `pseudo.pseudo_total_${a}`, label: `total to ${a[0].toUpperCase()}${a.slice(1)}` });
    }
    // The trade site counts 2 Life per Strength in the total Life, 2 Mana per Intelligence in the
    // total Mana (checked against its searches, December 2026).
    if (all || /\bstrength\b/.test(english)) out.push({ id: "pseudo.pseudo_total_life", label: "total maximum Life", times: 2 });
    if (all || /\bintelligence\b/.test(english)) out.push({ id: "pseudo.pseudo_total_mana", label: "total maximum Mana", times: 2 });
  }
  return out;
}

export const RESISTANCES = [...ELEMENTS, "chaos"] as const;
export type Resistance = (typeof RESISTANCES)[number];

/** A line's stat in English, without its numbers nor what the game adds after it ("(rune)"…). */
function englishStat(line: string, _data: ModData): string {
  const bare = line
    .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
    .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|corrupted|augmented)\)$/i, "");
  return statKey(bare);
}

/** The elemental hits an item's lines add ("Adds 9 to 15 Fire Damage"), summed by element. */
export function addedElemental(item: ParsedItem, data: ModData): Partial<Record<Element, Range>> {
  const out: Partial<Record<Element, Range>> = {};
  for (const line of [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants, ...(item.corruptedEnchants ?? [])]) {
    const element = /^adds # to # (fire|cold|lightning) damage$/.exec(englishStat(line, data))?.[1] as Element | undefined;
    // The values, without their ranges: "Adds 9(5-9) to 9(9-15) Fire Damage".
    const [low, high] = (line.replace(/\([^)]*\)/g, "").match(/\d+/g) ?? []).map(Number);
    if (element && high !== undefined) out[element] = [(out[element]?.[0] ?? 0) + low, (out[element]?.[1] ?? 0) + high];
  }
  return out;
}

/** The resistances a line gives ("all Elemental Resistances": the three elements), none for any other line. */
export function lineResistances(line: string, data: ModData): { resistance: Resistance; value: number }[] {
  const ids = pseudoTargets(englishStat(line, data), false).map((p) => p.id);
  const value = lineValue(line).value ?? 0;
  return RESISTANCES.filter((r) => ids.includes(`pseudo.pseudo_total_${r}_resistance`)).map((resistance) => ({ resistance, value }));
}

/** The item as rows to tick, nothing ticked yet (see `preTick`). */
export function tradeRows(item: ParsedItem, data: ModData): TradeRows {
  // A magic item's name line wraps its base ("Swift Urn Relic of Saturating"): never searched as a
  // base. On the others, that line is the base itself, even one the data doesn't know yet.
  const known = findBaseName(item, data) ?? tradeBaseName(item.baseType, data);
  const plain =
    item.rarity !== "Magic" && item.language === "en"
      ? item.baseType.replace(item.rarity === "Normal" ? /^(?:Superior|Exceptional) / : /^Superior /, "")
      : "";
  const base = known ?? (plain || item.baseType);
  const resolved = !!(known || plain);
  const relic = isRelic(item, data);
  const category = CATEGORIES[data.bases[base]?.itemClass ?? ""] ?? (data.bases[base] ? undefined : COPIED_CATEGORIES.get(item.itemClass));
  const tags = data.bases[base]?.tags ?? [];
  const isArmour = tags.includes("armour");
  const isWeapon = tags.includes("weapon");
  // Local stats are the item's own (the trade site's "(Local)" ones, checked against its list,
  // December 2026): a weapon's accuracy and attack speed, an armour's defences, a shield's
  // block. Elsewhere they're global: attack speed or accuracy on gloves, armour on a weapon.
  const localStat = (english: string) =>
    (isWeapon && /\b(accuracy rating|attack speed|culling strike)\b/.test(english)) ||
    (isArmour && /\b(armour|evasion rating|energy shield)\b/.test(english)) ||
    (tags.includes("shield") && /\bblock chance\b/.test(english));
  const unique = item.rarity === "Unique";
  const unknown: string[] = [];

  const stripLine = (s: string) =>
    s
      .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
      .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|corrupted|augmented)\)$/i, "");
  // Every stat line; the same stat on several modifiers (a hybrid and a pure one) is one row.
  const lines: StatLine[] = [];
  let tabletUses: number | undefined;
  item.mods.forEach((mod, m) => {
    const group: RowGroup | undefined =
      mod.kind === "implicit" ? "implicit" : mod.kind === "prefix" || mod.kind === "suffix" || mod.kind === "unique" ? mod.kind : undefined;
    if (!group) return;
    // Tablets have a 2-line implicit ("Adds Irradiated to a Map" + "4 uses remaining") that maps to
    // both a single trade-site implicit stat and the official "# uses remaining (Tablets)" pseudo stat.
    if (group === "implicit") {
      const usesIdx = mod.lines.findIndex((l) => /^\d+(?:\([^)]*\))?\s+uses? remaining$/i.test(stripLine(l)));
      if (usesIdx >= 0) {
        const usesVal = lineValue(mod.lines[usesIdx]!).value;
        if (usesVal !== undefined) tabletUses = usesVal;
        const other = mod.lines.filter((_, i) => i !== usesIdx);
        const effectLine = other[0];
        const combinedId = effectLine ? tabletImplicitId(statKey(stripLine(effectLine)).replace(/\u2019/g, "'")) : undefined;
        if (combinedId && effectLine) {
          lines.push({
            key: `m${m}l0`,
            line: `${stripLine(effectLine)} (${stripLine(mod.lines[usesIdx]!)})`,
            english: statKey(stripLine(effectLine)),
            group: "implicit",
            id: combinedId,
            value: usesVal ?? 0,
            flag: usesVal === undefined,
            tier: mod.tier,
          });
          return;
        }
        // Even if the effect line wasn't matched as a combined implicit, don't mark "X uses remaining" as unknown.
        if (other.length === 0) return;
      }
    }
    // Multi-line PoE2 stats (e.g. Unique mods wrapped across 2 lines in the tooltip) are stored joined in mod-data.
    const modLines = (() => {
      if (mod.lines.length < 2) return mod.lines;
      const joinedEnglish = statKey(mod.lines.map(stripLine).join(" ")).replace(/\u2019/g, "'");
      const joinedKind = /^allocates /.test(joinedEnglish) ? "explicit" : group === "implicit" ? "implicit" : "explicit";
      const joinedMatch = relic ? relicStatId(joinedEnglish, data) : statId(joinedEnglish, joinedKind, localStat(joinedEnglish), data);
      return joinedMatch.id ? [mod.lines.join(" ")] : mod.lines;
    })();
    modLines.forEach((line, l) => {
      // "(implicit)", "(rune)"…, and " — Unscalable Value" (a unique's fixed line): added by the game.
      const bare = stripLine(line);
      if (group === "implicit" && /^\d+(?:\([^)]*\))?\s+uses? remaining$/i.test(bare)) {
        const v = lineValue(line).value;
        if (v !== undefined) tabletUses = v;
        return;
      }
      const english = statKey(bare).replace(/\u2019/g, "'");
      const { id, sign, alts } = relic ? relicStatId(english, data) : statId(english, /^allocates /.test(english) ? "explicit" : group === "implicit" ? "implicit" : "explicit", localStat(english), data);
      const rawOrigin: ModOrigin | undefined =
        mod.qualifier?.includes("Fractured") || /\(fractured\)$/i.test(line)
          ? "fractured"
          : mod.qualifier?.includes("Desecrated") || /\(desecrated\)$/i.test(line)
            ? "desecrated"
            : mod.qualifier?.includes("Crafted") || /\(crafted\)$/i.test(line)
              ? "crafted"
              : undefined;
      const origin = id?.startsWith("explicit.") ? rawOrigin : undefined;
      const { value, range } = lineValue(line);
      if (!id) unknown.push(line);
      const flag = value === undefined || (modLines.length === 1 && mod.lines.length >= 2 && isFlagOnlyStat(id));
      const same = id ? lines.find((x) => x.id === id && x.group === group && x.origin === origin) : undefined;
      if (same && !flag && value !== undefined) {
        same.sourceKeys = [...(same.sourceKeys ?? [same.key]), `m${m}l${l}`];
        same.value = round(same.value + value * sign);
        same.line += ` + ${line}`;
        same.range = same.range && range ? [same.range[0] + range[0], same.range[1] + range[1]] : undefined;
        same.tier = Math.min(same.tier ?? 99, mod.tier ?? 99);
        return;
      }
      lines.push({ key: `m${m}l${l}`, line, english, group, id, alts, origin, value: flag ? 0 : (value ?? 0) * sign, flag, range: flag ? undefined : range, tier: mod.tier, reduced: sign < 0 });
    });
  });

  // Granted skills (their level) and socketed runes: shown with the modifiers, searched if ticked.
  // Keys: the line's place in its own list (compare-effects.ts finds the lines again with them).
  const extra = (prefix: string, group: "skill" | "rune" | "enchant", list: string[] | undefined, kind: "explicit" | "rune" | "enchant", forceOrigin?: ModOrigin) =>
    (list ?? []).forEach((line, l) => {
      const lookupLine = prefix === "skill" ? stripGrantedSkillNotes(line) : line;
      const english = statKey(lookupLine).replace(/’/g, "'");
      const { id, sign, alts } =
        kind === "enchant"
          ? enchantId(lookupLine, english, localStat(english))
          : kind === "rune"
            ? runeId(english, localStat(english), data)
            : relic
              ? relicStatId(english, data)
              : statId(english, kind, localStat(english), data);
      const { value, range } = lineValue(lookupLine);
      if (!id) {
        // Innate level-less weapon skills (e.g. "Grants Skill: Spear Throw") have no Trade2 stat filter; don't spam the unknown banner.
        if (prefix === "skill" && value === undefined) return;
        return unknown.push(line);
      }
      const isCorruptedEnchant = kind === "enchant" && (forceOrigin === "corrupted" || (item.corrupted && !readInstilled(line)));
      const origin: ModOrigin | undefined = isCorruptedEnchant ? "corrupted" : forceOrigin;
      const explicitId = isCorruptedEnchant ? statId(english, "explicit", localStat(english), data).id : undefined;
      const flag = value === undefined || (kind === "rune" && isFlagOnlyStat(id));
      const more = kind === "enchant" ? { range, alts, reduced: sign < 0, origin, explicitId } : kind === "rune" ? { reduced: sign < 0 } : {};
      lines.push({ key: `${prefix}${l}`, line, english, group, id, value: flag ? 0 : (value ?? 0) * sign, flag, ...more });
    });
  // Allocations use the official explicit stat with a discrete option, never an invented ID.
  extra("alloc", "skill", item.allocations, "explicit");
  extra("corr", "enchant", item.corruptedEnchants, "enchant", "corrupted");
  extra("ench", "enchant", item.enchants, "enchant");
  extra("skill", "skill", item.grantedSkills, "explicit");
  extra("rune", "rune", item.runes, "rune");

  const rows: TradeRow[] = [];
  const modRows: TradeRow[] = lines
    .filter((x) => x.id)
    .map((x) => ({
      key: x.key,
      sourceKeys: x.sourceKeys ?? [x.key],
      group: x.group,
      label: x.line,
      target: { kind: "stat", id: x.id!, ...(x.alts ? { alts: x.alts } : {}), ...(x.explicitId ? { explicitId: x.explicitId } : {}) },
      ...(x.origin ? { origin: x.origin } : {}),
      value: x.value,
      range: x.range,
      tier: x.tier,
      flag: x.flag || undefined,
      negative: (x.value < 0 && !x.reduced) || undefined,
    }));
  const linkTo = (total: TradeRow, parts: StatLine[]) => {
    total.parts = parts.map((p) => p.key);
    for (const p of parts) {
      const row = modRows.find((r) => r.key === p.key);
      if (row) row.partOf = [...(row.partOf ?? []), total.key];
    }
  };

  // Waystones: expose top-level Waystone stats (map_filters) and the official "# Modifiers" pseudo stat.
  const isWaystone = category === "map.waystone" || /^Waystones?$/i.test(item.itemClass);
  if (isWaystone) {
    const ws = item.waystone;
    if (ws) {
      const wsFields: [number | undefined, string, string][] = [
        [ws.packSize, "map_packsize", "Pack Size"],
        [ws.monsterRarity, "map_rare_monsters", "Monster Rarity"],
        [ws.monsterEffectiveness, "map_magic_monsters", "Monster Effectiveness"],
        [ws.itemRarity, "map_iir", "Item Rarity"],
        [ws.dropChance, "map_bonus", "Waystone Drop Chance"],
        [ws.revives, "map_revives", "Revives Available"],
        [ws.tier, "map_tier", "Waystone Tier"],
      ];
      for (const [value, id, label] of wsFields) {
        if (value === undefined) continue;
        rows.push({ key: `map-${id}`, group: "waystone", label, target: { kind: "map", id }, value });
      }
    }
    const affixCount = item.mods.filter((m) => m.kind === "prefix" || m.kind === "suffix").length;
    if (affixCount > 0) {
      rows.push({
        key: "t-pseudo_number_of_affix_mods",
        group: "total",
        label: "Modifiers",
        target: { kind: "stat", id: "pseudo.pseudo_number_of_affix_mods" },
        value: affixCount,
      });
    }
  }

  // Tablets: expose the official "# uses remaining (Tablets)" pseudo stat.
  if (tabletUses !== undefined && tabletUses > 0) {
    rows.push({
      key: "t-pseudo_number_of_uses_remaining",
      group: "total",
      label: "uses remaining (Tablets)",
      target: { kind: "stat", id: "pseudo.pseudo_number_of_uses_remaining" },
      value: tabletUses,
    });
  }

  // Weapon: DPS (physical at 20% quality), from the damage and attack speed modifiers.
  const dps = isWeapon ? weaponDps(item) : undefined;
  if (dps) {
    const dmg = (re: RegExp) => lines.filter((x) => x.group !== "implicit" && x.id && re.test(x.english));
    const speed = dmg(/^#% increased attack speed$/);
    const physical = [...dmg(/^(?:#% increased physical damage|adds # to # physical damage)$/), ...speed];
    const elemental = [...dmg(/^adds # to # (?:fire|cold|lightning) damage$/), ...speed];
    const q20 = dps.physicalAtQ20 !== undefined;
    const add = (id: string, label: string, value: number, parts: StatLine[], now?: number) => {
      if (value <= 0) return;
      const row: TradeRow = { key: `w-${id}`, group: "weapon", label, target: { kind: "equipment", id }, value: round(value) };
      if (now !== undefined) Object.assign(row, { note: "Q20", now: round(now) });
      linkTo(row, parts);
      rows.push(row);
    };
    add("pdps", "Physical DPS", dps.physicalAtQ20 ?? dps.physical, physical, q20 ? dps.physical : undefined);
    add("edps", "Elemental DPS", dps.elemental, elemental);
    add("dps", "Total DPS", dps.total - dps.physical + (dps.physicalAtQ20 ?? dps.physical), [...new Set([...physical, ...elemental])], q20 ? dps.total : undefined);
    if (item.weapon?.criticalChance) {
      add("crit", "Critical Hit Chance", item.weapon.criticalChance, []);
    }
    if (item.weapon?.attacksPerSecond) {
      add("aps", "Attacks per Second", item.weapon.attacksPerSecond, []);
    }
    if (item.weapon?.reloadTime) {
      add("reload_time", "Reload Time", item.weapon.reloadTime, []);
    }
  }

  // Armour pieces: the defence values (at 20% quality, as the trade site counts them), from the
  // item's local defence modifiers.
  if (isArmour && item.defences) {
    const quality = item.quality ?? 0;
    const canQuality = quality < 20 && !item.corrupted && !item.mirrored && !item.sanctified;
    for (const d of DEFENCES) {
      const shown = item.defences[d.key];
      if (!shown) continue;
      const parts = lines.filter((x) => x.group !== "implicit" && x.id && d.word.test(x.english) && !/^#% to/.test(x.english));
      // Quality is its own multiplier in PoE2, not added to the local "increased" (checked
      // against the trade site's ar / ev / es, December 2026).
      const value = canQuality ? (shown * 120) / (100 + quality) : shown;
      const row: TradeRow = {
        key: `d-${d.filter}`,
        group: "defence",
        label: d.label,
        target: { kind: "equipment", id: d.filter },
        value: Math.round(value),
        ...(canQuality ? { note: "Q20", now: Math.round(shown) } : {}),
      };
      linkTo(row, parts);
      rows.push(row);
    }
    if (item.defences.block) {
      rows.push({
        key: "d-block",
        group: "defence",
        label: "Block Chance",
        target: { kind: "equipment", id: "block" },
        value: item.defences.block,
      });
    }
  }

  // Sceptres / Body Armours with base Spirit in the properties section.
  if (item.spirit) {
    rows.push({
      key: "d-spirit",
      group: isWeapon || category?.startsWith("weapon.") ? "weapon" : "defence",
      label: "Spirit",
      target: { kind: "equipment", id: "spirit" },
      value: item.spirit,
    });
  }

  // Totals the trade site adds up (life, resistances, attributes…), implicits included.
  const totals = new Map<string, { label: string; parts: StatLine[]; value: number; direct?: boolean }>();
  for (const x of lines) {
    if (!x.id || relic) continue;
    const isLocalDefence = isArmour && DEFENCES.some((d) => d.word.test(x.english)) && !/^#% to/.test(x.english);
    for (const p of pseudoTargets(x.english, isLocalDefence)) {
      const t = totals.get(p.id) ?? { label: p.label, parts: [], value: 0 };
      t.parts.push(x);
      t.value += x.value * (p.times ?? 1);
      if (!p.times) t.direct = true;
      totals.set(p.id, t);
    }
  }
  // Life or Mana from attributes alone: no total row, the item has no Life or Mana of its own.
  for (const [id, t] of totals) if (!t.direct) totals.delete(id);
  // Two elements or more: one "total Elemental Resistance" row instead of one per element.
  const elementIds = ELEMENTS.map((e) => `pseudo.pseudo_total_${e}_resistance`).filter((id) => totals.has(id));
  if (elementIds.length >= 2) {
    const parts = [...new Set(elementIds.flatMap((id) => totals.get(id)!.parts))];
    const value = elementIds.reduce((a, id) => a + totals.get(id)!.value, 0);
    elementIds.forEach((id) => totals.delete(id));
    totals.set("pseudo.pseudo_total_elemental_resistance", { label: "total Elemental Resistance", parts, value });
  }
  // Two attributes or more: add one combined "total to Attributes" row alongside individual totals.
  const attrIds = ATTRIBUTES.map((a) => `pseudo.pseudo_total_${a}`).filter((id) => totals.has(id));
  if (attrIds.length >= 2) {
    const parts = [...new Set(attrIds.flatMap((id) => totals.get(id)!.parts))];
    const value = attrIds.reduce((a, id) => a + totals.get(id)!.value, 0);
    totals.set("pseudo.pseudo_total_attributes", { label: "total to Attributes", parts, value });
  }
  for (const [id, t] of totals) {
    const row: TradeRow = { key: `t-${id}`, group: "total", label: t.label, target: { kind: "stat", id }, value: round(t.value) };
    linkTo(row, t.parts);
    rows.push(row);
  }

  // Multi-bucket stats without an official GGG pseudo (e.g. Gold Ring/Amulet triple Rarity, Solar Amulet Spirit):
  // combined into one weighted-sum total row when 2+ lines roll on the item.
  // In-overlay queries use `weightedOverlay` (only the buckets present on the item + explicit) to stay under
  // GGG's unauthenticated query-complexity cap; opening on the trade site uses all buckets.
  const originStatId = (x: StatLine) =>
    x.origin && x.id!.startsWith("explicit.") ? `${x.origin}.${x.id!.slice("explicit.".length)}` : x.id!;
  if (!relic) {
    const rarityLines = lines.filter((x) => x.id && /^#% increased rarity of items found$/i.test(x.english));
    if (rarityLines.length >= 2) {
      const value = round(rarityLines.reduce((a, x) => a + x.value, 0));
      const allRarity = ["explicit", "implicit", "fractured", "crafted", "enchant", "rune", "desecrated"].map((g) => `${g}.stat_3917489142`);
      const overlayRarity = [...new Set(["explicit.stat_3917489142", ...rarityLines.map(originStatId)])];
      const row: TradeRow = {
        key: "t-total_rarity",
        group: "total",
        label: "total increased Rarity of Items found",
        target: {
          kind: "stat",
          id: "custom.total_rarity",
          alwaysWeight: true,
          weighted: allRarity,
          weightedOverlay: overlayRarity,
        },
        value,
      };
      linkTo(row, rarityLines);
      rows.push(row);
    }
    const spiritLines = lines.filter((x) => x.id && /^# to spirit$/i.test(x.english));
    if (spiritLines.length >= 2) {
      const value = round(spiritLines.reduce((a, x) => a + x.value, 0));
      const allSpirit = [
        ...["explicit", "implicit", "fractured", "crafted", "enchant", "rune", "desecrated"].map((g) => `${g}.stat_3981240776`),
        ...["explicit", "fractured", "rune", "desecrated"].map((g) => `${g}.stat_2704225257`),
      ];
      const overlaySpirit = [...new Set(["explicit.stat_3981240776", ...spiritLines.map(originStatId)])];
      const row: TradeRow = {
        key: "t-total_spirit",
        group: "total",
        label: "total to Spirit",
        target: {
          kind: "stat",
          id: "custom.total_spirit",
          alwaysWeight: true,
          weighted: allSpirit,
          weightedOverlay: overlaySpirit,
        },
        value,
      };
      linkTo(row, spiritLines);
      rows.push(row);
    }
    // 2+ "Gain #% of Damage as Extra Fire/Cold/Lightning Damage" rolls (Wands, Staves, Foci, Bows…):
    const extraElem = lines.filter((x) => x.id && /^gain #% of damage as extra (?:fire|cold|lightning) damage$/i.test(x.english));
    if (extraElem.length >= 2) {
      const value = round(extraElem.reduce((a, x) => a + x.value, 0));
      const baseIds = ["stat_3015669065", "stat_2505884597", "stat_3278136794"];
      const allExtraElem = ["explicit", "fractured", "crafted", "rune", "desecrated"].flatMap((g) => baseIds.map((id) => `${g}.${id}`));
      const overlayExtraElem = [...new Set([...baseIds.map((id) => `explicit.${id}`), ...extraElem.map(originStatId)])];
      const row: TradeRow = {
        key: "t-gain_extra_elem",
        group: "total",
        label: "total Gain as Extra Elemental Damage",
        target: {
          kind: "stat",
          id: "custom.gain_extra_elem",
          alwaysWeight: true,
          weighted: allExtraElem,
          weightedOverlay: overlayExtraElem,
        },
        value,
      };
      linkTo(row, extraElem);
      rows.push(row);
    }
  }

  // Non-weapons (rings, gloves, quivers…) with 2+ flat elemental attack damage rolls:
  // combined weighted-sum Pseudo Filter (explicit + item's own origins in-overlay, all buckets on trade site).
  if (!isWeapon && !relic) {
    const elemAttacks = lines.filter((x) => x.id && /^adds # to # (?:fire|cold|lightning) damage to attacks$/i.test(x.english));
    if (elemAttacks.length >= 2) {
      const value = round(elemAttacks.reduce((a, x) => a + x.value, 0));
      const baseIds = ["stat_1573130764", "stat_4067062424", "stat_1754445556"];
      const allElemAttacks = ["explicit", "fractured", "desecrated"].flatMap((g) => baseIds.map((id) => `${g}.${id}`));
      const overlayElemAttacks = [...new Set([...baseIds.map((id) => `explicit.${id}`), ...elemAttacks.map(originStatId)])];
      const row: TradeRow = {
        key: "t-added_elem_attacks",
        group: "total",
        label: "total Added Elemental Damage to Attacks",
        target: {
          kind: "stat",
          id: "custom.added_elem_attacks",
          alwaysWeight: true,
          weighted: allElemAttacks,
          weightedOverlay: overlayElemAttacks,
        },
        value,
      };
      linkTo(row, elemAttacks);
      rows.push(row);
    }
  }

  // Quality cap for exceptional detection (weapons and armours excluding quivers; ignores catalyst quality).
  const qualityCap = /^(?:weapon|armour)\.(?!quiver)/.test(category ?? "") && item.quality && !item.qualityType ? normalQuality(item, base) : undefined;
  const exceptionalQuality = qualityCap !== undefined && item.quality! > qualityCap ? qualityCap : undefined;
  const craftable = isCraftingBase(item);

  // The copy counts the sockets without saying which hold a Socket-Bound augment: only the site's
  // total counts those, so both filters are offered with the same number. Open augmentable sockets
  // are what a crafting base is bought for, so rune_sockets is marked and ticked when exceptional.
  if (item.augmentSockets) {
    const usual = normalSockets(item, base, data);
    for (const [id, label] of [["total_augment_sockets", "Total Augment Sockets"], ["rune_sockets", "Augmentable Sockets"]] as const)
      rows.push({
        key: `s-${id}`,
        group: "socket",
        label,
        target: { kind: "equipment", id },
        value: item.augmentSockets,
        ...(id === "rune_sockets" && usual !== undefined && item.augmentSockets > usual ? { usual } : {}),
      });
  }

  // Open affix slots on Magic/Rare equipment & jewels (advanced copies only): offered unticked so
  // crafting bases and 4–5 mod rares can filter for an open prefix or suffix on Trade2.
  if (!isSimpleCopy(item) && !item.unidentified && !item.gem && !isWaystone && !relic && (item.rarity === "Magic" || item.rarity === "Rare")) {
    const slots = affixSlots(item);
    const openPrefixes = Math.max(0, slots.prefixes.max - slots.prefixes.used);
    const openSuffixes = Math.max(0, slots.suffixes.max - slots.suffixes.used);
    if (openPrefixes > 0) {
      rows.push({
        key: "t-pseudo_number_of_empty_prefix_mods",
        group: "total",
        label: "Empty Prefix Modifiers",
        target: { kind: "stat", id: "pseudo.pseudo_number_of_empty_prefix_mods" },
        value: openPrefixes,
      });
    }
    if (openSuffixes > 0) {
      rows.push({
        key: "t-pseudo_number_of_empty_suffix_mods",
        group: "total",
        label: "Empty Suffix Modifiers",
        target: { kind: "stat", id: "pseudo.pseudo_number_of_empty_suffix_mods" },
        value: openSuffixes,
      });
    }
  }

  rows.push(...modRows);
  return { rows, unknown, base, resolved, searchable: resolved || !!category || !!item.gem, category, unique, craftable, rarity: item.rarity, exceptionalQuality };
}

// --- Picks ------------------------------------------------------------------------------------

export type Preset = "similar" | "exact" | "base";

const isMod = (r: TradeRow) => r.group === "prefix" || r.group === "suffix";

/** The tier's minimum roll value in trade-site search units (handles positive, literal-negative, and reduced mods). */
function tierMinimum(r: TradeRow): number {
  const lo = Math.min(r.range![0], r.range![1]);
  const raw = r.value < 0 && !r.negative ? -lo : lo;
  return minimum(raw, 100, r.negative);
}

/** The tiers ticked by "similar": T`tickTierMin` to T`tickTier`, or the item's `bestTiers` best tiers when it has none of those. */
export function tickedTiers(rows: TradeRow[], options: TradeOptions): Set<number> {
  const tiers = [...new Set(rows.filter(isMod).map((r) => r.tier).filter((t): t is number => !!t))].sort((a, b) => a - b);
  const min = Math.min(options.tickTierMin ?? 1, options.tickTier);
  const good = tiers.filter((t) => t >= min && t <= options.tickTier);
  return new Set(good.length ? good : tiers.slice(0, Math.max(0, options.bestTiers)));
}

/** The picks of a preset: similar (by tier, values a bit lowered), exact (all, exact values) or base only. */
export function presetPicks(found: TradeRows, preset: Preset, options: TradeOptions): Picks {
  const picks: Picks = {};
  const percent = preset === "exact" ? 100 : Math.min(100, Math.max(1, options.minPercent));
  const tiers = tickedTiers(found.rows, options);
  const wanted = (r: TradeRow) => (preset === "exact" ? true : r.tier !== undefined && tiers.has(r.tier));
  const totals = options.totals ?? "total";
  /** A modifier is ticked itself when it counts in nothing, or when the user wants the modifiers too. */
  const ownRow = (r: TradeRow) => !r.partOf?.length || totals !== "total";
  const byKey = new Map(found.rows.map((r) => [r.key, r]));
  /** A total, a defence or a DPS: ticked when one of its modifiers is, unless the user searches the modifiers alone. */
  const totalTicked = (r: TradeRow, partTicked: (part: TradeRow) => boolean) =>
    totals !== "mods" && !!r.parts?.some((k) => {
      const part = byKey.get(k);
      return !!part && partTicked(part);
    });
  const isWaystone = found.category === "map.waystone";
  const isNormalBase = found.craftable && found.rarity === "Normal";
  const grantedSkillMode: GrantedSkillTicks = options.grantedSkillTicks ?? "all";
  const grantedSkillTicked = (r: TradeRow): boolean => {
    if (r.group !== "skill" || r.flag || r.target.id.includes("|")) return false;
    if (grantedSkillMode === "off") return false;
    if (grantedSkillMode !== "all-with-shields" && SHIELD_INNATE_SKILLS.has(r.target.id)) return false;
    if (grantedSkillMode === "high") return r.value >= 19;
    return true;
  };
  for (const r of found.rows) {
    let checked = false;
    if (preset !== "base" && found.unique) {
      // A unique: its name fixes the item, so the lines whose value was rolled are what tell copies apart.
      // Runes stay unticked (runes can be swapped); leveled granted skills follow grantedSkillTicks unless uniqueTicks is "none".
      const ticks = preset === "exact" ? "all" : (options.uniqueTicks ?? "rolled");
      // Its implicits too: a unique's implicit can be rolled ("Has 1(1-2) Charm Slot").
      const line = (x: TradeRow) =>
        (x.group === "unique" || x.group === "implicit" || (x.group === "enchant" && preset === "exact")) &&
        (ticks === "all" || (ticks === "rolled" && !!x.range && x.range[0] !== x.range[1]));
      // Totals, defences and DPS follow the same option as on other items.
      checked = r.parts ? totalTicked(r, line) : (line(r) && ownRow(r)) || (ticks !== "none" && grantedSkillTicked(r));
    } else if (preset !== "base" && isWaystone && preset === "similar") {
      // Waystones: price-check by # Modifiers (and Tier/Base) by default, not by the 8 random map mods.
      checked = r.key === "t-pseudo_number_of_affix_mods";
    } else if (preset !== "base") {
      if (r.parts) {
        checked = preset === "exact" ? totalTicked(r, (part) => isMod(part) && wanted(part)) : false;
      } else if (isMod(r)) {
        checked = preset === "exact" && ownRow(r);
      } else if (r.group === "waystone") {
        checked = preset === "exact" && !(r.target.id === "map_tier" && options.sameBase) && !(r.target.id === "map_revives" && r.value === 0);
      } else if (r.group === "skill" && r.target.id.includes("|")) {
        checked = true;
      } else if (r.group === "skill") {
        checked = grantedSkillTicked(r);
      } else if (r.group === "enchant") {
        checked = true;
      } else if (r.group === "implicit") {
        checked = preset === "exact" && ownRow(r) && !options.sameBase;
      }
    }
    if (preset !== "base") {
      if (r.group === "enchant" || r.key === "t-pseudo_number_of_uses_remaining") checked = true;
      // Normal white crafting bases are priced by base + ilvl + exceptional quality/sockets, not defence/DPS rolls.
      if (!(isNormalBase && preset === "similar") && alwaysTicked(r, options.alwaysTick ?? [])) checked = true;
      // "All" or "none" overrides every other setting (Similar and Exact; Base only stays the base).
      if (options.startTicks === "all") checked = true;
      if (options.startTicks === "none") checked = false;
    }
    // Sockets: up to the user, except for exceptional (> usual cap) augmentable sockets.
    if (r.group === "socket") checked = r.usual !== undefined && preset !== "base" && options.startTicks !== "none";
    const originPick = r.origin ? { useOrigin: r.origin === "corrupted" } : {};
    if (r.flag) {
      picks[r.key] = { checked, ...originPick };
      continue;
    }
    let min: number;
    if (
      r.group === "socket" ||
      r.group === "skill" ||
      r.key === "t-pseudo_number_of_affix_mods" ||
      r.key === "t-pseudo_number_of_uses_remaining" ||
      r.key === "t-pseudo_number_of_empty_prefix_mods" ||
      r.key === "t-pseudo_number_of_empty_suffix_mods" ||
      (r.group === "waystone" && (r.target.id === "map_tier" || r.target.id === "map_revives"))
    ) {
      // Discrete counts & granted skill levels keep their exact integer value on initial search.
      min = r.value;
    } else if (found.unique && preset === "similar" && r.range && r.range[0] !== r.range[1]) {
      min = uniqueRollMinimum(r.value, r.range, percent, r.negative);
    } else {
      min = minimum(r.value, percent, r.negative);
      // Tier-minimum floor: Magic crafting bases start at the tier's bottom roll; other items never drop below tier min on initial Similar search.
      if (preset === "similar") {
        const singlePart = found.craftable && found.rarity === "Magic" && r.group === "total" && r.parts?.length === 1 ? byKey.get(r.parts[0]!) : undefined;
        const ranged = isMod(r) && r.range ? r : singlePart && isMod(singlePart) && singlePart.range && singlePart.value === r.value ? singlePart : undefined;
        if (ranged) {
          const floor = tierMinimum(ranged);
          if (found.craftable && found.rarity === "Magic") min = floor;
          else if (min < 0 && !r.negative) min = Math.min(min, floor);
          else min = Math.max(min, floor);
        }
        // Discrete single-value tiers (e.g. +1/+2 to Level of all Spell Skills): keep exact tier value as min without auto-filling max.
        const modRow = isMod(r) ? r : singlePart && isMod(singlePart) && singlePart.value === r.value ? singlePart : undefined;
        const isDiscreteMod =
          !!modRow &&
          modRow.value > 0 &&
          !r.negative &&
          ((!!modRow.range && modRow.range[0] === modRow.range[1]) || (!modRow.range && Number.isInteger(modRow.value) && /\blevel of\b/i.test(modRow.label)));
        if (isDiscreteMod) min = modRow.value;
      }
    }
    if (r.target.kind === "equipment" && r.target.id === "reload_time") {
      picks[r.key] = { checked, max: r.value, ...originPick };
      continue;
    }
    picks[r.key] = min < 0 && !r.negative ? { checked, max: min, ...originPick } : { checked, min, ...originPick };
  }
  // On Similar, don't double-filter Corruption Enchantments (e.g. +40 Life) already covered by a ticked Total/Defence row.
  if (preset === "similar" && (options.startTicks ?? "settings") === "settings") {
    for (const r of found.rows) {
      if (r.group === "enchant" && picks[r.key]?.checked && r.partOf?.some((tk) => picks[tk]?.checked)) {
        picks[r.key] = { ...picks[r.key], checked: false };
      }
    }
  }
  return picks;
}

// --- Search ------------------------------------------------------------------------------------

/** Ticked modifier rows eligible for a Trade2 `count` group (excluding pinned S+ rows, weighted totals, and alt-stat rows). */
export function flexibleModRows(found: TradeRows, picks: Picks, pinnedKeys?: ReadonlySet<string>): TradeRow[] {
  return found.rows.filter((r) => {
    if (!picks[r.key]?.checked) return false;
    if (pinnedKeys?.has(r.key)) return false;
    if (r.target.kind !== "stat" || r.target.weighted || r.target.alts) return false;
    return isMod(r) || r.group === "total";
  });
}

/** The trade site search for the ticked rows. `forSite`: true when opening in the browser (enables Weighted Sum). */
export function tradeQuery(found: TradeRows, picks: Picks, options: TradeOptions, item: ParsedItem, forSite = false): object {
  if(item.gem)return gemQuery(item,SALE_TYPES.some(s=>s.id===options.saleType)?options.saleType:DEFAULT_TRADE_OPTIONS.saleType,options.states?.corrupted);
  const filters: object[] = [];
  const flexibleFilters: object[] = [];
  const pinnedSet = new Set(options.flexibleMods?.pinnedKeys ?? []);
  const useFlexible = !!options.flexibleMods && options.flexibleMods.min >= 1;
  /** A stat with a choice ("Allocates …") is asked by its option, not by a value. */
  const statFilter = (target: string, value: object) => {
    const [id, option] = target.split("|");
    return { id, value: option === undefined ? value : { option: Number(option) }, disabled: false };
  };
  const resolveOrigin = (id: string, r: TradeRow, p: RowPick) => {
    if (r.origin === "corrupted") {
      if (!p.useOrigin && r.target.kind === "stat" && r.target.explicitId) return r.target.explicitId;
      return id;
    }
    return r.origin && p.useOrigin && id.startsWith("explicit.") ? `${r.origin}.${id.slice("explicit.".length)}` : id;
  };
  const byCategory = !!found.category && (!found.resolved || (!found.unique && !options.sameBase));
  const either: object[] = [];
  const equipment: Record<string, { min?: number; max?: number }> = {};
  const mapFilters: Record<string, { min?: number; max?: number }> = {};
  for (const r of found.rows) {
    const p = picks[r.key];
    if (!p?.checked) continue;
    const value: { min?: number; max?: number } = {};
    if (p.min !== undefined && Number.isFinite(p.min)) value.min = p.min;
    if (p.max !== undefined && Number.isFinite(p.max)) value.max = p.max;
    if (r.target.kind === "equipment") equipment[r.target.id] = value;
    else if (r.target.kind === "map") {
      if (!(r.target.id === "map_tier" && !byCategory)) mapFilters[r.target.id] = value;
    } else if (r.target.weighted) {
      const ids = forSite ? r.target.weighted : (r.target.weightedOverlay ?? r.target.weighted);
      if (forSite || r.target.alwaysWeight) {
        either.push({
          type: "weight",
          value,
          filters: ids.map((id) => ({ id, value: { weight: 1 }, disabled: false })),
        });
      } else {
        const minCount = Math.min(2, r.parts?.length ?? 2);
        const perStat: { min?: number } = value.min !== undefined ? { min: Math.max(1, Math.floor(value.min / minCount)) } : {};
        either.push({
          type: "count",
          value: { min: minCount },
          filters: ids.map((id) => statFilter(id, perStat)),
        });
      }
    } else if (r.target.alts)
      either.push({ type: "count", value: { min: 1 }, filters: [r.target.id, ...r.target.alts].map((id) => statFilter(resolveOrigin(id, r, p), value)) });
    else if (useFlexible && (isMod(r) || r.group === "total") && !pinnedSet.has(r.key))
      flexibleFilters.push(statFilter(resolveOrigin(r.target.id, r, p), value));
    else filters.push(statFilter(resolveOrigin(r.target.id, r, p), value));
  }
  if (useFlexible && flexibleFilters.length >= 2 && options.flexibleMods!.min < flexibleFilters.length) {
    either.push({ type: "count", value: { min: options.flexibleMods!.min }, filters: flexibleFilters });
  } else if (flexibleFilters.length) {
    filters.push(...flexibleFilters);
  }
  const rarity = found.unique ? "unique" : options.rarity && options.rarity !== "any" ? options.rarity : "nonunique";
  const typeFilters: Record<string, unknown> = { rarity: { option: rarity } };
  if (byCategory) typeFilters.category = { option: found.category };
  const status = SALE_TYPES.some((s) => s.id === options.saleType) ? options.saleType : DEFAULT_TRADE_OPTIONS.saleType;
  const states = { ...startStates(), ...options.states };
  const asked: [string, { option: string }][] = ITEM_STATES.filter((s) => states[s.id] !== "any").map((s) => [s.id, { option: states[s.id] }]);
  if (found.unique && item.unidentified) asked.push(["identified", { option: "false" }]);
  const query: Record<string, unknown> = {
    status: { option: status },
    stats: [{ type: "and", filters }, ...either],
    filters: {
      type_filters: {
        filters: {
          ...typeFilters,
          ...(Number.isInteger(options.minItemLevel) && options.minItemLevel! >= 1 && options.minItemLevel! <= 100 ? { ilvl: { min: options.minItemLevel } } : {}),
          ...(Number.isInteger(options.minQuality) && options.minQuality! >= 1 && options.minQuality! <= 100 && !item.qualityType ? { quality: { min: options.minQuality } } : {}),
        },
      },
      ...(asked.length ? { misc_filters: { filters: Object.fromEntries(asked) } } : {}),
      ...(options.maxRequiredLevel ? { req_filters: { filters: { lvl: { max: options.maxRequiredLevel } } } } : {}),
      ...(Object.keys(equipment).length ? { equipment_filters: { filters: equipment } } : {}),
      ...(Object.keys(mapFilters).length ? { map_filters: { filters: mapFilters } } : {}),
    },
  };
  if (!byCategory && found.resolved) query.type = found.base;
  if (found.unique && item.name) query.name = item.name;
  return { query, sort: { price: "asc" } };
}

/** The search with the "similar" preset (Alt + F before the panel, tests). */
export function tradeSearch(item: ParsedItem, data: ModData, options: Partial<TradeOptions> = {}): { query: object; found: TradeRows } {
  const found = tradeRows(item, data);
  const opts = { ...DEFAULT_TRADE_OPTIONS, ...options };
  opts.rarity ??= startRarity(item, opts.rarityFilter);
  if (!("sameBase" in options)) opts.sameBase = startSameBase(found, opts.sameBase);
  if (!("minItemLevel" in options)) opts.minItemLevel = startItemLevel(item, opts.startTicks);
  if (!("minQuality" in options)) opts.minQuality = startQuality(item, found, opts.startTicks);
  return { query: tradeQuery(found, presetPicks(found, "similar", opts), opts, item), found };
}

/** Clamp upgrade search minimum percentage to a sensible [100, 200] range (default 105). */
export function clampUpgradeMinPercent(value: number | undefined): number {
  return Math.max(100, Math.min(200, Math.round(typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_UPGRADE_MIN_PERCENT)));
}

/** Minimum value to search for an upgrade: exact at 100%, or scaled strictly upward for values >= 10. */
export function upgradeMinimum(value: number, percent: number, negative = false): number {
  const pct = clampUpgradeMinPercent(percent);
  if (pct <= 100) return minimum(value, 100, negative);
  if (Math.abs(value) < 10) return Math.round(value * 100) / 100;
  if (negative) return Math.ceil(value * Math.max(0, 2 - pct / 100));
  if (value < 0) return Math.floor(value * (pct / 100));
  return Math.ceil(value * (pct / 100));
}

export const AUTO_TOTAL_KEYS = new Set([
  "t-total_rarity",
  "t-total_spirit",
  "t-added_elem_attacks",
  "t-gain_extra_elem",
  "t-pseudo.pseudo_total_mana",
  "t-pseudo.pseudo_total_energy_shield",
  "t-pseudo.pseudo_total_strength",
  "t-pseudo.pseudo_total_dexterity",
  "t-pseudo.pseudo_total_intelligence",
  "t-pseudo.pseudo_increased_movement_speed",
  "t-pseudo.pseudo_increased_energy_shield",
]);

/** Whether a total row should be auto-ticked on in-overlay Similar searches (custom weighted sums require POESESSID). */
export function canAutoTickTotal(row: TradeRow, hasSession: boolean): boolean {
  if (!AUTO_TOTAL_KEYS.has(row.key) || !row.parts?.length) return false;
  if (!hasSession && row.target.kind === "stat" && row.target.alwaysWeight) return false;
  return true;
}

function isDiscreteUpgradeRow(r: TradeRow, byKey: Map<string, TradeRow>): boolean {
  if (
    r.flag ||
    r.group === "socket" ||
    r.group === "skill" ||
    r.key === "t-pseudo_number_of_affix_mods" ||
    r.key === "t-pseudo_number_of_uses_remaining" ||
    r.key === "t-pseudo_number_of_empty_prefix_mods" ||
    r.key === "t-pseudo_number_of_empty_suffix_mods" ||
    (r.group === "waystone" && (r.target.id === "map_tier" || r.target.id === "map_revives"))
  ) {
    return true;
  }
  const singlePart = r.group === "total" && r.parts?.length === 1 ? byKey.get(r.parts[0]!) : undefined;
  const modRow = isMod(r) ? r : singlePart && isMod(singlePart) && singlePart.value === r.value ? singlePart : undefined;
  return (
    !!modRow &&
    modRow.value > 0 &&
    !r.negative &&
    ((!!modRow.range && modRow.range[0] === modRow.range[1]) || (!modRow.range && Number.isInteger(modRow.value) && /\blevel of\b/i.test(modRow.label)))
  );
}

/** Options normalized for upgrade searches (same item class, any rarity/state, totals mode). */
export function upgradeTradeOptions(options: Partial<TradeOptions> = {}): TradeOptions {
  return {
    ...DEFAULT_TRADE_OPTIONS,
    ...options,
    sameBase: false,
    rarity: "any",
    minItemLevel: undefined,
    minQuality: undefined,
    maxRequiredLevel: undefined,
    states: startStates(),
    startTicks: "settings",
    totals: "total",
    minPercent: 100,
  };
}

/** Scales numeric upgrade bounds on all rows (checked and unchecked) while keeping discrete counts/skills exact. */
export function scaleUpgradePicks(found: TradeRows, picks: Picks, upgradeMinPercent?: number): Picks {
  const pct = clampUpgradeMinPercent(upgradeMinPercent);
  const byKey = new Map(found.rows.map((r) => [r.key, r]));
  const next: Picks = {};
  for (const r of found.rows) {
    const p = picks[r.key] ?? { checked: false };
    if (isDiscreteUpgradeRow(r, byKey)) {
      next[r.key] = { ...p };
      continue;
    }
    const val = upgradeMinimum(r.value, pct, r.negative);
    next[r.key] = val < 0 && !r.negative ? { ...p, min: undefined, max: val } : { ...p, min: val, max: undefined };
  }
  return next;
}

/** Build a trade-site upgrade search for an equipped item, scaling kept stats by `upgradeMinPercent` (default 105%). */
export function upgradeSearch(
  item: ParsedItem,
  data: ModData,
  options: Partial<TradeOptions> = {},
  rules?: ItemRules,
  upgradeMinPercent?: number,
): { query: object; found: TradeRows; picks: Picks } {
  const found = tradeRows(item, data);
  const opts = upgradeTradeOptions(options);
  const picks = presetPicks(found, "similar", opts);

  if (!found.unique && rules && found.category !== "map.waystone") {
    const cutoff: AutoTickRank = opts.autoTickPremium === false ? "off" : (opts.autoTickRank ?? "A");
    if (cutoff !== "off") {
      const types = modTypes(item, data);
      const rowRanks = new Map<string, StatRank | "ignore">();
      for (const r of found.rows) {
        if (r.group === "waystone" || r.group === "weapon" || r.group === "defence" || r.group === "total" || r.group === "socket") continue;
        const keys = r.sourceKeys ?? [r.key];
        let matched: StatRank | "ignore" | undefined;
        for (const k of keys) {
          const m = /^m(\d+)l/.exec(k);
          const type = m ? types[Number(m[1])] : undefined;
          if (type) {
            matched = rankOfRule(ruleFor(rules, type, item.itemClass));
            if (matched) break;
          }
        }
        if (!matched) matched = rankOfRule(ruleFor(rules, ruleKey(r.label), item.itemClass));
        if (matched) rowRanks.set(r.key, matched);
      }
      for (const r of found.rows) {
        if (!AUTO_TOTAL_KEYS.has(r.key) || !r.parts?.length) continue;
        if (r.parts.some((pk) => rankMeetsCutoff(rowRanks.get(pk), cutoff)) && picks[r.key]) {
          picks[r.key] = { ...picks[r.key], checked: true };
        }
      }
      for (const r of found.rows) {
        if (!rankMeetsCutoff(rowRanks.get(r.key), cutoff)) continue;
        if (r.partOf?.some((tk) => picks[tk]?.checked)) continue;
        if (picks[r.key]) picks[r.key] = { ...picks[r.key], checked: true };
      }
    }
  }

  // Fallback for non-uniques with no ticked rows: tick the item's best-tier mods (or their parent totals).
  if (!found.unique && !found.rows.some((r) => picks[r.key]?.checked)) {
    const tiers = tickedTiers(found.rows, opts);
    for (const r of found.rows) {
      if (!isMod(r) || r.tier === undefined || !tiers.has(r.tier)) continue;
      if (r.partOf?.length) {
        for (const tk of r.partOf) {
          if (picks[tk]) picks[tk] = { ...picks[tk], checked: true };
        }
      } else if (picks[r.key]) {
        picks[r.key] = { ...picks[r.key], checked: true };
      }
    }
  }

  const scaled = scaleUpgradePicks(found, picks, upgradeMinPercent);
  return { query: tradeQuery(found, scaled, opts, item, true), found, picks: scaled };
}

/** Address opening a search on the official trade site, for a league ("Standard"…). */
export function tradeUrl(query: object, league: string): string {
  return `${TRADE_SITE}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(query))}`;
}
