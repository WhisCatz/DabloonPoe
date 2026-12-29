// The user's own colours, kept as chosen in the settings and lightened only where they are drawn,
// when they couldn't be read on the coloured panes otherwise.

/** The lightest dark panes text is written on (theme.css), and the darkest light pane (vellum). Checked by theme.test.ts. */
export const CALM_PANE = "#38260f";
export const RAISED_PANE = "#2b2e3d";
export const LIT_PANE = "#1a6b4b";
export const LIGHT_PANE = "#cfd6ca";
export const MIN_CONTRAST = 4.5;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const HEX = /^#[0-9a-f]{6}$/i;

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

function defaultPane(): string {
  if (typeof document !== "undefined" && document.documentElement?.dataset?.theme === "vellum") return LIGHT_PANE;
  return RAISED_PANE;
}

/** The colour itself when it can be read on `pane`, else the same hue, lightened on dark panes or darkened on light panes. */
export function readable(color: string, pane: string = defaultPane()): string {
  if (!HEX.test(color)) return color;
  const from = rgb(color);
  const darkPane = luminance(pane) < 0.25;
  const target = darkPane ? 255 : 0;
  for (let mix = 0; mix <= 100; mix += 4) {
    const hex = mix ? `#${from.map((v) => Math.round(v + ((target - v) * mix) / 100).toString(16).padStart(2, "0")).join("")}` : color;
    if (contrast(hex, pane) >= MIN_CONTRAST) return hex;
  }
  return darkPane ? "#ffffff" : "#000000";
}
