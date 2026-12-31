#!/usr/bin/env node
/**
 * Offline maintainer script to refresh `src/data/stat-presets.json` ("Market Value (League Meta)")
 * using L2-regularized Ridge regression on `log(price)` across GGG's official PoE2 Trade2 API
 * (or offline from a saved Trade2 snapshot via `--from-snapshot`).
 *
 * Usage:
 *   node scripts/update-meta-weights.mjs [--league "Conquerors of Wraeclast"] [--high-min 100]
 *     [--sample-size 50] [--delay-ms 2000] [--divine-rate 120]
 *     [--from-snapshot meta-snapshot.json] [--save-snapshot meta-snapshot.json]
 *     [--snapshot-only] [--summary-out meta-summary.md] [--dry-run]
 *
 * Samples the newest listings first (`indexed: desc`, with automatic fallback to `price: asc`)
 * at >= 2 Divine (falling back to >= 1 Divine, then >= 40 Exalted on Day 1-2) vs. a 3-20 Exalted
 * mid-price band (up to 50 items/band). Applies seller deduplication, `indexed` staleness decay,
 * roll-quality weighting, and Ridge regression with `ilvl` + `extraSockets` control covariates.
 * Preserves curated baseline entries as a safe floor while allowing previously auto-promoted
 * stats to cool off on fresh runs.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_CURRENCY_RATES,
  RANK_ORDER,
  buildModRangeIndex,
  computeGlobalRidgeRanks,
  createRateLimiter,
  discoverTradeSynergyPairs,
  extractSnapshotEntry,
  knownModKeys,
  scoreRidgeLogPrice,
} from "./meta-weights-lib.mjs";
import { analyzeNinjaBuilds, applyLiveArchetypeShares, blendTradeAndNinjaSlot } from "./poe-ninja-builds-lib.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRESETS_PATH = path.join(ROOT, "src", "data", "stat-presets.json");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");

const DEFAULT_SAMPLE_SIZE = 50;
const MIN_BAND_ITEMS = 8;
const RIDGE_LAMBDA = 8.0;

const CATEGORIES = [
  { tradeType: "armour.boots", itemClass: "Boots" },
  { tradeType: "armour.chest", itemClass: "Body Armours" },
  { tradeType: "armour.helmet", itemClass: "Helmets" },
  { tradeType: "armour.gloves", itemClass: "Gloves" },
  { tradeType: "armour.focus", itemClass: "Foci" },
  { tradeType: "armour.shield", itemClass: "Shields" },
  { tradeType: "armour.buckler", itemClass: "Bucklers" },
  { tradeType: "accessory.amulet", itemClass: "Amulets" },
  { tradeType: "accessory.ring", itemClass: "Rings" },
  { tradeType: "accessory.belt", itemClass: "Belts" },
  { tradeType: "weapon.bow", itemClass: "Bows" },
  { tradeType: "weapon.crossbow", itemClass: "Crossbows" },
  { tradeType: "weapon.dagger", itemClass: "Daggers" },
  { tradeType: "weapon.warstaff", itemClass: "Quarterstaves" },
  { tradeType: "weapon.spear", itemClass: "Spears" },
  { tradeType: "weapon.onemace", itemClass: "One Hand Maces" },
  { tradeType: "weapon.twomace", itemClass: "Two Hand Maces" },
  { tradeType: "weapon.talisman", itemClass: "Talismans" },
  { tradeType: "weapon.wand", itemClass: "Wands" },
  { tradeType: "weapon.staff", itemClass: "Staves" },
  { tradeType: "weapon.sceptre", itemClass: "Sceptres" },
  { tradeType: "armour.quiver", itemClass: "Quivers" },
  { tradeType: "jewel", itemClass: "Jewels" },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = {
    league: "",
    highMin: 0,
    delayMs: 2000,
    sampleSize: DEFAULT_SAMPLE_SIZE,
    divineRate: DEFAULT_CURRENCY_RATES.divine,
    explicitDivineRate: false,
    fromSnapshot: "",
    ninjaSnapshot: "",
    saveSnapshot: "",
    snapshotOnly: false,
    summaryOut: "",
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--league" && argv[i + 1]) args.league = argv[++i];
    else if (a === "--high-min" && argv[i + 1]) args.highMin = Number(argv[++i]) || 0;
    else if (a === "--delay-ms" && argv[i + 1]) args.delayMs = Math.max(500, Number(argv[++i]) || 2000);
    else if (a === "--sample-size" && argv[i + 1]) args.sampleSize = Math.max(10, Math.min(100, Number(argv[++i]) || DEFAULT_SAMPLE_SIZE));
    else if (a === "--divine-rate" && argv[i + 1]) {
      args.divineRate = Math.max(1, Number(argv[++i]) || DEFAULT_CURRENCY_RATES.divine);
      args.explicitDivineRate = true;
    } else if (a === "--from-snapshot" && argv[i + 1]) args.fromSnapshot = argv[++i];
    else if (a === "--ninja-snapshot" && argv[i + 1]) args.ninjaSnapshot = argv[++i];
    else if (a === "--save-snapshot" && argv[i + 1]) args.saveSnapshot = argv[++i];
    else if (a === "--snapshot-only") args.snapshotOnly = true;
    else if (a === "--summary-out" && argv[i + 1]) args.summaryOut = argv[++i];
    else if (a === "--dry-run") args.dryRun = true;
  }
  return args;
}

const MAX_429_RETRIES = 6;
const MAX_TRANSIENT_RETRIES = 2;
const rateLimiter = createRateLimiter();
const stats = { rateLimitHits: 0, transientRetries: 0, waitMsByBucket: {} };
let supportsIndexedDesc = true;

async function fetchJson(url, options = {}, bucket = "default", fallbackDelayMs = 2000) {
  let rateLimitAttempts = 0;
  let transientAttempts = 0;

  while (true) {
    const waitMs = rateLimiter.getWaitMs(bucket);
    if (waitMs > 0) {
      stats.waitMsByBucket[bucket] = (stats.waitMsByBucket[bucket] || 0) + waitMs;
      await sleep(waitMs);
    }
    rateLimiter.recordRequest(bucket);

    let res;
    try {
      res = await fetch(url, {
        ...options,
        signal: options.signal ?? AbortSignal.timeout(30_000),
        headers: {
          "User-Agent": GGG_USER_AGENT,
          Accept: "application/json",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
      });
    } catch (err) {
      if (transientAttempts < MAX_TRANSIENT_RETRIES) {
        const backoffMs = (transientAttempts + 1) * 2500;
        transientAttempts += 1;
        stats.transientRetries += 1;
        console.warn(`Network error on ${bucket} (${err.message}), retrying in ${(backoffMs / 1000).toFixed(1)}s...`);
        await sleep(backoffMs);
        continue;
      }
      throw err;
    }

    if (res.status === 429) {
      stats.rateLimitHits += 1;
      const sleepMs = rateLimiter.learnFromHeaders(bucket, res.headers, Date.now(), {
        is429: true,
        retryAttempt: rateLimitAttempts,
      });
      if (rateLimitAttempts >= MAX_429_RETRIES) {
        const err = new Error(`HTTP 429 on ${bucket} after ${MAX_429_RETRIES} retries for ${url}`);
        err.status = 429;
        throw err;
      }
      rateLimitAttempts += 1;
      console.warn(
        `Rate limited (429) on ${bucket} (attempt ${rateLimitAttempts}/${MAX_429_RETRIES}), sleeping ${Math.ceil(sleepMs / 1000)}s...`,
      );
      continue;
    }

    rateLimiter.learnFromHeaders(bucket, res.headers, Date.now(), { fallbackMs: fallbackDelayMs });

    if (res.status >= 500 && res.status <= 504 && transientAttempts < MAX_TRANSIENT_RETRIES) {
      const backoffMs = (transientAttempts + 1) * 2500;
      transientAttempts += 1;
      stats.transientRetries += 1;
      console.warn(`HTTP ${res.status} on ${bucket}, retrying in ${(backoffMs / 1000).toFixed(1)}s...`);
      await sleep(backoffMs);
      continue;
    }

    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} for ${url}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }
}

async function resolveLeague(explicit, delayMs) {
  if (explicit) return explicit;
  const data = await fetchJson("https://www.pathofexile.com/api/trade2/data/leagues", {}, "meta", delayMs);
  const leagues = (data.result || []).filter((l) => l.realm === "poe2");
  const softcore = leagues.find((l) => !/hardcore|ssf|standard/i.test(l.id));
  return softcore?.id || leagues[0]?.id || "Standard";
}

/**
 * Fetches live Divine & Chaos rates (in Exalted Orbs) from poe.ninja's public PoE2 economy exchange API.
 * Returns null on failure so the script gracefully falls back to DEFAULT_CURRENCY_RATES.
 */
