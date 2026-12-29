// Local statistical price estimate (Estimated Value, Range, Reliability) from live trade listings
// + poe.ninja rates, plus a 90s in-memory search cache and configurable Relax helper.

import type { Listing } from "./trade-listing";
import { currencyName } from "./listing";
import type { PriceUnit } from "../prices";
import type { Picks, TradeRows } from "./trade";

export interface RateSnapshot {
  values: Record<string, number>;
  units: Partial<Record<PriceUnit, number>>;
}

export type Reliability = "high" | "medium" | "low";

export interface BallparkConversion {
  currency: "divine" | "exalted" | "chaos" | "annul";
  amount: string;
}

export interface ScoreContext {
  ownScore: number;
  /** Gear score for each listing (parallel to `listings`), undefined when unavailable. */
  listingScores: (number | undefined)[];
}

export interface Ballpark {
  /** Formatted typical range (P25–P75), e.g. "10–13 Divine". */
  range: string;
  /** Formatted estimated value (median), e.g. "11 Divine". */
  median: string;
  /** Formatted median number alone (e.g. "13.3"), for the hover conversion popover. */
  medianAmount: string;
  /** Currency id of the median (e.g. "divine", "exalted", "chaos", "regal"). */
  medianCurrency: string;
  /** Equivalent value in Exalted, Chaos, and Annulment orbs from poe.ninja rates. */
  conversions: BallparkConversion[];
  /** True when the estimate was weighted by gear score proximity to the user's item. */
  scoreWeighted?: boolean;
  /** Number of priced listings used in the estimate. */
  count: number;
  /** True when fewer than 4 priced listings were available. */
  lowSample: boolean;
  /** Confidence derived from sample size + price tightness around the median. */
  reliability: Reliability;
}

const CURRENCY_FULL_NAME: Record<string, string> = {
  divine: "Divine Orb",
  exalted: "Exalted Orb",
  chaos: "Chaos Orb",
  annul: "Orb of Annulment",
  regal: "Regal Orb",
  alch: "Orb of Alchemy",
  aug: "Orb of Augmentation",
  transmute: "Orb of Transmutation",
  vaal: "Vaal Orb",
  chance: "Orb of Chance",
  mirror: "Mirror of Kalandra",
  "greater-exalted": "Greater Exalted Orb",
  "perfect-exalted": "Perfect Exalted Orb",
  "greater-chaos": "Greater Chaos Orb",
  "perfect-chaos": "Perfect Chaos Orb",
};

/** Value of 1 unit of `currency` in the snapshot's primary currency, or undefined if unknown. */
function rateOf(currency: string, snapshot: RateSnapshot | null | undefined): number | undefined {
  if (!snapshot) return undefined;
  if (currency === "divine" || currency === "chaos" || currency === "exalted") {
    const u = snapshot.units[currency];
    if (u && u > 0) return u;
  }
  const full = CURRENCY_FULL_NAME[currency];
  const v = full ? snapshot.values[full] : undefined;
  return v && v > 0 ? v : undefined;
}

/** Linear-interpolated quantile on a sorted ascending array (p in [0, 1]). */
function quantile(sorted: number[], p: number): number {
  if (sorted.length === 1) return sorted[0]!;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

/** Weighted quantile on ascending (value, weight) pairs (p in [0, 1]). */
function weightedQuantile(pairs: { v: number; w: number }[], p: number): number {
  if (pairs.length === 1) return pairs[0]!.v;
  const total = pairs.reduce((s, x) => s + x.w, 0);
  if (total <= 0) return quantile(pairs.map((x) => x.v), p);
  const target = total * p;
  let acc = 0;
  for (let i = 0; i < pairs.length; i++) {
    acc += pairs[i]!.w;
    if (acc >= target) return pairs[i]!.v;
  }
  return pairs[pairs.length - 1]!.v;
}

/** Clean display number: whole numbers at >= 10, at most 1 decimal below 10. */
export function fmtPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 10) return String(Math.round(n));
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function fmtConv(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1000) return `${(n / 1000).toFixed(2).replace(/\.?0+$/, "")}K`;
  if (n >= 100) return String(Math.round(n));
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** Converts an amount in `currency` into the other major currencies (Divine, Exalted, Chaos, Annulment). */
export function convertPrice(amount: number, currency: string, snapshot?: RateSnapshot | null): BallparkConversion[] {
  if (!snapshot || !Number.isFinite(amount) || amount <= 0 || !currency) return [];
  const baseRate = rateOf(currency, snapshot);
  if (!baseRate || baseRate <= 0) return [];
  const primary = amount * baseRate;
  const out: BallparkConversion[] = [];
  for (const target of ["divine", "exalted", "chaos", "annul"] as const) {
    if (target === currency) continue;
    const r = rateOf(target, snapshot);
    if (r && r > 0) out.push({ currency: target, amount: fmtConv(primary / r) });
  }
  return out;
}

