// Builds src/data/mod-data.json from the RePoE PoE2 export
// (https://repoe-fork.github.io/poe2/), data extracted from the game files.
//
// Usage: node scripts/build-mod-data.mjs [--from <dir with RePoE .min.json files>]

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpanish, statKey } from "./build-spanish-data.mjs";
import { fillNames, localNames } from "./game-names.mjs";
import { isBeforePatch, keepMissing, patchedBases, patchedMods, patchedWeight, patchNames, PATCH_VERSION } from "./game-patch.mjs";
import { rememberRanges, sameValues } from "./mod-history.mjs";
import { loadTradeSite } from "./trade-site.mjs";

const REPOE_URL = "https://repoe-fork.github.io/poe2";
const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "mod-data.json");

const fromIndex = process.argv.indexOf("--from");
const fromDir = fromIndex > 0 ? process.argv[fromIndex + 1] : undefined;

async function load(file) {
  if (fromDir) return readFile(join(fromDir, file), "utf8");
  const res = await fetch(`${REPOE_URL}/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.text();
}

const version = (await load("version.txt").catch(() => "unknown")).trim();
const mods = patchedMods(JSON.parse(await load("mods.min.json")), version);
const baseItems = patchedBases(JSON.parse(await load("base_items.min.json")), version);

// Mod domains of PoE2 items with prefixes/suffixes: equipment ("item"), jewels ("misc"),
// waystones ("area"), flasks and charms ("flask"), precursor tablets ("tablet"), Prospero's Coins
// ("assassin_coin"), relics of the Trial of the Sekhemas ("sanctum_relic").
// Other domains in the export are Path of Exile 1 leftovers.
const DOMAINS = ["item", "misc", "area", "flask", "tablet", "assassin_coin", "sanctum_relic"];
// Item classes kept per domain (null = all except the excluded ones).
const CLASSES = {
  item: null,
  misc: ["Jewel"],
  area: ["Map"],
  flask: ["LifeFlask", "ManaFlask", "UtilityFlask"],
  tablet: ["TowerAugmentation"],
  assassin_coin: ["AssassinCoin"],
  sanctum_relic: ["Relic"],
};
const EXCLUDED_CLASSES = ["HiddenItem", "FishingRod"];

// Waystone mods also carry bonuses that the game shows in the waystone's header
// (drop chance, effectiveness, rarity, pack size, magic/rare monsters), not on the mod.
const HIDDEN_AREA_LINES =
  /(more Waystones found in Area|more Effectiveness|more Rarity of Items found in this Area|more Pack size|more Magic and Rare Monsters|more chance of Monster Modifiers)$/;

// Game markup: "[Tag|Shown text]" or "[Shown text]".
const cleanMarkup = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");

const cleanText = (m) =>
  cleanMarkup(m.text ?? "")
    .split("\n")
    .filter((line) => m.domain !== "area" || !HIDDEN_AREA_LINES.test(line))
    .join("\n");

const toModDef = ([id, m]) => ({
    id,
    name: m.name,
    kind: m.generation_type,
    domain: m.domain,
    type: m.type,
    groups: m.groups,
    level: m.required_level,
    text: cleanText(m),
    spawn: m.spawn_weights.map((w) => [w.tag, w.weight]),
  });
const affixMods = Object.entries(mods)
  .filter(([, m]) => DOMAINS.includes(m.domain) && (m.generation_type === "prefix" || m.generation_type === "suffix"))
  .map(toModDef);
// Enchantments a Vaal Orb can add (corruption), on equipment and jewels.
const corruptionMods = Object.entries(mods)
  .filter(([, m]) => (m.domain === "item" || m.domain === "misc") && m.generation_type === "corrupted")
  .map(toModDef);

// Desecrated mods an abyssal bone can add (revealed at the Well of Souls). The "otherworldly"
// ones (Altered Collarbone only) are left out.
const LORDS = { ulaman_mod: "Ulaman", amanamu_mod: "Amanamu", kurgal_mod: "Kurgal" };
const desecratedMods = Object.entries(mods)
  .filter(([, m]) => m.domain === "desecrated" && (m.generation_type === "prefix" || m.generation_type === "suffix"))
  .filter(([, m]) => !m.spawn_weights.some((w) => w.tag === "breach_desecration"))
  .map(([id, m]) => {
    const def = toModDef([id, m]);
    const lord = m.spawn_weights.map((w) => LORDS[w.tag]).find(Boolean);
    return lord ? { ...def, lord } : def;
  });

// Bloodforged mods: what a Bloodmark (Bloodvial, Conquerors of Wraeclast) turns into when the
// item is reforged. Suffixes of the "conquerors" domain; only their tags decide the items.
const bloodforgedMods = Object.entries(mods)
  .filter(([, m]) => m.domain === "conquerors" && m.generation_type === "suffix")
  .map(toModDef);

// A mod can roll on a base of the same domain when the first of its spawn tags
// that the base has has a weight > 0.
const spawnable = (mod, base) => {
  // Desecrated mods roll on any domain's bases (equipment, jewels, waystones): only tags decide.
  if (mod.domain !== base.domain && mod.domain !== "desecrated" && mod.domain !== "conquerors") return false;
  for (const [tag, weight] of mod.spawn) if (base.tags.includes(tag)) return weight > 0;
  return false;
};

const bases = {};
for (const b of Object.values(baseItems)) {
  if (!DOMAINS.includes(b.domain) || b.release_state !== "released" || !b.name) continue;
  const classes = CLASSES[b.domain];
  if (classes ? !classes.includes(b.item_class) : EXCLUDED_CLASSES.includes(b.item_class)) continue;
  if (!affixMods.some((m) => spawnable(m, b))) continue;
  const p = b.properties ?? {};
  const value = (prop) => (typeof prop === "object" ? prop?.max : prop);
  const props = {};
  if (p.armour) props.armour = value(p.armour);
  if (p.evasion) props.evasion = value(p.evasion);
  if (p.energy_shield) props.energyShield = value(p.energy_shield);
  if (p.physical_damage_max) props.physical = [p.physical_damage_min, p.physical_damage_max];
  if (p.attack_time) props.attacksPerSecond = Math.round(100000 / p.attack_time) / 100;
  if (p.critical_strike_chance) props.critChance = p.critical_strike_chance / 100;
  bases[b.name] = { itemClass: b.item_class, domain: b.domain, tags: b.tags, level: b.drop_level ?? 1, props };
}

// Keep only mods that can spawn on at least one base.
const baseList = Object.values(bases);
const usedMods = affixMods.filter((m) => baseList.some((b) => spawnable(m, b)));
const usedCorruptions = corruptionMods.filter((m) => baseList.some((b) => spawnable(m, b)));

// --- Essences -------------------------------------------------------------------------------
// RePoE has the essence mods but not which essence grants which mod on which item: that comes
// from poe2db's essence page (data mined from the game files too).

const POE2DB_ESSENCES = "https://poe2db.tw/us/Essence";

const ONE_HAND_MELEE = ["One Hand Sword", "One Hand Axe", "One Hand Mace", "Claw", "Dagger", "Spear", "Flail"];
const TWO_HAND_MELEE = ["Two Hand Sword", "Two Hand Axe", "Two Hand Mace", "Warstaff", "Talisman"];
const RANGED = ["Bow", "Crossbow"];
const SHIELDS = ["TowerShield", "Targe", "CrestShield", "Buckler"];
const ARMOUR = ["Body Armour", "Helmet", "Gloves", "Boots", ...SHIELDS];
const JEWELLERY = ["Amulet", "Ring"];
/** Item classes of the targets poe2db names ("One Handed Melee Weapon or Bow"…). */
const TARGET_CLASSES = {
  "One Handed Melee Weapon": ONE_HAND_MELEE,
  "Two Handed Melee Weapon": TWO_HAND_MELEE,
  "Melee Weapon": [...ONE_HAND_MELEE, ...TWO_HAND_MELEE],
  "Ranged Weapon": RANGED,
  "Martial Weapon": [...ONE_HAND_MELEE, ...TWO_HAND_MELEE, ...RANGED],
  Bow: ["Bow"],
  Crossbow: ["Crossbow"],
  Trap: ["TrapTool"],
  Mace: ["One Hand Mace", "Two Hand Mace"],
  Quarterstaff: ["Warstaff"],
  Spear: ["Spear"],
  Talisman: ["Talisman"],
  Sword: ["One Hand Sword", "Two Hand Sword"],
  Axe: ["One Hand Axe", "Two Hand Axe"],
  Dagger: ["Dagger"],
  Staff: ["Staff"],
  Wand: ["Wand"],
  Focus: ["Focus"],
  Sceptre: ["Sceptre"],
  Quiver: ["Quiver"],
  Shield: SHIELDS,
  "Body Armour": ["Body Armour"],
  Helmet: ["Helmet"],
  Gloves: ["Gloves"],
  Boots: ["Boots"],
  Amulet: ["Amulet"],
  Ring: ["Ring"],
  Belt: ["Belt"],
  Armour: ARMOUR,
  Jewellery: JEWELLERY,
  Equipment: [
    ...ONE_HAND_MELEE, ...TWO_HAND_MELEE, ...RANGED, "Wand", "Staff", "Sceptre", "TrapTool",
    "Focus", "Quiver", ...ARMOUR, ...JEWELLERY, "Belt",
  ],
};

const decodeHtml = (s) =>
  s
    .replace(/<br\s*\/?>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
/** Compares mod texts whatever the range dash and markup. */
const normalise = (text) => cleanMarkup(text).replace(/[–—�]/g, "-").replace(/\s+/g, " ").trim();

async function loadEssences() {
  const res = await fetch(POE2DB_ESSENCES, { headers: { "User-Agent": "Mozilla/5.0 (LazyPoe2 data build)" } });
  if (!res.ok) throw new Error(`poe2db essences: HTTP ${res.status}`);
  const page = await res.text();

  const modsByText = new Map();
  for (const m of Object.values(mods)) {
    if ((m.domain !== "item" && m.domain !== "misc") || (m.generation_type !== "prefix" && m.generation_type !== "suffix")) continue;
    const key = normalise(m.text ?? "");
    if (key && !modsByText.has(key)) modsByText.set(key, m);
  }

  const essences = new Map();
  for (const block of page.split('<div class="flex-grow-1 ms-2">').slice(1)) {
    const name = decodeHtml(block.match(/height="16" \/>([^<]+)<\/a>/)?.[1] ?? "");
    if (!name.includes("Essence") || essences.has(name)) continue;
    const lines = [...block.matchAll(/<div class="explicitMod">(.*?)<\/div>/gs)].map((m) => decodeHtml(m[1]));
    if (lines.length < 2) continue;
    const [effect, ...rest] = lines;
    const targets = [];
    for (const line of rest) {
      const at = line.indexOf(": ");
      if (at < 0) continue;
      const phrase = line.slice(0, at);
      const text = normalise(line.slice(at + 2));
      const classes = [...new Set(phrase.split(/, | or /).flatMap((t) => TARGET_CLASSES[t] ?? warn(`essence target "${t}"`)))];
      const mod = modsByText.get(text);
      // "+X to Strength, Dexterity or Intelligence": one of the attribute suffixes, picked at random.
      const kind = mod?.generation_type ?? (/Strength, Dexterity or Intelligence/.test(text) ? "suffix" : null);
      targets.push({ classes, text, kind, type: mod?.type ?? null });
    }
    const tier = /^Lesser /.test(name) ? "lesser" : /^Greater /.test(name) ? "greater" : /^Perfect /.test(name) ? "perfect"
      : effect.startsWith("Removes") ? "corrupted" : "normal";
    essences.set(name, { name, tier, effect, targets });
  }
  if (essences.size < 50) throw new Error(`poe2db essences: only ${essences.size} found, page layout changed?`);
  // Replacement crafts share the guaranteed-modifier display, but retain separate selectors
  // and applicability rules. Never infer outputs from a currency name alone.
  const replacements = new Map(Object.values(baseItems)
    .filter(b => b.release_state === "released" && /Alloy$|^(?:Ancient )?(?:Concentrated |Diluted |Potent )?Liquid /.test(b.name ?? ""))
    .filter(b => /Removes a random modif/.test(b.properties?.description ?? ""))
    .map(b => [b.name, b]));
  for (const [name, base] of replacements) {
    const response = await fetch(`https://poe2db.tw/us/${name.replaceAll(" ", "_").replaceAll("'", "")}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`replacement craft ${name}: HTTP ${response.status}`);
    const html = await response.text();
    const targets = [];
    for (const match of html.matchAll(/<div class="explicitMod">(.*?)<\/div>/gs)) {
      const line = decodeHtml(match[1]);
      const at = line.indexOf(": ");
      if (at < 0) continue;
      const phrase = line.slice(0, at);
      const text = normalise(line.slice(at + 2));
      const jewel = /^(Ruby|Emerald|Sapphire) (Prefix|Suffix)$/.exec(phrase);
      const classes = jewel ? ["Jewel"] : [...new Set(phrase.split(/, | or /).flatMap(t => TARGET_CLASSES[t] ?? (t === "Jewel" || t === "Basic Jewel" ? ["Jewel"] : [])))];
      if (!classes.length) continue;
      const mod = modsByText.get(text);
      targets.push({ classes, ...(jewel ? { bases: [(name.startsWith("Ancient ") ? "Time-Lost " : "") + jewel[1]] } : {}), text, kind: jewel ? jewel[2].toLowerCase() : mod?.generation_type ?? null, type: mod?.type ?? null });
    }
    if (!targets.length) throw new Error(`No guaranteed targets parsed for ${name}; review source layout`);
    essences.set(name, { name, category: name.endsWith("Alloy") ? "alloy" : "emotion", tier: "corrupted", effect: cleanMarkup(base.properties.description), targets });
  }
  return [...essences.values()];
}

