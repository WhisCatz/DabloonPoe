// Builds src/data/instilling.json: the passive skills an amulet can be instilled with, and the three
// Liquid Emotions of each, in order. Sources, both GGG's own:
// - https://github.com/grindinggear/poe2-skilltree-export (data.json, pinned to a commit): name,
//   effect and `recipe` of each passive;
// - the trade site's stat lists (www, fr, es): every "Allocates …" enchantment, checked one by one
//   against the recipes, and the French and Spanish names.
//   node scripts/build-instilling.mjs [folder holding data.json, stats_www.json, stats_fr.json, stats_es.json]
import { readFile, writeFile } from "node:fs/promises";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const REPO = "grindinggear/poe2-skilltree-export";
// To update: the last commit of the repository, its date and its tag.
const COMMIT = "1a72b08b75823aae3110523a81f164a99511e7e7";
const DATE = "2026-12-23";
const VERSION = "1.0.1";
const ALLOCATES = "enchant.stat_2954116742|";
const folder = process.argv[2];

async function read(name, url) {
  if (folder) return JSON.parse(await readFile(`${folder}/${name}.json`, "utf8"));
  const res = await fetch(url, { headers: { "User-Agent": GGG_USER_AGENT } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}
const tree = await read("data", `https://raw.githubusercontent.com/${REPO}/${COMMIT}/data.json`);
/** Skill → "Allocates …" of a language, without its verb. */
async function names(site) {
  const { result } = await read(`stats_${site}`, `https://${site}.pathofexile.com/api/trade2/data/stats`);
  const entries = result.flatMap((g) => g.entries).filter((e) => e.id.startsWith(ALLOCATES));
  return new Map(entries.map((e) => [Number(e.id.slice(ALLOCATES.length)), e.text.replace(/^(Allocates|Attribue|Asigna) /, "")]));
}
const english = await names("www");
const french = await names("fr");
const spanish = await names("es");

const catalogue = JSON.parse(await readFile(new URL("../src/data/crafting-catalogue.json", import.meta.url), "utf8"));
const emotionNames = catalogue.entries.map((e) => e.name).filter((n) => /\bLiquid\b/.test(n));
/** "[MoltenFissure|Molten Fissures]" → "Molten Fissures". */
const plain = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1");

const nodes = Object.values(tree.nodes).filter((n) => n.recipe).sort((a, b) => a.name.localeCompare(b.name, "en") || a.skill - b.skill);
const ORDER = ["Diluted", "Liquid", "Concentrated", "Potent"];
const rank = (name) => ORDER.indexOf(name.split(" ")[0]);
const emotions = [...new Set(nodes.flatMap((n) => n.recipe))]
  .map((id) => emotionNames.find((name) => name.replaceAll(" ", "") === id) ?? id)
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, "en"));
const index = (id) => emotions.findIndex((name) => name.replaceAll(" ", "") === id);

const problems = [
  ...emotions.filter((name) => !name.includes(" ")).map((id) => `unknown emotion ${id}`),
  ...nodes.filter((n) => n.recipe.length !== 3).map((n) => `${n.name}: ${n.recipe.length} emotions`),
  ...nodes.filter((n) => english.has(n.skill) && english.get(n.skill) !== n.name).map((n) => `${n.name}: ${english.get(n.skill)} on the trade site`),
  ...[...english].filter(([skill]) => !nodes.some((n) => n.skill === skill)).map(([, name]) => `${name}: no recipe`),
];
// After a patch the trade site lists a new passive only later: GGG's recipe is enough to show it.
const unlisted = nodes.filter((n) => !english.has(n.skill)).map((n) => n.name);
if (unlisted.length > 10) problems.push(`${unlisted.length} passives missing on the trade site`);
if (unlisted.length) console.warn(`Not on the trade site yet: ${unlisted.join(", ")}`);
if (problems.length) throw new Error(problems.join("\n"));

// A passive moved on the tree has another number: until the site lists it, its known names are kept.
const before = JSON.parse(await readFile(new URL("../src/data/instilling.json", import.meta.url), "utf8")).passives;
const local = (map, n, column) => {
  const name = map.get(n.skill) ?? before.find((p) => p[1] === n.name)?.[column];
  return name && name !== n.name ? name : 0;
};
const data = {
  source: `https://github.com/${REPO}`,
  version: VERSION,
  commit: COMMIT,
  date: DATE,
  names: "https://www.pathofexile.com/api/trade2/data/stats",
  fetchedAt: new Date().toISOString().slice(0, 10),
  emotions,
  // [skill, name, effect, the three emotions, French name, Spanish name, 1: not on the tree]
  passives: nodes.map((n) => [n.skill, n.name, n.stats.map(plain).join("\n"), n.recipe.map(index), local(french, n, 4), local(spanish, n, 5), n.isBlighted ? 1 : 0]),
};
// One passive a line: readable changes.
const json = JSON.stringify(data, null, 1).replace(/"passives": \[[\s\S]*\]/, () => `"passives": [\n${data.passives.map((p) => JSON.stringify(p)).join(",\n")}\n]`);
await writeFile(new URL("../src/data/instilling.json", import.meta.url), json + "\n");
console.log(`instilling.json: ${nodes.length} passives, ${emotions.length} emotions, ${json.length} bytes.`);
