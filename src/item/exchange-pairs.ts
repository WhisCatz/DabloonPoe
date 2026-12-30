// Read-only direct-pair comparison for GGG's hourly PoE2 Currency Exchange digest.
// Metadata IDs map PoE2 item names to GGG's `Metadata/Items/...` keys (derived from PoE2Wiki/PoE2Scout).
import exchangeIdsRaw from "../data/exchange-ids.json";

export interface ExchangeDigest {
  league: string;
  /** UTC Unix timestamp (seconds) of the hourly window start (covers [hour, hour + 3600]). */
  hour: number;
  /** Metadata ID -> [exalted_per_item, chaos_per_item, divine_per_item] (0 = no direct market). */
  rates: Record<string, [number, number, number]>;
  /** Metadata ID -> [items_traded_vs_exalted, items_traded_vs_chaos, items_traded_vs_divine]. */
  volumes?: Record<string, [number, number, number]>;
  /** Metadata ID -> [exalted_traded, chaos_traded, divine_traded] on each pair. */
  unit_volumes?: Record<string, [number, number, number]>;
  /** Metadata ID -> resting currency stock observed on each pair (0 = No Stock). */
  unit_stocks?: Record<string, [number, number, number]>;
  /** Metadata ID -> resting item stock observed on each pair (0 = No Stock). */
  item_stocks?: Record<string, [number, number, number]>;
  /** Metadata ID -> lowest observed unit-per-item ratio during the hour (0 = absent). */
  low_rates?: Record<string, [number, number, number]>;
  /** Metadata ID -> highest observed unit-per-item ratio during the hour (0 = absent). */
  high_rates?: Record<string, [number, number, number]>;
  /** Client fetch timestamp (ms) for hourly caching. */
  fetchedAt?: number;
}

export type ExchangeUnitId = "exalted" | "chaos" | "divine";

const UNITS: readonly { id: ExchangeUnitId; name: string; short: string; meta: string }[] = [
  { id: "exalted", name: "Exalted Orb", short: "ex", meta: "Metadata/Items/Currency/CurrencyAddModToRare" },
  { id: "chaos", name: "Chaos Orb", short: "c", meta: "Metadata/Items/Currency/CurrencyRerollRare" },
  { id: "divine", name: "Divine Orb", short: "div", meta: "Metadata/Items/Currency/CurrencyModValues" },
];

const EXCHANGE_IDS: Record<string, string> = exchangeIdsRaw;

/** Minimum relative difference (%) before flagging one currency pair as better than another. */
const MIN_SPREAD_PCT = 0.5;

export interface ExchangePairRow {
  unit: ExchangeUnitId;
  name: string;
  short: string;
  /** Direct hourly volume-weighted rate: how many of `unit` per 1 of the item. */
  rate: number;
  rateText: string;
  /** Equivalent value converted into Exalted Orbs for apples-to-apples comparison. */
  equivalentEx?: number;
  /** Highest equivalent value — best currency to receive when selling this item on the exchange. */
  bestSell: boolean;
  /** Lowest equivalent value — cheapest currency to pay when buying this item on the exchange. */
  bestBuy: boolean;
}

export interface ExchangeComparison {
  itemName: string;
  hour: number;
  windowLabel: string;
  rows: ExchangePairRow[];
  bestSell?: ExchangePairRow;
  bestBuy?: ExchangePairRow;
  /** Difference in Exalted Orbs between bestSell and bestBuy (only when spread >= 0.5%). */
  spreadEx?: number;
  /** Relative spread percentage between bestSell and bestBuy. */
  spreadPct?: number;
  /** Compact spread label (e.g. "4 ex" or "1.3%"). */
  spreadText?: string;
  /** Full-name spread label (e.g. "17.7 Exalted" or "49.6%"). */
  spreadFullText?: string;
}

export function exchangeMetaId(itemName: string): string | undefined {
  return EXCHANGE_IDS[itemName];
}

export function formatExchangeRate(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "—";
  if (v >= 100) return String(Math.round(v));
  if (v >= 10) return v.toFixed(1).replace(/\.0$/, "");
  if (v >= 1) return v.toFixed(2).replace(/\.?0+$/, "");
  return v.toPrecision(2).replace(/\.?0+$/, "");
}

