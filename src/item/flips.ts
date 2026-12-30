// Read-only cross-currency flip finder powered by GGG's hourly PoE2 Currency Exchange digest.
// Finds fillable, realistic routes into Divine or Chaos Orbs and builds integer Faustus/Ange playbooks.
import exchangeIdsRaw from "../data/exchange-ids.json";
import {
  formatDigestAge,
  formatExchangeRate,
  formatHourWindow,
  type ExchangeDigest,
  type ExchangeUnitId,
} from "./exchange-pairs";

export type FlipTarget = "all" | "divine" | "chaos";
export type FlipMode = "fast" | "max";
export type FlipLiquidity = "high" | "medium" | "low";
export type FlipFillRisk = "low" | "medium" | "high";

interface UnitMeta {
  id: ExchangeUnitId;
  idx: 0 | 1 | 2;
  /** Display name without "Orb" for crisp playbook copy ("Exalted", "Chaos", "Divine"). */
  label: string;
  /** Short badge label ("Ex", "Chaos", "Div"). */
  short: string;
  meta: string;
}

const UNITS: readonly UnitMeta[] = [
  { id: "exalted", idx: 0, label: "Exalted", short: "Ex", meta: "Metadata/Items/Currency/CurrencyAddModToRare" },
  { id: "chaos", idx: 1, label: "Chaos", short: "Chaos", meta: "Metadata/Items/Currency/CurrencyRerollRare" },
  { id: "divine", idx: 2, label: "Divine", short: "Div", meta: "Metadata/Items/Currency/CurrencyModValues" },
];

const REFERENCE_META_IDS = new Set<string>(UNITS.map((u) => u.meta));

/** Minimum hourly sell-side currency volume so 1-trade outliers are rejected. */
const MIN_SELL_CURRENCY_VOL: Record<ExchangeUnitId, number> = {
  exalted: 200,
  chaos: 150,
  divine: 10,
};

/** Reject legs whose hourly high/low ratio exceeds this multiple (fat-finger / RMT distortion). */
const MAX_LEG_SPREAD_RATIO = 6;

/** Reverse lookup: GGG Metadata ID -> canonical English item name. */
const META_TO_NAME: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [name, metaId] of Object.entries(exchangeIdsRaw as Record<string, string>)) {
    if (!map.has(metaId)) map.set(metaId, name);
  }
  return map;
})();

export interface FlipPlaybook {
  /** Whole units of buyUnit paid in step 1. */
  buyQty: number;
  /** Whole items received in step 1 and sold in step 2. */
  itemQty: number;
  /** Whole units of sellUnit received in step 2. */
  sellQty: number;
  /** Equivalent buy cost expressed in sellUnit (for P&L summary). */
  costInSellUnit: number;
  /** Net gain per cycle in sellUnit (sellQty - costInSellUnit). */
  netProfitInSellUnit: number;
  /** Realized profit % after integer rounding at Faustus/Ange. */
  realizedProfitPct: number;
  /** Maximum buyUnit per item before this cycle stops being profitable. */
  breakEvenBuyRate: number;
  /** Formatted break-even cap (e.g. "≤ 38.2 Exalted" or "≤ 0.072 Chaos (≥ 13.9 : 1)"). */
  breakEvenBuyText: string;
  /** Faustus-style Want : Have ratio for Step 1 (e.g. "25 : 1" or "1 : 19"). */
  buyRatioText: string;
  /** Faustus-style Want : Have ratio for Step 2 (e.g. "1 : 175" or "1 : 12"). */
  sellRatioText: string;
  /** Formatted net profit label with currency name (e.g. "+1.3 Divine", "+42 Chaos"). */
  netProfitText: string;
  /** Step 1 instruction line matching Faustus left-to-right ("I Want ... · I Have ..."). */
  buyStepText: string;
  /** Step 2 instruction line matching Faustus left-to-right ("I Want ... · I Have ..."). */
  sellStepText: string;
  /** Bottom P&L summary line. */
  summaryText: string;
}