function warn(message) {
  console.warn(`Unknown ${message}`);
  return [];
}

// --- Output ---------------------------------------------------------------------------------

const usedDesecrated = desecratedMods.filter((m) => baseList.some((b) => spawnable(m, b)));
const usedBloodforged = bloodforgedMods.filter((m) => baseList.some((b) => spawnable(m, b)));

const essences = await loadEssences();
const omens = Object.fromEntries(
  Object.values(baseItems)
    .filter((b) => b.item_class === "Omen" && b.release_state === "released" && b.name?.startsWith("Omen of"))
    .map((b) => [b.name, cleanMarkup(b.properties?.description ?? "").replace(/\s+/g, " ").trim()]),
);

// --- Trade site: icons, exchange ids, bases, stat ids ----------------------------------------
// What can't be read there is kept from the previous build (see trade-site.mjs).

const BONE_NAME = /(Jawbone|Rib|Collarbone|Cranium|Vertebrae)$/;
/** Reforging materials (Forgemarks and Bloodvials). */
const REFORGE_NAME = /^((Crimson|Sanguine|Sovereign) Iron|Crimson (Copper|Leather|Silver)|Sanguar (Resin|Thread|Oil)|(Scarlet|Incurable|Undying) Hide|(Vermilion|Auric|Eternal) Gold|Raw Bloodstone|Bloodvial of \w+)$/;
const wantedIcon = (name) => ["Blacksmith's Whetstone", "Armourer's Scrap", "Arcanist's Etcher", "Glassblower's Bauble"].includes(name) || name in omens || essences.some((e) => e.name === name) || /^Essence of | Essence$/.test(name) || BONE_NAME.test(name) || REFORGE_NAME.test(name);