async function fetchLiveCurrencyRates(league) {
  try {
    const url = `https://poe.ninja/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=Currency`;
    const data = await fetchJson(url, { signal: AbortSignal.timeout(15_000) }, "ninja", 500);
    const primary = String(data?.core?.primary || "").toLowerCase();
    const rates = data?.core?.rates || {};
    const toPrimary = (cur) => (primary === cur ? 1 : rates[cur] > 0 ? 1 / rates[cur] : null);
    const divP = toPrimary("divine");
    const exP = toPrimary("exalted");
    const chaosP = toPrimary("chaos");
    if (!divP || !exP) return null;
    const divineEx = Math.round((divP / exP) * 10) / 10;
    const chaosEx = chaosP ? Math.round((chaosP / exP) * 100) / 100 : null;
    if (!Number.isFinite(divineEx) || divineEx < 5) return null;
    return {
      divine: divineEx,
      div: divineEx,
      ...(chaosEx && Number.isFinite(chaosEx) && chaosEx > 0 ? { chaos: chaosEx } : {}),
    };
  } catch {
    return null;
  }
}

async function searchBand(league, tradeType, minPrice, maxPrice, currency, sort, delayMs) {
  const query = {
    query: {
      status: { option: "securable" },
      filters: {
        type_filters: { filters: { category: { option: tradeType }, rarity: { option: "rare" } } },
        trade_filters: {
          filters: {
            price: {
              option: currency,
              ...(minPrice != null ? { min: minPrice } : {}),
              ...(maxPrice != null ? { max: maxPrice } : {}),
            },
          },
        },
      },
    },
    sort,
  };
  return fetchJson(
    `https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`,
    {
      method: "POST",
      body: JSON.stringify(query),
    },
    "search",
    delayMs,
  );
}

