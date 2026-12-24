// Trades saved by the user: what goes in the file, and how it is read back. The app keeps
// them in saved.json (src-tauri/src/saved.rs). Reading never trusts the file: it may be damaged, or
// from a version of DabloonPoe or the trade site that had other filters. What can still be used opens,
// and each thing left out or changed is said.

import {
  emptyExchange, emptySearch, findNames, GROUP_TYPES, SECTIONS, sortChoices, STATUSES, statText, TRADE_DATA,
  type AdvancedSearch, type ExchangeSearch, type FilterValue, type StatGroup, type StatRow,
} from "./advanced-trade";

const say = (text: string) => text;

/** Format of an entry's `data`. */
export const SAVED_VERSION = 1;
export type SavedKind = "trade";

/** What the list shows of an entry, without opening it. */
export interface SavedAbout {
  /** What is searched. */
  label: string;
}
export interface SavedEntry {
  id: string;
  kind: SavedKind;
  name: string;
  /** When it was saved, in ms. */
  saved: number;
  version: number;
  about: SavedAbout;
  data?: unknown;
}
/** Something said when an entry opens: a text for t(), and its values. */
export interface Problem {
  text: string;
  vars?: Record<string, string | number>;
}

export interface TradeForm {
  tab: "items";
  search: AdvancedSearch;
  exchange: ExchangeSearch;
  /** The league chosen in the form; "": the one of the options, whichever it is when loaded. */
  league: string;
}

