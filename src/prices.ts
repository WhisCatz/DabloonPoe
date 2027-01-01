// Currency prices from poe.ninja (public PoE2 economy API), fetched by the backend.
// Refreshed at most once an hour per league; the last prices are kept between launches.
import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { debugLog } from "./debug";
import type { Settings } from "./settings";
import type { ExchangeDigest } from "./item/exchange-pairs";

export interface PriceLeague {
  name: string;
  displayName: string;
  hardcore: boolean;
  indexed: boolean;
  /** The league in poe.ninja's page addresses ("conquerorsofwraeclast"). */
  url?: string;
}

export type PriceUnit = "exalted" | "chaos" | "divine";
export const PRICE_UNITS: { id: PriceUnit; name: string; short: string }[] = [
  { id: "exalted", name: "Exalted Orb", short: "ex" },
  { id: "chaos", name: "Chaos Orb", short: "c" },
  { id: "divine", name: "Divine Orb", short: "div" },
];

/** Overviews read: every category of poe.ninja's PoE2 economy (must match prices.rs). */
const CATEGORIES = ["Currency", "Fragments", "Abyss", "UncutGems", "LineageSupportGems", "Essences", "SoulCores", "Idols", "Runes", "Ritual", "Expedition", "Delirium", "Breach", "Verisium", "Forgemarks"];
/** Unique item categories on poe.ninja's PoE2 stash item endpoint (must match prices.rs). */
export const UNIQUE_CATEGORIES = ["UniqueWeapons", "UniqueArmours", "UniqueAccessories", "UniqueFlasks", "UniqueCharms", "UniqueJewels", "UniqueSanctumRelics", "UniqueTablets"] as const;
const UNIQUE_CATEGORY_PAGES: Record<string, string> = {
  UniqueWeapons: "unique-weapons", UniqueArmours: "unique-armours", UniqueAccessories: "unique-accessories",
  UniqueFlasks: "unique-flasks", UniqueCharms: "unique-charms", UniqueJewels: "unique-jewels",
  UniqueSanctumRelics: "unique-relics", UniqueTablets: "unique-tablets",
};
/** Each category's part of poe.ninja's page addresses (Forgemarks: not known, no page). */
const CATEGORY_PAGES: Record<string, string> = {
  Currency: "currency", Fragments: "fragments", Abyss: "abyssal-bones", UncutGems: "uncut-gems",
  LineageSupportGems: "lineage-support-gems", Essences: "essences", SoulCores: "soul-cores", Idols: "idols",
  Runes: "runes", Ritual: "omens", Expedition: "expedition", Delirium: "liquid-emotions",
  Breach: "breach-catalyst", Verisium: "verisium",
};
/** What each category holds, as shown (t()). */
export const CATEGORY_NAMES: Record<string, string> = {
  Currency: "Currency", Fragments: "Fragments", Abyss: "Abyssal Bones", UncutGems: "Uncut Gems", LineageSupportGems: "Lineage Support Gems",
  Essences: "Essences", SoulCores: "Soul Cores", Idols: "Idols", Runes: "Runes", Ritual: "Omens", Expedition: "Expedition",
  Delirium: "Liquid Emotions", Breach: "Catalysts", Verisium: "Verisium", Forgemarks: "Forgemarks",
};
const MAX_AGE = 60 * 60 * 1000;
const STORAGE_KEY = "dabloonpoe-prices";
const EXCHANGE_STORAGE_KEY = "dabloonpoe-exchange";

