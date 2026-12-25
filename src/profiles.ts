// Build profiles (Options → Build profiles): used by the item check. Stored in
// the mapCheck settings object for backwards compatibility with existing settings.json files.

import { NO_RULES, type ItemRules } from "./item/item-rules";
import { defaultMarketPresetRules } from "./item/stat-ranking";
import { getSettings, saveSettings, type MapCheck, type MapProfile, type Settings } from "./settings";

/** The profile in use (the first when the index is out of range). */
export function activeProfile(check: MapCheck): MapProfile {
  return check.profiles[check.active] ?? check.profiles[0] ?? { name: "Default", brick: [], danger: [], wanted: [] };
}

/** The settings with the active profile replaced. */
export function withProfile(check: MapCheck, profile: MapProfile): MapCheck {
  const profiles = check.profiles.length ? [...check.profiles] : [profile];
  profiles[Math.min(check.active, profiles.length - 1)] = profile;
  return { ...check, profiles };
}

/** True when a profile inherits the bundled Market Value (League Meta) preset automatically. */
export function isDefaultMarketProfile(profile: MapProfile | undefined): boolean {
  const items = profile?.items;
  if (!items) return true;
  if (items.preset === "none") return false;
  return items.rules.length === 0 || items.preset === "market";
}

/** Effective item rules for a profile: custom rules when present, else bundled Market Value preset (unless explicitly cleared). */
export function resolveProfileRules(profile: MapProfile | undefined): ItemRules {
  const items = profile?.items;
  if (items?.preset === "none") return items;
  if (items?.preset === "market") return defaultMarketPresetRules();
  if (items && items.rules.length > 0) return items;
  return defaultMarketPresetRules();
}

/** The active profile's item rules, or undefined when the item check is off. */
export function profileRules(settings: Settings | null | undefined): ItemRules | undefined {
  if (!settings?.mapCheck || settings.itemCheck?.enabled === false) return undefined;
  return resolveProfileRules(activeProfile(settings.mapCheck)) ?? NO_RULES;
}

/** Saves the active profile's item rules over the settings as they are now; returns them. */
export function saveProfileRules(rules: ItemRules): Promise<Settings> {
  // One save at a time, in order: typing a tier saves at each keystroke.
  const run = queue.then(async () => {
    const fresh = await getSettings();
    const profile = activeProfile(fresh.mapCheck);
    return saveSettings({ mapCheck: { profiles: withProfile(fresh.mapCheck, { ...profile, items: rules }).profiles } });
  });
  queue = run.catch(() => undefined);
  return run;
}
let queue: Promise<unknown> = Promise.resolve();
