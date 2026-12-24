// Build profiles (Options → Build profiles): used by the item check. Stored in
// the mapCheck settings object for backwards compatibility with existing settings.json files.

import { NO_RULES, type ItemRules } from "./item/item-rules";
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

/** The active profile's item rules, or undefined when the item check is off. */
export function profileRules(settings: Settings | null | undefined): ItemRules | undefined {
  if (!settings?.mapCheck || settings.itemCheck?.enabled === false) return undefined;
  return activeProfile(settings.mapCheck).items ?? NO_RULES;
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