/** Runs only the `search` bucket call(s) and returns `{ searchId, ids }` or `null` if too sparse. */
async function findBandIds(league, cat, minPrice, maxPrice, currency, opts, minRequired = 0) {
  let search;
  if (supportsIndexedDesc) {
    try {
      // Sample newest listings first to capture freshly posted high-value items before sniping.
      search = await searchBand(league, cat.tradeType, minPrice, maxPrice, currency, { indexed: "desc" }, opts.delayMs);
    } catch (err) {
      if (err.status === 400) {
        console.warn(`  indexed:desc rejected for ${cat.tradeType}, remembering fallback to price:asc`);
        supportsIndexedDesc = false;
        search = await searchBand(league, cat.tradeType, minPrice, maxPrice, currency, { price: "asc" }, opts.delayMs);
      } else {
        throw err;
      }
    }
  } else {
    search = await searchBand(league, cat.tradeType, minPrice, maxPrice, currency, { price: "asc" }, opts.delayMs);
  }
  const ids = (search.result || []).slice(0, opts.sampleSize);
  // Skip fetching when a fallback band is guaranteed to replace this sparse result.
  if (!ids.length || ids.length < minRequired) return null;
  return { searchId: search.id, ids };
}

/** Runs only the `fetch` bucket chunk calls for a previously discovered search result. */
async function fetchBandEntries(searchId, ids, cat, band, opts) {
  const entries = [];
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10).join(",");
    const fetched = await fetchJson(
      `https://www.pathofexile.com/api/trade2/fetch/${chunk}?query=${searchId}&realm=poe2`,
      {},
      "fetch",
      Math.min(opts.delayMs, 1500),
    );
    for (const rawEntry of fetched.result || []) {
      const normalized = extractSnapshotEntry(rawEntry, cat.itemClass, band, opts.currencyRates);
      if (normalized) entries.push(normalized);
    }
  }
  return entries;
}