/** Computes Estimated Value (median), Range (P25–P75), and Reliability from fetched listings. */
export function estimateBallpark(
  listings: Listing[],
  snapshot?: RateSnapshot | null,
  totalMatches?: number,
  scoreContext?: ScoreContext,
): Ballpark | null {
  const priced = listings
    .map((l, idx) => ({ l, score: scoreContext?.listingScores[idx] }))
    .filter((x) => x.l.amount !== undefined && x.l.amount > 0 && x.l.currency);
  if (!priced.length) return null;

  const ownScore = scoreContext?.ownScore;
  const scoredCount = ownScore !== undefined ? priced.filter((x) => x.score !== undefined).length : 0;
  const useScores = ownScore !== undefined && scoredCount >= 3;
  const weightOf = (score: number | undefined): number => {
    if (!useScores || score === undefined || ownScore === undefined) return 1;
    const diff = Math.abs(score - ownScore);
    return 1 / (1 + (diff / 40) ** 2);
  };

  const converted: { v: number; w: number }[] = [];
  for (const { l, score } of priced) {
    const r = rateOf(l.currency, snapshot);
    if (r !== undefined) converted.push({ v: l.amount! * r, w: weightOf(score) });
  }

  // If most listings (>= 70%) share the same currency (e.g. all Regal, all Chaos, all Divine),
  // estimate directly in that currency instead of distorting into Exalted/Divine.
  const counts = new Map<string, number>();
  for (const { l } of priced) counts.set(l.currency, (counts.get(l.currency) ?? 0) + 1);
  const [dominantCurrency, dominantCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;

  let unitLabel: string;
  let unitId: string;
  let pairs: { v: number; w: number }[];
  let medPrimaryValue: number | undefined;

  if (converted.length >= Math.max(2, Math.ceil(priced.length * 0.6)) && snapshot) {
    pairs = converted.sort((a, b) => a.v - b.v);
    const trimmed = !useScores && pairs.length >= 5 ? pairs.slice(1, -1) : pairs;
    const medPrimary = useScores ? weightedQuantile(trimmed, 0.5) : quantile(trimmed.map((x) => x.v), 0.5);
    medPrimaryValue = medPrimary;
    const divRate = snapshot.units.divine;
    const chaosRate = snapshot.units.chaos;
    const exRate = snapshot.units.exalted;
    const domRate = rateOf(dominantCurrency, snapshot);

    let divisor = 1;
    if (dominantCount / priced.length >= 0.7 && domRate && domRate > 0) {
      divisor = domRate;
      unitId = dominantCurrency;
      unitLabel = currencyName(dominantCurrency);
    } else if (divRate && divRate > 0 && medPrimary / divRate >= 0.85) {
      divisor = divRate;
      unitId = "divine";
      unitLabel = "Divine";
    } else if (chaosRate && chaosRate > 0 && medPrimary / chaosRate >= 1) {
      divisor = chaosRate;
      unitId = "chaos";
      unitLabel = "Chaos";
    } else if (exRate && exRate > 0 && medPrimary / exRate >= 0.5) {
      divisor = exRate;
      unitId = "exalted";
      unitLabel = "Exalted";
    } else if (domRate && domRate > 0) {
      divisor = domRate;
      unitId = dominantCurrency;
      unitLabel = currencyName(dominantCurrency);
    } else {
      divisor = divRate && divRate > 0 ? divRate : 1;
      unitId = divRate ? "divine" : dominantCurrency;
      unitLabel = divRate ? "Divine" : currencyName(dominantCurrency);
    }
    pairs = pairs.map((x) => ({ v: x.v / divisor, w: x.w }));
  } else {
    pairs = priced
      .filter((x) => x.l.currency === dominantCurrency)
      .map((x) => ({ v: x.l.amount!, w: weightOf(x.score) }))
      .sort((a, b) => a.v - b.v);
    unitId = dominantCurrency;
    unitLabel = currencyName(dominantCurrency);
  }

  const trimmed = !useScores && pairs.length >= 5 ? pairs.slice(1, -1) : pairs;
  const low = useScores ? weightedQuantile(trimmed, 0.25) : quantile(trimmed.map((x) => x.v), 0.25);
  const med = useScores ? weightedQuantile(trimmed, 0.5) : quantile(trimmed.map((x) => x.v), 0.5);
  const high = useScores ? weightedQuantile(trimmed, 0.75) : quantile(trimmed.map((x) => x.v), 0.75);

  const lowStr = fmtPrice(low);
  const highStr = fmtPrice(high);
  const medStr = fmtPrice(med);

  const conversions: BallparkConversion[] =
    medPrimaryValue && medPrimaryValue > 0 && snapshot
      ? (["divine", "exalted", "chaos", "annul"] as const)
          .filter((c) => c !== unitId)
          .flatMap((currency) => {
            const r = rateOf(currency, snapshot);
            return r && r > 0 ? [{ currency, amount: fmtConv(medPrimaryValue! / r) }] : [];
          })
      : convertPrice(med, unitId, snapshot);

  const spread = med > 0 ? (high - low) / med : Infinity;
  const n = pairs.length;
  const reliability: Reliability =
    (n >= 6 || (n >= 5 && (totalMatches ?? 0) >= 10)) && spread <= 0.6
      ? "high"
      : n >= 4 && spread <= 1.25
        ? "medium"
        : "low";

  return {
    range: lowStr === highStr ? `${medStr} ${unitLabel}` : `${lowStr}–${highStr} ${unitLabel}`,
    median: `${medStr} ${unitLabel}`,
    medianAmount: medStr,
    medianCurrency: unitId,
    conversions,
    ...(useScores ? { scoreWeighted: true } : {}),
    count: n,
    lowSample: n < 4,
    reliability,
  };
}

/**
 * Relaxes every ticked numeric minimum bound by `stepPercent` (default 5 = -5%) and clears max
 * bounds so a strict search finds comparable listings.
 */
export function relaxPicks(found: TradeRows, picks: Picks, stepPercent = 5): Picks {
  const step = Math.min(50, Math.max(1, stepPercent));
  const factor = (100 - step) / 100;
  const next: Picks = {};
  for (const r of found.rows) {
    const p = picks[r.key];
    if (!p) continue;
    if (!p.checked || r.flag || r.group === "socket") {
      next[r.key] = { ...p };
      continue;
    }
    if (r.group === "waystone") {
      if (p.min !== undefined && Number.isFinite(p.min)) {
        const floor = r.target.id === "map_revives" ? 0 : 1;
        if (p.min <= floor) {
          next[r.key] = { checked: true, min: p.min };
        } else {
          const relaxed = Math.floor(p.min * factor);
          const stepped = relaxed >= p.min ? p.min - 1 : relaxed;
          next[r.key] = { checked: true, min: Math.max(floor, stepped) };
        }
      } else {
        next[r.key] = { checked: true };
      }
      continue;
    }
    if (p.min !== undefined && Number.isFinite(p.min)) {
      const relaxed = p.min > 0 ? p.min * factor : p.min / factor;
      let rounded = Math.abs(r.value) < 10 ? Math.floor(relaxed * 10) / 10 : Math.floor(relaxed);
      // Guarantee at least a 1-unit (or 0.1) step down on small positive values so clicking always moves.
      if (p.min > 0 && rounded >= p.min) {
        rounded = Math.abs(r.value) < 10 ? Math.max(0.1, Math.round((p.min - 0.1) * 10) / 10) : Math.max(1, p.min - 1);
      }
      next[r.key] = { checked: true, min: p.min > 0 ? Math.max(Math.abs(r.value) < 10 ? 0.1 : 1, rounded) : rounded };
    } else {
      next[r.key] = { checked: true };
    }
  }
  return next;
}

/** Short-lived in-memory cache for trade search results (avoids repeat API calls & rate limits). */
export function createSearchCache<T>(ttlMs = 90_000, maxEntries = 40) {
  const store = new Map<string, { at: number; value: T }>();
  return {
    get(key: string, now = Date.now()): T | undefined {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (now - entry.at > ttlMs) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key: string, value: T, now = Date.now()) {
      if (store.has(key)) store.delete(key);
      store.set(key, { at: now, value });
      while (store.size > maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
    },
    clear() {
      store.clear();
    },
  };
}

/** Shared 5-minute cache across overlay opens/closes so repeat checks cost 0 API calls. */
export const tradeSearchCache = createSearchCache<unknown>(300_000, 80);

export interface UniqueNinjaEstimate {
  /** Formatted estimate with currency name, e.g. "2.4 Divine" or "15 Exalted". */
  value: string;
  amount: string;
  currency: string;
  conversions: BallparkConversion[];
  listings?: number;
  trendChange?: number;
  hasVariants?: boolean;
  usedCorrupted?: boolean;
}

/** Formats a cached poe.ninja UniqueQuote into the same currency-name + conversion format as Estimated Value. */
export function formatUniqueNinjaEstimate(
  quote: { value: number; listings?: number; trend?: { change: number }; hasVariants?: boolean; corruptedValue?: number; corruptedListings?: number } | undefined,
  snapshot: RateSnapshot | null | undefined,
  corrupted = false,
): UniqueNinjaEstimate | null {
  if (!quote || !snapshot) return null;
  const useCorr = corrupted && typeof quote.corruptedValue === "number" && Number.isFinite(quote.corruptedValue) && quote.corruptedValue > 0;
  const primaryVal = useCorr ? quote.corruptedValue! : quote.value;
  if (!Number.isFinite(primaryVal) || primaryVal <= 0) return null;

  const divRate = rateOf("divine", snapshot);
  const exRate = rateOf("exalted", snapshot);
  const chaosRate = rateOf("chaos", snapshot);

  let currency = "divine";
  let rawAmount = primaryVal;
  if (divRate && primaryVal / divRate >= 1) {
    currency = "divine";
    rawAmount = primaryVal / divRate;
  } else if (exRate && primaryVal / exRate >= 1) {
    currency = "exalted";
    rawAmount = primaryVal / exRate;
  } else if (chaosRate && primaryVal / chaosRate >= 1) {
    currency = "chaos";
    rawAmount = primaryVal / chaosRate;
  } else if (exRate) {
    currency = "exalted";
    rawAmount = primaryVal / exRate;
  } else if (divRate) {
    currency = "divine";
    rawAmount = primaryVal / divRate;
  }

  const amount = fmtPrice(rawAmount);
  const listings = useCorr ? quote.corruptedListings : quote.listings;
  return {
    value: `${amount} ${currencyName(currency)}`,
    amount,
    currency,
    conversions: convertPrice(rawAmount, currency, snapshot),
    ...(listings && listings > 0 ? { listings } : {}),
    ...(quote.trend && Number.isFinite(quote.trend.change) ? { trendChange: Math.round(quote.trend.change) } : {}),
    ...(quote.hasVariants ? { hasVariants: true } : {}),
    ...(useCorr ? { usedCorrupted: true } : {}),
  };
}