export interface CurrencyFlip {
  itemName: string;
  metaId: string;
  buyUnit: ExchangeUnitId;
  sellUnit: ExchangeUnitId;
  buyLabel: string;
  sellLabel: string;
  buyShort: string;
  sellShort: string;
  /** Compact route pill label (e.g. "Ex → Div", "Ex → Chaos", "Chaos → Div"). */
  routeLabel: string;
  /** Suggested limit rate on the buy market: how many buyUnit per 1 item. */
  buyRate: number;
  buyRateText: string;
  /** Suggested limit rate on the sell market: how many sellUnit per 1 item. */
  sellRate: number;
  sellRateText: string;
  /** Reference cross-rate text (e.g. "1 Divine = 373 Exalted"). */
  crossRateText: string;
  /** Optional live cross-rate note when poe.ninja drifted >5% from the hourly digest (e.g. "live ≈ 13.4 Chaos"). */
  liveCrossRateText?: string;
  /** Theoretical profit % from suggested rates. */
  profitPct: number;
  /** Hourly item volume on the buy leg. */
  buyVolume: number;
  /** Hourly item volume on the sell leg. */
  sellVolume: number;
  /** Bottleneck hourly item volume: min(buyVolume, sellVolume). */
  lowestLegVolume: number;
  /** Hourly currency volume traded on the sell leg (e.g. Divines/hr or Chaos/hr). */
  sellUnitVolume: number;
  /** Share of hourly sell-leg currency volume required by 1 cycle (1–100%). */
  fillRiskPct: number;
  fillRisk: FlipFillRisk;
  /** Formatted Fill Risk label (e.g. "Low (4%)", "Med (15%)"). */
  fillRiskText: string;
  liquidity: FlipLiquidity;
  /** True when live poe.ninja reference price is >15% above hourly digest buy target. */
  priceMoved: boolean;
  /** True when Fast Fill anchored the suggested buy rate upward to live poe.ninja price. */
  buyAnchoredToLive: boolean;
  /** Optional live reference note (e.g. "poe.ninja ≈ 34 Exalted" or "poe.ninja ≈ 0.059 Chaos (17 : 1)"). */
  referenceBuyText?: string;
  /** Liquidity-weighted ranking score used to order results. */
  rankScore: number;
  playbook: FlipPlaybook;
}

export interface FlipScanOptions {
  league?: string;
  /** Which end-currency routes to include: "all" (Divine + Chaos), "divine", or "chaos". */
  target?: FlipTarget;
  /** Pricing mode: "fast" (competitive Fast Fill limit orders) or "max" (full VWAP spread). */
  mode?: FlipMode;
  /** Minimum lowest-leg hourly item volume (default: 50). */
  minVolume?: number;
  /** Minimum profit % to include (default: 5). */
  minProfitPct?: number;
  /** Maximum plausible profit % to filter out fat-finger/RMT spikes (default: 120 fast / 180 max). */
  maxProfitPct?: number;
  /** Maximum fill risk % (sellQty / sellLegCurrencyVol * 100) allowed (default: 25). */
  maxFillRiskPct?: number;
  /** Maximum items per cycle (proxy for Faustus/Ange gold cost; default: 250). */
  maxItemsPerCycle?: number;
  /** Maximum number of flips to return (default: 10). */
  limit?: number;
  /** Optional live poe.ninja reference prices (English item name -> value in Exalted Orbs). */
  referencePrices?: Record<string, number>;
  /** Optional live poe.ninja unit rates in Exalted Orbs (for cross-rate drift & buy-unit conversion). */
  referenceUnitToEx?: Partial<Record<ExchangeUnitId, number>>;
  /** Optional clock override (ms) for deterministic digest age formatting in tests. */
  nowMs?: number;
}

export interface FlipScanResult {
  league: string;
  hour: number;
  mode: FlipMode;
  windowLabel: string;
  ageLabel: string;
  /** Total qualifying items before applying the top-N limit. */
  totalMatches: number;
  /** Whether the cached digest includes hourly volume data. */
  hasVolumes: boolean;
  /** Whether the cached digest includes resting orderbook stock data. */
  hasStocks: boolean;
  /** Whether the cached digest includes hourly lowest/highest ratio bounds. */
  hasRatioBounds: boolean;
  flips: CurrencyFlip[];
}

function positive(n: number | undefined): number | undefined {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}

function liquidityOf(vol: number): FlipLiquidity {
  if (vol >= 250) return "high";
  if (vol >= 50) return "medium";
  return "low";
}

function fillRiskOf(pct: number): { level: FlipFillRisk; text: string } {
  const rounded = Math.max(1, Math.round(pct));
  if (rounded <= 10) return { level: "low", text: `Low (${rounded}%)` };
  if (rounded <= 20) return { level: "medium", text: `Med (${rounded}%)` };
  return { level: "high", text: `High (${rounded}%)` };
}

