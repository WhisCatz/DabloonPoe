#!/usr/bin/env node
/**
 * Offline maintainer script to refresh `src/data/stat-presets.json` ("Market Value (League Meta)")
 * or capture a raw Trade2 snapshot for offline benchmarking (`scripts/benchmark-meta-weights.mjs`).
 *
 * Usage:
 *   node scripts/update-meta-weights.mjs [--league "Conquerors of Wraeclast"] [--high-min 100]
 *     [--sample-size 30] [--delay-ms 2500] [--divine-rate 120]
 *     [--save-snapshot meta-snapshot.json] [--snapshot-only] [--dry-run]
 *
 * Samples the newest listings first (`indexed: desc`, with automatic fallback to `price: asc`)
 * at >= 2 Divine (falling back to >= 1 Divine, then >= 40 Exalted on Day 1-2) vs. a 3-20 Exalted
 * mid-price band. Uses adaptive GGG rate-limit header pacing (`x-rate-limit-ip`) and preserves
 * curated baseline entries while allowing previously auto-promoted stats to cool off.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_CURRENCY_RATES,
  RANK_ORDER,
  extractSnapshotEntry,
  knownModKeys,
  parseRateLimitDelay,
  rankFromSignal,
  ruleKey,
} from "./meta-weights-lib.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRESETS_PATH = path.join(ROOT, "src", "data", "stat-presets.json");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");

const DEFAULT_SAMPLE_SIZE = 30;
const MIN_BAND_ITEMS = 8;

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
    delayMs: 2500,
    sampleSize: DEFAULT_SAMPLE_SIZE,
    divineRate: DEFAULT_CURRENCY_RATES.divine,
    saveSnapshot: "",
    snapshotOnly: false,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--league" && argv[i + 1]) args.league = argv[++i];
    else if (a === "--high-min" && argv[i + 1]) args.highMin = Number(argv[++i]) || 0;
    else if (a === "--delay-ms" && argv[i + 1]) args.delayMs = Math.max(500, Number(argv[++i]) || 2500);
    else if (a === "--sample-size" && argv[i + 1]) args.sampleSize = Math.max(10, Math.min(100, Number(argv[++i]) || DEFAULT_SAMPLE_SIZE));
    else if (a === "--divine-rate" && argv[i + 1]) args.divineRate = Math.max(1, Number(argv[++i]) || DEFAULT_CURRENCY_RATES.divine);
    else if (a === "--save-snapshot" && argv[i + 1]) args.saveSnapshot = argv[++i];
    else if (a === "--snapshot-only") args.snapshotOnly = true;
    else if (a === "--dry-run") args.dryRun = true;
  }
  return args;
}

const nextAllowedAt = new Map();

async function fetchJson(url, options = {}, bucket = "default", fallbackDelayMs = 2000) {
  const waitMs = (nextAllowedAt.get(bucket) || 0) - Date.now();
  if (waitMs > 0) await sleep(waitMs);

  const res = await fetch(url, {
    ...options,
    headers: {
      "User-Agent": GGG_USER_AGENT,
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after") || "15");
    console.warn(`Rate limited (429) on ${bucket}, sleeping ${retry + 2}s...`);
    nextAllowedAt.set(bucket, Date.now() + (retry + 2) * 1000);
    return fetchJson(url, options, bucket, fallbackDelayMs);
  }
  const adaptiveDelay = parseRateLimitDelay(res.headers, fallbackDelayMs);
  nextAllowedAt.set(bucket, Date.now() + adaptiveDelay);

  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function resolveLeague(explicit, delayMs) {
  if (explicit) return explicit;
  const data = await fetchJson("https://www.pathofexile.com/api/trade2/data/leagues", {}, "meta", delayMs);
  const leagues = (data.result || []).filter((l) => l.realm === "poe2");
  const softcore = leagues.find((l) => !/hardcore|ssf|standard/i.test(l.id));
  return softcore?.id || leagues[0]?.id || "Standard";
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

async function sampleBand(league, cat, band, minPrice, maxPrice, currency, opts) {
  let search;
  try {
    // Sample newest listings first to capture freshly posted high-value items before sniping.
    search = await searchBand(league, cat.tradeType, minPrice, maxPrice, currency, { indexed: "desc" }, opts.delayMs);
  } catch (err) {
    if (err.status === 400) {
      console.warn(`  indexed:desc rejected for ${cat.tradeType}, falling back to price:asc`);
      search = await searchBand(league, cat.tradeType, minPrice, maxPrice, currency, { price: "asc" }, opts.delayMs);
    } else {
      throw err;
    }
  }
  const ids = (search.result || []).slice(0, opts.sampleSize);
  if (!ids.length) return [];

  const entries = [];
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10).join(",");
    const fetched = await fetchJson(
      `https://www.pathofexile.com/api/trade2/fetch/${chunk}?query=${search.id}&realm=poe2`,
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

function countModKeys(entries, knownKeys) {
  const counts = new Map();
  for (const entry of entries) {
    const seen = new Set();
    for (const line of entry.mods || []) {
      const k = ruleKey(line);
      if (knownKeys.has(k) && !seen.has(k)) {
        seen.add(k);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
  }
  return counts;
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const current = JSON.parse(fs.readFileSync(PRESETS_PATH, "utf8"));
  const modData = JSON.parse(fs.readFileSync(MOD_DATA_PATH, "utf8"));
  const knownKeys = knownModKeys(modData);
  const currencyRates = {
    ...DEFAULT_CURRENCY_RATES,
    divine: args.divineRate,
    div: args.divineRate,
  };

  const league = await resolveLeague(args.league, args.delayMs);
  console.log(
    `Sampling PoE2 league: ${league} (sample=${args.sampleSize}/band, delay=${args.delayMs}ms, divine=${args.divineRate}ex)...`,
  );

  const prevAutoGlobal = current.autoPromoted?.global || {};
  const prevAutoByClass = current.autoPromoted?.byClass || {};
  const nextAutoGlobal = {};
  const nextAutoByClass = {};

  const globalHigh = new Map();
  const globalMid = new Map();
  let totalHighItems = 0;
  let totalMidItems = 0;
  const nextByClass = structuredClone(current.byClass || {});
  const snapshotCategories = {};
  const sampleOpts = { delayMs: args.delayMs, sampleSize: args.sampleSize, currencyRates };

  for (const cat of CATEGORIES) {
    try {
      let highItems;
      if (args.highMin > 0) {
        highItems = await sampleBand(league, cat, "high", args.highMin, null, "exalted", sampleOpts);
      } else {
        // Prefer >= 2 Divine to avoid noisy 1-Div floor listings, with graceful early-league fallbacks.
        highItems = await sampleBand(league, cat, "high", 2, null, "divine", sampleOpts);
        if (highItems.length < MIN_BAND_ITEMS) {
          highItems = await sampleBand(league, cat, "high", 1, null, "divine", sampleOpts);
        }
        if (highItems.length < 5) {
          highItems = await sampleBand(league, cat, "high", 40, null, "exalted", sampleOpts);
        }
      }
      const midItems = await sampleBand(league, cat, "mid", 3, 20, "exalted", sampleOpts);

      console.log(`  ${cat.itemClass}: ${highItems.length} high, ${midItems.length} mid`);
      if (highItems.length || midItems.length) {
        snapshotCategories[cat.itemClass] = [...highItems, ...midItems];
      }
      if (highItems.length < MIN_BAND_ITEMS || midItems.length < MIN_BAND_ITEMS) {
        // Keep previous auto-promoted state for skipped slots rather than wiping them on a transient miss.
        if (prevAutoByClass[cat.itemClass]) nextAutoByClass[cat.itemClass] = prevAutoByClass[cat.itemClass];
        continue;
      }

      const hc = countModKeys(highItems, knownKeys);
      const mc = countModKeys(midItems, knownKeys);
      totalHighItems += highItems.length;
      totalMidItems += midItems.length;

      const classMap = stripAutoPromoted(nextByClass[cat.itemClass], prevAutoByClass[cat.itemClass]);
      const classAuto = {};
      for (const [k, count] of hc.entries()) {
        globalHigh.set(k, (globalHigh.get(k) || 0) + count);
        const hf = count / highItems.length;
        const mf = (mc.get(k) || 0) / midItems.length;
        const rk = rankFromSignal(hf, mf);
        if (rk && (!classMap[k] || RANK_ORDER[rk] > RANK_ORDER[classMap[k]])) {
          classAuto[k] = classMap[k] ?? null;
          classMap[k] = rk;
        }
      }
      for (const [k, count] of mc.entries()) {
        globalMid.set(k, (globalMid.get(k) || 0) + count);
      }
      if (Object.keys(classMap).length) nextByClass[cat.itemClass] = classMap;
      if (Object.keys(classAuto).length) nextAutoByClass[cat.itemClass] = classAuto;
    } catch (err) {
      console.warn(`  Skipping ${cat.itemClass}: ${err.message}`);
      if (prevAutoByClass[cat.itemClass]) nextAutoByClass[cat.itemClass] = prevAutoByClass[cat.itemClass];
    }
  }

  if (args.saveSnapshot) {
    const snapshot = {
      version: 1,
      league,
      capturedAt: new Date().toISOString(),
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
  if (totalHighItems >= 40 && totalMidItems >= 40) {
    nextGlobal = stripAutoPromoted(nextGlobal, prevAutoGlobal);
    for (const [k, count] of globalHigh.entries()) {
      const hf = count / totalHighItems;
      const mf = (globalMid.get(k) || 0) / totalMidItems;
      const rk = rankFromSignal(hf, mf);
      if (rk && (!nextGlobal[k] || RANK_ORDER[rk] > RANK_ORDER[nextGlobal[k]])) {
        nextAutoGlobal[k] = nextGlobal[k] ?? null;
        nextGlobal[k] = rk;
      }
    }
  } else {
    Object.assign(nextAutoGlobal, prevAutoGlobal);
  }

  const hasAuto = Object.keys(nextAutoGlobal).length > 0 || Object.keys(nextAutoByClass).length > 0;
  const updated = {
    version: current.version || 1,
    league,
    updatedAt: new Date().toISOString(),
    source: totalHighItems >= 40 ? "trade2-sample" : current.source || "curated-baseline",
    global: nextGlobal,
    byClass: nextByClass,
    ...(hasAuto ? { autoPromoted: { global: nextAutoGlobal, byClass: nextAutoByClass } } : {}),
  };

  if (args.dryRun) {
    console.log(JSON.stringify(updated, null, 2).slice(0, 1500));
    return;
  }
  fs.writeFileSync(PRESETS_PATH, `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  console.log(`Updated ${PRESETS_PATH} (${Object.keys(nextGlobal).length} global rules, ${totalHighItems} high / ${totalMidItems} mid items sampled).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