const previous = await readFile(OUTPUT, "utf8").then(JSON.parse).catch(() => null);
const { icons, exchange, tradeBases, trade, tradeRelics } = await loadTradeSite({ previous, wantedIcon });

// ---- French: base names, currency names and stat texts, from Exiled Exchange 2's data
// (MIT licence, https://github.com/Kvan7/Exiled-Exchange-2), itself built from the game and the trade site.
const EE2 = "https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/fr/";

async function ndjson(name) {
  const response = await fetch(EE2 + name);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  return (await response.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

async function loadFrench() {
  const [items, stats] = await Promise.all([ndjson("items.ndjson"), ndjson("stats.ndjson")]);
  const wantedName = (n) => n in bases || n in omens || n in icons || essences.some((e) => e.name === n) || /\bOrb\b|Essence|Omen/.test(n);
  const frBases = {};
  const names = {};
  for (const it of items) {
    if (it.namespace !== "ITEM" || !it.refName || !it.name) continue;
    if (it.refName in bases) frBases[it.name] = it.refName;
    if (wantedName(it.refName)) names[it.refName] = it.name;
  }
  // Stat texts used by the mods above (each line of a hybrid mod on its own).
  const used = new Set();
  const addText = (t) => t.split("\n").forEach((l) => used.add(statKey(l)));
  [...usedMods, ...usedDesecrated, ...usedCorruptions].forEach((m) => addText(m.text));
  essences.forEach((e) => e.targets.forEach((t) => addText(t.text)));
  const toEnglish = {};
  const toFrench = {};
  // Some entries group several stats sharing a text ("resolve"): flatten them.
  for (const st of stats.flatMap((x) => x.stats ?? [x])) {
    if (!st.ref) continue;
    const en = statKey(st.ref);
    if (!used.has(en) && !used.has(en.replace(/\bincreased\b/, "reduced").replace(/\bmore\b/, "less"))) continue;
    // RePoE writes "#% reduced X" where the trade data has "#% increased X" and a negated text.
    const opposite = en.replace(/\bincreased\b/, "reduced").replace(/\bmore\b/, "less");
    for (const m of st.matchers ?? []) {
      if (!m.string) continue;
      const target = m.negate && opposite !== en ? opposite : en;
      if (m.negate && opposite === en) continue;
      toEnglish[statKey(m.string)] = target;
      if (!(target in toFrench)) toFrench[target] = m.string;
    }
  }
  if (Object.keys(frBases).length < 500 || Object.keys(toFrench).length < 300)
    throw new Error(`French data looks incomplete (${Object.keys(frBases).length} bases, ${Object.keys(toFrench).length} stats)`);
  return { bases: frBases, names, toEnglish, toFrench };
}
const fr = await loadFrench();

// --- Mod weights ----------------------------------------------------------------------------
// RePoE's spawn weights are only 0/1 (can roll or not). poe2db shows the real weights, page by
// page (one per item class and defence type): the higher, the more often the mod rolls.
// Weights poe2db shows as the number 1 are unknown (desecrated mods, a few others): left out.
// If poe2db can't be read, the weights of the previous build are kept.

const POE2DB = "https://poe2db.tw/us/";
const POE2DB_HEADERS = { "User-Agent": "LazyPoe2 data build (once a day; github.com/andyanthoine/LazyPoe2)" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** JSON arrays of mods embedded in a poe2db page ("normal", "desecrated"…), and its "opt" object. */
function poe2dbLists(page) {
  const lists = {};
  const re = /"(\w+)":\[\{"Name"/g;
  let m;
  while ((m = re.exec(page))) {
    const start = page.indexOf("[", m.index);
    let depth = 0, end = start, inString = false;
    for (; end < page.length; end++) {
      const c = page[end];
      if (inString) {
        if (c === "\\") end++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "[") depth++;
      else if (c === "]" && --depth === 0) break;
    }
    (lists[m[1]] ??= []).push(...JSON.parse(page.slice(start, end + 1)));
  }
  const opt = /"opt":(\{[^{}]*\})/.exec(page);
  return { lists, opt: opt ? JSON.parse(opt[1]) : null };
}

const textKey = (t) =>
  decodeHtml(t.replace(/<br\s*\/?>/g, " ")).replace(/[—–]/g, "-").replace(/[\d.]+/g, "#").replace(/\s+/g, " ").trim().toLowerCase();

async function loadWeights() {
  const index = await fetch(`${POE2DB}Modifiers`, { headers: POE2DB_HEADERS }).then((r) => {
    if (!r.ok) throw new Error(`poe2db modifiers: HTTP ${r.status}`);
    return r.text();
  });
  const pages = [...new Set([...index.matchAll(/href="\/us\/([^"#]+)#ModifiersCalc"/g)].map((m) => m[1]))];
  if (pages.length < 40) throw new Error(`poe2db: only ${pages.length} modifier pages, layout changed?`);

  const byName = new Map();
  for (const m of usedMods) {
    const key = `${m.kind}|${m.name}|${m.level}`;
    byName.set(key, [...(byName.get(key) ?? []), m]);
  }
  /** What the previous build had for a modifier on a page. */
  const previousWeight = (page, m) => {
    const own = previous?.weights?.pages[page] ?? {};
    return m.id in own ? own[m.id] : previous?.weights?.mods[m.id];
  };
  const perPage = {};
  const baseToPage = {};
  // Pages whose weights are, at least in part, from before the last patch: they still show the values it
  // replaced, miss modifiers, or were corrected with what GGG's notes say.
  const dated = [];
  let matched = 0, unmatched = 0;
  for (const name of pages) {
    await sleep(1000);
    const res = await fetch(`${POE2DB}${name}`, { headers: POE2DB_HEADERS });
    if (!res.ok) throw new Error(`poe2db ${name}: HTTP ${res.status}`);
    const { lists, opt } = poe2dbLists(await res.text());
    if (!opt?.ItemClassesCode || !lists.normal) continue;
    const pageBases = Object.entries(bases).filter(
      ([baseName, b]) =>
        b.itemClass === opt.ItemClassesCode &&
        (!opt.tags || b.tags.includes(opt.tags)) &&
        (!opt.BaseItemName || baseName === opt.BaseItemName),
    );
    if (!pageBases.length) continue;
    const weights = {};
    let differ = 0;
    for (const x of lists.normal) {
      const kind = x.ModGenerationTypeID === "1" ? "prefix" : x.ModGenerationTypeID === "2" ? "suffix" : null;
      let found = (byName.get(`${kind}|${x.Name}|${x.Level}`) ?? []).filter((m) =>
        (x.ModFamilyList ?? []).every((g) => m.groups.includes(g)),
      );
      if (found.length > 1) found = found.filter((m) => pageBases.some(([, b]) => spawnable(m, b)));
      if (found.length > 1) found = found.filter((m) => textKey(m.text.replace(/\n/g, " ")) === textKey(x.str));
      if (found.length !== 1) {
        unmatched++;
        continue;
      }
      // A weight shown as the number 1 is unknown: null, so it doesn't fall back to the common one.
      const weight = typeof x.DropChance === "string" ? Number(x.DropChance) : null;
      const announced = patchedWeight(name, found[0], weight);
      weights[found[0].id] = announced ?? weight;
      if (announced !== undefined) differ++;
      matched++;
      const { was } = changed.get(found[0].id);
      if (was && sameValues(decodeHtml(x.str.replace(/<br\s*\/?>/g, " ")), was)) differ++;
    }
    // Not on the pages without weights of their own: theirs come from the other pages (see `estimated`).
    if (Object.values(weights).some((w) => w !== null) && !previous?.weights?.estimated?.includes(name)) {
      const expected = usedMods.filter((m) => pageBases.some(([, b]) => spawnable(m, b)));
      const kept = keepMissing(weights, expected, (m) => previousWeight(name, m));
      if (kept > expected.length / 20) differ += kept;
    }
    if (differ) dated.push([name, differ]);
    perPage[name] = weights;
    for (const [baseName] of pageBases) baseToPage[baseName] ??= name;
  }
  if (matched < 2000) throw new Error(`poe2db weights: only ${matched} matched, layout changed?`);

  // Most common weight of each mod; pages only keep the weights that differ from it.
  const counts = {};
  for (const weights of Object.values(perPage))
    for (const [id, w] of Object.entries(weights)) if (w !== null) (counts[id] ??= {})[w] = (counts[id][w] ?? 0) + 1;
  const common = Object.fromEntries(
    Object.entries(counts).map(([id, c]) => [id, Number(Object.entries(c).sort((a, b) => b[1] - a[1])[0][0])]),
  );
  // Pages where poe2db knows almost no weight (swords, axes, daggers… at the time of writing):
  // their mods take their usual weight from the other pages, marked as estimated.
  const estimated = [];
  for (const [name, weights] of Object.entries(perPage)) {
    const values = Object.values(weights);
    if (values.length && values.filter((w) => w === null).length / values.length > 0.5) {
      estimated.push(name);
      for (const id of Object.keys(weights)) if (weights[id] === null) delete weights[id];
    }
  }
  const overrides = {};
  for (const [name, weights] of Object.entries(perPage)) {
    const diff = Object.entries(weights).filter(([id, w]) => (common[id] ?? null) !== w);
    if (diff.length) overrides[name] = Object.fromEntries(diff);
  }
  console.log(`poe2db pages with weights from before the last patch: ${dated.map(([name, n]) => `${name} ${n}`).join(", ") || "none"}`);
  console.log(`poe2db weights: ${pages.length} pages, ${matched} matched, ${unmatched} not matched`);
  return { source: "poe2db", fetchedAt: new Date().toISOString(), mods: common, pages: overrides, bases: baseToPage, estimated, dated: dated.map(([name]) => name) };
}

/** The modifiers, with the values a patch replaced. */
const changed = new Map(rememberRanges(usedMods, previous?.mods).map((m) => [m.id, m]));
let weights;
try {
  weights = await loadWeights();
} catch (e) {
  weights = previous?.weights ?? null;
  console.warn(`Mod weights not updated (${e.message}); ${weights ? "keeping the previous ones" : "none available"}.`);
}

const es = await loadSpanish({ bases });

// --- Names the translations above don't have yet ---------------------------------------------
for (const [target, folder, before] of [[fr, "French", previous?.fr], [es, "Spanish", previous?.es]]) {
  let names = null;
  try {
    names = localNames(baseItems, JSON.parse(await load(`${folder}/base_items.min.json`)));
  } catch (e) {
    console.warn(`${folder} names not read (${e.message}): keeping the previous ones.`);
  }
  if (names) for (const [en, local] of patchNames(folder, version)) if (!names.has(en)) names.set(en, local);
  fillNames(target, { names, previous: before, bases, wanted: (n) => n in exchange || n in omens || n in bases || essences.some((e) => e.name === n) });
}

const data = {
  // Bump when the shape of this file changes: installed apps only take files of their own schema.
  schema: 2,
  source: isBeforePatch(version) ? `RePoE ${version} + GGG/poe2db` : "RePoE PoE2",
  version: isBeforePatch(version) ? PATCH_VERSION : version,
  generatedAt: new Date().toISOString(),
  bases,
  mods: [...changed.values()],
  corruptions: usedCorruptions,
  desecrated: usedDesecrated,
  bloodforged: usedBloodforged,
  essences,
  omens,
  icons,
  fr,
  es,
  weights,
  trade,
  tradeRelics,
  exchange,
  tradeBases,
};
await mkdir(dirname(OUTPUT), { recursive: true });
// Write then rename, so a running dev server never reads a half-written file.
await writeFile(`${OUTPUT}.tmp`, JSON.stringify(data));
await rename(`${OUTPUT}.tmp`, OUTPUT);
console.log(
  `PoE2 ${version}: ${Object.keys(bases).length} bases, ${usedMods.length} mods, ${usedCorruptions.length} corruptions, ` +
    `${usedDesecrated.length} desecrated mods, ${usedBloodforged.length} bloodforged mods, ${essences.length} essences, ${Object.keys(omens).length} omens, ` +
    `${Object.keys(icons).length} icons, ${Object.keys(trade).length} trade stats -> ${OUTPUT}`,
);
