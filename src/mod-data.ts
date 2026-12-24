// Mod data: uses the copy bundled into this build (no remote pulls).

import { reactive } from "vue";
import bundled from "./data/mod-data.json";
import type { ModData } from "./item/possible-mods";
import { parseItem, type ParsedItem } from "./item/parser";

type Stamped = ModData & { schema?: number; version: string; generatedAt: string };

const BUNDLED = bundled as unknown as Stamped;

/** The bundled mod data in use. */
export const modData: Stamped = { ...BUNDLED };

/** Shown in the main window. */
export const modDataVersion = reactive({ version: BUNDLED.version, date: BUNDLED.generatedAt.slice(0, 10) });

/** Parses copied English item text. */
export function readItem(text: string): ParsedItem | null {
  return parseItem(text);
}