function formatCompactAmount(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const abs = Math.abs(v);
  if (abs >= 100) return String(Math.round(v));
  if (abs >= 10) return v.toFixed(1).replace(/\.0$/, "");
  return v.toFixed(2).replace(/\.?0+$/, "");
}

/** Formats a Faustus Want : Have ratio normalized so the smaller side is 1 (e.g. "17 : 1", "1 : 19"). */
export function formatFaustusRatio(want: number, have: number): string {
  if (!Number.isFinite(want) || !Number.isFinite(have) || want <= 0 || have <= 0) return "";
  if (want >= have) return `${formatCompactAmount(want / have)} : 1`;
  return `1 : ${formatCompactAmount(have / want)}`;
}

/** Rejects legs whose hourly ratio bounds indicate fat-finger or wash-trade distortion. */
function isLegSpreadSane(vwap: number, low: number | undefined, high: number | undefined): boolean {
  if (!low || !high) return true;
  if (high < low) return false;
  if (high / low > MAX_LEG_SPREAD_RATIO) return false;
  if (vwap < low * 0.8 || vwap > high * 1.2) return false;
  return true;
}

/**
 * Computes a competitive suggested limit rate for a leg.
 * In "fast" mode, nudges buy prices upward toward the active ask band and sell prices
 * downward toward the active bid band so orders sit near the front of the queue.
 */
function suggestedLegRate(
  side: "buy" | "sell",
  mode: FlipMode,
  vwap: number,
  low: number | undefined,
  high: number | undefined,
): number {
  if (mode === "max") return vwap;
  if (side === "buy") {
    if (high && high > vwap) {
      const cappedHigh = Math.min(high, vwap * 1.5);
      return Math.max(vwap * 1.03, vwap + 0.35 * (cappedHigh - vwap));
    }
    return vwap * 1.04;
  }
  if (low && low < vwap) {
    const cappedLow = Math.max(low, vwap * 0.5);
    return Math.min(vwap * 0.97, vwap - 0.35 * (vwap - cappedLow));
  }
  return vwap * 0.96;
}

/**
 * Computes a clean whole-number 2-step Faustus/Ange trade playbook that minimizes rounding loss.
 * Prefers compact 1–5 Divine cycles (or 20–100 Chaos cycles) so ratios are immediately usable.
 */
