#!/usr/bin/env node
/**
 * Polite offline maintainer script to capture live `poe.ninja` PoE2 build meta telemetry
 * (`build-index-state` ascendancy shares, plus optional character sampling when `--with-characters`
 * is passed) for DabloonPoe's dual-signal meta stat-weighting & archetype-fit scoring pipeline.
 *
 * Usage:
 *   node scripts/fetch-poe-ninja-builds.mjs [--league "Conquerors of Wraeclast"]
 *     [--with-characters] [--max-archetypes 12] [--per-archetype 25] [--delay-ms 600]
 *     [--out ninja-builds-snapshot.json]
 *
 * The resulting snapshot JSON can be passed directly to:
 *   node scripts/update-meta-weights.mjs --ninja-snapshot ninja-builds-snapshot.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBaseClassMap,
  extractCharacterSnapshot,
  parseBuildIndexState,
  parseBuildOverview,
  selectStratifiedSample,
} from "./poe-ninja-builds-lib.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");
const REQUEST_TIMEOUT_MS = 30_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = {
    league: "",
    withCharacters: false,
    maxArchetypes: 12,
    perArchetype: 25,
    delayMs: 600,
    out: "ninja-builds-snapshot.json",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--league" && argv[i + 1]) args.league = argv[++i];
    else if (a === "--with-characters") args.withCharacters = true;
    else if (a === "--max-archetypes" && argv[i + 1]) args.maxArchetypes = Math.max(1, Math.min(24, Number(argv[++i]) || 12));
    else if (a === "--per-archetype" && argv[i + 1]) args.perArchetype = Math.max(3, Math.min(60, Number(argv[++i]) || 25));
    else if (a === "--delay-ms" && argv[i + 1]) args.delayMs = Math.max(250, Number(argv[++i]) || 600);
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

async function fetchJson(url, delayMs = 600) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      "User-Agent": GGG_USER_AGENT,
      Accept: "application/json",
    },
  });
  if (delayMs > 0) await sleep(delayMs);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * Resolves the active `poe.ninja` PoE2 build-index-state (public API) with live ascendancy shares.
 */
async function resolveNinjaIndex(explicitLeague, delayMs) {
  const stateUrls = [
    "https://poe.ninja/poe2/api/data/build-index-state",
    "https://poe.ninja/api/data/build-index-state",
  ];
  let lastErr = null;
  for (const url of stateUrls) {
    try {
      const payload = await fetchJson(url, delayMs);
      if (payload) {
        const parsed = parseBuildIndexState(payload, explicitLeague);
        return { ...parsed, endpoint: url };
      }
    } catch (err) {
      lastErr = err;
      console.warn(`  ${url} -> ${err.message}`);
    }
  }
  throw lastErr || new Error("Could not reach poe.ninja build-index-state.");
}

async function fetchOverviewRoster(indexInfo, delayMs) {
  const candidates = [];
  if (indexInfo.version && indexInfo.snapshotName) {
    candidates.push(
      `https://poe.ninja/poe2/api/builds/${encodeURIComponent(indexInfo.version)}/search?overview=${encodeURIComponent(indexInfo.overview)}&type=exp&language=en`,
    );
  }
  candidates.push(
    `https://poe.ninja/poe2/api/data/buildoverview?overview=${encodeURIComponent(indexInfo.overview)}&type=exp`,
  );

  let lastErr = null;
  for (const url of candidates) {
    try {
      const payload = await fetchJson(url, delayMs);
      const roster = parseBuildOverview(payload);
      if (roster.length > 0) return { roster, endpoint: url };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("No characters returned from poe.ninja PoE2 builds overview.");
}

async function fetchCharacterDetail(indexInfo, ch, delayMs) {
  const params = new URLSearchParams({
    account: ch.account,
    name: ch.name,
    overview: indexInfo.overview,
    type: "exp",
  });
  const url = indexInfo.version
    ? `https://poe.ninja/poe2/api/builds/${encodeURIComponent(indexInfo.version)}/character?${params}`
    : `https://poe.ninja/poe2/api/data/character?${params}`;
  return fetchJson(url, delayMs);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const indexInfo = await resolveNinjaIndex(args.league, args.delayMs);
  const classCount = Object.keys(indexInfo.classShares).length;
  console.log(
    `Resolved poe.ninja build-index-state from ${indexInfo.endpoint}: league=${indexInfo.league}, overview=${indexInfo.overview}, classes=${classCount}`,
  );

  let rosterSize = indexInfo.totalCharacters || 0;
  let archetypes = [];
  const characters = [];

  if (args.withCharacters) {
    try {
      const modData = JSON.parse(fs.readFileSync(MOD_DATA_PATH, "utf8"));
      const baseClassMap = buildBaseClassMap(modData);
      const { roster, endpoint } = await fetchOverviewRoster(indexInfo, args.delayMs);
      rosterSize = roster.length;
      console.log(`Loaded ${roster.length} ladder characters from ${endpoint}`);

      const sampled = selectStratifiedSample(roster, {
        maxArchetypes: args.maxArchetypes,
        maxPerArchetype: args.perArchetype,
      });
      archetypes = sampled.archetypes;
      let failures = 0;
      for (const ch of sampled.sample) {
        try {
          const detail = await fetchCharacterDetail(indexInfo, ch, args.delayMs);
          const snap = extractCharacterSnapshot(detail, baseClassMap, ch);
          if (snap.items.length > 0) characters.push(snap);
        } catch (err) {
          failures += 1;
          if (failures <= 5) console.warn(`  Skipping ${ch.name} (${ch.archetypeName}): ${err.message}`);
        }
      }
      console.log(`Sampled ${characters.length} character details (${failures} skipped).`);
    } catch (err) {
      console.warn(`Character sampling unavailable (${err.message}); keeping live classShares from build-index-state.`);
    }
  }

  const snapshot = {
    version: 1,
    source: "poe.ninja-build-index-state",
    league: indexInfo.league,
    capturedAt: new Date().toISOString(),
    rosterSize,
    classShares: indexInfo.classShares,
    archetypeSummary: archetypes,
    characters,
  };

  fs.writeFileSync(args.out, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(
    `Saved poe.ninja snapshot to ${args.out} (${classCount} ascendancy shares, ${characters.length} sampled characters).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