/** Strips previously auto-promoted keys so stale meta stats can cool off on fresh runs. */
function stripAutoPromoted(map, prevAuto) {
  const base = { ...(map || {}) };
  for (const [k, prevBaseline] of Object.entries(prevAuto || {})) {
    if (prevBaseline === null) delete base[k];
    else base[k] = prevBaseline;
  }
  return base;
}

function buildSummaryMarkdown({
  league,
  totalHighItems,
  totalMidItems,
  perSlotPromotions,
  globalPromotions,
  currencyRates,
  archetypes,
  tradeSynergySlots,
}) {
  const topArch = (archetypes || [])
    .slice(0, 5)
    .map((a) => `${a.name} (${Math.round((a.share || 0) * 1000) / 10}%)`)
    .join(", ");
  const lines = [
    `### League Meta Weights Summary (${league})`,
    "",
    `- **Scorer:** Ridge regression on \`log(price)\` (\`lambda = ${RIDGE_LAMBDA}\`, \`ilvl\` + \`extraSockets\` controls, seller dedup, \`indexed\` decay, roll-quality weighting)`,
    `- **Sampled:** ${totalHighItems} high / ${totalMidItems} mid listings across ${perSlotPromotions.length} active slots${currencyRates?.divine ? ` (\`1 Div = ${currencyRates.divine} Ex\`)` : ""}`,
    `- **Global promotions:** ${globalPromotions.length}${tradeSynergySlots ? ` · **Trade2 synergy slots:** ${tradeSynergySlots}` : ""}`,
    ...(topArch ? [`- **Top meta archetypes:** ${topArch}`] : []),
    "",
  ];
  if (globalPromotions.length) {
    lines.push("**Global Auto-Promotions:** " + globalPromotions.map((p) => `\`${p.rank}\` ${p.key}`).join(", "));
    lines.push("");
  }
  lines.push("| Item Class | High / Mid | Auto-Promoted Stats |");
  lines.push("|---|---:|---|");
  for (const slot of perSlotPromotions) {
    const list = slot.promoted.slice(0, 6).map((p) => `\`${p.rank}\` ${p.key}`).join(", ");
    const suffix = slot.promoted.length > 6 ? ` (+${slot.promoted.length - 6} more)` : "";
    lines.push(`| ${slot.itemClass} | ${slot.high} / ${slot.mid} | ${list ? `${list}${suffix}` : "—"} |`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const current = JSON.parse(fs.readFileSync(PRESETS_PATH, "utf8"));
  const modData = JSON.parse(fs.readFileSync(MOD_DATA_PATH, "utf8"));

  const prevAutoGlobal = current.autoPromoted?.global || {};
  const prevAutoByClass = current.autoPromoted?.byClass || {};

  // Strip previous auto-promotions before collecting curated baseline keys so stale auto-promotions don't self-perpetuate.
  const curatedBaseline = {
    global: stripAutoPromoted(current.global, prevAutoGlobal),
    byClass: Object.fromEntries(
      Object.entries(current.byClass || {}).map(([cls, map]) => [cls, stripAutoPromoted(map, prevAutoByClass[cls])]),
    ),
  };
  const knownKeys = knownModKeys(modData, curatedBaseline);
  const rangeIndex = buildModRangeIndex(modData);
  const currencyRates = {
    ...DEFAULT_CURRENCY_RATES,
    divine: args.divineRate,
    div: args.divineRate,
  };

  let league = args.league;
  let nowMs = Date.now();
  let snapshotCategories = {};

  if (args.fromSnapshot) {
    const snap = JSON.parse(fs.readFileSync(args.fromSnapshot, "utf8"));
    league = args.league || snap.league || current.league || "Standard";
    nowMs = snap.capturedAt ? Date.parse(snap.capturedAt) || Date.now() : Date.now();
    if (!args.explicitDivineRate && snap.currencyRates?.divine) {
      Object.assign(currencyRates, snap.currencyRates);
    }
    snapshotCategories = snap.categories || {};
    console.log(
      `Loaded Trade2 snapshot from ${args.fromSnapshot} (league=${league}, slots=${Object.keys(snapshotCategories).length}, divine=${currencyRates.divine}ex)...`,
    );
  } else {
    const samplingStartedAt = Date.now();
    league = await resolveLeague(args.league, args.delayMs);
    if (!args.explicitDivineRate) {
      const liveRates = await fetchLiveCurrencyRates(league);
      if (liveRates) {
        Object.assign(currencyRates, liveRates);
        console.log(
          `Loaded live poe.ninja currency rates for ${league} (divine=${currencyRates.divine}ex${currencyRates.chaos ? `, chaos=${currencyRates.chaos}ex` : ""}).`,
        );
      }
    }
    console.log(
      `Sampling PoE2 league: ${league} (sample=${args.sampleSize}/band, delay=${args.delayMs}ms, divine=${currencyRates.divine}ex, pipelined search+fetch)...`,
    );
    const sampleOpts = { delayMs: args.delayMs, sampleSize: args.sampleSize, currencyRates };

    const writeCheckpoint = () => {
      if (!args.saveSnapshot) return;
      const snapshot = {
        version: 1,
        league,
        capturedAt: new Date(nowMs).toISOString(),
        sampleSize: args.sampleSize,
        currencyRates,
        categories: snapshotCategories,
      };
      fs.writeFileSync(args.saveSnapshot, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    };

    // 2-lane producer/consumer with backpressure: `search` and `fetch` have independent GGG
    // rate-limit buckets, while capping the queue at 2 slots ensures searchIds stay fresh (<3 min).
    const MAX_QUEUED_SLOTS = 2;
    const fetchQueue = [];
    let searchesDone = false;
    let wakeConsumer = null;
    let wakeProducer = null;
    const notifyConsumer = () => {
      if (wakeConsumer) {
        const fn = wakeConsumer;
        wakeConsumer = null;
        fn();
      }
    };
    const notifyProducer = () => {
      if (wakeProducer) {
        const fn = wakeProducer;
        wakeProducer = null;
        fn();
      }
    };

    const searchProducer = (async () => {
      for (const cat of CATEGORIES) {
        while (fetchQueue.length >= MAX_QUEUED_SLOTS) {
          await new Promise((resolve) => {
            wakeProducer = resolve;
          });
        }
        try {
          let highSearch = null;
          if (args.highMin > 0) {
            highSearch = await findBandIds(league, cat, args.highMin, null, "exalted", sampleOpts);
          } else {
            // Prefer >= 2 Divine to avoid noisy 1-Div floor listings, with graceful early-league fallbacks.
            highSearch = await findBandIds(league, cat, 2, null, "divine", sampleOpts, MIN_BAND_ITEMS);
            if (!highSearch) {
              highSearch = await findBandIds(league, cat, 1, null, "divine", sampleOpts, 5);
            }
            if (!highSearch) {
              highSearch = await findBandIds(league, cat, 40, null, "exalted", sampleOpts);
            }
          }
          const midSearch = await findBandIds(league, cat, 3, 20, "exalted", sampleOpts);
          fetchQueue.push({ cat, highSearch, midSearch, queuedAt: Date.now() });
          notifyConsumer();
        } catch (err) {
          console.warn(`  Skipping ${cat.itemClass} (search): ${err.message}`);
        }
      }
      searchesDone = true;
      notifyConsumer();
    })();

    const fetchConsumer = (async () => {
      while (true) {
        if (!fetchQueue.length) {
          if (searchesDone) break;
          await new Promise((resolve) => {
            wakeConsumer = resolve;
          });
          continue;
        }
        const job = fetchQueue.shift();
        notifyProducer();
        const slotStart = Date.now();
        try {
          const highItems = job.highSearch
            ? await fetchBandEntries(job.highSearch.searchId, job.highSearch.ids, job.cat, "high", sampleOpts)
            : [];
          const midItems = job.midSearch
            ? await fetchBandEntries(job.midSearch.searchId, job.midSearch.ids, job.cat, "mid", sampleOpts)
            : [];
          const slotSec = Math.round((Date.now() - slotStart) / 1000);
          console.log(`  ${job.cat.itemClass}: ${highItems.length} high, ${midItems.length} mid (${slotSec}s fetch)`);
          if (highItems.length || midItems.length) {
            snapshotCategories[job.cat.itemClass] = [...highItems, ...midItems];
            writeCheckpoint();
          }
        } catch (err) {
          console.warn(`  Skipping ${job.cat.itemClass} (fetch): ${err.message}`);
        }
      }
    })();

    await Promise.all([searchProducer, fetchConsumer]);
    const elapsedSec = Math.round((Date.now() - samplingStartedAt) / 1000);
    const waitSummary = Object.entries(stats.waitMsByBucket)
      .map(([k, ms]) => `${k}=${Math.round(ms / 1000)}s`)
      .join(", ");
    console.log(
      `Sampling finished in ${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s (429s: ${stats.rateLimitHits}, transient retries: ${stats.transientRetries}${waitSummary ? `, waits: ${waitSummary}` : ""}).`,
    );
    if (Object.keys(snapshotCategories).length === 0) {
      throw new Error("Trade2 sampling produced 0 categories; aborting so empty weights are not published.");
    }
  }

  let ninjaAnalysis = null;
  let ninjaCharCount = 0;
  let ninjaClassShares = null;
  if (args.ninjaSnapshot) {
    if (fs.existsSync(args.ninjaSnapshot)) {
      const ninjaSnap = JSON.parse(fs.readFileSync(args.ninjaSnapshot, "utf8"));
      ninjaCharCount = Array.isArray(ninjaSnap.characters) ? ninjaSnap.characters.length : 0;
      if (ninjaSnap.classShares && Object.keys(ninjaSnap.classShares).length > 0) {
        ninjaClassShares = ninjaSnap.classShares;
        console.log(
          `Loaded poe.ninja build-index-state classShares (${Object.keys(ninjaClassShares).length} ascendancies).`,
        );
      }
      if (ninjaCharCount > 0) {
        ninjaAnalysis = analyzeNinjaBuilds(ninjaSnap.characters, knownKeys, rangeIndex);
        console.log(
          `Loaded poe.ninja builds snapshot (${ninjaCharCount} chars, ${ninjaAnalysis.archetypes.length} archetypes, ${ninjaAnalysis.perSlotAdoption.size} slots).`,
        );
      }
    } else {
      console.warn(`poe.ninja snapshot not found at ${args.ninjaSnapshot}, continuing with Trade2 only.`);
    }
  }

  let totalHighItems = 0;
  let totalMidItems = 0;
  const nextByClass = structuredClone(current.byClass || {});
  const nextAutoByClass = {};
  const perSlotRidge = {};
  const perSlotPromotions = [];

  for (const cat of CATEGORIES) {
    const entries = snapshotCategories[cat.itemClass] || [];
    const highCount = entries.filter((e) => e.band === "high").length;
    const midCount = entries.filter((e) => e.band === "mid").length;
    const hasTradeSlot = highCount >= MIN_BAND_ITEMS && midCount >= MIN_BAND_ITEMS;
    const ninjaSlot = ninjaAnalysis?.perSlotAdoption?.get(cat.itemClass) || null;

    if (!hasTradeSlot && !ninjaSlot) {
      if (prevAutoByClass[cat.itemClass]) nextAutoByClass[cat.itemClass] = prevAutoByClass[cat.itemClass];
      continue;
    }

    let ridgeResults = null;
    if (hasTradeSlot) {
      totalHighItems += highCount;
      totalMidItems += midCount;
      ridgeResults = scoreRidgeLogPrice(entries, knownKeys, rangeIndex, {
        nowMs,
        lambda: RIDGE_LAMBDA,
      });
      perSlotRidge[cat.itemClass] = ridgeResults;
    }

    const slotResults = ninjaSlot ? blendTradeAndNinjaSlot(ridgeResults, ninjaSlot) : ridgeResults;
    if (!slotResults) continue;

    const classMap = stripAutoPromoted(nextByClass[cat.itemClass], prevAutoByClass[cat.itemClass]);
    const classAuto = {};
    const promotedList = [];

    const ranked = [...slotResults.entries()]
      .filter(([, v]) => v.rank != null)
      .sort((a, b) => (RANK_ORDER[b[1].rank] - RANK_ORDER[a[1].rank]) || (b[1].score - a[1].score));

    for (const [k, info] of ranked) {
      const rk = info.rank;
      const effectiveBase = classMap[k] ?? curatedBaseline.global[k];
      if (!effectiveBase || RANK_ORDER[rk] > RANK_ORDER[effectiveBase]) {
        classAuto[k] = classMap[k] ?? null;
        classMap[k] = rk;
        promotedList.push({ key: k, rank: rk, score: info.score });
      }
    }
    if (Object.keys(classMap).length) nextByClass[cat.itemClass] = classMap;
    if (Object.keys(classAuto).length) nextAutoByClass[cat.itemClass] = classAuto;
    perSlotPromotions.push({ itemClass: cat.itemClass, high: highCount, mid: midCount, promoted: promotedList });
  }

  if (args.saveSnapshot) {
    const snapshot = {
      version: 1,
      league,
      capturedAt: new Date(nowMs).toISOString(),
      sampleSize: args.sampleSize,
      currencyRates,
      categories: snapshotCategories,
    };
    fs.writeFileSync(args.saveSnapshot, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    console.log(
      `Saved Trade2 snapshot to ${args.saveSnapshot} (${Object.keys(snapshotCategories).length} slots, ${totalHighItems} high / ${totalMidItems} mid items).`,
    );
  }

  if (args.snapshotOnly) {
    return;
  }

  let nextGlobal = { ...(current.global || {}) };
  const nextAutoGlobal = {};
  const globalPromotions = [];

  if (totalHighItems >= 40 && totalMidItems >= 40) {
    nextGlobal = stripAutoPromoted(nextGlobal, prevAutoGlobal);
    const globalRidge = computeGlobalRidgeRanks(perSlotRidge, { minSlots: 2 });
    const rankedGlobal = [...globalRidge.entries()]
      .filter(([, v]) => v.rank != null)
      .sort((a, b) => (RANK_ORDER[b[1].rank] - RANK_ORDER[a[1].rank]) || (b[1].score - a[1].score));

    for (const [k, info] of rankedGlobal) {
      const rk = info.rank;
      if (!nextGlobal[k] || RANK_ORDER[rk] > RANK_ORDER[nextGlobal[k]]) {
        nextAutoGlobal[k] = nextGlobal[k] ?? null;
        nextGlobal[k] = rk;
        globalPromotions.push({ key: k, rank: rk, score: info.score });
      }
    }
  } else {
    Object.assign(nextAutoGlobal, prevAutoGlobal);
  }

  // Ensure no per-slot auto-promotion shadows or downgrades a higher/equal final global rank.
  for (const [cls, autoMap] of Object.entries(nextAutoByClass)) {
    const classMap = nextByClass[cls];
    if (!classMap) continue;
    for (const [k, prevBaseline] of Object.entries(autoMap)) {
      const globalRank = nextGlobal[k];
      const slotRank = classMap[k];
      if (globalRank && slotRank && RANK_ORDER[slotRank] <= RANK_ORDER[globalRank]) {
        if (prevBaseline === null) delete classMap[k];
        else classMap[k] = prevBaseline;
        delete autoMap[k];
      }
    }
    if (!Object.keys(autoMap).length) delete nextAutoByClass[cls];
  }

  const baseArchetypes = ninjaAnalysis?.archetypes?.length ? ninjaAnalysis.archetypes : current.archetypes;
  const nextArchetypes = ninjaClassShares ? applyLiveArchetypeShares(baseArchetypes, ninjaClassShares) : baseArchetypes;
  const tradeSynergyPairs = discoverTradeSynergyPairs(snapshotCategories, knownKeys);
  const nextSynergyPairs =
    ninjaAnalysis && Object.keys(ninjaAnalysis.synergyPairs || {}).length > 0
      ? ninjaAnalysis.synergyPairs
      : Object.keys(tradeSynergyPairs).length > 0
        ? { ...(current.synergyPairs || {}), ...tradeSynergyPairs }
        : current.synergyPairs;

  const hasAuto = Object.keys(nextAutoGlobal).length > 0 || Object.keys(nextAutoByClass).length > 0;
  const hasNinja = ninjaCharCount > 0 || Boolean(ninjaClassShares);
  const nextSource =
    totalHighItems >= 40 && hasNinja
      ? "trade2-ridge+poe-ninja"
      : totalHighItems >= 40
        ? "trade2-ridge"
        : hasNinja
          ? "poe-ninja-builds"
          : current.source || "curated-baseline";

  const updated = {
    version: current.version || 1,
    league,
    updatedAt: new Date().toISOString(),
    source: nextSource,
    global: nextGlobal,
    byClass: nextByClass,
    ...(hasAuto ? { autoPromoted: { global: nextAutoGlobal, byClass: nextAutoByClass } } : {}),
    ...(nextArchetypes?.length ? { archetypes: nextArchetypes } : {}),
    ...(nextSynergyPairs && Object.keys(nextSynergyPairs).length ? { synergyPairs: nextSynergyPairs } : {}),
  };

  if (args.summaryOut) {
    const md = buildSummaryMarkdown({
      league,
      totalHighItems,
      totalMidItems,
      perSlotPromotions,
      globalPromotions,
      currencyRates,
      archetypes: nextArchetypes,
      tradeSynergySlots: Object.keys(tradeSynergyPairs).length,
    });
    fs.writeFileSync(args.summaryOut, md, "utf8");
    console.log(`Wrote refresh summary to ${args.summaryOut}`);
  }

  if (args.dryRun) {
    console.log(JSON.stringify(updated, null, 2).slice(0, 1500));
    return;
  }
  fs.writeFileSync(PRESETS_PATH, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  console.log(
    `Updated ${PRESETS_PATH} (${Object.keys(nextGlobal).length} global rules, ${globalPromotions.length} global + ${perSlotPromotions.reduce((s, p) => s + p.promoted.length, 0)} per-class auto-promotions from ${totalHighItems} high / ${totalMidItems} mid items).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
