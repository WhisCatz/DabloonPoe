/** Ashen Reliquary is DabloonPoe's default dark look (ashen.css); Vellum & Silver (vellum.css) is the light variant. */
export const THEMES = ["ashen", "vellum"] as const;
export type Theme = (typeof THEMES)[number];

/** Last theme read from the settings, shared by every window (same origin), read before the first render. */
export const THEME_CACHE_KEY = "dabloonpoe.theme";

/** Missing, legacy, and unsupported settings use Ashen Reliquary. */
export function normalizeTheme(value: unknown): Theme {
  return THEMES.find((theme) => theme === value) ?? "ashen";
}

function cache(): Storage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}

/** Shows a theme in this window only, without remembering it. */
export function setRootTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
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
