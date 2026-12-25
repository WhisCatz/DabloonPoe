/**
 * The modifiers a screen read is matched to, and the tiers shown. The item on screen decides (the
 * Well of Souls shows its tooltip); the last item checked only stands in when no base could be
 * read. With neither, a tier shows only when it is the same on every kind of item.
 */
import { ruleFor, ruleKey, type ItemRules } from "./item-rules";
import { parseItem, type ParsedItem } from "./parser";
import { desecratedMods, findBaseName, possibleMods, type ModData, type ModFamily } from "./possible-mods";
import { poolKey, readBase } from "./screen-base";
import { matchScreen, skeleton, tierOf, values, type ScreenLine, type ScreenMatch } from "./screen-read";
import { rankOfRule } from "./stat-ranking";

/** The item the tiers are for. */
export interface ScreenTarget {
  /** "screen": its base was read there. "last": the last item checked, not confirmed by the screen. */
  from: "screen" | "last" | "unknown";
  /** English name of its base. */
  base?: string;
  /** The item checked, when it is the one. */
  item?: ParsedItem;
}

export interface TierMatch extends ScreenMatch {
  /** Tiers of the family on this item; undefined when it depends on the kind of item. */
  of?: number;
  /** The tier depends on the kind of item, which isn't known: none is given. */
  unsure?: boolean;
}

/** A Rare of this base, for its modifier pool only. */
function stubItem(baseName: string): ParsedItem | null {
  return parseItem(["Item Class: Unknown", "Rarity: Rare", "Screen Read", baseName, "--------", "Item Level: 100"].join("\n"));
}

/**
 * Regular and desecrated families an item can get. Item level not applied (the Well of Souls
 * offered a level 65 Kurgal modifier on an ilvl 61 dagger), nor the modifiers it already has.
 */
function familiesOf(item: ParsedItem, data: ModData): ModFamily[] {
  const bare = { ...item, itemLevel: 100, mods: [] };
  const pool = desecratedMods(bare, data) ?? possibleMods(bare, data);
  return pool ? [...pool.prefixes, ...pool.suffixes] : [];
}
const familiesOfBase = (base: string, data: ModData): ModFamily[] => {
  const stub = stubItem(base);
  return stub ? familiesOf(stub, data) : [];
};

const shapeOf = (f: ModFamily) => (f.allTiers[0] ?? f.tiers[0]).text.split("\n").map(skeleton).join("\n");

