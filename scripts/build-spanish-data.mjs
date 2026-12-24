// Localized game data only: never regenerate bases, modifiers, relics or weights.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
export const statKey = text => text.toLowerCase()
  .replace(/[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–—]\s*[+-]?\d+(?:[.,]\d+)?)?\)?(?:\([^)]*\))?/g, '#')
  .replace(/[+-]#/g, '#').replace(/\s+/g, ' ').trim();
export async function loadSpanish(data) {
  const root = 'https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/a025aebee21c7cda8076186806df482bba791204/renderer/public/data/es/';
  const load = async name => {
    const r = await fetch(root + name, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    return (await r.text()).split('\n').filter(Boolean).map(line => JSON.parse(line));
  };
  const [items, stats] = await Promise.all([load('items.ndjson'), load('stats.ndjson')]);
  const bases = {}, names = {}, toEnglish = {}, toFrench = {};
  for (const it of items) {
    if (it.namespace !== 'ITEM' || !it.refName || !it.name) continue;
    if (it.refName in data.bases) bases[it.name] = it.refName;
    names[it.refName] = it.name;
  }
  for (const st of stats.flatMap(x => x.stats ?? [x])) {
    if (!st.ref) continue;
    const en = statKey(st.ref);
    for (const m of st.matchers ?? []) {
      if (!m.string) continue;
      const opposite = en.replace(/\bincreased\b/, 'reduced').replace(/\bmore\b/, 'less');
      if (m.negate && opposite === en) continue;
      const target = m.negate ? opposite : en;
      toEnglish[statKey(m.string)] = target;
      toFrench[target] ??= m.string;
    }
  }
  if (Object.keys(bases).length < 500 || Object.keys(toEnglish).length < 300) throw new Error('Incomplete Spanish data');
  return { bases, names, toEnglish, toFrench };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = new URL('../src/data/mod-data.json', import.meta.url);
  const data = JSON.parse(await readFile(path, 'utf8'));
  data.es = await loadSpanish(data);
  await writeFile(path, JSON.stringify(data));
  console.log(`Spanish only: ${Object.keys(data.es.bases).length} bases, ${Object.keys(data.es.toEnglish).length} stats; all existing fields preserved`);
}