/** Local-time hourly window label (e.g. "16:00–17:00"). */
export function formatHourWindow(hourUnixSecs: number): string {
  const fmt = (ms: number) => {
    const d = new Date(ms);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  };
  return `${fmt(hourUnixSecs * 1000)}–${fmt((hourUnixSecs + 3600) * 1000)}`;
}

/** Human-readable age since the hourly digest window ended (e.g. "~45m ago", "~1h ago"). */
export function formatDigestAge(hourUnixSecs: number, nowMs = Date.now()): string {
  const endMs = (hourUnixSecs + 3600) * 1000;
  const elapsedMin = Math.max(1, Math.round((nowMs - endMs) / 60_000));
  if (elapsedMin < 60) return `~${elapsedMin}m ago`;
  const hrs = Math.round(elapsedMin / 60);
  return `~${hrs}h ago`;
}

/**
 * Compares direct GGG hourly Currency Exchange pairs (Exalted / Chaos / Divine) for one item.
 * Converts each direct pair into Exalted Orbs using the hourly Chaos/Ex and Divine/Ex cross-rates
 * so players can see which currency pays more when selling or costs less when buying.
 */
export function compareExchangePairs(
  digest: ExchangeDigest | null | undefined,
  itemName: string,
  league?: string,
): ExchangeComparison | null {
  if (!digest || !itemName) return null;
  if (league && digest.league.toLowerCase() !== league.toLowerCase()) return null;
  const metaId = EXCHANGE_IDS[itemName];
  if (!metaId) return null;
  const direct = digest.rates[metaId];
  if (!direct) return null;

  const chaosInEx = positive(digest.rates[UNITS[1].meta]?.[0]);
  const divDirectEx = positive(digest.rates[UNITS[2].meta]?.[0]);
  const divDirectChaos = positive(digest.rates[UNITS[2].meta]?.[1]);
  const divInEx = divDirectEx ?? (divDirectChaos && chaosInEx ? divDirectChaos * chaosInEx : undefined);
  const unitToEx: [number, number | undefined, number | undefined] = [1, chaosInEx, divInEx];

  const rows: ExchangePairRow[] = [];
  for (let i = 0; i < UNITS.length; i++) {
    const u = UNITS[i]!;
    if (u.name === itemName) continue;
    const rate = positive(direct[i]);
    if (!rate) continue;
    const toEx = unitToEx[i];
    rows.push({
      unit: u.id,
      name: u.name,
      short: u.short,
      rate,
      rateText: formatExchangeRate(rate),
      equivalentEx: toEx ? rate * toEx : undefined,
      bestSell: false,
      bestBuy: false,
    });
  }
  if (!rows.length) return null;

  let bestSell: ExchangePairRow | undefined;
  let bestBuy: ExchangePairRow | undefined;
  let spreadEx: number | undefined;
  let spreadPct: number | undefined;
  let spreadText: string | undefined;
  let spreadFullText: string | undefined;

  const comparable = rows.filter((r) => r.equivalentEx !== undefined && r.equivalentEx > 0);
  if (comparable.length >= 2) {
    let hi = comparable[0]!;
    let lo = comparable[0]!;
    for (const r of comparable.slice(1)) {
      if (r.equivalentEx! > hi.equivalentEx!) hi = r;
      if (r.equivalentEx! < lo.equivalentEx!) lo = r;
    }
    const diffEx = hi.equivalentEx! - lo.equivalentEx!;
    const pct = (diffEx / hi.equivalentEx!) * 100;
    if (pct >= MIN_SPREAD_PCT) {
      hi.bestSell = true;
      lo.bestBuy = true;
      bestSell = hi;
      bestBuy = lo;
      spreadEx = diffEx;
      spreadPct = Math.round(pct * 10) / 10;
      spreadText = diffEx >= 0.5 ? `${formatExchangeRate(diffEx)} ex` : `${spreadPct}%`;
      spreadFullText = diffEx >= 0.5 ? `${formatExchangeRate(diffEx)} Exalted` : `${spreadPct}%`;
    }
  }

  return {
    itemName,
    hour: digest.hour,
    windowLabel: formatHourWindow(digest.hour),
    rows,
    bestSell,
    bestBuy,
    spreadEx,
    spreadPct,
    spreadText,
    spreadFullText,
  };
}

function positive(n: number | undefined): number | undefined {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}
