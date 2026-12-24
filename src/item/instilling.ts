// Instilling: the passive skill three Liquid Emotions put on an amulet, in order. Recipes, names and
// effects are GGG's own (scripts/build-instilling.mjs); an unknown name is kept as it is written.

import instilling from "../data/instilling.json";
import type { ParsedItem } from "./parser";

type Row = [skill: number, name: string, effect: string, emotions: [number, number, number], fr: string | 0, es: string | 0, only: 0 | 1];
const { emotions, passives, ...source } = instilling as unknown as {
  source: string; version: string; commit: string; date: string; names: string; fetchedAt: string; emotions: string[]; passives: Row[];
};
export const INSTILLING_SOURCE = source;
/** The emotions used: Diluted, plain, Concentrated, Potent. */
export const INSTILLING_EMOTIONS = emotions;

export interface InstilPassive {
  /** Its number in the passive tree: two passives can have the same name. */
  skill: number;
  name: string;
  effect: string;
  /** In the order they are placed: another order gives another passive, or none. */
  emotions: string[];
  fr: string;
  es: string;
  /** Not on the tree: only instilling gives it. */
  only: boolean;
}
export const INSTIL_PASSIVES: InstilPassive[] = passives.map(([skill, name, effect, recipe, fr, es, only]) => ({
  skill, name, effect, emotions: recipe.map((i) => emotions[i]!), fr: fr || name, es: es || name, only: !!only,
}));

const VERBS: Record<string, string> = { en: "Allocates", fr: "Attribue", es: "Asigna" };
const plain = (name: string) => name.replace(/’/g, "'").trim().toLowerCase();
const byName = new Map<string, InstilPassive[]>();
for (const passive of INSTIL_PASSIVES)
  for (const name of new Set([passive.name, passive.fr, passive.es].map(plain))) byName.set(name, [...(byName.get(name) ?? []), passive]);

/** An instilled passive of an item: more than one when the name isn't enough to tell, none when
 *  this data doesn't know it. */
export interface Instilled {
  /** Its place in `item.enchants`. */
  index: number;
  name: string;
  passives: InstilPassive[];
}
/** The passive an enchantment line allocates; undefined for any other line. */
export function readInstilled(line: string): Omit<Instilled, "index"> | undefined {
  const name = /^(?:Allocates|Attribue|Asigna) (.+)$/.exec(line)?.[1];
  return name ? { name, passives: byName.get(plain(name)) ?? [] } : undefined;
}
export const instilledOn = (item: ParsedItem): Instilled[] =>
  item.enchants.flatMap((line, index) => { const read = readInstilled(line); return read ? [{ index, ...read }] : []; });

/** "Allocates Succour", as written on an English item. */
export const instilledLine = (passive: InstilPassive) => `${VERBS.en} ${passive.name}`;
export const passiveName = (passive: InstilPassive, language = "en") => (language === "fr" ? passive.fr : language === "es" ? passive.es : passive.name);
/** The line in another language of the game, when it allocates a known passive. */
export function localInstilled(line: string, language = "en"): string | undefined {
  const known = readInstilled(line)?.passives[0];
  return known && VERBS[language] ? `${VERBS[language]} ${passiveName(known, language)}` : undefined;
}

/** Lines of the item outside its enchantments and those of its modifiers. */
const linesOf = (item: ParsedItem) => [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants];
/** "Raven-Touched", which the game says makes other items instillable: read in English only. */
export const isRavenTouched = (item: ParsedItem) => linesOf(item).some((line) => /(?:^|: )Raven-Touched$/.test(line));
/** Instilled passives the item can have: one, and what "Can have 3 additional Instilled Modifiers" adds. */
export const instilledLimit = (item: ParsedItem) =>
  linesOf(item).reduce((n, line) => n + Number(/^Can have (\d+)(?:\([^)]*\))? additional Instilled Modifiers?$/.exec(line)?.[1] ?? 0), 1);

/** The passives whose recipe starts with these emotions, in this order. */
export const withEmotions = (chosen: string[]) => INSTIL_PASSIVES.filter((p) => chosen.every((name, i) => p.emotions[i] === name));
/** The passives the same three emotions give in another order. */
export function otherOrders(chosen: string[]): InstilPassive[] {
  const key = (names: string[]) => [...names].sort().join("\n");
  return chosen.length === 3 ? INSTIL_PASSIVES.filter((p) => key(p.emotions) === key(chosen) && p.emotions.some((name, i) => name !== chosen[i])) : [];
}
/** Every word found in the names or the effect; those named so first. `effectText`: the effect as shown. */
export function searchPassives(list: InstilPassive[], query: string, effectText: (effect: string) => string = (e) => e): InstilPassive[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const names = (p: InstilPassive) => plain([p.name, p.fr, p.es].join("\n"));
  const found = list.filter((p) => { const text = `${names(p)}\n${plain(p.effect)}\n${plain(effectText(p.effect))}`; return words.every((w) => text.includes(w)); });
  const named = (p: InstilPassive) => words.every((w) => names(p).includes(w));
  return [...found.filter(named), ...found.filter((p) => !named(p))];
}
/** One of each emotion, counted. */
export const emotionMaterials = (passive: InstilPassive) =>
  [...new Set(passive.emotions)].map((name) => ({ name, count: passive.emotions.filter((e) => e === name).length }));