interface Overview {
  /** The rates, repeated in every category: how many of each for one of the primary currency. */
  core?: { primary?: string; rates?: Record<string, number> };
  items?: { id: string; name: string; detailsId?: string }[];
  lines?: {
    id: string;
    primaryValue: number;
    volumePrimaryValue?: number;
    sparkline?: { totalChange?: number; data?: (number | null)[] };
  }[];
}
interface UniqueOverviewLine {
  name?: string;
  baseType?: string;
  detailsId?: string;
  variant?: string;
  corrupted?: boolean;
  primaryValue?: number;
  listingCount?: number;
  sparkLine?: { totalChange?: number; data?: (number | null)[] };
  sparkline?: { totalChange?: number; data?: (number | null)[] };
}
interface UniqueOverview {
  lines?: UniqueOverviewLine[];
}
export interface UniqueQuote {
  /** Estimated value in the league's primary currency (uncorrupted preferred). */
  value: number;
  /** Base item type (e.g. "Heavy Belt"), used to resolve unidentified uniques. */
  baseType?: string;
  /** Number of listings backing the poe.ninja estimate. */
  listings?: number;
  /** 7-day price trend. */
  trend?: Trend;
  /** Item's page on poe.ninja after the league ("unique-armours/headhunter-..."). */
  page?: string;
  /** True when poe.ninja tracks multiple variants/rolls for this unique. */
  hasVariants?: boolean;
  /** Separate estimate for corrupted listings when tracked by poe.ninja. */
  corruptedValue?: number;
  corruptedListings?: number;
}
interface Snapshot {
  league: string;
  fetchedAt: number;
  /** Value of each item, by English name, in the league's primary currency. */
  values: Record<string, number>;
  /** Value of each price unit in that same currency. */
  units: Partial<Record<PriceUnit, number>>;
  /** How many categories it was fetched from: fewer than now, it is fetched again. */
  categories?: number;
  /** The categories that never arrived: their items have no price here, which isn't a price of zero. */
  missing?: string[];
  /** The league's primary currency, all values are in ("divine"). */
  primary?: string;
  /** By name: the last 7 days (change in % each day, from the first known one) and the trade volume an hour. */
  trends?: Record<string, Trend>;
  /** The league in poe.ninja's page addresses. */
  leagueUrl?: string;
  /** By name: the item's page on poe.ninja, after the league ("currency/divine-orb"). */
  pages?: Record<string, string>;
  /** Unique item estimates by English unique name (from poe.ninja stash item overviews). */
  uniques?: Record<string, UniqueQuote>;
  /** Timestamp when unique item overviews were last fetched. */
  uniquesFetchedAt?: number;
}

export interface Trend {
  /** Change over the 7 days, in %. */
  change: number;
  /** Change each day, in % (null: no data that day). */
  days: (number | null)[];
  /** Traded an hour, in the league's primary currency. */
  volume?: number;
}

export const prices = reactive<{ snapshot: Snapshot | null; exchange: ExchangeDigest | null; leagues: PriceLeague[]; error: string; /** Categories the last refresh didn't get. */ failed: string[] }>({
  snapshot: loadSnapshot(),
  exchange: loadExchange(),
  leagues: [],
  error: "",
  failed: [],
});

