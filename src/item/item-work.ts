import type { ParsedItem } from "./parser";

/** How many copied items keep what was done on them (Advanced Trading, Advanced Crafting). */
const KEPT = 20;
const byText = new Map<string, ParsedItem>();
const firsts = new WeakMap<ParsedItem, ParsedItem>();

/** The same text copied again is the same item: what was done on it is found again. */
export function rememberItem(item: ParsedItem, text: string) {
  const first = byText.get(text) ?? item;
  byText.delete(text);
  byText.set(text, first);
  if (byText.size > KEPT) byText.delete(byText.keys().next().value!);
  firsts.set(item, first);
}

/** The item that what was done on this one is kept with: its first copy. */
export const workOf = (item: ParsedItem): ParsedItem => firsts.get(item) ?? item;