const everyKind = new WeakMap<ModData["mods"], Map<string, ModFamily[]>>();
/** The families of every kind of item, by the shape of their text: each has its own tiers. */
function allFamilies(data: ModData): Map<string, ModFamily[]> {
  let all = everyKind.get(data.mods);
  if (all) return all;
  all = new Map();
  const seen = new Set<string>();
  for (const base of new Map(Object.keys(data.bases).map((name) => [poolKey(name, data), name])).values()) {
    for (const f of familiesOfBase(base, data)) {
      const key = `${!!f.abyssal}|${f.lord ?? ""}|${f.allTiers.map((t) => t.text).join("|")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.set(shapeOf(f), [...(all.get(shapeOf(f)) ?? []), f]);
    }
  }
  everyKind.set(data.mods, all);
  return all;
}

/**
 * Whether an item has a modifier pool a screen read can use. Currency, omens, gems… have none:
 * checking one (an omen before the Well of Souls) must not become the screen read's item.
 */
export function hasModPool(item: ParsedItem, data: ModData): boolean {
  return familiesOf(item, data).length > 0;
}

/**
 * The item checked a screen read may be about: the one shown if it can get modifiers, else the
 * last one checked that could; null when neither could.
 */
export function screenItem(shown: ParsedItem | null, last: ParsedItem | null, data: ModData): ParsedItem | null {
  if (shown && hasModPool(shown, data)) return shown;
  return last && hasModPool(last, data) ? last : null;
}

/** The item the lines read are about. `checked`: the last item checked. */
export function screenTarget(checked: ParsedItem | null, lines: ScreenLine[], data: ModData): ScreenTarget {
  const item = checked && hasModPool(checked, data) ? checked : undefined;
  const itemBase = item && findBaseName(item, data);
  const last: ScreenTarget = item ? { from: "last", base: itemBase, item } : { from: "unknown" };
  const read = readBase(lines, data);
  if (read.kind === "none") return last;
  if (read.kind === "several") return !read.tooltip || (itemBase && read.bases.includes(itemBase)) ? last : { from: "unknown" };
  if (read.base === itemBase) return { from: "screen", base: itemBase, item };
  // A lone name may be a drop on the ground: the item checked is the better guess, and it is named.
  return read.tooltip || !item ? { from: "screen", base: read.base } : last;
}

const targetFamilies = (target: ScreenTarget, data: ModData): ModFamily[] =>
  target.base ? familiesOfBase(target.base, data) : [...allFamilies(data).values()].map(([first]) => first);

/** The families the lines are matched to. For tiers use readTiers: these may be another item's. */
export function screenFamilies(checked: ParsedItem | null, lines: ScreenLine[], data: ModData): ModFamily[] {
  return targetFamilies(screenTarget(checked, lines, data), data);
}

/** On an unknown item: the tier when every kind of item that can have these values gives the same. */
function commonTier(match: ScreenMatch, data: ModData): TierMatch {
  const { tier: _tier, rank: _rank, roll: _roll, ...line } = match;
  const read = values(match.text);
  const fits = (allFamilies(data).get(shapeOf(match.family)) ?? []).map((family) => ({ family, ...tierOf(family, read) })).filter((f) => f.rank);
  if (!fits.length) return line;
  const [first] = fits;
  if (fits.some((f) => f.rank !== first.rank)) return { ...line, unsure: true };
  const sameOf = fits.every((f) => f.family.allTiers.length === first.family.allTiers.length);
  const sameRange = fits.every((f) => f.tier!.text === first.tier!.text);
  const sameSource = fits.every((f) => f.family.abyssal === first.family.abyssal && f.family.lord === first.family.lord);
  return {
    ...line,
    family: sameSource ? first.family : { ...first.family, abyssal: undefined, lord: undefined },
    tier: first.tier,
    rank: first.rank,
    ...(sameRange ? { roll: first.roll } : {}),
    ...(sameOf ? { of: first.family.allTiers.length } : {}),
  };
}

/** The modifiers read on screen with their tiers, and the item these are for. */
export function readTiers(checked: ParsedItem | null, lines: ScreenLine[], data: ModData): { target: ScreenTarget; matches: TierMatch[] } {
  let target = screenTarget(checked, lines, data);
  let found = matchScreen(lines, targetFamilies(target, data));
  // If we fell back to the last checked item (no tooltip on screen) and fewer than half of the
  // modifier lines on screen can even roll on it, that fallback is stale (e.g. helmet checked
  // before revealing a sword). Fall back to cross-item matching so options aren't silently dropped.
  if (target.from === "last") {
    const allFound = matchScreen(lines, targetFamilies({ from: "unknown" }, data));
    if (allFound.length >= 2 && found.length * 2 < allFound.length) {
      target = { from: "unknown" };
      found = allFound;
    }
  }
  const matches = found.map((m): TierMatch => (target.base ? { ...m, of: m.family.allTiers.length || m.family.tiers.length } : commonTier(m, data)));
  return { target, matches };
}

/** Shared far-right x coordinate (in screen pixels) so Well of Souls option badges align vertically. */
export function tierColumnX<T extends { x: number; width: number; height: number }>(matches: T[]): number {
  if (!matches.length) return 0;
  const maxRight = Math.max(...matches.map((m) => m.x + m.width));
  const centerX = matches.reduce((sum, m) => sum + m.x + m.width / 2, 0) / matches.length;
  const avgH = matches.reduce((sum, m) => sum + m.height, 0) / matches.length;
  return Math.round(Math.max(maxRight, centerX + avgH * 13));
}

/** Native stat rank badge (S+, S, A, B) for a screen-read modifier, or undefined for C/unranked. */
export function tierRankFor(match: TierMatch, target: ScreenTarget, rules: ItemRules | undefined, data: ModData): "S+" | "S" | "A" | "B" | undefined {
  if (!rules) return undefined;
  const sample = match.family.allTiers[0] ?? match.family.tiers[0];
  if (!sample) return undefined;
  const itemClass = target.item?.itemClass ?? (target.base ? data.bases[target.base]?.itemClass : undefined) ?? "";
  const rk = rankOfRule(ruleFor(rules, ruleKey(sample.text), itemClass));
  return rk === "S+" || rk === "S" || rk === "A" || rk === "B" ? rk : undefined;
}
