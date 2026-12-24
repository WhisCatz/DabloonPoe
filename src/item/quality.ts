// The item's own values after a quality change, only where the formula is established: quality is
// its own multiplier on an armour's Armour, Evasion Rating and Energy Shield, and on a weapon's
// physical damage (checked against the trade site's values, December 2026; see trade.ts, weapon.ts).
import { DEFENCE_LINES, type Defences, type ParsedItem } from "./parser";
import { PHYSICAL_LINE, type Range } from "./weapon";

const lines = (item: ParsedItem) => JSON.stringify([item.baseType, item.mods.map((m) => m.lines), item.runes, item.enchants]);
/** The copy's values still hold: same base, same modifiers, runes and enchantments. */
export const sameLines = (a: ParsedItem, b: ParsedItem) => a === b || lines(a) === lines(b);
/** Once a modifier changed, what the copy shows of the item's defences and damage is no longer true. */
export function withoutValues(item: ParsedItem): ParsedItem {
  const { defences, weapon, ...rest } = item;
  return defences || weapon ? rest : item;
}

/** The item at another ordinary quality, its values recalculated; undefined when none can be. */
export function atQuality(item: ParsedItem, quality: number): ParsedItem | undefined {
  // Catalyst quality acts on modifiers, not on these values.
  if (item.qualityType) return undefined;
  const physical = item.weapon?.physical;
  const known = Object.entries(item.defences ?? {}).filter(([, v]) => v !== undefined);
  if (!physical && !known.length) return undefined;
  const from = item.quality ?? 0;
  const scale = (n: number) => Math.round((n * (100 + quality)) / (100 + from));
  const range = (r: Range): Range => [scale(r[0]), scale(r[1])];
  return {
    ...item,
    quality,
    ...(item.defences ? { defences: Object.fromEntries(known.map(([k, v]) => [k, scale(v!)])) as Defences } : {}),
    ...(physical ? { weapon: { ...item.weapon!, physical: range(physical) } } : {}),
    ...(item.properties ? {
      properties: item.properties.map((line) =>
        PHYSICAL_LINE.test(line) || DEFENCE_LINES.some(([, re]) => re.test(line)) ? line.replace(/\d+/g, (n) => String(scale(Number(n)))) : line),
    } : {}),
  };
}
