// Builds src/data/crafting-catalogue.json: every entry of the 15 public economy catalogues, plus the
// crafting items LazyPoe2 knows outside them, each with the game's own description (RePoE).
//   node scripts/build-crafting-catalogue.mjs                 refreshes the descriptions
//   node scripts/build-crafting-catalogue.mjs --catalogues d  also reads new catalogue names from
//     d/catalog-<Category>.json (poe.ninja overviews, see crafting-coverage.mjs) and their date
//     --snapshot YYYY-MM-DD
import fs from "node:fs";
import { patchedBases } from "./game-patch.mjs";
const OUT = "src/data/crafting-catalogue.json";
const SOURCE = "https://repoe-fork.github.io/poe2/base_items.min.json";
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const previous = fs.existsSync(OUT) ? read(OUT) : { snapshot: "", entries: [] };
const data = read("src/data/mod-data.json");
const utility = read("src/data/utility-crafting.json");

/** Name -> catalogue category. */
const categories = new Map(previous.entries.filter((e) => e.category).map((e) => [e.name, e.category]));
let snapshot = arg("--snapshot") ?? previous.snapshot;
const dir = arg("--catalogues");
if (dir) {
  if (!arg("--snapshot")) throw new Error("--snapshot YYYY-MM-DD is required with --catalogues");
  categories.clear();
  for (const file of fs.readdirSync(dir).filter((f) => /^catalog-.*\.json$/.test(f)).sort())
    for (const item of read(`${dir}/${file}`).items ?? []) categories.set(item.name, file.slice(8, -5));
}
if (!categories.size) throw new Error("No catalogue names: give --catalogues");

// Waystones are items to craft, not something used to craft.
const names = new Set([
  ...categories.keys(),
  ...Object.keys(data.exchange ?? {}).filter((n) => !/^Waystone \(Tier \d+\)$/.test(n)),
  ...Object.keys(data.omens),
  ...data.essences.map((e) => e.name),
  ...utility.catalysts.map((c) => c.name),
  ...utility.augments.map((a) => a.name),
]);

const local = arg("--base-items");
const version = await fetch(SOURCE.replace("base_items.min.json", "version.txt"), { signal: AbortSignal.timeout(60000) }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} version.txt`))));
const items = Object.values(patchedBases(local ? read(local) : await fetch(SOURCE, { signal: AbortSignal.timeout(60000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${SOURCE}`)))), version.trim()));
const plain = (text) => (text ?? "").replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2").replace(/\[([^\]]*)\]/g, "$1").replace(/\s*\r?\n\s*/g, " ").trim();
const texts = new Map();
for (const item of items) {
  if (!names.has(item.name) || item.release_state !== "released") continue;
  const text = { description: plain(item.properties?.description), directions: plain(item.properties?.directions) };
  const known = texts.get(item.name);
  if (!known || (!known.description && text.description)) texts.set(item.name, text);
}
const augments = new Set(utility.augments.map((a) => a.name));
const entries = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((name) => {
  const { description, directions } = texts.get(name) ?? {};
  return {
    name,
    ...(categories.has(name) ? { category: categories.get(name) } : {}),
    // The augments' effects and directions are in utility-crafting.json.
    ...(description && !augments.has(name) ? { description } : {}),
    ...(directions && !augments.has(name) ? { directions } : {}),
  };
});
const head = JSON.stringify({ version: data.version, source: SOURCE, snapshot }).slice(0, -1);
fs.writeFileSync(OUT, `${head},"entries":[\n${entries.map((e) => JSON.stringify(e)).join(",\n")}\n]}\n`);
console.log(`${entries.length} entries, ${categories.size} from the catalogues, ${entries.filter((e) => e.description || e.directions).length} described`);
