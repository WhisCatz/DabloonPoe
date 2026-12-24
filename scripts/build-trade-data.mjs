// Builds src/data/trade-data.json: the official trade site's own lists (filters, stats, item names,
// exchange items), as Advanced Trading shows them. Public endpoints, no login, one request each:
// https://www.pathofexile.com/api/trade2/data/{filters,stats,items,static}
//   node scripts/build-trade-data.mjs [folder holding already downloaded filters.json, stats.json…]
import { readFile, writeFile } from "node:fs/promises";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const API = "https://www.pathofexile.com/api/trade2/data/";
const folder = process.argv[2];

async function read(name) {
  if (folder) return JSON.parse(await readFile(`${folder}/${name}.json`, "utf8")).result;
  const res = await fetch(API + name, { headers: { "User-Agent": GGG_USER_AGENT } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return (await res.json()).result;
}

const filters = await read("filters");
const statGroups = await read("stats");
const items = await read("items");
const statics = await read("static");

// The same stat in several groups (explicit, fractured, crafted…) is one row: [number, text, groups].
const stats = new Map();
statGroups.forEach((g, index) => {
  for (const e of g.entries) {
    if (!e.id.startsWith(`${g.id}.`)) throw new Error(`Unexpected stat id ${e.id} in ${g.id}`);
    const short = e.id.slice(g.id.length + 1);
    const key = `${short}\n${e.text}`;
    if (!stats.has(key)) stats.set(key, [short, e.text, []]);
    stats.get(key)[2].push(index);
  }
});

const data = {
  fetchedAt: new Date().toISOString().slice(0, 10),
  filters,
  statGroups: statGroups.map((g) => ({ id: g.id, label: g.label })),
  stats: [...stats.values()],
  // [base type, unique's name, discriminator ("legacy")]
  items: items.map((g) => ({ id: g.id, label: g.label, entries: g.entries.map((e) => (e.disc ? [e.type, e.name ?? "", e.disc] : e.name ? [e.type, e.name] : [e.type])) })),
  // The exchange's items: [id, name, icon on the CDN]; the "sep" rows are only headings on the site.
  exchange: statics
    .map((g) => ({ id: g.id, label: g.label ?? g.id, entries: g.entries.filter((e) => e.id !== "sep").map((e) => [e.id, e.text, (e.image ?? "").replace("/gen/image/", "")]) }))
    .filter((g) => g.entries.length),
};
await writeFile(new URL("../src/data/trade-data.json", import.meta.url), JSON.stringify(data) + "\n");
console.log(`trade-data.json: ${data.stats.length} stats, ${items.reduce((n, g) => n + g.entries.length, 0)} item names, ${data.exchange.reduce((n, g) => n + g.entries.length, 0)} exchange items.`);