export function buildFlipPlaybook(
  itemName: string,
  buyUnit: UnitMeta,
  sellUnit: UnitMeta,
  buyRate: number,
  sellRate: number,
  buyToEx: number,
  sellToEx: number,
  maxItemsPerCycle = Infinity,
): FlipPlaybook | null {
  const candidates: { itemQty: number; sellQty: number }[] = [];

  if (sellUnit.id === "divine") {
    if (sellRate >= 1) {
      for (const itemQty of [1, 2, 3]) {
        const sellQty = Math.max(1, Math.round(itemQty * sellRate));
        candidates.push({ itemQty, sellQty });
      }
    } else {
      for (const sellQty of [1, 2, 3, 4, 5]) {
        const itemQty = Math.max(1, Math.round(sellQty / sellRate));
        candidates.push({ itemQty, sellQty });
      }
    }
  } else {
    // Chaos target: aim for a practical 20–100 Chaos payout, or 1–5 items if expensive.
    if (sellRate >= 20) {
      for (const itemQty of [1, 2, 3, 4, 5]) {
        const sellQty = Math.max(1, Math.round(itemQty * sellRate));
        candidates.push({ itemQty, sellQty });
      }
    } else {
      for (const sellQty of [20, 25, 30, 40, 50, 60, 75, 100]) {
        const itemQty = Math.max(1, Math.round(sellQty / sellRate));
        candidates.push({ itemQty, sellQty });
      }
    }
  }

  let best: {
    buyQty: number;
    itemQty: number;
    sellQty: number;
    costInSellUnit: number;
    netProfitInSellUnit: number;
    realizedProfitPct: number;
    score: number;
  } | null = null;

  for (let i = 0; i < candidates.length; i++) {
    const { itemQty, sellQty } = candidates[i]!;
    if (itemQty > maxItemsPerCycle) continue;
    const buyQty = Math.max(1, Math.round(itemQty * buyRate));
    const sellErr = Math.abs(itemQty * sellRate - sellQty) / sellQty;
    const buyErr = Math.abs(itemQty * buyRate - buyQty) / buyQty;
    const costInSellUnit = (buyQty * buyToEx) / sellToEx;
    if (!Number.isFinite(costInSellUnit) || costInSellUnit <= 0) continue;
    const netProfitInSellUnit = sellQty - costInSellUnit;
    const realizedProfitPct = (netProfitInSellUnit / costInSellUnit) * 100;
    // Small tie-breaker favoring smaller, easier-to-execute cycles when rounding error is similar.
    const score = sellErr + buyErr + i * 0.008;
    if (!best || score < best.score) {
      best = { buyQty, itemQty, sellQty, costInSellUnit, netProfitInSellUnit, realizedProfitPct, score };
    }
  }

  if (!best || best.netProfitInSellUnit <= 0) return null;

  const breakEvenBuyRate = (best.sellQty * sellToEx) / (best.itemQty * buyToEx);
  const breakEvenBase = `≤ ${formatExchangeRate(breakEvenBuyRate)} ${buyUnit.label}`;
  const breakEvenBuyText =
    breakEvenBuyRate < 1
      ? `${breakEvenBase} (≥ ${formatFaustusRatio(1, breakEvenBuyRate)})`
      : breakEvenBase;
  const buyRatioText = formatFaustusRatio(best.itemQty, best.buyQty);
  const sellRatioText = formatFaustusRatio(best.sellQty, best.itemQty);
  const netRounded = Math.round(best.netProfitInSellUnit * 100) / 100;
  const pctRounded = Math.round(best.realizedProfitPct * 10) / 10;
  const netProfitText = `+${formatCompactAmount(netRounded)} ${sellUnit.label}`;
  const buyStepText = `I Want: ${best.itemQty.toLocaleString("en-US")} ${itemName} · I Have: ${best.buyQty.toLocaleString("en-US")} ${buyUnit.label}`;
  const sellStepText = `I Want: ${best.sellQty.toLocaleString("en-US")} ${sellUnit.label} · I Have: ${best.itemQty.toLocaleString("en-US")} ${itemName}`;
  const summaryText = `${best.buyQty.toLocaleString("en-US")} ${buyUnit.label} (≈${formatCompactAmount(best.costInSellUnit)} ${sellUnit.label}) in → ${best.sellQty.toLocaleString("en-US")} ${sellUnit.label} out (+${pctRounded.toFixed(1)}%)`;

  return {
    buyQty: best.buyQty,
    itemQty: best.itemQty,
    sellQty: best.sellQty,
    costInSellUnit: best.costInSellUnit,
    netProfitInSellUnit: best.netProfitInSellUnit,
    realizedProfitPct: pctRounded,
    breakEvenBuyRate,
    breakEvenBuyText,
    buyRatioText,
    sellRatioText,
    netProfitText,
    buyStepText,
    sellStepText,
    summaryText,
  };
}

/**
 * Scans GGG's hourly Currency Exchange digest for top fillable cross-currency flips.
 * Evaluates routes ending in Divine and/or Chaos, filters out No-Stock ghost pairs,
 * low currency-side volume, wide-spread/fat-finger outliers, high Fill Risk, and gold-trap stacks,
 * and ranks results by liquidity-weighted profit score.
 */
