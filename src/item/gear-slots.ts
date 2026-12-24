// "My gear" slots, saved by hand ("This is my gear"): one per armour piece, three rings (the
// Ritualist's third ring), and two weapon sets with a main hand and an off hand each. Old weapon
// slots (the weapon's own type) are moved by settings.rs at load: same lists there.

const TWO_HANDED = new Set(["Two Hand Swords", "Two Hand Axes", "Two Hand Maces", "Quarterstaves", "Staves", "Bows", "Crossbows", "Talismans"]);
const ONE_HANDED = new Set(["One Hand Swords", "One Hand Axes", "One Hand Maces", "Spears", "Claws", "Daggers", "Flails", "Wands", "Sceptres", "Traps"]);
const OFF_HAND = new Set(["Shields", "Bucklers", "Foci", "Quivers"]);

/** Weapon set slots: "Weapon 1" and "Offhand 1" for set 1, "Weapon 2" and "Offhand 2" for set 2. */
export const WEAPON_SLOTS = ["Weapon 1", "Offhand 1", "Weapon 2", "Offhand 2"];

/** The slots an item of this type (English item class, as the parser gives it) can be saved in. */
export function gearSlotsFor(itemClass: string): string[] {
  // Relics go on the Trial of the Sekhemas' altar: no gear slot.
  if (/^Relics?$/.test(itemClass)) return [];
  if (/^rings?$/i.test(itemClass)) return ["Ring 1", "Ring 2", "Ring 3"];
  if (TWO_HANDED.has(itemClass)) return ["Weapon 1", "Weapon 2"];
  if (ONE_HANDED.has(itemClass)) return WEAPON_SLOTS;
  if (OFF_HAND.has(itemClass)) return ["Offhand 1", "Offhand 2"];
  return [itemClass];
}

/** A weapon slot of the set not in use (only the set in use counts in "swap" mode). */
export function inactiveSlot(slot: string, mode: "swap" | "both" | undefined, active: 1 | 2 | undefined): boolean {
  const set = /^(?:Weapon|Offhand) ([12])$/.exec(slot)?.[1];
  return !!set && (mode ?? "swap") === "swap" && Number(set) !== (active ?? 1);
}

/** A slot's name to show, in English (translated by the caller): "Set 1 · main hand", "Ring 2", or the item type. */
export function slotTitle(slot: string): { key: string; params?: Record<string, number> } {
  const weapon = /^(Weapon|Offhand) ([12])$/.exec(slot);
  if (weapon) return { key: weapon[1] === "Weapon" ? "Set {n} · main hand" : "Set {n} · off hand", params: { n: Number(weapon[2]) } };
  return { key: slot };
}
