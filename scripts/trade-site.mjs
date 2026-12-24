// The three reads of the official trade site used by build-mod-data.mjs: static data (icons,
// exchange ids), items (bases) and stats (stat ids).
// When the site refuses or can't be read, its answer is respected: one request, no retry, and the
// values of the previous build are kept, so the rest of the mod data still updates.

import { statKey } from "./build-spanish-data.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const TRADE_API = "https://www.pathofexile.com/api/trade2/data/";
const TIMEOUT_MS = 30_000;

/** The least entries of each field: fewer means an incomplete answer (or unusable previous values). */
const MINIMUM = { exchange: 200, icons: 100, tradeBases: 500, trade: 500, tradeRelics: 40 };

async function fetchResult(name, fetch) {
  const res = await fetch(TRADE_API + name, {
    headers: { "User-Agent": GGG_USER_AGENT },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).result;
}

function checkComplete(values) {
  for (const [field, value] of Object.entries(values)) {
    const size = Object.keys(value ?? {}).length;
    if (size < MINIMUM[field]) throw new Error(`${field} look incomplete (${size})`);
  }
  return values;
}

/** "fetch failed" says nothing by itself: its cause does (ECONNRESET, ENOTFOUND…). */
const reason = (e) => (e.cause ? `${e.message}: ${e.cause.code ?? e.cause.message}` : e.message);

/** The fields read from one address, or all of them from the previous build when the read fails. */
async function readOrKeep({ name, fields, parse }, { previous, fetch, warn }) {
  try {
    return checkComplete(parse(await fetchResult(name, fetch)));
  } catch (e) {
    const kept = Object.fromEntries(fields.map((f) => [f, previous?.[f]]));
    try {
      checkComplete(kept);
    } catch (missing) {
      throw new Error(`trade site data/${name}: ${reason(e)}; no usable previous values to keep: ${missing.message}`, { cause: e });
    }
    warn(`Trade site data/${name} not updated (${reason(e)}); previous values kept: ${fields.join(", ")}.`);
    return kept;
  }
}

/** Icons the trade site shows, by name. */
function parseIcons(groups, wanted) {
  const icons = {};
  for (const group of groups) {
    for (const e of group.entries) {
      if (e.image && wanted(e.text)) icons[e.text] = e.image.replace(/^\/gen\/image\//, "");
    }
  }
  return icons;
}

// Currency, essences, fragments, soul cores, runes…: the trade site prices them on its exchange,
// not in the item search. Name -> exchange id ("Lesser Essence of Sorcery" -> "lesser-essence-of-sorcery").
function parseExchange(groups) {
  const exchange = {};
  for (const group of groups) {
    for (const e of group.entries) if (e.id && e.text && e.id !== "sep") exchange[e.text] ??= e.id;
  }
  return exchange;
}

// The equipment bases the trade site knows, RePoE's included: a new base (Prospero's Coin) can be
// there before RePoE has it, and the price check needs its exact name.
function parseBases(groups) {
  const bases = new Set();
  for (const group of groups) {
    if (!["accessory", "armour", "weapon", "jewel", "flask", "sanctum"].includes(group.id)) continue;
    for (const e of group.entries) if (!e.name && e.type) bases.add(e.type); // A unique has a name.
  }
  return [...bases].sort();
}

// For "Search on the trade site": stat key (see statKey) -> the official trade site's stat ids.
// A "(Local)" stat (a weapon's or armour's own damage/defence) has its own id. Ids are stored
// without their "explicit.stat_" / "implicit.stat_" prefix.
function parseStats(groups) {
  const trade = {};
  for (const group of groups) {
    // "Grants Skill: Level # X" lines (uniques): their own ids, kept whole ("skill.withering_presence").
    if (group.id === "skill") {
      for (const e of group.entries) (trade[statKey(e.text)] ??= {}).s ??= e.id;
      continue;
    }
    if (group.id !== "explicit" && group.id !== "implicit") continue;
    for (const e of group.entries) {
      const local = / \(local\)$/i.test(e.text);
      const key = statKey(e.text.replace(/ \(local\)$/i, ""));
      // Every explicit stat: uniques have lines no craftable modifier has ("Curses you inflict
      // can affect Hexproof Enemies"), and the price check searches them too.
      const short = e.id.startsWith(`${group.id}.stat_`) ? e.id.slice(group.id.length + 6) : e.id;
      const field = (group.id === "explicit" ? "e" : "i") + (local ? "l" : "");
      trade[key] ??= {};
      // A few texts have several ids ("#% more Spell Damage": three): the first is the common
      // one, the others are kept too (a unique's line may be one of them), searched as one.
      if (trade[key][field] === undefined) trade[key][field] = short;
      else if (field === "e" && trade[key].e !== short) (trade[key].ex ??= []).push(short);
    }
  }
  // Relics have their own group ("sanctum"): the same text as an equipment stat ("#% increased
  // Movement Speed") is another stat there. Kept apart. "Has X" are a Trial's effects, not a relic's.
  const relics = {};
  for (const e of groups.find((g) => g.id === "sanctum")?.entries ?? []) if (e.id.startsWith("sanctum.stat_")) relics[statKey(e.text)] ??= e.id;
  return { trade, tradeRelics: relics };
}

/** A warning in the console; on GitHub Actions, one shown on the run's page. */
export function announce(message, env = process.env) {
  if (env.GITHUB_ACTIONS !== "true") return console.warn(message);
  const escaped = message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  console.log(`::warning title=Trade site data not updated::${escaped}`);
}

/**
 * `previous`: the mod data of the previous build, or null. `wantedIcon`: whether to keep an item's icon.
 * Throws when a read fails and the previous build has no usable values for it.
 */
export async function loadTradeSite({ previous, wantedIcon, fetch = globalThis.fetch, warn = announce }) {
  const options = { previous, fetch, warn };
  return {
    ...(await readOrKeep({
      name: "static",
      fields: ["icons", "exchange"],
      parse: (groups) => ({ icons: parseIcons(groups, wantedIcon), exchange: parseExchange(groups) }),
    }, options)),
    ...(await readOrKeep({ name: "items", fields: ["tradeBases"], parse: (groups) => ({ tradeBases: parseBases(groups) }) }, options)),
    ...(await readOrKeep({ name: "stats", fields: ["trade", "tradeRelics"], parse: parseStats }, options)),
  };
}
