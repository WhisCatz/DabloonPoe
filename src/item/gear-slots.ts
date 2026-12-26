// "My gear" slots, saved by hand ("This is my gear"): one per armour piece, three rings (the
// Ritualist's third ring), and a single main hand / off hand pair. Old weapon slots (the weapon's
// own type) are moved by settings.rs at load: same lists there.

const TWO_HANDED = new Set(["Two Hand Swords", "Two Hand Axes", "Two Hand Maces", "Quarterstaves", "Staves", "Bows", "Crossbows", "Talismans"]);
const ONE_HANDED = new Set(["One Hand Swords", "One Hand Axes", "One Hand Maces", "Spears", "Claws", "Daggers", "Flails", "Wands", "Sceptres", "Traps"]);
const OFF_HAND = new Set(["Shields", "Bucklers", "Foci", "Quivers"]);

/** Weapon slots: "Weapon 1" (Main Hand) and "Offhand 1" (Off Hand). */
export const WEAPON_SLOTS = ["Weapon 1", "Offhand 1"];

/** The slots an item of this type (English item class, as the parser gives it) can be saved in. */
export function gearSlotsFor(itemClass: string): string[] {
  // Relics go on the Trial of the Sekhemas' altar: no gear slot.
  if (/^Relics?$/.test(itemClass)) return [];
  if (/^rings?$/i.test(itemClass)) return ["Ring 1", "Ring 2", "Ring 3"];
  if (TWO_HANDED.has(itemClass)) return ["Weapon 1"];
  if (ONE_HANDED.has(itemClass)) return WEAPON_SLOTS;
  if (OFF_HAND.has(itemClass)) return ["Offhand 1"];
  return [itemClass];
}

/** A slot's name to show, in English (translated by the caller): "Main Hand", "Off Hand", "Ring 2", or the item type. */
export function slotTitle(slot: string): { key: string; params?: Record<string, number> } {
  if (slot === "Weapon 1") return { key: "Main Hand" };
  if (slot === "Offhand 1") return { key: "Off Hand" };
  return { key: slot };
}
