// Icons of the Currency tab's items, from the official trade site's static data (as build-mod-data.mjs):
// node scripts/wealth-icons.mjs → src/wealth/icons.json
import { readFileSync, writeFileSync } from "node:fs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const names = Object.values(JSON.parse(readFileSync("src/wealth/currency-layout.json", "utf8")).slots);
const res = await fetch("https://www.pathofexile.com/api/trade2/data/static", { headers: { "User-Agent": GGG_USER_AGENT } });
if (!res.ok) throw new Error(`trade static data: HTTP ${res.status}`);
const entries = (await res.json()).result.flatMap((group) => group.entries);
const icons = {};
for (const name of names) {
  const image = entries.find((e) => e.text === name)?.image;
  if (image?.startsWith("/gen/image/")) icons[name] = image.slice("/gen/image/".length);
  else console.warn(`no icon: ${name}`);
}
writeFileSync("src/wealth/icons.json", `${JSON.stringify(icons, null, 2)}\n`);
console.log(`${Object.keys(icons).length}/${names.length} icons`);