function loadSnapshot(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

function loadExchange(): ExchangeDigest | null {
  try {
    return JSON.parse(localStorage.getItem(EXCHANGE_STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Trade leagues, without the leftovers of the game's Early Access. */
// Prices fetched in another window (the options' refresh button): shown here too.
window.addEventListener("storage", (e) => {
  if (e.key === STORAGE_KEY) prices.snapshot = loadSnapshot();
  if (e.key === EXCHANGE_STORAGE_KEY) prices.exchange = loadExchange();
});

/** Prices another window saved more recently than ours. */
function adoptNewer() {
  const stored = loadSnapshot();
  if (stored && (!prices.snapshot || stored.fetchedAt > prices.snapshot.fetchedAt || (stored.league === prices.snapshot.league && stored.fetchedAt === prices.snapshot.fetchedAt && (stored.categories ?? 0) > (prices.snapshot.categories ?? 0)))) prices.snapshot = stored;
  const ex = loadExchange();
  if (ex && (!prices.exchange || (ex.fetchedAt ?? 0) > (prices.exchange.fetchedAt ?? 0))) prices.exchange = ex;
}

let leaguesFetchedAt = 0;

export async function loadLeagues(force = false): Promise<PriceLeague[]> {
  const fresh = prices.leagues.length > 0 && Date.now() - leaguesFetchedAt < MAX_AGE;
  if (force || !fresh) {
    try {
      const all = await invoke<PriceLeague[]>("price_leagues");
      prices.leagues = all.filter((l) => !/early access/i.test(l.name));
      leaguesFetchedAt = Date.now();
    } catch (e) {
      if (!prices.leagues.length) throw e;
      debugLog(`prices: leagues refresh failed, keeping cached list: ${e}`);
    }
  }
  return prices.leagues;
}

/** The current softcore trade league: the first one poe.ninja actively follows ("": not known). */
export function currentLeague(leagues: PriceLeague[]): string {
  return (leagues.find((l) => !l.hardcore && l.indexed) ?? leagues.find((l) => !l.hardcore) ?? { name: "" }).name;
}

/** The league the settings point to; empty = the current softcore trade league. */
export async function resolveLeague(league: string, force = false): Promise<string> {
  const name = league || currentLeague(await loadLeagues(force));
  if (!name) throw new Error("poe.ninja lists no current league");
  return name;
}

/** After a failed refresh, how long before asking again: longer each time it fails, an hour at most. */
const RETRY_DELAYS = [2, 5, 15, 30, 60].map((minutes) => minutes * 60 * 1000);
const RETRY_KEY = "dabloonpoe-prices-retry";
/** The failed refresh waiting for its next try, shared by the app's windows and kept between launches. */
interface Retry {
  league: string;
  fails: number;
  at: number;
}
function loadRetry(league: string): Retry | null {
  try {
    const r = JSON.parse(localStorage.getItem(RETRY_KEY) ?? "null");
    return r?.league === league && Number.isFinite(r.fails) && Number.isFinite(r.at) ? r : null;
  } catch {
    return null;
  }
}
const retryDelay = (fails: number) => RETRY_DELAYS[Math.min(fails, RETRY_DELAYS.length) - 1] ?? RETRY_DELAYS[0]!;
const saveRetry = (league: string, fails: number) =>
  localStorage.setItem(RETRY_KEY, JSON.stringify({ league, fails, at: Date.now() + retryDelay(fails) } satisfies Retry));

let asked: Settings["prices"] | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Tries again on its own once the delay is over, with the settings of that moment. */
function retryIn(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void refreshPrices(asked);
  }, ms + 1000);
}
/** The league itself couldn't be found: nothing to attach a retry to but this window. */
let noLeague = { fails: 0, at: 0 };

/** What the categories received say, in the league's primary currency. */
function readOverviews(overviews: (Overview & { page?: string })[]): Pick<Snapshot, "values" | "units" | "primary"> & Required<Pick<Snapshot, "trends" | "pages">> {
  const pages: Record<string, string> = {};
  const values: Record<string, number> = {};
  const trends: Record<string, Trend> = {};
  const byId: Record<string, number> = {};
  for (const o of overviews) {
    const names = new Map((o.items ?? []).map((i) => [i.id, i.name]));
    for (const i of o.items ?? []) if (o.page && i.detailsId) pages[i.name] ??= `${o.page}/${i.detailsId}`;
    for (const line of o.lines ?? []) {
      if (!Number.isFinite(line.primaryValue) || line.primaryValue <= 0) continue;
      byId[line.id] ??= line.primaryValue;
      const name = names.get(line.id);
      if (name) values[name] = line.primaryValue;
      if (name && line.sparkline)
        trends[name] = { change: line.sparkline.totalChange ?? 0, days: line.sparkline.data ?? [], volume: line.volumePrimaryValue };
    }
  }
  // Every category repeats the rates: they do without the Currency one. "268 Exalted Orbs for one."
  const core = overviews.find((o) => o.core?.primary)?.core;
  const units: Snapshot["units"] = {};
  for (const u of PRICE_UNITS) {
    const rate = core?.rates?.[u.id];
    const value = byId[u.id] ?? (core?.primary === u.id ? 1 : rate && Number.isFinite(rate) && rate > 0 ? 1 / rate : undefined);
    if (value) units[u.id] = value;
  }
  return { values, units, trends, pages, primary: core?.primary };
}

const FETCH_CONCURRENCY = 4;

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  shouldStop?: () => boolean,
): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      if (shouldStop?.()) return;
      const index = next++;
      out[index] = await fn(items[index]!);
    }
  });
  await Promise.all(workers);
  return out;
}

