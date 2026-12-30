import type { ParsedItem } from "./item/parser";

export interface RecentItemEntry {
  /** Stable key derived from normalized raw item text (used for deduplication and active highlight). */
  key: string;
  /** Compact display label shown in the recent items strip. */
  label: string;
  /** Item rarity for subtle visual context. */
  rarity: string;
  /** Original copied item text so re-selecting restores full comparison / gear-saving support. */
  text: string;
  /** Parsed item snapshot. */
  item: ParsedItem;
}

export const MAX_RECENT_ITEMS = 5;

export function recentItemKey(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function recentItemLabel(item: ParsedItem): string {
  return item.name ?? item.baseLabel ?? item.baseType;
}

/** Prepends a checked item to the session history, deduplicating by normalized text and capping length. */
export function pushRecentItem(
  list: readonly RecentItemEntry[],
  item: ParsedItem,
  text: string,
  max = MAX_RECENT_ITEMS,
): RecentItemEntry[] {
  const key = recentItemKey(text);
  if (!key) return [...list];
  const entry: RecentItemEntry = {
    key,
    label: recentItemLabel(item),
    rarity: item.rarity,
    text,
    item,
  };
  return [entry, ...list.filter((e) => e.key !== key)].slice(0, max);
}
