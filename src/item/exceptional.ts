// What makes a crafting base worth more before any modifier:
// "Exceptional Items have Quality over maximum or an additional Augment Socket".

import { statKey } from "./stat-key";
import type { ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";

/** Quality a weapon or armour normally stops at. */
export const USUAL_QUALITY = 20;

/** Bases with +20% to Maximum Quality of their own: 40% is ordinary on them. */
const BASE_QUALITY: Record<string, number> = { Greatbow: 40, Warbow: 40 };

/** Usual augment sockets per base itemClass (PoE2: 2 on Body Armour & 2H weapons, 1 on 1H & other gear). */
const USUAL_SOCKETS: Record<string, number> = {
  "Body Armour": 2,
  "Two Hand Sword": 2,
  "Two Hand Axe": 2,
  "Two Hand Mace": 2,
  Warstaff: 2,
  Bow: 2,
  Crossbow: 2,
  Staff: 2,
  Talisman: 2,
  TrapTool: 2,
  Helmet: 1,
  Gloves: 1,
  Boots: 1,
  TowerShield: 1,
  CrestShield: 1,
  Targe: 1,
  Buckler: 1,
  Focus: 1,
  "One Hand Sword": 1,
  "One Hand Axe": 1,
  "One Hand Mace": 1,
  Claw: 1,
  Dagger: 1,
  Spear: 1,
  Flail: 1,
  Wand: 1,
  Sceptre: 1,
};

/** Bases whose own implicit changes their sockets: their usual number isn't established. */
const OWN_SOCKETS = new Set([
  "Runic Shortsword",
  "Kalguuran Shortsword",
  "Kalguuran Forgehammer",
  "Runeforged Kalguuran Forgehammer",
  "Runemastered Spiritbone Crown",
  "Twilight Longsword",
  "Ornate Longsword",
  "Primordial Blade",
]);

/** Uniques made with their own number of sockets. */
const UNIQUE_SOCKETS = new Set([
  "Atziri's Splendour",
  "Runeseeker's Call",
  "Greymake",
  "Morior Invictus",
  "The Bringer of Rain",
  "Serle's Grit",
  "Darkness Enthroned",
  "Mahuxotl's Machination",
  "Tabula Rasa",
]);

/** Modifier lines that alter an item's socket count ("Bejewelled", "+1 to maximum Sockets", "Has 3 Sockets"). */
const SOCKET_LINE = /^(?:bejewelled|[+-]?# to maximum sockets|has # (?:augment )?sockets?)$/;

/** Modifier line that raises an item's maximum quality ("+20% to Maximum Quality"). */
const MAX_QUALITY_LINE = /\+(\d+)% to Maximum Quality/i;

/** Augment sockets this item normally stops at; undefined when that isn't established. */
export function normalSockets(item: ParsedItem, base: string, data: ModData): number | undefined {
  const def = data.bases[base];
  if (!def || OWN_SOCKETS.has(base)) return undefined;
  if (item.rarity === "Unique") {
    if (!item.name || UNIQUE_SOCKETS.has(item.name)) return undefined;
  }
  const own = item.mods.flatMap((m) => m.lines).some((line) => SOCKET_LINE.test(statKey(line)));
  return own ? undefined : USUAL_SOCKETS[def.itemClass];
}

/** Quality this weapon or armour normally stops at (including +X% to Maximum Quality implicits / bases). */
export function normalQuality(item: ParsedItem, base: string): number {
  let bonus = 0;
  for (const mod of item.mods) {
    for (const line of mod.lines) {
      const m = MAX_QUALITY_LINE.exec(line);
      if (m) bonus += Number(m[1]);
    }
  }
  return Math.max(USUAL_QUALITY + bonus, BASE_QUALITY[base] ?? 0);
}

/** A Normal or Magic item that can still be crafted: its worth is its base's. */
export const isCraftingBase = (item: ParsedItem): boolean =>
  (item.rarity === "Normal" || item.rarity === "Magic") && !item.corrupted && !item.mirrored && !item.sanctified;