let loading: Promise<void> | null = null;
let loadingKey: string | null = null;
let generation = 0;
/**
 * Fetches the prices if they are missing, older than an hour or for another league (or now: force).
 * What arrived is kept when a category fails, and that category alone is asked for again later. An
 * incomplete answer never takes the place of complete prices of the same league.
 */
export function refreshPrices(settings: Settings["prices"] | undefined, force = false): Promise<void> {
  asked = settings;
  if (!settings?.enabled) return Promise.resolve();
  const key = settings.league ?? "";
  if (loading && loadingKey === key) return loading;
  const mine = ++generation;
  loadingKey = key;
  loading = (async () => {
    let league = "";
    let fails = 0;
    try {
      adoptNewer();
      if (!force && noLeague.at > Date.now()) return;
      league = await resolveLeague(settings.league ?? "", force);
      noLeague = { fails: 0, at: 0 };
      if (mine !== generation) return;
      // Never show quotes from the previous league while this league is loading.
      if (prices.snapshot && prices.snapshot.league !== league) {
        prices.snapshot = null;
        localStorage.removeItem(STORAGE_KEY);
      }
      if (prices.exchange && prices.exchange.league !== league) {
        prices.exchange = null;
        localStorage.removeItem(EXCHANGE_STORAGE_KEY);
      }
      const uniquesNeedRefresh = (snap: Snapshot | null | undefined, nowMs: number): boolean => {
        if (!snap?.uniquesFetchedAt || nowMs - snap.uniquesFetchedAt >= MAX_AGE) return true;
        const entries = snap.uniques ? Object.values(snap.uniques) : [];
        return entries.length > 0 && !entries.some((q) => !!q.baseType);
      };
      const s = prices.snapshot;
      const fresh = !!s && Date.now() - s.fetchedAt < MAX_AGE;
      const complete = !!s && s.categories === CATEGORIES.length && !!s.trends && !!s.pages;
      if (!force && complete && fresh) {
        prices.failed = [];
        prices.error = "";
        if (uniquesNeedRefresh(s, Date.now())) {
          void refreshUniquePrices(league, mine);
        }
        if (!prices.exchange || prices.exchange.league !== league || !prices.exchange.volumes || !prices.exchange.unit_volumes || !prices.exchange.unit_stocks || !prices.exchange.low_rates || !prices.exchange.high_rates || Date.now() - (prices.exchange.fetchedAt ?? 0) >= MAX_AGE) {
          void refreshExchangeDigest(league, mine);
        }
        return;
      }
      const retry = loadRetry(league);
      fails = retry?.fails ?? 0;
      if (retry && !force) {
        if (retry.at > Date.now()) {
          if (!timer) retryIn(retry.at - Date.now());
          return;
        }
        // Taken by this window: another one doesn't send the same requests meanwhile.
        saveRetry(league, fails);
      }
      // Recent but incomplete: only what is missing.
      const partial = !!s && !complete && !!s.missing?.length;
      const wanted = partial && fresh && !force ? CATEGORIES.filter((c) => s.missing!.includes(c)) : CATEGORIES;
      const failures: string[] = [];
      const answers = await mapWithConcurrency(
        wanted,
        FETCH_CONCURRENCY,
        (category) =>
          invoke<Overview>("price_overview", { league, category }).then(
            (o) => [{ ...o, page: CATEGORY_PAGES[category] }],
            (e) => {
              debugLog(`prices: ${category} of ${league} failed: ${e}`);
              failures.push(category);
              return [];
            },
          ),
        () => mine !== generation,
      );
      const leagueUrl = (await loadLeagues(force && !!(settings.league ?? "")).catch(() => [] as PriceLeague[])).find((l) => l.name === league)?.url ?? s?.leagueUrl;
      if (mine !== generation) return;
      failures.sort();
      const got = readOverviews(answers.flat());
      if (!failures.length && !Object.keys(got.values).length && wanted === CATEGORIES) throw new Error("no prices for this league");
      const now = Date.now();
      // Completed or added to: the prices already there keep their age, the oldest one's.
      const merged = partial && (wanted !== CATEGORIES || failures.length > 0);
      const mixed = merged && !!s.primary && !!got.primary && s.primary !== got.primary;
      const missing = merged ? CATEGORIES.filter((c) => s.missing!.includes(c) && (failures.includes(c) || !wanted.includes(c))) : [...failures];
      const keep = mixed || (failures.length > 0 && ((!!s && !partial) || !Object.keys(got.values).length));
      if (!keep) {
        const preservedUniques = s && s.league === league && s.uniques ? { uniques: s.uniques, uniquesFetchedAt: s.uniquesFetchedAt } : {};
        prices.snapshot = {
          league, leagueUrl,
          fetchedAt: merged ? s.fetchedAt : now,
          ...(merged
            ? { values: { ...s.values, ...got.values }, units: { ...s.units, ...got.units }, trends: { ...s.trends, ...got.trends }, pages: { ...s.pages, ...got.pages }, primary: got.primary ?? s.primary }
            : got),
          ...preservedUniques,
          categories: CATEGORIES.length - missing.length,
          ...(missing.length ? { missing } : {}),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prices.snapshot));
        if (force || uniquesNeedRefresh(prices.snapshot, now)) {
          await refreshUniquePrices(league, mine);
        }
        if (force || !prices.exchange || prices.exchange.league !== league || !prices.exchange.volumes || !prices.exchange.unit_volumes || !prices.exchange.unit_stocks || !prices.exchange.low_rates || !prices.exchange.high_rates || now - (prices.exchange.fetchedAt ?? 0) >= MAX_AGE) {
          void refreshExchangeDigest(league, mine);
        }
      }
      prices.failed = failures;
      prices.error = failures.length ? `Incomplete prices for ${league}: ${failures.join(", ")}` : "";
      if (failures.length || mixed) {
        saveRetry(league, fails + 1);
        retryIn(retryDelay(fails + 1));
      } else {
        clearTimeout(timer);
        timer = undefined;
        localStorage.removeItem(RETRY_KEY);
      }
      const units = prices.snapshot?.units ?? {};
      debugLog(`prices: ${Object.keys(got.values).length} prices of ${league} fetched, ${failures.length} categories missing (1 div = ${units.divine ? (units.divine / (units.exalted ?? 1)).toFixed(1) : "?"} ex)`);
    } catch (e) {
      if (mine !== generation) return;
      prices.failed = [];
      prices.error = String(e);
      if (league) saveRetry(league, fails + 1);
      else noLeague = { fails: noLeague.fails + 1, at: Date.now() + retryDelay(noLeague.fails + 1) };
      retryIn(retryDelay(league ? fails + 1 : noLeague.fails));
      debugLog(`prices: failed: ${e}`);
    } finally {
      if (mine === generation) {
        loading = null;
        loadingKey = null;
      }
    }
  })();
  return loading;
}

