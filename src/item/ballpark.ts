// Local statistical price estimate (Estimated Value, Range, Reliability) from live trade listings
// + poe.ninja rates, plus a 90s in-memory search cache and configurable Relax helper.

import { isOwnAccount, type Listing } from "./trade-listing";
import { currencyName } from "./listing";
import { ruleKey } from "./item-rules";
import { DEFENCE_LINES, type ParsedItem } from "./parser";
import type { ListingItem } from "./listing-item";
import { parseWeaponStats, weaponDps } from "./weapon";
import type { PriceUnit } from "../prices";
import type { Picks, TradeRows } from "./trade";

export interface RateSnapshot {
  values: Record<string, number>;
  units: Partial<Record<PriceUnit, number>>;
}

export type Reliability = "high" | "medium" | "low";

export type ReliabilityReason = "tight" | "anchored" | "moderate" | "low-sample" | "wide-spread";

export interface BallparkConversion {
  currency: "divine" | "exalted" | "chaos" | "annul";
  amount: string;
}

export interface ScoreContext {
  ownScore?: number;
  /** Gear score for each listing (parallel to `listings`), undefined when unavailable. */
  listingScores?: (number | undefined)[];
  /** Primary computed item metric (weapon Total DPS, armour defence total, or sceptre Spirit). */
  ownMetric?: number;
  /** Primary computed metric for each listing (parallel to `listings`), undefined when unavailable. */
  listingMetrics?: (number | undefined)[];
  /** Best (lowest) tier number on each mod of the user's item, keyed by normalized `ruleKey`. */
  ownModTiers?: Record<string, number>;
  /** User's PoE account name ("Name" or "Name#1234"), excluded from estimate when other listings exist. */
  ownAccount?: string;
  /** Reference timestamp in ms for listing staleness weighting (defaults to Date.now()). */
  nowMs?: number;
}

export type BallparkNote = "upper-bound" | "higher-tier";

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
  /** Context hint when results are skewed toward higher-tier listings or capped by cheaper equal/better listings. */
  note?: BallparkNote;
  /** Listing IDs flagged as possible bait lowballs (same-seller lowball stacking or isolated extreme lowballs). */
  lowballIds?: string[];
  /** Number of priced listings used in the estimate. */
  count: number;
  /** True when fewer than 4 priced listings were available. */
  lowSample: boolean;
  /** Confidence derived from sample size + price tightness around the median. */
  reliability: Reliability;
  /** Specific reason behind `reliability` so the UI can explain whether to loosen or tighten filters. */
  reliabilityReason: ReliabilityReason;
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

