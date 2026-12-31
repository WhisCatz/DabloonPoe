#!/usr/bin/env node
/**
 * Polite offline maintainer script to capture a stratified `poe.ninja` PoE2 ladder build snapshot
 * for DabloonPoe's dual-signal meta stat-weighting & archetype-fit gear scoring pipeline.
 *
 * Usage:
 *   node scripts/fetch-poe-ninja-builds.mjs [--league "Conquerors of Wraeclast"]
 *     [--max-archetypes 12] [--per-archetype 25] [--delay-ms 600]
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
  parseBuildOverview,
  selectStratifiedSample,
} from "./poe-ninja-builds-lib.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MOD_DATA_PATH = path.join(ROOT, "src", "data", "mod-data.json");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = {
    league: "",
    maxArchetypes: 12,
    perArchetype: 25,
    delayMs: 600,
    out: "ninja-builds-snapshot.json",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--league" && argv[i + 1]) args.league = argv[++i];
    else if (a === "--max-archetypes" && argv[i + 1]) args.maxArchetypes = Math.max(1, Math.min(24, Number(argv[++i]) || 12));
    else if (a === "--per-archetype" && argv[i + 1]) args.perArchetype = Math.max(3, Math.min(60, Number(argv[++i]) || 25));
    else if (a === "--delay-ms" && argv[i + 1]) args.delayMs = Math.max(250, Number(argv[++i]) || 600);
    else if (a === "--out" && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

async function fetchJson(url, delayMs = 600) {
  const res = await fetch(url, {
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
 * Resolves the active `poe.ninja` PoE2 builds index snapshot version & league slug.
 * Falls back cleanly across known `poe.ninja` index-state endpoints.
 */
async function resolveNinjaIndex(explicitLeague, delayMs) {
  const stateUrls = [
    "https://poe.ninja/poe2/api/data/index-state",
    "https://poe.ninja/api/data/index-state",
  ];
  let state = null;
  for (const url of stateUrls) {
    try {
      state = await fetchJson(url, delayMs);
      if (state) break;
    } catch {
      // Try next candidate endpoint.
    }
  }
  const snapshots = state?.snapshotVersions || [];
  const match = explicitLeague
    ? snapshots.find(
        (s) =>
          s.type === "exp" &&
          (String(s.name || "").toLowerCase() === explicitLeague.toLowerCase() ||
            String(s.url || "").toLowerCase() === explicitLeague.toLowerCase()),
      )
    : snapshots.find((s) => s.type === "exp" && !/hardcore|ssf|standard/i.test(String(s.name || "")));

  const picked = match || snapshots.find((s) => s.type === "exp") || snapshots[0] || null;
  return {
    league: explicitLeague || picked?.name || "Standard",
    overview: picked?.url || (explicitLeague ? explicitLeague.toLowerCase().replace(/\s+/g, "-") : "standard"),
    version: picked?.version || "",
    snapshotName: picked?.snapshotName || "",
  };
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
  const modData = JSON.parse(fs.readFileSync(MOD_DATA_PATH, "utf8"));
  const baseClassMap = buildBaseClassMap(modData);

  const indexInfo = await resolveNinjaIndex(args.league, args.delayMs);
  console.log(`Resolved poe.ninja PoE2 builds index: league=${indexInfo.league}, overview=${indexInfo.overview}`);

  const { roster, endpoint } = await fetchOverviewRoster(indexInfo, args.delayMs);
  console.log(`Loaded ${roster.length} ladder characters from ${endpoint}`);

  const { archetypes, sample } = selectStratifiedSample(roster, {
    maxArchetypes: args.maxArchetypes,
    maxPerArchetype: args.perArchetype,
  });
  console.log(`Selected ${sample.length} characters across ${archetypes.length} top archetypes.`);

  const characters = [];
  let failures = 0;
  for (const ch of sample) {
    try {
      const detail = await fetchCharacterDetail(indexInfo, ch, args.delayMs);
      const snap = extractCharacterSnapshot(detail, baseClassMap, ch);
      if (snap.items.length > 0) characters.push(snap);
    } catch (err) {
      failures += 1;
      if (failures <= 5) console.warn(`  Skipping ${ch.name} (${ch.archetypeName}): ${err.message}`);
    }
  }

  const snapshot = {
    version: 1,
    source: "poe.ninja-builds",
    league: indexInfo.league,
    capturedAt: new Date().toISOString(),
    rosterSize: roster.length,
    archetypeSummary: archetypes,
    characters,
  };

  fs.writeFileSync(args.out, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(
    `Saved poe.ninja builds snapshot to ${args.out} (${characters.length} characters across ${archetypes.length} archetypes, ${failures} skipped).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
