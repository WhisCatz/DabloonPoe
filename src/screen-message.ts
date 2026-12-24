// What a screen read says above the tiers: the item they are for, or what to do when it isn't known.
import { gameName, t } from "./i18n";
import type { ScreenTarget, TierMatch } from "./item/screen-families";
import type { Settings, ShortcutId } from "./settings";

export interface ScreenMessage { kind: "item" | "unknown"; text: string }

type Shortcuts = Pick<Settings, "shortcuts"> & Partial<Pick<Settings, "altShortcuts">>;

/** The key set for the first of these shortcuts that has one, the second binding included. */
function keyOf(settings: Shortcuts | null | undefined, ids: ShortcutId[]): string | undefined {
  for (const id of ids) for (const b of [settings?.shortcuts?.[id], settings?.altShortcuts?.[id]]) if (b?.code) return b.label;
}

/** Null when there is nothing to say: the item isn't known, but the tiers are the same on any item. */
export function screenMessage(target: ScreenTarget, matches: TierMatch[], settings: Shortcuts | null | undefined): ScreenMessage | null {
  if (target.base) return { kind: "item", text: t("Tiers for: {item}", { item: gameName(target.base) }) };
  if (matches.length && !matches.some((m) => m.unsure)) return null;
  const check = keyOf(settings, ["modCheck", "modCheckSticky"]);
  const read = keyOf(settings, ["screenRead"]);
  const text =
    check && read
      ? t("Item not recognised. Hover it and press {check}, then press {read} again.", { check, read })
      : t("Item not recognised. Set a Mod check key in Options → Shortcuts, then use it on the item.");
  return { kind: "unknown", text };
}
