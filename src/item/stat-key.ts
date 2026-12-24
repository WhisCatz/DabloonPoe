// Canonical stat-key normalization and RePoE class label mapping (English).

/** Stat text with every number or range replaced by "#", for matching mod templates. */
export function statKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g, "#")
    .replace(/[+-]#/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

/** English item class as shown in game, from the mod data's RePoE class. */
const CLASS_LABELS: Record<string, string> = {
  Jewel: "Jewels",
  Map: "Waystones",
  LifeFlask: "Life Flasks",
  ManaFlask: "Mana Flasks",
  UtilityFlask: "Charms",
  TowerAugmentation: "Tablet",
  AssassinCoin: "Coins",
  Staff: "Staves",
  Warstaff: "Quarterstaves",
  TrapTool: "Traps",
  TowerShield: "Shields",
  CrestShield: "Shields",
  Targe: "Shields",
  Buckler: "Bucklers",
  Focus: "Foci",
  "Body Armour": "Body Armours",
  Gloves: "Gloves",
  Boots: "Boots",
};

export const classLabel = (repoeClass: string) => CLASS_LABELS[repoeClass] ?? `${repoeClass}s`;
