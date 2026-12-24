// What the shared pieces of glass.css need to know about an item: a tier's boss, a modifier's pane.

/** Class of a tier's boss: the three best stand out; the number stays written on every one. */
export const tierClass = (tier: number | string | null | undefined): string => {
  const n = Number(String(tier ?? "").replace(/^\D+/, ""));
  return n >= 1 && n <= 3 ? `t${n}` : "";
};

/** The pane of a modifier or of a price check group (data-role). */
export function roleOf(kind: string | undefined): "prefix" | "suffix" | "implicit" | "defence" | "plain" {
  if (kind === "prefix" || kind === "suffix") return kind;
  if (kind === "implicit" || kind === "enchant" || kind === "rune") return "implicit";
  if (kind === "weapon" || kind === "defence" || kind === "total") return "defence";
  return "plain";
}