export function findCurrencyFlips(
  digest: ExchangeDigest | null | undefined,
  options: FlipScanOptions = {},
): FlipScanResult | null {
  if (!digest) return null;
  if (options.league && digest.league.toLowerCase() !== options.league.toLowerCase()) return null;

  const target: FlipTarget = options.target ?? "all";
  const mode: FlipMode = options.mode ?? "fast";
  const minVolume = options.minVolume ?? 50;
  const minProfitPct = options.minProfitPct ?? 5;
  const maxProfitPct = options.maxProfitPct ?? (mode === "fast" ? 120 : 180);
  const maxFillRiskPct = options.maxFillRiskPct ?? 25;
  const maxItemsPerCycle = options.maxItemsPerCycle ?? 250;
  const limit = options.limit ?? 10;
  const hasVolumes = !!digest.volumes && Object.keys(digest.volumes).length > 0;
  const hasStocks = !!digest.unit_stocks && Object.keys(digest.unit_stocks).length > 0;
  const hasRatioBounds = !!digest.low_rates && !!digest.high_rates && Object.keys(digest.low_rates).length > 0;

  // Hourly reference cross-rates in Exalted Orbs.
  const chaosInEx = positive(digest.rates[UNITS[1]!.meta]?.[0]);
  const divDirectEx = positive(digest.rates[UNITS[2]!.meta]?.[0]);
  const divDirectChaos = positive(digest.rates[UNITS[2]!.meta]?.[1]);
  const divInEx = divDirectEx ?? (divDirectChaos && chaosInEx ? divDirectChaos * chaosInEx : undefined);
  const unitToEx: [number, number | undefined, number | undefined] = [1, chaosInEx, divInEx];

  const allowedSellUnits: UnitMeta[] =
    target === "divine"
      ? [UNITS[2]!]
      : target === "chaos"
        ? [UNITS[1]!]
        : [UNITS[2]!, UNITS[1]!];

  const allMatches: CurrencyFlip[] = [];

  for (const [metaId, rates] of Object.entries(digest.rates)) {
    if (REFERENCE_META_IDS.has(metaId)) continue;
    const itemName = META_TO_NAME.get(metaId);
    if (!itemName) continue;

    const vols = digest.volumes?.[metaId];
    const uvols = digest.unit_volumes?.[metaId];
    const ustocks = digest.unit_stocks?.[metaId];
    const istocks = digest.item_stocks?.[metaId];
    const lows = digest.low_rates?.[metaId];
    const highs = digest.high_rates?.[metaId];
    const refEx = positive(options.referencePrices?.[itemName]);
    let bestForItem: CurrencyFlip | null = null;

    for (const sellUnit of allowedSellUnits) {
      const sellVwap = positive(rates[sellUnit.idx]);
      const sellToEx = unitToEx[sellUnit.idx];
      if (!sellVwap || !sellToEx) continue;

      const sellLow = positive(lows?.[sellUnit.idx]);
      const sellHigh = positive(highs?.[sellUnit.idx]);
      if (!isLegSpreadSane(sellVwap, sellLow, sellHigh)) continue;

      // Require live resting currency stock on the sell leg when stock data is available.
      if (hasStocks && (ustocks?.[sellUnit.idx] ?? 0) <= 0) continue;

      const sellVol = vols?.[sellUnit.idx] ?? 0;
      const sellUnitVol = uvols?.[sellUnit.idx] ?? Math.round(sellVol * sellVwap);
      if (hasVolumes && sellUnitVol < MIN_SELL_CURRENCY_VOL[sellUnit.id]) continue;

      const sellRate = suggestedLegRate("sell", mode, sellVwap, sellLow, sellHigh);

      for (const buyUnit of UNITS) {
        if (buyUnit.id === sellUnit.id) continue;
        const buyVwap = positive(rates[buyUnit.idx]);
        const buyToEx = unitToEx[buyUnit.idx];
        if (!buyVwap || !buyToEx) continue;

        const buyLow = positive(lows?.[buyUnit.idx]);
        const buyHigh = positive(highs?.[buyUnit.idx]);
        if (!isLegSpreadSane(buyVwap, buyLow, buyHigh)) continue;

        // Require live resting item stock on the buy leg when stock data is available.
        if (hasStocks && (istocks?.[buyUnit.idx] ?? 0) <= 0) continue;

        const buyVol = vols?.[buyUnit.idx] ?? 0;
        const lowestLegVolume = hasVolumes ? Math.min(buyVol, sellVol) : 0;
        if (hasVolumes && lowestLegVolume < minVolume) continue;

        const digestBuyRate = suggestedLegRate("buy", mode, buyVwap, buyLow, buyHigh);
        const refBuyToEx = positive(options.referenceUnitToEx?.[buyUnit.id]);
        const refSellToEx = positive(options.referenceUnitToEx?.[sellUnit.id]);
        const refInBuyUnit = refEx ? refEx / (refBuyToEx ?? buyToEx) : undefined;
        const priceMoved = refInBuyUnit !== undefined && refInBuyUnit > digestBuyRate * 1.15;
        // In Fast Fill mode, anchor buy price upward to fresher poe.ninja reference so stale
        // hourly lowballs aren't recommended when the live market has moved higher.
        const buyAnchoredToLive = mode === "fast" && refInBuyUnit !== undefined && refInBuyUnit > digestBuyRate;
        const buyRate = buyAnchoredToLive ? refInBuyUnit : digestBuyRate;

        const buyCostEx = buyRate * buyToEx;
        const sellRevenueEx = sellRate * sellToEx;
        if (sellRevenueEx <= buyCostEx) continue;

        const profitPct = ((sellRevenueEx - buyCostEx) / buyCostEx) * 100;
        if (profitPct < minProfitPct || profitPct > maxProfitPct) continue;

        const playbook = buildFlipPlaybook(itemName, buyUnit, sellUnit, buyRate, sellRate, buyToEx, sellToEx, maxItemsPerCycle);
        if (!playbook || playbook.realizedProfitPct < minProfitPct || playbook.realizedProfitPct > maxProfitPct) continue;
        if (playbook.itemQty > maxItemsPerCycle) continue;

        const rawFillRisk = sellUnitVol > 0 ? (playbook.sellQty / sellUnitVol) * 100 : 100;
        if (hasVolumes && rawFillRisk > maxFillRiskPct) continue;
        const fill = fillRiskOf(rawFillRisk);
        const fillRiskPct = Math.max(1, Math.round(rawFillRisk));

        const referenceBuyText =
          refInBuyUnit !== undefined
            ? refInBuyUnit < 1
              ? `poe.ninja ≈ ${formatExchangeRate(refInBuyUnit)} ${buyUnit.label} (${formatFaustusRatio(1, refInBuyUnit)})`
              : `poe.ninja ≈ ${formatExchangeRate(refInBuyUnit)} ${buyUnit.label}`
            : undefined;

        const rankScore =
          Math.min(playbook.realizedProfitPct, 100) *
          Math.log10(Math.max(10, lowestLegVolume || 10)) *
          (1 - fillRiskPct / 150) *
          (priceMoved ? 0.65 : 1);

        if (!bestForItem || rankScore > bestForItem.rankScore) {
          const crossUnitsPerSell = sellToEx / buyToEx;
          const crossRateText =
            crossUnitsPerSell >= 1
              ? `1 ${sellUnit.label} = ${formatExchangeRate(crossUnitsPerSell)} ${buyUnit.label}`
              : `1 ${buyUnit.label} = ${formatExchangeRate(buyToEx / sellToEx)} ${sellUnit.label}`;

          let liveCrossRateText: string | undefined;
          if (refBuyToEx && refSellToEx) {
            const liveUnitsPerSell = refSellToEx / refBuyToEx;
            const drift = Math.abs(liveUnitsPerSell - crossUnitsPerSell) / crossUnitsPerSell;
            if (drift > 0.05) {
              liveCrossRateText =
                crossUnitsPerSell >= 1
                  ? `live ≈ ${formatExchangeRate(liveUnitsPerSell)} ${buyUnit.label}`
                  : `live ≈ ${formatExchangeRate(refBuyToEx / refSellToEx)} ${sellUnit.label}`;
            }
          }

          bestForItem = {
            itemName,
            metaId,
            buyUnit: buyUnit.id,
            sellUnit: sellUnit.id,
            buyLabel: buyUnit.label,
            sellLabel: sellUnit.label,
            buyShort: buyUnit.short,
            sellShort: sellUnit.short,
            routeLabel: `${buyUnit.short} → ${sellUnit.short}`,
            buyRate,
            buyRateText: `${formatExchangeRate(buyRate)} ${buyUnit.label} / item`,
            sellRate,
            sellRateText: `${formatExchangeRate(sellRate)} ${sellUnit.label} / item`,
            crossRateText,
            liveCrossRateText,
            profitPct: Math.round(profitPct * 10) / 10,
            buyVolume: buyVol,
            sellVolume: sellVol,
            lowestLegVolume,
            sellUnitVolume: sellUnitVol,
            fillRiskPct,
            fillRisk: fill.level,
            fillRiskText: fill.text,
            liquidity: liquidityOf(lowestLegVolume),
            priceMoved,
            buyAnchoredToLive,
            referenceBuyText,
            rankScore,
            playbook,
          };
        }
      }
    }

    if (bestForItem) allMatches.push(bestForItem);
  }

  allMatches.sort((a, b) => {
    const diff = b.rankScore - a.rankScore;
    if (Math.abs(diff) > 0.05) return diff;
    return b.lowestLegVolume - a.lowestLegVolume;
  });

  return {
    league: digest.league,
    hour: digest.hour,
    mode,
    windowLabel: formatHourWindow(digest.hour),
    ageLabel: formatDigestAge(digest.hour, options.nowMs),
    totalMatches: allMatches.length,
    hasVolumes,
    hasStocks,
    hasRatioBounds,
    flips: allMatches.slice(0, limit),
  };
}
