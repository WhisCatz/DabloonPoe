// Shared by the price check and the market view: how a trade listing's price reads.
import { modData } from "../mod-data";
import tradeData from "../data/trade-data.json";
import { t } from "../i18n";

/** Currency icons from the official CDN (as listed by the trade site's static data). */
export const CDN = "https://web.poecdn.com/gen/image/";

const EXCHANGE_ICONS = new Map<string, string>();
for (const group of (tradeData as { exchange?: { entries?: [string, string, string?][] }[] }).exchange ?? []) {
  for (const entry of group.entries ?? []) {
    if (entry[0] && entry[2] && !EXCHANGE_ICONS.has(entry[0])) EXCHANGE_ICONS.set(entry[0], entry[2]);
  }
}

const CURRENCIES: Record<string, string> = {
  divine: "Divine", exalted: "Exalted", chaos: "Chaos", annul: "Annul", regal: "Regal", alch: "Alch", aug: "Aug",
  transmute: "Transmute", vaal: "Vaal", mirror: "Mirror", chance: "Chance", "greater-exalted": "Greater Exalted",
  "perfect-exalted": "Perfect Exalted", "greater-chaos": "Greater Chaos", "perfect-chaos": "Perfect Chaos",
};
export const currencyName = (id: string) => CURRENCIES[id] ?? id;
/** Full game names, for looking up icons in modData.icons. */
const FULL_NAMES: Record<string, string> = {
  divine: "Divine Orb", exalted: "Exalted Orb", chaos: "Chaos Orb", annul: "Orb of Annulment",
  regal: "Regal Orb", alch: "Orb of Alchemy", aug: "Orb of Augmentation", transmute: "Orb of Transmutation",
  vaal: "Vaal Orb", chance: "Orb of Chance", mirror: "Mirror of Kalandra",
  "greater-exalted": "Greater Exalted Orb", "perfect-exalted": "Perfect Exalted Orb",
  "greater-chaos": "Greater Chaos Orb", "perfect-chaos": "Perfect Chaos Orb",
};
/** Currency icon from the official CDN. */
export const currencyIcon = (id: string): string | undefined => {
  const icon = EXCHANGE_ICONS.get(id) ?? modData.icons?.[FULL_NAMES[id] ?? ""];
  return icon ? CDN + icon : undefined;
};
/** "3 min", "5 h", "2 d": how long ago the item was listed. */
export function age(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (!Number.isFinite(mins)) return "";
  if (mins < 60) return `${mins} min`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h`;
  return `${Math.round(mins / 1440)} d`;
}

/** A trade-site error as the user reads it (its rate limit: how long to wait). */
export function errorText(e: unknown) {
  const text = String(e);
  const cf = /^wait:cf:(\d+)/.exec(text);
  if (cf) return t("Cloudflare blocked the request: try again in {secs} s (or open pathofexile.com/trade2 in your browser to clear any CAPTCHA).", { secs: cf[1] });
  const ggg = /^wait:ggg:(\d+)/.exec(text);
  if (ggg) return t("GGG trade rate limit reached: wait {secs} s before searching again.", { secs: ggg[1] });
  const wait = /^wait:(\d+)/.exec(text);
  return wait ? t("The trade site limits searches: try again in {secs} s.", { secs: wait[1] }) : t("Prices unavailable: {error}", { error: text });
}