type Raw = Record<string, any>;
const isRaw = (x: unknown): x is Raw => typeof x === "object" && x !== null && !Array.isArray(x);
const raw = (x: unknown): Raw => (isRaw(x) ? x : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const isText = (x: unknown): x is string => typeof x === "string";
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const texts = (x: unknown): string[] => list(x).filter(isText);
const only = (x: Raw, keys: string[], ok: (v: unknown) => boolean): Raw => Object.fromEntries(keys.filter((k) => ok(x[k])).map((k) => [k, x[k]]));

const newer = (version: unknown): Problem[] =>
  isNumber(version) && version > SAVED_VERSION ? [{ text: say("Saved by a newer DabloonPoe: what this version doesn't know is left out.") }] : [];

/** The list's row of an entry: a damaged one keeps its name, so it can be told and deleted. */
export function readEntry(x: unknown): SavedEntry | undefined {
  const e = raw(x);
  if (!isText(e.id) || !isText(e.name) || e.kind !== "trade") return undefined;
  const about = raw(e.about);
  return {
    id: e.id, kind: e.kind, name: e.name, saved: isNumber(e.saved) ? e.saved : 0, version: isNumber(e.version) ? e.version : SAVED_VERSION,
    about: { label: isText(about.label) ? about.label : "" },
    ...("data" in e ? { data: e.data } : {}),
  };
}

const optionText = (section: string, id: string, option: string) =>
  SECTIONS.find((s) => s.id === section)?.filters.find((f) => f.id === id)?.option?.options.find((o) => o.id === option)?.text ?? option;

/** What a search looks for, in a few words of the trade site; "" when it asks for nothing. */
export function tradeLabel(form: TradeForm): string {
  const { search } = form;
  const category = search.filters.type_filters?.category?.option;
  const rows = search.stats.filter((g) => !g.disabled).flatMap((g) => g.rows.filter((r) => !r.disabled));
  return [
    [search.name, search.type].filter(Boolean).join(", ") || search.term.trim() || (category ? optionText("type_filters", "category", category) : ""),
    rows[0] ? statText(rows[0].id).split("\n")[0]! + (rows.length > 1 ? ", …" : "") : "",
  ].filter(Boolean).join(": ");
}
export const aboutTrade = (form: TradeForm): SavedAbout => ({ label: tradeLabel(form) });

/** A trade as saved; the names of its modifiers too, to name them if the site drops them. */
export function packTrade(form: TradeForm): unknown {
  const { search, league } = form;
  const names = Object.fromEntries(search.stats.flatMap((g) => g.rows.map((r) => [r.id, statText(r.id)])));
  return JSON.parse(JSON.stringify({ tab: "items", search, league, names }));
}

const readRange = (x: Raw) => only(x, ["min", "max"], isNumber) as { min?: number; max?: number };
const STAT_GROUPS = new Set(TRADE_DATA.statGroups.map((g) => g.id));
const knownStat = (id: string) => STAT_GROUPS.has(id.slice(0, id.indexOf("."))) && statText(id) !== id;

/** Opens a saved trade; undefined when it holds no search at all. `status`: the listing type of the options. */
export function openTrade(data: unknown, version: unknown, status: string): { form: TradeForm; problems: Problem[] } | undefined {
  const source = raw(data);
  if (!isRaw(source.search)) return undefined;
  const problems = newer(version);
  const names = raw(source.names);
  const nameOf = (id: string) => (isText(names[id]) ? (names[id] as string).split("\n")[0]! : id);
  const readStatus = (x: unknown) => {
    if (STATUSES.some((s) => s.id === x)) return x as string;
    if (x !== undefined) problems.push({ text: say("Its listing type is no longer on the trade site: the one of your options is used.") });
    return status;
  };

  const search = emptySearch(status);
  const s = source.search;
  Object.assign(search, only(s, ["term", "name", "type", "disc"], isText));
  search.status = readStatus(s.status);
  if ((search.name || search.type) && !findNames(`${search.name} ${search.type}`, Infinity).found.some((n) => (!search.name || n.name === search.name) && (!search.type || n.type === search.type)))
    problems.push({ text: say("{name} is no longer in the trade site's item names: the search may be refused or find nothing."), vars: { name: [search.name, search.type].filter(Boolean).join(" ") } });
  const gone: string[] = [];
  for (const [sectionId, values] of Object.entries(raw(s.filters))) {
    const section = SECTIONS.find((g) => g.id === sectionId);
    for (const [id, x] of Object.entries(raw(values))) {
      const def = section?.filters.find((f) => f.id === id);
      const v = raw(x);
      const value: FilterValue = {
        ...(def?.minMax ? readRange(v) : {}),
        ...(def?.option?.options.some((o) => o.id !== null && o.id === v.option) ? { option: v.option } : {}),
        ...(def?.input && isText(v.input) && v.input ? { input: v.input } : {}),
      };
      if (Object.keys(v).some((k) => !(k in value) && v[k] !== "")) gone.push([def?.text ?? id, isText(v.option) && v.option !== value.option ? v.option : ""].filter(Boolean).join(" "));
      if (Object.keys(value).length) (search.filters[sectionId] ??= {})[id] = value;
    }
  }
  if (gone.length) problems.push({ text: say("Filters no longer on the trade site, or that can't be read, are left out: {names}."), vars: { names: gone.join(", ") } });
  search.off = texts(s.off).filter((id) => SECTIONS.some((g) => g.id === id));

  const goneStats: string[] = [];
  let lost = 0;
  if (Array.isArray(s.stats)) {
    search.stats = s.stats.flatMap((x: unknown): StatGroup[] => {
      const g = raw(x);
      if (!GROUP_TYPES.some((k) => k.id === g.type)) { lost++; return []; }
      const rows = list(g.rows).flatMap((y): StatRow[] => {
        const r = raw(y);
        if (!isText(r.id) || !r.id) { lost++; return []; }
        const known = knownStat(r.id);
        if (!known) goneStats.push(nameOf(r.id));
        return [{ id: r.id, ...readRange(r), ...(isNumber(r.weight) ? { weight: r.weight } : {}), ...(r.disabled === true || !known ? { disabled: true } : {}) }];
      });
      return [{ type: g.type, ...readRange(g), ...(g.disabled === true ? { disabled: true } : {}), rows }];
    });
  }
  if (goneStats.length) problems.push({ text: say("No longer among the trade site's modifiers, so switched off: {names}."), vars: { names: goneStats.join(", ") } });
  if (lost) problems.push({ text: say("{n} modifiers or groups can't be read: they are left out."), vars: { n: lost } });

  const sort = raw(s.sort);
  if (isText(sort.key) && sortChoices(search).some((c) => c.key === sort.key)) search.sort = { key: sort.key, dir: sort.dir === "desc" ? "desc" : "asc" };
  else if (sort.key !== undefined) problems.push({ text: say("Its sort order can no longer be used: sorted by price.") });

  const once = problems.filter((p, i) => problems.findIndex((q) => JSON.stringify(q) === JSON.stringify(p)) === i);
  return { form: { tab: "items", search, exchange: emptyExchange(status), league: isText(source.league) ? source.league : "" }, problems: once };
}
