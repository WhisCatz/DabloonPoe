/** Stained Glass is the base stylesheet (theme.css); Midnight Copper is DabloonPoe's default look (midnight.css). */
export const THEMES = ["midnight", "glass", "slate", "amethyst", "minimal"] as const;
export type Theme = (typeof THEMES)[number];

/** Last theme read from the settings, shared by every window (same origin), read before the first render. */
export const THEME_CACHE_KEY = "dabloonpoe.theme";

/** Missing and unsupported settings use the main theme. */
export function normalizeTheme(value: unknown): Theme {
  return THEMES.find((theme) => theme === value) ?? "midnight";
}

function cache(): Storage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}

/** Shows a theme in this window only, without remembering it. */
export function setRootTheme(theme: Theme) {
  if (theme === "glass") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** Applies the theme saved in the settings and remembers it for the next window that opens. */
export function applyTheme(value: unknown) {
  const theme = normalizeTheme(value);
  setRootTheme(theme);
  try { cache()?.setItem(THEME_CACHE_KEY, theme); } catch { /* Storage unavailable: the settings still apply. */ }
}

/**
 * Before the settings arrive (they load asynchronously): the theme last saved, so a Minimal window
 * never paints Stained Glass first. Without a remembered value, the main theme, the settings default.
 */
export function applyStartupTheme() {
  let remembered: string | null = null;
  try { remembered = cache()?.getItem(THEME_CACHE_KEY) ?? null; } catch { /* Storage unavailable. */ }
  setRootTheme(normalizeTheme(remembered));
}
