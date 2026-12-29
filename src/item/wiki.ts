import type { ParsedItem } from "./parser";

/** Builds a PoE2Wiki URL for a unique item's name or a non-unique item's base type. */
export function poe2WikiUrl(item: Pick<ParsedItem, "rarity" | "name" | "baseLabel" | "baseType">): string {
  const title = (item.rarity === "Unique" && item.name ? item.name : item.baseLabel ?? item.baseType).trim();
  const slug = encodeURIComponent(title.replace(/\s+/g, "_"));
  return `https://www.poe2wiki.net/wiki/${slug}`;
}
