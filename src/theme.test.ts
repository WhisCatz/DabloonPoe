import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error Node-only: the test reads the stylesheets from disk
import { readFileSync, readdirSync } from "node:fs";
import { applyStartupTheme, applyTheme, normalizeTheme, THEME_CACHE_KEY, THEMES as NAMES } from "./theme";
import { applyChanges, applyTextColors, chosenBestColor, chosenColor, DEFAULT_TEXT_COLORS } from "./settings";
import { CALM_PANE, contrast, LIGHT_PANE, LIT_PANE, luminance, MIN_CONTRAST, RAISED_PANE, readable } from "./readable-color";

// From disk: Vite gives CSS imported with ?raw as an empty string in tests.
const read = (file: string): string => readFileSync(new URL(file, import.meta.url), "utf8");
const themeCss = read("./theme.css");
const glassCss = read("./glass.css");
const slateCss = read("./slate.css");
const midnightCss = read("./midnight.css");
const ashenCss = read("./ashen.css");
const vellumCss = read("./vellum.css");
const vues: string[] = ["./components/", "./views/"].flatMap((dir) => (readdirSync(new URL(dir, import.meta.url)) as string[]).filter((f) => f.endsWith(".vue")).map((f) => dir + f));
const styleOf = (file: string) => [...read(file).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");

afterEach(() => vi.unstubAllGlobals());

/** The colours of a theme: the main ones, then its own over them. */
function colours(theme?: string): Record<string, string> {
  const block = (selector: string) => themeCss.split(`\n${selector} {`)[1]?.split("\n}")[0] ?? "";
  const list = (css: string) => Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6})\b/g)].map((m) => [m[1], m[2]]));
  return { ...list(block(":root")), ...(theme ? list(block(`:root[data-theme="${theme}"]`)) : {}) };
}
const DARK_THEMES = ["ashen", "midnight", "slate", "minimal"];
const LIGHT_THEMES = ["vellum"];
const THEMES = [...DARK_THEMES, ...LIGHT_THEMES];
const ROLES = ["defence", "implicit", "prefix", "suffix", "plain"];

describe("theme persistence", () => {
  const root = (dataset: Record<string, string>) => vi.stubGlobal("document", { documentElement: { dataset } });
  it("switches repeatedly and maps removed or unknown themes to Ashen Reliquary", () => {
    const dataset: Record<string, string> = {};
    root(dataset);
    for (const theme of ["ashen", "vellum", "midnight", "slate", "minimal", "ashen"]) {
      applyTheme(theme);
      expect(dataset).toEqual({ theme });
    }
    applyTheme("glass");
    expect(dataset).toEqual({ theme: "ashen" });
    applyTheme("amethyst");
    expect(dataset).toEqual({ theme: "ashen" });
    applyTheme("minimal");
    applyTheme("future");
    expect(dataset).toEqual({ theme: "ashen" });
  });
  it("paints a new window with the last saved theme before the settings load", () => {
    const dataset: Record<string, string> = {};
    const stored = new Map<string, string>();
    root(dataset);
    vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });
    applyStartupTheme(); // Nothing remembered yet: the main theme, like the settings default.
    expect(dataset).toEqual({ theme: "ashen" });
    applyTheme("vellum"); // Settings loaded in one window…
    expect(stored.get(THEME_CACHE_KEY)).toBe("vellum");
    delete dataset.theme; // …a window opened later starts on Vellum.
    applyStartupTheme();
    expect(dataset.theme).toBe("vellum");
    stored.set(THEME_CACHE_KEY, "future");
    applyStartupTheme();
    expect(dataset).toEqual({ theme: "ashen" });
  });
  it("still applies the theme when local storage is unavailable", () => {
    const dataset: Record<string, string> = {};
    root(dataset);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } });
    applyStartupTheme();
    expect(dataset).toEqual({ theme: "ashen" });
    applyTheme("minimal");
    expect(dataset.theme).toBe("minimal");
  });
  it("defaults missing and unknown values to Ashen Reliquary, and keeps the others", () => {
    for (const value of [undefined, null, "", "future", "original", "obsidian", "glass", "amethyst"]) expect(normalizeTheme(value)).toBe("ashen");
    expect(NAMES).toEqual(["ashen", "vellum", "slate", "midnight", "minimal"]);
    for (const value of NAMES) expect(normalizeTheme(value)).toBe(value);
  });
  it("keeps the migration markers, notes and colours when the theme changes", () => {
    const before = { theme: "minimal", themeMigrated: true, glassMigrated: true, noteDetails: [{ color: "#123456" }], textColors: { currentMods: "#abcdef" } };
    const saved = JSON.parse(JSON.stringify(applyChanges(before, { theme: "vellum" })));
    expect(saved).toEqual({ ...before, theme: "vellum" });
  });
});

