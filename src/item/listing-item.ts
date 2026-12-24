/**
 * A trade-site listing's item (from the fetch answer the price check already has), as lines to
 * show in the overlay: no extra request.
 */

export interface ListingLine {
  text: string;
  /** The modifier's tier as the trade site gives it ("P6", "S3"). */
  tier?: string;
}

export interface ListingSection {
  kind: "enchant" | "rune" | "implicit" | "fractured" | "explicit" | "desecrated" | "crafted";
  lines: ListingLine[];
}

export type ListingRarity = "Normal" | "Magic" | "Rare" | "Unique";

export interface ListingItem {
  name: string;
  base: string;
  rarity?: ListingRarity;
  ilvl?: number;
  corrupted: boolean;
  /** "Quality: +12%", "Evasion Rating: 422"… */
  properties: string[];
  sections: ListingSection[];
}

const FRAME_RARITY: Record<number, ListingRarity> = { 0: "Normal", 1: "Magic", 2: "Rare", 3: "Unique" };
function readRarity(item: any): ListingRarity | undefined {
  if (item?.rarity === "Normal" || item?.rarity === "Magic" || item?.rarity === "Rare" || item?.rarity === "Unique") return item.rarity;
  if (typeof item?.frameType === "number") return FRAME_RARITY[item.frameType];
  return undefined;
}

/** "[Evasion|Evasion] Rating" → "Evasion Rating", "[Physical] Damage" → "Physical Damage". */
export function plainText(s: string): string {
  return s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2").replace(/\[([^\]]*)\]/g, "$1");
}

const SECTIONS: [ListingSection["kind"], string][] = [
  ["enchant", "enchantMods"],
  ["rune", "runeMods"],
  ["implicit", "implicitMods"],
  ["fractured", "fracturedMods"],
  ["explicit", "explicitMods"],
  ["desecrated", "desecratedMods"],
  ["crafted", "craftedMods"],
];

function modLines(raw: unknown): ListingLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m): ListingLine[] => {
    if (typeof m === "string") return plainText(m).split("\n").map((text) => ({ text }));
    if (!m || typeof m.description !== "string") return [];
    const tier: string | undefined = m.mods?.[0]?.tier || undefined;
    return plainText(m.description)
      .split("\n")
      .map((text, i) => (i === 0 && tier ? { text, tier } : { text }));
  });
}

function property(p: any): string | undefined {
  const name = plainText(String(p?.name ?? ""));
  const values: string[] = Array.isArray(p?.values) ? p.values.map((v: any) => String(v?.[0] ?? "")) : [];
  if (!name) return undefined;
  // displayMode 3: the values go into the name's {0}, {1}…
  if (/\{\d+\}/.test(name)) return name.replace(/\{(\d+)\}/g, (_, i) => values[Number(i)] ?? "");
  return values.length ? `${name}: ${values.join(", ")}` : name;
}

export function listingItem(item: any): ListingItem | undefined {
  if (!item || typeof item !== "object") return undefined;
  const base = plainText(String(item.typeLine || item.baseType || ""));
  const rarity = readRarity(item);
  return {
    name: plainText(String(item.name || "")),
    base,
    ...(rarity ? { rarity } : {}),
    ilvl: typeof item.ilvl === "number" ? item.ilvl : undefined,
    corrupted: !!item.corrupted,
    properties: (Array.isArray(item.properties) ? item.properties : []).map(property).filter((x: string | undefined): x is string => !!x),
    sections: SECTIONS.map(([kind, key]) => ({ kind, lines: modLines(item[key]) })).filter((s) => s.lines.length),
  };
}