/** Parses poe.ninja PoE2 unique item overviews into a name -> UniqueQuote map (prefers uncorrupted). */
export function readUniqueOverviews(overviews: (UniqueOverview & { page?: string })[]): Record<string, UniqueQuote> {
  const uncorrupted = new Map<string, { value: number; baseType?: string; listings: number; trend?: Trend; page?: string; count: number }>();
  const corrupted = new Map<string, { value: number; baseType?: string; listings: number; trend?: Trend; page?: string }>();
  for (const o of overviews) {
    for (const line of o.lines ?? []) {
      const name = line.name?.trim();
      const value = line.primaryValue;
      if (!name || typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
      const baseType = line.baseType?.trim() || undefined;
      const listings = typeof line.listingCount === "number" && Number.isFinite(line.listingCount) ? line.listingCount : 0;
      const rawSpark = line.sparkLine ?? line.sparkline;
      const trend: Trend | undefined = rawSpark
        ? { change: rawSpark.totalChange ?? 0, days: rawSpark.data ?? [] }
        : undefined;
      const page = o.page && line.detailsId ? `${o.page}/${line.detailsId}` : undefined;
      if (line.corrupted) {
        const cur = corrupted.get(name);
        if (!cur || listings > cur.listings || (listings === cur.listings && value < cur.value)) {
          corrupted.set(name, { value, baseType: baseType ?? cur?.baseType, listings, trend, page });
        }
      } else {
        const cur = uncorrupted.get(name);
        if (!cur) {
          uncorrupted.set(name, { value, baseType, listings, trend, page, count: 1 });
        } else {
          const better = listings > cur.listings || (listings === cur.listings && value < cur.value);
          uncorrupted.set(name, {
            value: better ? value : cur.value,
            baseType: better ? (baseType ?? cur.baseType) : (cur.baseType ?? baseType),
            listings: better ? listings : cur.listings,
            trend: better ? trend : cur.trend,
            page: better ? (page ?? cur.page) : (cur.page ?? page),
            count: cur.count + 1,
          });
        }
      }
    }
  }
  const out: Record<string, UniqueQuote> = {};
  const allNames = new Set([...uncorrupted.keys(), ...corrupted.keys()]);
  for (const name of allNames) {
    const clean = uncorrupted.get(name);
    const corr = corrupted.get(name);
    const baseType = clean?.baseType ?? corr?.baseType;
    if (clean) {
      out[name] = {
        value: clean.value,
        ...(baseType ? { baseType } : {}),
        ...(clean.listings > 0 ? { listings: clean.listings } : {}),
        ...(clean.trend ? { trend: clean.trend } : {}),
        ...(clean.page ? { page: clean.page } : {}),
        ...(clean.count > 1 ? { hasVariants: true } : {}),
        ...(corr ? { corruptedValue: corr.value, ...(corr.listings > 0 ? { corruptedListings: corr.listings } : {}) } : {}),
      };
    } else if (corr) {
      out[name] = {
        value: corr.value,
        ...(baseType ? { baseType } : {}),
        ...(corr.listings > 0 ? { listings: corr.listings } : {}),
        ...(corr.trend ? { trend: corr.trend } : {}),
        ...(corr.page ? { page: corr.page } : {}),
        corruptedValue: corr.value,
        ...(corr.listings > 0 ? { corruptedListings: corr.listings } : {}),
      };
    }
  }
  return out;
}

/** Best-effort background fetch of poe.ninja unique item overviews; never breaks currency prices. */
async function refreshUniquePrices(league: string, mine: number): Promise<void> {
  const answers = await mapWithConcurrency(
    UNIQUE_CATEGORIES,
    FETCH_CONCURRENCY,
    (category) =>
      invoke<UniqueOverview | undefined>("price_unique_overview", { league, category }).then(
        (o) => (o && Array.isArray(o.lines) ? [{ ...o, page: UNIQUE_CATEGORY_PAGES[category] }] : []),
        (e) => {
          debugLog(`prices: unique ${category} of ${league} failed: ${e}`);
          return [];
        },
      ),
    () => mine !== generation,
  );
  if (mine !== generation) return;
  const uniques = readUniqueOverviews(answers.flat());
  const count = Object.keys(uniques).length;
  if (!count || !prices.snapshot || prices.snapshot.league !== league) return;
  prices.snapshot = { ...prices.snapshot, uniques, uniquesFetchedAt: Date.now() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(prices.snapshot));
  debugLog(`prices: ${count} unique item estimates of ${league} fetched`);
}

let exchangeLoading: Promise<void> | null = null;
/** Best-effort hourly fetch of GGG's public Currency Exchange digest; never breaks poe.ninja prices. */
async function refreshExchangeDigest(league: string, mine: number): Promise<void> {
  if (exchangeLoading) return exchangeLoading;
  exchangeLoading = (async () => {
    try {
      const got = await invoke<ExchangeDigest | undefined>("price_exchange_digest", { league });
      if (mine !== generation) return;
      if (!got || typeof got.hour !== "number" || !got.rates || typeof got.rates !== "object") return;
      const digest: ExchangeDigest = { ...got, fetchedAt: Date.now() };
      prices.exchange = digest;
      localStorage.setItem(EXCHANGE_STORAGE_KEY, JSON.stringify(digest));
      debugLog(`prices: ${Object.keys(digest.rates).length} GGG exchange items of ${league} fetched (hour ${digest.hour})`);
    } catch (e) {
      debugLog(`prices: GGG exchange digest of ${league} failed: ${e}`);
    } finally {
      exchangeLoading = null;
    }
  })();
  return exchangeLoading;
}

/** Cached poe.ninja estimate for a unique item name (undefined if not tracked or league mismatch). */
export function uniqueQuote(name: string | undefined, league?: string): UniqueQuote | undefined {
  if (!name) return undefined;
  const s = prices.snapshot;
  if (!s?.uniques || (league && s.league !== league)) return undefined;
  return s.uniques[name];
}

/** All tracked uniques matching a base type (e.g. "Heavy Belt"), sorted highest value first. */
export function uniquesByBase(baseType: string | undefined, league?: string): Array<{ name: string; quote: UniqueQuote }> {
  const needle = baseType?.trim().toLowerCase();
  if (!needle) return [];
  const s = prices.snapshot;
  if (!s?.uniques || (league && s.league !== league)) return [];
  const matches: Array<{ name: string; quote: UniqueQuote }> = [];
  for (const [name, quote] of Object.entries(s.uniques)) {
    if (quote.baseType?.trim().toLowerCase() === needle) matches.push({ name, quote });
  }
  return matches.sort((a, b) => b.quote.value - a.quote.value || a.name.localeCompare(b.name));
}

/** The unique item's page on poe.ninja, in the prices' league (undefined: no known page). */
export function uniqueNinjaUrl(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const s = prices.snapshot;
  const page = s?.uniques?.[name]?.page;
  return s?.leagueUrl && page ? `https://poe.ninja/poe2/economy/${s.leagueUrl}/${page}` : undefined;
}

/** The item's page on poe.ninja, in the prices' league (undefined: no known page). */
export function ninjaUrl(name: string): string | undefined {
  const s = prices.snapshot;
  const page = s?.pages?.[name];
  return s?.leagueUrl && page ? `https://poe.ninja/poe2/economy/${s.leagueUrl}/${page}` : undefined;
}

/** "0.17 ex · 0.03 div": the price of an item (English name) in the chosen units, or "" (count: a stack). */
export function priceLabel(name: string, units: string[], count = 1): string {
  const s = prices.snapshot;
  const value = s?.values[name];
  if (!s || value === undefined || !Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(count) || count <= 0) return "";
  return PRICE_UNITS.filter((u) => units.includes(u.id) && Number.isFinite(s.units[u.id]) && s.units[u.id]! > 0)
    .map((u) => `${formatPrice((value * count) / s.units[u.id]!)} ${u.short}`)
    .join(" · ");
}

export function formatPrice(v: number): string {
  if (v >= 100) return String(Math.round(v));
  if (v >= 10) return v.toFixed(1).replace(/\.0$/, "");
  if (v >= 1) return v.toFixed(2).replace(/\.?0+$/, "");
  return v.toPrecision(2).replace(/\.?0+$/, "");
}

/** "722 ex": an amount of the league's primary currency, in the first of the chosen units. */
export function valueLabel(value: number, units: string[]): string {
  const s = prices.snapshot;
  if (!Number.isFinite(value) || value <= 0) return "";
  const u = PRICE_UNITS.find((x) => units.includes(x.id) && Number.isFinite(s?.units[x.id]) && s!.units[x.id]! > 0);
  return s && u ? `${formatPrice(value / s.units[u.id]!)} ${u.short}` : "";
}
