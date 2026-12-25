#!/usr/bin/env node
/**
 * Offline maintainer script to refresh `src/data/stat-presets.json` ("Market Value (League Meta)")
 * by sampling GGG's official PoE2 Trade2 search API across key equipment categories.
 *
 * Usage:
 *   node scripts/update-meta-weights.mjs [--league "Conquerors of Wraeclast"] [--high-min 100] [--delay-ms 2500] [--dry-run]
 *
 * Samples the newest listings first (`indexed: desc`, with automatic fallback to `price: asc`)
 * at >= 2 Divine (falling back to >= 1 Divine, then >= 40 Exalted on Day 1-2) vs. a 3-20 Exalted
 * mid-price band (30 items per band). Preserves curated baseline entries while allowing previously
 * auto-promoted stats to cool off if they lose lift in newer meta snapshots.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRESETS_PATH = path.join(ROOT, "src", "data", "stat-presets.json");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");

const SAMPLE_SIZE = 30;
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
  { tradeType: "weapon.warstaff", itemClass: "Quarterstaves" },
  { tradeType: "weapon.spear", itemClass: "Spears" },
  { tradeType: "weapon.onemace", itemClass: "One Hand Maces" },
  { tradeType: "weapon.twomace", itemClass: "Two Hand Maces" },
  { tradeType: "weapon.talisman", itemClass: "Talismans" },
  { tradeType: "weapon.wand", itemClass: "Wands" },
  { tradeType: "weapon.staff", itemClass: "Staves" },
  { tradeType: "weapon.sceptre", itemClass: "Sceptres" },
  { tradeType: "armour.quiver", itemClass: "Quivers" },
];

const displayText = (text) =>
  text
    .replace(/[+-]?\d+(?:\.\d+)?\([+-]?\d+(?:\.\d+)?(?:-[+-]?\d+(?:\.\d+)?)?\)/g, "#")
    .replace(/[+-]?\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, "#")
    .replace(/\n/g, " / ");
const ruleKey = (text) => displayText(text).toLowerCase().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = { league: "", highMin: 0, delayMs: 2500, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--league" && argv[i + 1]) args.league = argv[++i];
    else if (a === "--high-min" && argv[i + 1]) args.highMin = Number(argv[++i]) || 0;
    else if (a === "--delay-ms" && argv[i + 1]) args.delayMs = Math.max(1000, Number(argv[++i]) || 2500);
    else if (a === "--dry-run") args.dryRun = true;
  }
  return args;
}

async function fetchJson(url, options = {}) {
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
    console.warn(`Rate limited (429), sleeping ${retry + 2}s...`);
    await sleep((retry + 2) * 1000);
    return fetchJson(url, options);
  }
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function resolveLeague(explicit) {
  if (explicit) return explicit;
  const data = await fetchJson("https://www.pathofexile.com/api/trade2/data/leagues");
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
  await sleep(delayMs);
  return fetchJson(`https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`, {
    method: "POST",
    body: JSON.stringify(query),
  });
}

async function sampleBand(league, tradeType, minPrice, maxPrice, currency, delayMs) {
  let search;
  try {
    // Sample newest listings first to capture freshly posted high-value items before sniping.
    search = await searchBand(league, tradeType, minPrice, maxPrice, currency, { indexed: "desc" }, delayMs);
  } catch (err) {
    if (err.status === 400) {
      console.warn(`  indexed:desc rejected for ${tradeType}, falling back to price:asc`);
      search = await searchBand(league, tradeType, minPrice, maxPrice, currency, { price: "asc" }, delayMs);
    } else {
      throw err;
    }
  }
  const ids = (search.result || []).slice(0, SAMPLE_SIZE);
  if (!ids.length) return [];

  const items = [];
  for (let i = 0; i < ids.length; i += 10) {
    await sleep(delayMs);
    const chunk = ids.slice(i, i + 10).join(",");
    const fetched = await fetchJson(`https://www.pathofexile.com/api/trade2/fetch/${chunk}?query=${search.id}&realm=poe2`);
    for (const entry of fetched.result || []) {
      if (entry?.item) items.push(entry.item);
    }
  }
  return items;
}

function countModKeys(items, knownKeys) {
  const counts = new Map();
  for (const item of items) {
    const mods = [
      ...(item.explicitMods || []),
      ...(item.fracturedMods || []),
      ...(item.desecratedMods || []),
    ];
    const seen = new Set();
    for (const line of mods) {
      const k = ruleKey(line);
      if (knownKeys.has(k) && !seen.has(k)) {
        seen.add(k);
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
  }
  return counts;
}

function rankFromSignal(highFreq, midFreq) {
  const lift = (highFreq + 0.05) / (midFreq + 0.05);
  if (highFreq >= 0.4 && lift >= 2.2) return "S+";
  if (highFreq >= 0.3 && lift >= 1.7) return "S";
  if (highFreq >= 0.2 && lift >= 1.25) return "A";
  if (highFreq >= 0.14) return "B";
  return null;
}

const RANK_ORDER = { "S+": 5, S: 4, A: 3, B: 2, C: 1, ignore: 0 };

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
  const knownKeys = new Set(
    modData.mods
      .filter((m) => m.domain === "item" && (m.kind === "prefix" || m.kind === "suffix"))
      .map((m) => ruleKey(m.text)),
  );

  const league = await resolveLeague(args.league);
  console.log(`Sampling PoE2 league: ${league} (sample=${SAMPLE_SIZE}/band, delay=${args.delayMs}ms)...`);

  const prevAutoGlobal = current.autoPromoted?.global || {};
  const prevAutoByClass = current.autoPromoted?.byClass || {};
  const nextAutoGlobal = {};
  const nextAutoByClass = {};

  const globalHigh = new Map();
  const globalMid = new Map();
  let totalHighItems = 0;
  let totalMidItems = 0;
  const nextByClass = structuredClone(current.byClass || {});

  for (const cat of CATEGORIES) {
    try {
      let highItems;
      if (args.highMin > 0) {
        highItems = await sampleBand(league, cat.tradeType, args.highMin, null, "exalted", args.delayMs);
      } else {
        // Prefer >= 2 Divine to avoid noisy 1-Div floor listings, with graceful early-league fallbacks.
        highItems = await sampleBand(league, cat.tradeType, 2, null, "divine", args.delayMs);
        if (highItems.length < MIN_BAND_ITEMS) {
          highItems = await sampleBand(league, cat.tradeType, 1, null, "divine", args.delayMs);
        }
        if (highItems.length < 5) {
          highItems = await sampleBand(league, cat.tradeType, 40, null, "exalted", args.delayMs);
        }
      }
      const midItems = await sampleBand(league, cat.tradeType, 3, 20, "exalted", args.delayMs);

      console.log(`  ${cat.itemClass}: ${highItems.length} high, ${midItems.length} mid`);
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
