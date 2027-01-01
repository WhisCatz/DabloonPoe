// Parser for the text Path of Exile 2 puts on the clipboard, in English, French or Spanish.
// Supports the advanced copy (Ctrl+Alt+C), which annotates each modifier
// with its affix type, name, tier and tags. A French item keeps its French texts
// for display; french.ts then finds its English base and mod names.

import { parseWeaponStats, type WeaponStats } from "./weapon";
import kalguuran from "../data/kalguuran-skills.json";

export type ModKind = "prefix" | "suffix" | "implicit" | "unique" | "other";

export interface ParsedMod {
  kind: ModKind;
  /** Extra words before "Prefix/Suffix Modifier", e.g. "Desecrated". */
  qualifier?: string;
  /** Affix name, e.g. "Minstrel's". */
  name?: string;
  tier?: number;
  tags: string[];
  /** Stat lines, as shown in game (a hybrid mod has several). */
  lines: string[];
}

export type GameLanguage = "en" | "fr" | "es";

export interface Defences {
  armour?: number;
  evasion?: number;
  energyShield?: number;
  block?: number;
}

export interface WaystoneStats {
  tier?: number;
  packSize?: number;
  monsterRarity?: number;
  monsterEffectiveness?: number;
  itemRarity?: number;
  dropChance?: number;
  revives?: number;
}

