// English-only interface helpers. Texts are written in English in the code;
// t() fills {name} placeholders.

import { ref } from "vue";

export type Language = "en";
export type LanguageSetting = "en";

export const language = ref<Language>("en");

export function applyLanguage(_setting?: LanguageSetting) {
  language.value = "en";
  if (typeof document !== "undefined") document.documentElement.lang = "en";
}

const fill = (text: string, vars: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));

/** Interface text in English, with optional {name} placeholder substitution. */
export function t(english: string, vars?: Record<string, string | number>): string {
  return vars ? fill(english, vars) : english;
}

/** Game name (currency, omen, essence, bone) in English. */
export const gameName = (english: string) => english;

/** Mod text in English. */
export const modText = (english: string) => english;

/** Mod text in English. */
export const itemModText = (english: string, _itemLanguage?: string) => english;