/** Linearly-interpolated weighted quantile on ascending (value, weight) pairs (p in [0, 1]). */
function weightedQuantile(pairs: { v: number; w: number }[], p: number): number {
  if (pairs.length === 1) return pairs[0]!.v;
  const active = pairs.filter((x) => x.w > 0);
  if (!active.length) return quantile(pairs.map((x) => x.v), p);
  if (active.length === 1) return active[0]!.v;
  const total = active.reduce((s, x) => s + x.w, 0);
  if (total <= 0) return quantile(active.map((x) => x.v), p);
  // Midpoint cumulative weight positions so estimates transition smoothly instead of jumping on small samples.
  let acc = 0;
  const qs = active.map((x) => {
    const mid = (acc + x.w / 2) / total;
    acc += x.w;
    return mid;
  });
  if (p <= qs[0]!) return active[0]!.v;
  if (p >= qs[qs.length - 1]!) return active[active.length - 1]!.v;
  for (let i = 0; i < qs.length - 1; i++) {
    const q0 = qs[i]!;
    const q1 = qs[i + 1]!;
    if (p >= q0 && p <= q1) {
      const span = q1 - q0;
      const frac = span > 0 ? (p - q0) / span : 0;
      return active[i]!.v + (active[i + 1]!.v - active[i]!.v) * frac;
    }
  }
  return active[active.length - 1]!.v;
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

/** Down-weights stale unsold listings (1.0 within 24h, decaying smoothly to a 0.15 floor). */
function ageWeightOf(indexed: string, nowMs: number): number {
  const ts = Date.parse(indexed);
  if (!Number.isFinite(ts)) return 1;
  const days = Math.max(0, (nowMs - ts) / 86_400_000);
  return days <= 1 ? 1 : Math.max(0.15, 1 / (1 + (days - 1) / 2.5));
}

/** Penalizes listings that roll strictly better tiers than the user's item on matched mods. */
function tierMismatchInfo(listing: Listing, ownModTiers: Record<string, number> | undefined): { penalty: number; hasBetterTier: boolean } {
  if (!ownModTiers || !listing.item?.sections.length) return { penalty: 1, hasBetterTier: false };
  let betterSteps = 0;
  for (const s of listing.item.sections) {
    if (s.kind !== "explicit" && s.kind !== "fractured" && s.kind !== "desecrated" && s.kind !== "crafted") continue;
    for (let i = 0; i < s.lines.length; i++) {
      const line = s.lines[i]!;
      const tier = Number(/\d+/.exec(line.tier ?? "")?.[0]);
      if (!tier) continue;
      const next = s.lines[i + 1];
      const hybridKey = next && !next.tier ? ruleKey(`${line.text}\n${next.text}`) : undefined;
      const ownTier = (hybridKey !== undefined ? ownModTiers[hybridKey] : undefined) ?? ownModTiers[ruleKey(line.text)];
      if (ownTier !== undefined && tier < ownTier) betterSteps += ownTier - tier;
    }
  }
  return { penalty: betterSteps > 0 ? 0.45 ** Math.min(betterSteps, 6) : 1, hasBetterTier: betterSteps > 0 };
}

const SPIRIT_LINE = /^(?:Spirit|Esp[íi]ritu|Esprit) ?: (\d+)/i;

const avgRange = (r?: [number, number]) => (r ? (r[0] + r[1]) / 2 : 0);

/**
 * Primary computed property metric for items whose market value is driven by base + local totals
 * rather than explicit affix tiers alone:
 * - Attack weapons (Bows, Crossbows, Daggers, Quarterstaves, Spears, Maces, etc.): Total DPS
 * - Armour / Shields / Foci: weighted defence total (`Armour + Evasion + Energy Shield * 2.5`)
 * - Sceptres / base-Spirit items without defences: Spirit
 * Returns undefined for purely affix-driven slots (Rings, Amulets, Belts, Quivers, Jewels, Wands, Staves).
 */
export function primaryItemMetric(item: ParsedItem): number | undefined {
  const dps = weaponDps(item);
  if (dps && dps.total > 0) return Math.round(dps.total * 10) / 10;
  const ar = item.defences?.armour ?? 0;
  const ev = item.defences?.evasion ?? 0;
  const es = item.defences?.energyShield ?? 0;
  const def = ar + ev + es * 2.5;
  if (def > 0) return Math.round(def * 10) / 10;
  if (item.spirit && item.spirit > 0) return item.spirit;
  return undefined;
}

/** Matching primary computed property metric extracted from a trade-site ListingItem. */
export function primaryListingMetric(item: ListingItem | undefined): number | undefined {
  if (!item?.properties.length) return undefined;
  const w = parseWeaponStats(item.properties);
  if (w) {
    const total =
      (avgRange(w.physical) + w.elemental.reduce((s, r) => s + avgRange(r), 0) + avgRange(w.chaos)) *
      w.attacksPerSecond;
    if (total > 0) return Math.round(total * 10) / 10;
  }
  let ar = 0;
  let ev = 0;
  let es = 0;
  let spirit = 0;
  for (const raw of item.properties) {
    const line = raw.trim();
    for (const [key, re] of DEFENCE_LINES) {
      const m = re.exec(line);
      if (m) {
        if (key === "armour") ar = Number(m[1]);
        else if (key === "evasion") ev = Number(m[1]);
        else if (key === "energyShield") es = Number(m[1]);
      }
    }
    const sm = SPIRIT_LINE.exec(line);
    if (sm) spirit = Number(sm[1]);
  }
  const def = ar + ev + es * 2.5;
  if (def > 0) return Math.round(def * 10) / 10;
  if (spirit > 0) return spirit;
  return undefined;
}

/** Computes Estimated Value (median), Range (P25–P75), and Reliability from fetched listings. */
export function estimateBallpark(
  listings: Listing[],
  snapshot?: RateSnapshot | null,
  totalMatches?: number,
  scoreContext?: ScoreContext,
): Ballpark | null {
  const priced = listings
    .map((l, idx) => ({
      l,
      score: scoreContext?.listingScores?.[idx],
      metric: scoreContext?.listingMetrics?.[idx],
    }))
    .filter((x) => x.l.amount !== undefined && x.l.amount > 0 && x.l.currency);
  if (!priced.length) return null;

  // Exclude user's own account listings from the estimate so self-listed items never self-echo.
  const ownAccount = scoreContext?.ownAccount?.trim();
  const pool = ownAccount ? priced.filter((x) => !isOwnAccount(x.l.account, ownAccount)) : priced;
  if (!pool.length) return null;

  const ownScore = scoreContext?.ownScore;
  const scoredCount = ownScore !== undefined ? pool.filter((x) => x.score !== undefined).length : 0;
  const useScores = ownScore !== undefined && scoredCount >= 3;

  const ownMetric = scoreContext?.ownMetric && scoreContext.ownMetric > 0 ? scoreContext.ownMetric : undefined;
  const metricCount = ownMetric !== undefined ? pool.filter((x) => x.metric !== undefined && x.metric > 0).length : 0;
  const useMetrics = ownMetric !== undefined && metricCount >= 3;

  const nowMs = scoreContext?.nowMs ?? Date.now();
  const validAges = pool
    .map((x) => Date.parse(x.l.indexed))
    .filter((ts) => Number.isFinite(ts))
    .map((ts) => Math.max(0, (nowMs - ts) / 86_400_000));
  const hasAgeSpread = validAges.length >= 2 && Math.max(...validAges) - Math.min(...validAges) >= 1 && Math.max(...validAges) >= 2;
  const useWeights = useScores || useMetrics || hasAgeSpread;

  const baseBw = ownScore !== undefined ? Math.max(20, Math.min(40, ownScore * 0.08)) : 40;
  const weightInfo = (
    l: Listing,
    score: number | undefined,
    metric: number | undefined,
  ): { w: number; hasBetterTier: boolean; hasHigherMetric: boolean } => {
    let w = hasAgeSpread ? ageWeightOf(l.indexed, nowMs) : 1;
    let hasBetterTier = false;
    let hasHigherMetric = false;
    const hasValidMetric = useMetrics && metric !== undefined && metric > 0 && ownMetric !== undefined;

    if (useScores && score !== undefined && ownScore !== undefined) {
      const diff = score - ownScore;
      // Asymmetric bandwidth: strictly higher-score listings decay faster in min-only searches.
      const bw = diff > 0 ? baseBw * 0.65 : baseBw;
      let scoreW = 1 / (1 + (diff / bw) ** 2);
      // When a listing already matches or beats our primary DPS/Defence/Spirit metric, don't crush
      // its weight just because its affix-only Gear Score is lower (e.g. stronger base, quality, runes, enchants).
      if (hasValidMetric && diff < 0 && metric! >= ownMetric! * 0.95) {
        scoreW = Math.max(scoreW, 0.45);
      }
      w *= scoreW;
      const mismatch = tierMismatchInfo(l, scoreContext?.ownModTiers);
      w *= mismatch.penalty;
      hasBetterTier = mismatch.hasBetterTier;
    }

    if (hasValidMetric) {
      const relDiff = (metric! - ownMetric!) / ownMetric!;
      // Asymmetric metric bandwidth: listings with much higher DPS/Defence/Spirit decay faster.
      const metricBw = relDiff > 0 ? 0.12 : 0.18;
      w *= 1 / (1 + (relDiff / metricBw) ** 2);
      if (relDiff >= 0.15) hasHigherMetric = true;
    }

    return { w, hasBetterTier, hasHigherMetric };
  };

  type Entry = {
    id: string;
    account: string;
    v: number;
    w: number;
    score?: number;
    metric?: number;
    hasBetterTier: boolean;
    hasHigherMetric: boolean;
  };
  const converted: Entry[] = [];
  for (const { l, score, metric } of pool) {
    const r = rateOf(l.currency, snapshot);
    if (r !== undefined) {
      const info = weightInfo(l, score, metric);
      converted.push({
        id: l.id,
        account: l.account,
        v: l.amount! * r,
        w: info.w,
        score,
        metric,
        hasBetterTier: info.hasBetterTier,
        hasHigherMetric: info.hasHigherMetric,
      });
    }
  }

  /** Light bait lowball detector: flags same-seller lowball stacking (<50% median, ≥2 copies) or isolated extreme outliers (<35% median, ≤2 listings) without flagging genuinely lower-scored tiers. */
  const detectLowballs = (sorted: Entry[]): Set<string> => {
    const flagged = new Set<string>();
    if (sorted.length < 5) return flagged;
    const refMed = quantile(sorted.map((x) => x.v), 0.5);
    if (refMed <= 0) return flagged;

    // Median score of mid-priced listings, used so genuinely lower-tier gear is never flagged as bait.
    const midScores = sorted
      .filter((x) => x.v >= refMed * 0.7 && x.v <= refMed * 1.5 && x.score !== undefined)
      .map((x) => x.score!)
      .sort((a, b) => a - b);
    const midScore = midScores.length >= 2 ? quantile(midScores, 0.5) : undefined;
    const isLowerTier = (x: Entry) => useScores && midScore !== undefined && x.score !== undefined && x.score < midScore - 20;

    // 1. Same-seller lowball stacking (only when multiple distinct sellers exist in the pool).
    const distinctPoolAccounts = new Set(sorted.map((x) => x.account.trim().toLowerCase()).filter(Boolean));
    if (distinctPoolAccounts.size >= 2) {
      const bySeller = new Map<string, Entry[]>();
      for (const x of sorted) {
        if (x.v < refMed * 0.5 && !isLowerTier(x)) {
          const acc = x.account.trim().toLowerCase();
          if (!acc) continue;
          const list = bySeller.get(acc) ?? [];
          list.push(x);
          bySeller.set(acc, list);
        }
      }
      for (const list of bySeller.values()) {
        if (list.length >= 2 && list.length < sorted.length * 0.5) {
          for (const x of list) flagged.add(x.id);
        }
      }
    }

    // 2. Single isolated extreme lowball outlier (< 35% of median, not genuinely lower-tier).
    const extreme = sorted.filter((x) => x.v < refMed * 0.35);
    if (extreme.length === 1 && !isLowerTier(extreme[0]!)) flagged.add(extreme[0]!.id);
    return flagged;
  };

  // If most listings (>= 70%) share the same currency (e.g. all Regal, all Chaos, all Divine),
  // estimate directly in that currency instead of distorting into Exalted/Divine.
  const counts = new Map<string, number>();
  for (const { l } of pool) counts.set(l.currency, (counts.get(l.currency) ?? 0) + 1);
  const [dominantCurrency, dominantCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;

  let unitLabel: string;
  let unitId: string;
  let items: Entry[];
  let medPrimaryValue: number | undefined;
  let note: BallparkNote | undefined;
  let lowballSet = new Set<string>();
  let lowballsRemoved = false;

  const stripLowballs = (sorted: Entry[]): Entry[] => {
    lowballSet = detectLowballs(sorted);
    if (!lowballSet.size) return sorted;
    // Unweighted mode with 1 lowball already drops it via slice(1, -1); strip explicitly when weighted or >= 2 lowballs.
    if (useWeights || lowballSet.size >= 2) {
      const cleaned = sorted.filter((x) => !lowballSet.has(x.id));
      if (cleaned.length >= 3) {
        lowballsRemoved = true;
        return cleaned;
      }
    }
    return sorted;
  };

  /** In weighted mode (where unweighted slice(1, -1) does not run), drop a single isolated >3x median outlier so it cannot skew P75. */
  const stripHighOutlier = (sorted: Entry[]): Entry[] => {
    if (!useWeights || sorted.length < 5) return sorted;
    const refMed = quantile(sorted.map((x) => x.v), 0.5);
    if (refMed <= 0) return sorted;
    const extremeHigh = sorted.filter((x) => x.v > refMed * 3);
    if (extremeHigh.length === 1) {
      const cleaned = sorted.filter((x) => x.id !== extremeHigh[0]!.id);
      if (cleaned.length >= 4) return cleaned;
    }
    return sorted;
  };

  const applyDominanceCap = (sorted: Entry[]): Entry[] => {
    if ((!useScores || ownScore === undefined) && (!useMetrics || ownMetric === undefined)) return sorted;
    const equalOrBetter = sorted.filter((x) => {
      if (useMetrics && ownMetric !== undefined && x.metric !== undefined && x.metric > 0) {
        // Strictly higher primary metric (+10% DPS/Defence/Spirit) dominates even if affix-only score is lower
        // (e.g. stronger base, quality, runes, or enchants), as long as its affix score isn't tiny.
        if (x.metric >= ownMetric * 1.1 && (!useScores || x.score === undefined || x.score >= ownScore! * 0.65)) {
          return true;
        }
        // Equal-or-better affix score dominates when its primary metric is at least comparable.
        if (useScores && ownScore !== undefined && x.score !== undefined && x.score >= ownScore && x.metric >= ownMetric * 0.95) {
          return true;
        }
        return !useScores && x.metric >= ownMetric;
      }
      return useScores && ownScore !== undefined && x.score !== undefined && x.score >= ownScore;
    });
    if (equalOrBetter.length < 2) return sorted;
    // Use 2nd-cheapest equal-or-better listing as ceiling to ignore a single price-fixer outlier.
    const ceiling = equalOrBetter[1]!.v;
    const rawMed = weightedQuantile(sorted, 0.5);
    const capRatio = useMetrics ? 0.5 : 0.35;
    if (ceiling > 0 && ceiling <= rawMed * capRatio) {
      const anchored = sorted.filter((x) => x.v <= ceiling * 2);
      if (anchored.length >= 2) {
        note = "upper-bound";
        return anchored;
      }
    }
    return sorted;
  };

  if (converted.length >= Math.max(2, Math.ceil(pool.length * 0.6)) && snapshot) {
    items = stripHighOutlier(stripLowballs(converted.sort((a, b) => a.v - b.v)));
    const active = applyDominanceCap(items);
    const trimmed = !useWeights && !lowballsRemoved && active.length >= 5 ? active.slice(1, -1) : active;
    const medPrimary = useWeights ? weightedQuantile(trimmed, 0.5) : quantile(trimmed.map((x) => x.v), 0.5);
    medPrimaryValue = medPrimary;
    const divRate = snapshot.units.divine;
    const chaosRate = snapshot.units.chaos;
    const exRate = snapshot.units.exalted;
    const domRate = rateOf(dominantCurrency, snapshot);

    let divisor = 1;
    if (dominantCount / pool.length >= 0.7 && domRate && domRate > 0 && medPrimary / domRate >= 0.5) {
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
    items = active.map((x) => ({ ...x, v: x.v / divisor }));
  } else {
    const raw = pool
      .filter((x) => x.l.currency === dominantCurrency)
      .map((x) => {
        const info = weightInfo(x.l, x.score, x.metric);
        return {
          id: x.l.id,
          account: x.l.account,
          v: x.l.amount!,
          w: info.w,
          score: x.score,
          metric: x.metric,
          hasBetterTier: info.hasBetterTier,
          hasHigherMetric: info.hasHigherMetric,
        };
      })
      .sort((a, b) => a.v - b.v);
    items = applyDominanceCap(stripHighOutlier(stripLowballs(raw)));
    unitId = dominantCurrency;
    unitLabel = currencyName(dominantCurrency);
  }

  // Flag when most fetched listings are strictly higher-tier (or significantly higher DPS/Defence/Spirit) than the user's item.
  if (!note && ((useScores && ownScore !== undefined) || (useMetrics && ownMetric !== undefined))) {
    const comparable = items.filter((x) => x.score !== undefined || x.metric !== undefined);
    if (comparable.length >= 3) {
      const higherCount = comparable.filter(
        (x) =>
          (useScores && ownScore !== undefined && x.score !== undefined && x.score >= ownScore + baseBw) ||
          x.hasBetterTier ||
          x.hasHigherMetric,
      ).length;
      if (higherCount / comparable.length >= 0.65) note = "higher-tier";
    }
  }

  const trimmed = !useWeights && !lowballsRemoved && items.length >= 5 ? items.slice(1, -1) : items;
  const low = useWeights ? weightedQuantile(trimmed, 0.25) : quantile(trimmed.map((x) => x.v), 0.25);
  const med = useWeights ? weightedQuantile(trimmed, 0.5) : quantile(trimmed.map((x) => x.v), 0.5);
  const high = useWeights ? weightedQuantile(trimmed, 0.75) : quantile(trimmed.map((x) => x.v), 0.75);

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
  const n = items.length;
  const anchoredFloor = note === "upper-bound" && (totalMatches ?? 0) >= 10 && n >= 2 && spread <= 1.25;
  const reliability: Reliability =
    (n >= 6 || (n >= 5 && (totalMatches ?? 0) >= 10)) && spread <= 0.6
      ? "high"
      : (n >= 4 && spread <= 1.25) || anchoredFloor
        ? "medium"
        : "low";
  const reliabilityReason: ReliabilityReason =
    reliability === "high"
      ? "tight"
      : reliability === "medium"
        ? anchoredFloor && n < 4
          ? "anchored"
          : "moderate"
        : n < 4
          ? "low-sample"
          : "wide-spread";

  return {
    range: lowStr === highStr ? `${medStr} ${unitLabel}` : `${lowStr}–${highStr} ${unitLabel}`,
    median: `${medStr} ${unitLabel}`,
    medianAmount: medStr,
    medianCurrency: unitId,
    conversions,
    ...(useScores || useMetrics ? { scoreWeighted: true } : {}),
    ...(note ? { note } : {}),
    ...(lowballSet.size ? { lowballIds: [...lowballSet] } : {}),
    count: n,
    lowSample: n < 4,
    reliability,
    reliabilityReason,
  };
}

/**
 * Relaxes every ticked numeric minimum bound by `stepPercent` (default 10 = -10%) and clears max
 * bounds so a strict search finds comparable listings.
 */
export function relaxPicks(found: TradeRows, picks: Picks, stepPercent = 10): Picks {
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
      // Discrete integer +Level mods, granted skill levels, and open affix counts stay whole numbers on Relax (step down by 1, floor 1).
      if (
        r.group === "skill" ||
        r.key === "t-pseudo_number_of_empty_prefix_mods" ||
        r.key === "t-pseudo_number_of_empty_suffix_mods" ||
        (Number.isInteger(r.value) && r.value > 0 && /\blevel of\b/i.test(r.label))
      ) {
        next[r.key] = { checked: true, min: Math.max(1, Math.floor(p.min) - 1) };
        continue;
      }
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
