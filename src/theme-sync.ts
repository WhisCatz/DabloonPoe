import { listen } from "@tauri-apps/api/event";
import { getSettings, type Settings } from "./settings";
import { applyTheme, normalizeTheme, setRootTheme, THEME_CACHE_KEY } from "./theme";

type Release = () => void;

/**
 * Windows allowed to read the settings (main, overlay, price labels): the theme they hold, then
 * every change. A change that arrives while the settings load wins over the older loaded value.
 */
export async function followSettingsTheme(isDisposed: () => boolean): Promise<Release> {
  let revision = 0;
  const release = await listen<Settings>("settings-changed", ({ payload }) => {
    revision++;
    applyTheme(payload.theme);
  });
  if (isDisposed()) { release(); return () => {}; }
  const initialRevision = revision;
  try {
    const settings = await getSettings();
    if (!isDisposed() && initialRevision === revision) applyTheme(settings.theme);
  } catch { /* Keep the current theme if settings cannot be read. */ }
  return release;
}

/**
 * Screen notes may not read the settings nor listen to app events (capabilities/notes.json): a
 * note only shows the user's text. They start on the theme the
 * other windows remembered (main.ts) and follow it when another window stores a new one.
 */
export function followStoredTheme(): Release {
  const onStorage = (event: StorageEvent) => {
    // Only shown here: storing it again would echo back to the other windows.
    if (event.key === THEME_CACHE_KEY) setRootTheme(normalizeTheme(event.newValue));
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