describe("one shared style", () => {
  it("has no colour of its own in any window: only the variables of theme.css", () => {
    expect(vues.length).toBeGreaterThan(30);
    for (const file of vues) expect(styleOf(file).match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi), file).toBeNull();
  });
  it("only uses variables that exist", () => {
    const known = new Set([...`${themeCss}${glassCss}${slateCss}${midnightCss}${ashenCss}${vellumCss}`.matchAll(/(?:@property |[\s{;])--([\w-]+)/g)].map((m) => m[1]));
    for (const file of vues) {
      const text = read(file);
      for (const m of text.matchAll(/["'\s{;]--([\w-]+)["']?:/g)) known.add(m[1]);
      for (const m of styleOf(file).matchAll(/var\(--([\w-]+)\)/g)) expect(known.has(m[1]) || m[1] === "removed-line", `${file}: --${m[1]}`).toBe(true);
    }
  });
  it("only changes colours and the header's art in the other themes, never a shape or a place", () => {
    const rest = themeCss.split(':root[data-theme="amethyst"] {')[1];
    for (const m of rest.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([\w-]+):\s/g)) expect(m[1]).toMatch(/^--/);
  });
  it("keeps the stone, and every rule about it, inside the slate theme", () => {
    const bare = slateCss.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    expect(bare.startsWith(':root[data-theme="slate"] {')).toBe(true);
    let depth = 0;
    const closes = [...bare].flatMap((c, i) => (c === "{" ? (depth++, []) : c === "}" && --depth === 0 ? [i] : []));
    expect(closes).toEqual([bare.length - 1]);
    for (const css of [themeCss, glassCss, ...vues.map(styleOf)]) expect(css).not.toContain("assets/slate/");
  });
  it("keeps ashen and vellum theme rules scoped inside their own single root blocks", () => {
    for (const [id, css] of [["ashen", ashenCss], ["vellum", vellumCss]] as const) {
      const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").trim();
      expect(bare.startsWith(`:root[data-theme="${id}"] {`), id).toBe(true);
      let depth = 0;
      const closes = [...bare].flatMap((c, i) => (c === "{" ? (depth++, []) : c === "}" && --depth === 0 ? [i] : []));
      expect(closes, id).toEqual([bare.length - 1]);
    }
  });
  it("draws every theme in the picker, with no picture to load", () => {
    const picker = read("./components/ThemePicker.vue");
    for (const name of NAMES) expect(picker).toMatch(new RegExp(`\\n  ${name}: \\{ lead:`));
    expect(picker).not.toMatch(/<img|url\(/);
  });
  it("stays light: no blur, no endless animation, nothing loaded from the internet", () => {
    const css = [themeCss, glassCss, slateCss, midnightCss, ashenCss, vellumCss, read("./fonts.css"), ...vues.map(styleOf)].join("\n");
    expect(css).not.toMatch(/blur\(|infinite|url\(["']?https?:/);
  });
});

describe("contrast", () => {
  it.each(THEMES)("reaches 4.5:1 for every text on every pane (%s)", (theme) => {
    const c = colours(theme);
    const pairs: [string, string][] = [];
    const on = (panes: string[], texts: string[]) => panes.forEach((p) => texts.forEach((t) => pairs.push([t, p])));
    on(["lead-solid", "pane-solid", "page", "raised"], ["text", "text2", "muted", "accent", "good", "warn", "bad", "info", "link", "fractured", "abyssal", "chaos", "current-mods", "possible-mods", "can-roll", "destructive"]);
    on(["field"], ["text", "text2", "muted", "warn", "good"]);
    on(["btn", "btn-hover"], ["text"]);
    on(["btn", "btn-off"], ["muted", "accent"]);
    on(["sel", "accent"], ["sel-ink"]);
    on(["main1", "main2", "accent"], ["main-ink"]);
    for (const role of ROLES) {
      on([role], [`${role}-text`, "text", "text2", "muted", "current-mods", "destructive", "good", "warn", "bad"]);
      on([`${role}-lit`], ["text", "text2", "current-mods-lit"]);
    }
    on(["warn-pane"], ["warn-text", "text", "warn"]);
    on(["bad-pane", "close"], ["bad-text"]);
    on(["good-pane"], ["text", "text2", "good"]);
    on(["info-pane"], ["text", "text2", "accent"]);
    on(["head-solid"], ["text", "text2"]);
    on(["disc"], ["text", "bad"]);
    for (const [text, pane] of pairs) {
      expect(c[text], text).toBeTruthy();
      expect(c[pane], pane).toBeTruthy();
      expect(contrast(c[text], c[pane]), `${text} on ${pane}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
    // The rim of a field or of a ticked row: 3:1, as for any control.
    for (const pane of ["pane-solid", "page", "raised"]) expect(contrast(c.line2, c[pane]), pane).toBeGreaterThanOrEqual(3);
  });
});

describe("the user's own colours", () => {
  const applied = (textColors: Partial<typeof DEFAULT_TEXT_COLORS>) => {
    const style = new Map<string, string>();
    vi.stubGlobal("document", { documentElement: { style: { setProperty: (k: string, v: string) => void style.set(k, v), removeProperty: (k: string) => void style.delete(k) } } });
    applyTextColors(textColors as typeof DEFAULT_TEXT_COLORS);
    return style;
  };
  it("measures readability against the lightest dark panes and darkest light panes", () => {
    const lightestDark = (names: string[]) => Math.max(...DARK_THEMES.flatMap((t) => names.map((n) => luminance(colours(t)[n]))));
    expect(Math.max(luminance(RAISED_PANE), luminance(CALM_PANE))).toBeGreaterThanOrEqual(lightestDark(["pane-solid", "raised", ...ROLES]) - 1e-6);
    expect(luminance(LIT_PANE)).toBeGreaterThanOrEqual(lightestDark(ROLES.map((r) => `${r}-lit`)) - 1e-6);
    const darkestLight = (names: string[]) => Math.min(...LIGHT_THEMES.flatMap((t) => names.map((n) => luminance(colours(t)[n]))));
    expect(luminance(LIGHT_PANE)).toBeLessThanOrEqual(darkestLight(["pane-solid", "raised", ...ROLES, ...ROLES.map((r) => `${r}-lit`)]) + 1e-6);
  });
  it("leaves the theme's colours to those who never chose one, and never touches the settings", () => {
    const saved = Object.freeze({ ...DEFAULT_TEXT_COLORS });
    expect(applied(saved).size).toBe(0);
    expect(chosenColor("currentMods", "#8888FF")).toBeUndefined();
    expect(chosenBestColor("#2FD6A6")).toBeUndefined();
    expect(chosenBestColor("#ff0000")).toBe("#ff0000");
  });
  it("shows a chosen colour as it is when it can be read, lighter on dark panes and darker on light panes when it can't", () => {
    expect(applied({ canRoll: "#ffe08a" }).get("--can-roll")).toBe("#ffe08a");
    const style = applied({ currentMods: "#5a2bd0", destructive: "#8a1010", priceBars: "#101010" });
    for (const name of ["--current-mods", "--destructive"]) expect(contrast(style.get(name)!, RAISED_PANE), name).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrast(style.get("--current-mods-lit")!, LIT_PANE)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(style.get("--price-bars")).toBe("#101010"); // A bar isn't read.
    expect(readable("#000000")).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrast(readable("#e8d49c", LIGHT_PANE), LIGHT_PANE)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(readable("var(--accent)")).toBe("var(--accent)");
  });
});