const WAYSTONE_LINES: [keyof WaystoneStats, RegExp][] = [
  ["tier", /^Waystone Tier:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["packSize", /^(?:Monster )?Pack Size:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["monsterRarity", /^Monster Rarity:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["monsterEffectiveness", /^(?:Monster Effectiveness|Magic Monsters):\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["itemRarity", /^Item Rarity:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["dropChance", /^Waystone Drop Chance:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
  ["revives", /^Revives Available:\s*\+?(\d+)%?(?:\s*\(augmented\))?$/i],
];

/** Defence lines of the properties section, English or French. */
export const DEFENCE_LINES: [keyof Defences, RegExp][] = [
  ["armour", /^(?:Armour|Armadura|Armure) ?: (\d+)/],
  ["evasion", /^(?:Evasion Rating|Índice de evasión|Score d['’][ée]vasion|[ÉE]vasion) ?: (\d+)/],
  ["energyShield", /^(?:Energy Shield|Escudo de energía|Bouclier d['’][ée]nergie) ?: (\d+)/],
  ["block", /^(?:Block [Cc]hance|Chance to Block|Probabilidad de bloqueo|Chances de blocage) ?: (\d+)%/],
];

export interface ParsedItem {
  /** Language of the game client that copied the item. */
  language?: GameLanguage;
  /** Item class as shown in game (in the game's language). */
  itemClassLabel?: string;
  /** Base name as shown in game, for French items. */
  baseLabel?: string;
  itemClass: string;
  rarity: string;
  /** Rare/unique name. Undefined for normal and magic items. */
  name?: string;
  /** Base type for normal/rare/unique items; full name line for magic items. */
  baseType: string;
  itemLevel?: number;
  /** "Requires: Level 61": the character level needed to use it. */
  requiredLevel?: number;
  quality?: number;
  /** Catalyst category as copied, distinct from ordinary equipment quality. */
  qualityType?: string;
  /** Socket count only; clipboard S markers do not identify the installed augments. */
  augmentSockets?: number;
  gem?: { kind: "skill" | "support"; level?: number; supportSockets?: number; kalguuran?:boolean; augmentedLevel?:boolean };
  corrupted: boolean;
  /** True when the item shows "Twice Corrupted" (Vaal double corruption). */
  twiceCorrupted?: boolean;
  /** Sanctified (Omen of Sanctification) or Mirrored: can't be modified any more. */
  sanctified?: boolean;
  mirrored?: boolean;
  unidentified: boolean;
  /** Tier shown on some unidentified items, e.g. "Unidentified (Tier 2)"; gone once identified. */
  unidentifiedTier?: number;
  /** True when the text comes from the advanced copy (Ctrl+Alt+C). */
  isAdvancedCopy: boolean;
  runes: string[];
  enchants: string[];
  /** Corrupted implicits/enchantments from { Corrupted Implicit } / { Corrupted Modifier } headers. */
  corruptedEnchants?: string[];
  /** "Grants Skill: Level 17 Withering Presence" lines (some uniques), outside the modifiers. */
  grantedSkills?: string[];
  grantedSkillLevels?: { name: string; level: number }[];
  /** Allocated notables outside the modifiers (Distorted Amulet). Anointed ones are in `enchants`. */
  allocations?: string[];
  mods: ParsedMod[];
  /** Damage and attack speed, for weapons. */
  weapon?: WeaponStats;
  /** Armour, evasion, energy shield and block chance as shown (quality and the item's mods included). */
  defences?: Defences;
  /** Base Spirit shown in the properties section (Sceptres, Body Armours). */
  spirit?: number;
  /** Parsed Waystone top-level properties (Pack Size, Monster Rarity, Revives, etc.). */
  waystone?: WaystoneStats;
  /** The properties section's lines as shown ("Monster Pack Size: +17% (augmented)"…). */
  properties?: string[];
  /** Stackable items (currency, essences…): how many are in the stack. */
  stackSize?: number;
}

/** "Grants Skill: Level 17 X", as the game and the official trade site write it; in Spanish the level comes last. */
const SKILL_LINE = /^(?:Grants Skill|Conf[èe]re la comp[ée]tence|Octroie l['’]Aptitude|Otorga la habilidad)\s*:\s*(.+)$/i;
const SKILL_LEVEL = /^(?:Level|Niveau|Nivel)\s+(\d+)\s+(.+)$/i;
const SKILL_LEVEL_LAST = /^(.+?) de nivel (\d+)(\s*\([^)]*\))?$/i;
const SKILL_NOTE = /\s*\((?:Max Level \d+|augmented|implicit|implicite|corrupted)\)\s*$/i;
/** Removes trailing PoE2 tooltips annotations like `(Max Level 18)` or `(augmented)` from a granted skill line. */
export function stripGrantedSkillNotes(line: string): string {
  let out = line.trim();
  while (SKILL_NOTE.test(out)) out = out.replace(SKILL_NOTE, "").trim();
  return out;
}
/** The skill a line grants and its level; `level` undefined when the line has none. */
export function grantedSkill(line: string): { name: string; level?: number } | undefined {
  const said = SKILL_LINE.exec(stripGrantedSkillNotes(line))?.[1];
  if (!said) return undefined;
  const first = SKILL_LEVEL.exec(said);
  if (first) return { name: first[2]!, level: Number(first[1]) };
  const last = SKILL_LEVEL_LAST.exec(said);
  return last ? { name: stripGrantedSkillNotes(last[1]!), level: Number(last[2]) } : { name: said };
}
/** The same line at another level, in its own language. */
export const withSkillLevel = (line: string, level: number) => line.replace(/((?:Level|Niveau|Nivel)\s+)\d+/i, `$1${level}`);

export const SECTION_SEPARATOR = "--------";

const MOD_HEADER =
  /^\{ (?:(.+?) )?(Prefix|Suffix|Implicit|Unique) Modifier(?: "([^"]*)")?(?: \((?:Tier|Rank): (\d+)\))?(?: [—–-] (.+?))? \}$/;
const CORRUPTED_HEADER =
  /^\{ (?:Corruption Enhancement|Corrupted (?:Implicit|Modifier)|Am[ée]lioration de Corruption|Mejor[íi]a de corrupci[óo]n)\b[^}]* \}$/i;
const ENCHANT_HEADER =
  /^\{ (?:Enhancement|Enchant(?:ment)? Modifier|Enchantment|Am[ée]lioration|Mejor[íi]a)\b[^}]* \}$/i;

/** Words of the copied text, per game language. */
interface Labels {
  itemClass: RegExp;
  rarity: RegExp;
  itemLevel: RegExp;
  quality: RegExp;
  corrupted: string;
  sanctified: string;
  mirrored: string;
  unidentified: string;
  rarities: Record<string, string>;
}

const LABELS: Record<GameLanguage, Labels> = {
  en: {
    itemClass: /^Item Class: (.+)$/,
    rarity: /^Rarity: (.+)$/,
    itemLevel: /^Item Level: (\d+)/,
    quality: /^Quality: \+(\d+)%/,
    corrupted: "Corrupted",
    sanctified: "Sanctified",
    mirrored: "Mirrored",
    unidentified: "Unidentified",
    rarities: {},
  },
  es: {
    itemClass: /^Clase de objeto: (.+)$/, rarity: /^Rareza: (.+)$/,
    itemLevel: /^Nivel de objeto: (\d+)/, quality: /^Calidad: \+(\d+)%/,
    corrupted: "Corrupto", sanctified: "Santificado", mirrored: "Reflejado", unidentified: "Sin identificar",
    rarities: { Normal: "Normal", Mágico: "Magic", Raro: "Rare", Único: "Unique" },
  },
  fr: {
    itemClass: /^Classe d['’]objet ?: (.+)$/,
    rarity: /^Raret[ée] ?: (.+)$/,
    itemLevel: /^Niveau de l['’]objet ?: (\d+)/,
    quality: /^Qualit[ée] ?: \+(\d+)%/,
    corrupted: "Corrompu",
    sanctified: "Sanctifié",
    mirrored: "Reflété",
    unidentified: "Non identifié",
    rarities: { Normal: "Normal", Magique: "Magic", Rare: "Rare", Unique: "Unique" },
  },
};

/**
 * Localized modifier header, e.g. { Préfixe : « Name » (Palier : 7) — Vie }. Read loosely
 * (words in any order), since the exact layout varies with the qualifiers.
 */
function localizedModHeader(line: string): RegExpExecArray | null {
  const outer = /^\{ (.+) \}$/.exec(line);
  if (!outer) return null;
  const [body, tags] = outer[1].split(" — ");
  const kind = /pr[ée]fixe|prefijo/i.test(body)
    ? "Prefix"
    : /suffixe|sufijo/i.test(body)
      ? "Suffix"
      : /implicite|implícito/i.test(body)
        ? "Implicit"
        : /unique|único/i.test(body)
          ? "Unique"
          : undefined;
  if (!kind) return null;
  const qualifiers = [
    /fissur[ée]|fracturado/i.test(body) ? "Fractured" : "",
    /profan[ée]|profanado/i.test(body) ? "Desecrated" : "",
    /artisanat|fabricación/i.test(body) ? "Crafted" : "",
  ].filter(Boolean);
  const name = /[«"]\s*([^»"]+?)\s*[»"]/.exec(body)?.[1];
  const tier = /(?:Palier|Rang|Grado) ?: ?(\d+)/.exec(body)?.[1];
  const match = [line, qualifiers.join(" ") || undefined, kind, name, tier, tags] as unknown as RegExpExecArray;
  return match;
}

export function parseItem(text: string): ParsedItem | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  const sections: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line === SECTION_SEPARATOR) {
      sections.push(current);
      current = [];
    } else if (line !== "") {
      current.push(line);
    }
  }
  sections.push(current);

  const header = sections[0] ?? [];
  const language = (Object.keys(LABELS) as GameLanguage[]).find((lang) => header.some((l) => LABELS[lang].itemClass.test(l))) ??
    (header.includes("Rarity: Gem") && sections.some(s=>s.some(l=>l.startsWith("Place one or more Skill Gems into this Meta Gem"))) ? "en" : undefined);
  if (!language) return null;
  const labels = LABELS[language];
  const find = (re: RegExp) => header.map((l) => re.exec(l)?.[1]).find(Boolean)?.trim();
  const itemClass = find(labels.itemClass) ?? (header.includes("Rarity: Gem") ? "Skill Gems" : undefined);
  const rarityText = find(labels.rarity);
  if (!itemClass || !rarityText) return null;
  const rarity = labels.rarities[rarityText] ?? rarityText;

  const nameLines = header.filter((l) => !labels.itemClass.test(l) && !labels.rarity.test(l));
  const item: ParsedItem = {
    language,
    itemClassLabel: itemClass,
    itemClass,
    rarity,
    name: nameLines.length >= 2 ? nameLines[0] : undefined,
    baseType: nameLines[nameLines.length - 1] ?? "",
    corrupted: false,
    unidentified: false,
    isAdvancedCopy: false,
    runes: [],
    enchants: [],
    mods: [],
  };
  if(["Skill Gems","Support Gems"].includes(itemClass)) item.gem={kind:itemClass==="Support Gems"?"support":"skill"};
  if(item.gem?.kind==="skill" && kalguuran.skills.includes(item.baseType)) item.gem.kalguuran=true;

  for (const section of sections.slice(1)) {
    parseSection(section, item, labels);
  }
  // The properties section comes first, before any modifier.
  if (sections[1] && !sections[1].some((l) => /^\{ /.test(l))) item.properties = [...sections[1]];
  item.weapon = sections[1] ? parseWeaponStats(sections[1]) : undefined;
  for (const line of sections[1] ?? []) {
    const trimmed = line.trim();
    for (const [key, re] of DEFENCE_LINES) {
      const m = re.exec(trimmed);
      if (m) (item.defences ??= {})[key] = Number(m[1]);
    }
    const spirit = /^(?:Spirit|Esp[íi]ritu|Esprit) ?: (\d+)/i.exec(trimmed);
    if (spirit) item.spirit = Number(spirit[1]);
  }
  if (/^Waystones?$/i.test(item.itemClass)) {
    const ws: WaystoneStats = {};
    for (const line of item.properties ?? []) {
      for (const [key, re] of WAYSTONE_LINES) {
        const m = re.exec(line.trim());
        if (m) ws[key] = Number(m[1]);
      }
    }
    if (ws.tier === undefined) {
      const tierFromBase = /\(Tier (\d+)\)/i.exec(item.baseType);
      if (tierFromBase) ws.tier = Number(tierFromBase[1]);
    }
    if (Object.keys(ws).length) item.waystone = ws;
  }
  return item;
}

function parseSection(section: string[], item: ParsedItem, labels: Labels): void {
  if (section.length === 0) return;

  for (const line of section) {
    if(item.gem){
      const level=/^(?:Level|Niveau|Nivel)\s*:\s*(\d+)/.exec(line);
      if(level) { item.gem.level=Number(level[1]); if(/\(augmented\)/.test(line))item.gem.augmentedLevel=true; }
      const support=/^(?:Sockets|Engarces|Ch[âa]sses)\s*:\s*((?:G\s*)+)$/.exec(line);
      if(support) item.gem.supportSockets=(support[1].match(/G/g)??[]).length;
    }
    const itemLevel = labels.itemLevel.exec(line);
    if (itemLevel) item.itemLevel = Number(itemLevel[1]);
    // "Requires: Level 61, 42 Dex" (French: "Nécessite : Niveau 61"), or a "Requirements:"
    // section with a "Level: 61" line.
    const required =
      /^(?:Requires|Requirements|Requiere|N[ée]cessite|Requiert|Pr[ée]requis)\s*:?\s*(?:Level|Niveau|Nivel)\s*:?\s*(\d+)/i.exec(line) ??
      (/^(?:Requirements|Pr[ée]requis|N[ée]cessite)/i.test(section[0]) ? /^(?:Level|Niveau|Nivel)\s*:\s*(\d+)/i.exec(line) : null);
    if (required) item.requiredLevel = Number(required[1]);
    const stack = /^(?:Stack Size|Taille de la pile|Taille de pile|Taille de l['’]ensemble|Tamaño de la pila)\s*:\s*([\d\s.,\u00a0]+)\//.exec(line);
    if (stack) item.stackSize = Number(stack[1].replace(/[\s.,\u00a0]/g, ""));
    const quality = labels.quality.exec(line);
    if (quality) item.quality = Number(quality[1]);
    const catalyst = /^(?:Quality|Qualit[ée]|Calidad)\s*\(([^)]+)\)\s*:\s*\+(\d+)%/.exec(line);
    if (catalyst) { item.qualityType = catalyst[1]; item.quality = Number(catalyst[2]); }
    const sockets = /^(?:Sockets|Engarces|Ch[âa]sses)\s*:\s*(.*?)\s*$/.exec(line);
    if (sockets && /^(?:S\s*)*$/.test(sockets[1])) item.augmentSockets = (sockets[1].match(/S/g) ?? []).length;
    if (line === labels.corrupted) item.corrupted = true;
    if (line === "Twice Corrupted" || line === "Double Corruption" || line === "Doblemente corrupto") {
      item.corrupted = true;
      item.twiceCorrupted = true;
    }
    if (line === labels.sanctified) item.sanctified = true;
    if (line === labels.mirrored) item.mirrored = true;
    if (line === labels.unidentified || line.startsWith(`${labels.unidentified} (`)) {
      item.unidentified = true;
      const tier = /\((?:Tier|Palier|Rang|Grado) ?:? ?(\d+)\)$/.exec(line);
      if (tier) item.unidentifiedTier = Number(tier[1]);
    }
  }

  const headerOf = (l: string) => (item.language !== "en" ? localizedModHeader(l) : MOD_HEADER.exec(l));
  const isAnyHeader = (l: string) => !!headerOf(l) || CORRUPTED_HEADER.test(l) || ENCHANT_HEADER.test(l);
  // Lines under a modifier header belong to that modifier: only the ones before it are read here.
  const firstHeader = section.findIndex(isAnyHeader);
  const loose = (firstHeader < 0 ? section : section.slice(0, firstHeader)).filter((l) => /^Allocates .+/.test(l));
  const anointed = loose.filter((l) => l.endsWith(" (enchant)"));
  item.enchants.push(...anointed.map((l) => stripSuffix(l, " (enchant)")));
  const allocations = loose.filter((l) => !anointed.includes(l));
  if (allocations.length) item.allocations = [...new Set([...(item.allocations ?? []), ...allocations])];

  if (firstHeader >= 0) {
    item.isAdvancedCopy = true;
    parseAdvancedMods(section, item, headerOf);
    return;
  }

  // Sections without modifier headers: granted skills, runes, enchants (including corrupted implicits), or loose implicits.
  const skills = section.filter((l) => grantedSkill(l));
  if (skills.length) item.grantedSkills = [...(item.grantedSkills ?? []), ...skills];
  for(const line of skills){
    const skill=grantedSkill(line);
    if(skill?.level!==undefined) (item.grantedSkillLevels??=[]).push({name:skill.name,level:skill.level});
  }
  const isEnchantLine = (l: string) => /\(enchant\)(?:\s*[—–-]\s*Unscalable Value)?$/i.test(l);
  const stripEnchant = (l: string) => l.replace(/\s*\(enchant\)(?:\s*[—–-]\s*Unscalable Value)?$/i, "");
  const runes = section.filter((l) => /\(rune\)$/i.test(l));
  if (runes.length) item.runes.push(...runes.map((l) => l.replace(/\s*\(rune\)$/i, "")));
  const enchants = section.filter((l) => isEnchantLine(l) && !anointed.includes(l));
  if (enchants.length) item.enchants.push(...enchants.map(stripEnchant));
  const looseImplicits = section.filter((l) => /\(implicit\)$/i.test(l));
  if (looseImplicits.length) item.mods.push({ kind: "implicit", tags: [], lines: looseImplicits });
}

function parseAdvancedMods(section: string[], item: ParsedItem, headerOf: (l: string) => RegExpExecArray | null): void {
  let mod: ParsedMod | undefined;
  let target: "mod" | "corrupted" | "enchant" | undefined;
  const stripSpecial = (l: string) =>
    l
      .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
      .replace(/\s*\((?:enchant|implicit|corrupted)\)$/i, "");
  for (const line of section) {
    if (CORRUPTED_HEADER.test(line)) {
      mod = undefined;
      target = "corrupted";
      continue;
    }
    if (ENCHANT_HEADER.test(line)) {
      mod = undefined;
      target = "enchant";
      continue;
    }
    const header = headerOf(line);
    if (header) {
      const [, qualifier, kind, name, tier, tags] = header;
      mod = {
        kind: kind.toLowerCase() as ModKind,
        qualifier: qualifier || undefined,
        name: name || undefined,
        tier: tier ? Number(tier) : undefined,
        tags: tags ? tags.split(", ") : [],
        lines: [],
      };
      target = "mod";
      item.mods.push(mod);
    } else if (target === "corrupted") {
      (item.corruptedEnchants ??= []).push(stripSpecial(line));
    } else if (target === "enchant" || /\(enchant\)(?:\s*[—–-]\s*Unscalable Value)?$/i.test(line)) {
      item.enchants.push(stripSpecial(line));
    } else if (mod) {
      mod.lines.push(line);
    }
  }
}

function stripSuffix(line: string, suffix: string): string {
  return line.slice(0, -suffix.length);
}

/**
 * Copied with Ctrl+C instead of Ctrl+Alt+C: affix types and tiers are missing. The advanced
 * copy is recognised by its modifier headers, so a Normal item (no modifiers, hence no
 * headers) is never flagged.
 */
export function isSimpleCopy(item: ParsedItem): boolean {
  // An unidentified item has no modifier to read: that isn't a simple copy.
  return !item.isAdvancedCopy && !item.unidentified && item.rarity !== "Normal";
}

export interface AffixSlots {
  prefixes: { used: number; max: number };
  suffixes: { used: number; max: number };
}

/** True for a Desecrated modifier, revealed or not. */
export const isDesecrated = (mod: ParsedMod) =>
  !!mod.qualifier?.includes("Desecrated") || mod.lines.some((l) => /Unrevealed|Desecrated|Profan|non révél|sin revelar/i.test(l));
/** True for a Desecrated modifier the Well of Souls hasn't revealed yet. */
export const isUnrevealed = (mod: ParsedMod) =>
  isDesecrated(mod) && mod.lines.some((l) => /Unrevealed|non révél|sin revelar|^Desecrated (?:Prefix|Suffix)$/i.test(l));
/** The side of a hidden modifier; its text says it when the copy doesn't. */
export const hiddenSide = (mod: ParsedMod): "prefix" | "suffix" =>
  mod.kind === "prefix" || mod.kind === "suffix" ? mod.kind : mod.lines.some((l) => /pr[ée]fixe?|prefijo/i.test(l)) ? "prefix" : "suffix";
export const isFractured = (mod: ParsedMod) => !!mod.qualifier?.includes("Fractured");

/**
 * Flasks, charms and relics are Normal or Magic only. Tablets too: only an Atlas passive
 * ("Your Tablets may be upgraded to Rare") can make one Rare, no currency can.
 */
export function canBeRare(item: ParsedItem): boolean {
  return !/\b(Flasks?|Charms?|Tablets?|Relics?)$/.test(item.itemClass);
}

/** "+1 Prefix Modifier allowed", "-1 Suffix Modifier allowed", in the game's three languages. */
const LIMIT_LINES = [
  /^([+-]?\d+)(?:\([^)]*\))? (prefix|suffix) modifiers? allowed\b/i,
  /^([+-]?\d+)(?:\([^)]*\))? modificateurs? (préfixe|suffixe) autorisés?(?![\p{L}])/iu,
  /^([+-]?\d+)(?:\([^)]*\))? modificador(?:es)? de (prefijo|sufijo) permitidos?(?![\p{L}])/iu,
];
/** How many more (or fewer) modifiers of a side these lines allow. */
function limitChange(lines: string[], side: "prefix" | "suffix"): number {
  let n = 0;
  for (const line of lines)
    for (const re of LIMIT_LINES) {
      const m = re.exec(line);
      if (m && /^pr/i.test(m[2]) === (side === "prefix")) n += Number(m[1]);
    }
  return n;
}
/** Astrid's Creativity, in the trade site's own texts; a rune a simulated step socketed starts with its target ("All Equipment: "). */
const CRAFTED_LINES = [
  /^(?:All Equipment: )?Can have (\d+)(?:\([^)]*\))? additional Crafted Modifiers?$/i,
  /^Peut avoir (\d+)(?:\([^)]*\))? Modificateurs? d['’]artisanat supplémentaires?$/i,
  /^Puede tener (\d+)(?:\([^)]*\))? modificador(?:es)? de fabricación adicional(?:es)?$/i,
];
/** Crafted modifiers the item can have: one (GGG, 0.5.0), and what its own lines add. */
export const craftedLimit = (item: ParsedItem) =>
  [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants, ...(item.corruptedEnchants ?? [])].reduce((n, line) => n + Number(CRAFTED_LINES.map((re) => re.exec(line)?.[1]).find(Boolean) ?? 0), 1);
export const craftedCount = (item: ParsedItem) => item.mods.filter((m) => m.qualifier?.includes("Crafted")).length;

/** A modifier that changes how many prefixes or suffixes the item can have. */
export const changesLimits = (mod: ParsedMod) => (["prefix", "suffix"] as const).some((side) => limitChange(mod.lines, side) !== 0);

/**
 * Maximum number of prefixes or suffixes for an item, per crafting rules; a Rare item's own
 * modifiers can change it, each side on its own. On a Magic item, what they do isn't known.
 */
export function maxAffixes(item: ParsedItem, side: "prefix" | "suffix"): number {
  switch (item.rarity) {
    case "Magic":
      return 1;
    case "Rare": {
      const twoAffix =
        item.itemClass.endsWith("Jewel") ||
        item.itemClass === "Jewels" ||
        item.itemClass === "Tablet" ||
        item.itemClass === "Tablets";
      return Math.max(0, (twoAffix ? 2 : 3) + limitChange(item.mods.flatMap((m) => m.lines), side));
    }
    default:
      return 0;
  }
}

export function affixSlots(item: ParsedItem): AffixSlots {
  const count = (kind: ModKind) => item.mods.filter((m) => m.kind === kind).length;
  return {
    prefixes: { used: count("prefix"), max: maxAffixes(item, "prefix") },
    suffixes: { used: count("suffix"), max: maxAffixes(item, "suffix") },
  };
}
