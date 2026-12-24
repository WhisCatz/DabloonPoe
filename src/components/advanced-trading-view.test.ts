// @vitest-environment view
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { type Component } from "vue";
import official from "../item/fixtures/trade-filters-official.json";
import rareGloves from "../item/fixtures/rare-gloves.txt?raw";
import { click, createViewApp, enter, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn(), openUrl: vi.fn() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: calls.openUrl }));
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

const listing = (id: string) => ({ id, listing: { price: { amount: 5, currency: "divine" }, account: { name: "Seller#1" }, indexed: "2026-12-22T00:00:00Z" }, item: { typeLine: "Gold Ring", ilvl: 80 } });
beforeEach(() => {
  calls.openUrl.mockReset();
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "price_leagues") return [{ name: "Standard", displayName: "Standard", hardcore: false, indexed: true }];
    if (command === "trade_search") return { id: "s1", total: 5000, result: Array.from({ length: 25 }, (_, i) => `l${i}`) };
    if (command === "trade_fetch") return args.ids.map(listing);
    if (command === "trade_exchange") return { total: 1, result: { a: { id: "a", listing: { account: { name: "X#1" }, offers: [{ exchange: { currency: "exalted", amount: 270 }, item: { currency: "divine", amount: 1, stock: 9 } }] } } } };
    return false;
  });
});

const { default: AdvancedTrading } = await import("./AdvancedTrading.vue");
const { readItem } = await import("../mod-data");
const { startFromItem } = await import("../item/advanced-trade");
const { modData } = await import("../mod-data");
function open(copied?: string, more: object = {}) {
  const root = new ViewNode("root");
  const app = createViewApp(AdvancedTrading as Component, { item: copied ? readItem(copied) : null, league: "Standard", back: "Close", ...more });
  const problems: string[] = [];
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  if (problems.length) throw new Error(problems[0]);
  return { root, problems, close: () => app.unmount() };
}
const sent = (command: string) => calls.invoke.mock.calls.filter(([c]) => c === command).map(([, args]) => args as any);
const button = (root: ViewNode, cls: string) => root.all("button", cls)[0]!;
/** The query the Trade site button opens now. */
async function siteQuery(root: ViewNode) {
  calls.openUrl.mockReset();
  await click(button(root, "site"));
  return JSON.parse(decodeURIComponent((calls.openUrl.mock.calls[0]![0] as string).split("?q=")[1]!));
}
async function fresh(root: ViewNode) {
  await click(button(root, "clear"));
  for (const fold of root.all("button", "fold")) if (!fold.props["aria-expanded"]) await click(fold);
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

it("every filter and every choice of the official list is in the view, and makes the right query", async () => {
  const { root, problems, close } = open();
  await fresh(root);
  let checked = 0;
  for (const group of official.result as any[]) {
    for (const f of group.filters) {
      if (group.id === "status_filters") {
        const select = root.all("select", "status")[0]!;
        expect(select.all("option").map((o) => o.props.value)).toEqual(f.option.options.map((o: any) => o.id));
        for (const o of f.option.options) {
          await enter(select, o.id);
          expect((await siteQuery(root)).query.status).toEqual({ option: o.id });
          checked++;
        }
        continue;
      }
      const key = `${group.id}.${f.id}`;
      const box = () => root.all("div", "filter").find((d) => d.props["data-filter"] === key)!;
      expect(box(), key).toBeDefined();
      expect(box().text).toContain(f.text);
      const asked = async () => (await siteQuery(root)).query.filters?.[group.id]?.filters?.[f.id];
      if (f.option) {
        const select = box().all("select")[0]!;
        expect(select.all("option").map((o) => [o.props.value, o.text])).toEqual(f.option.options.map((o: any) => [o.id ?? "", o.text]));
        for (const o of f.option.options) {
          await enter(select, o.id ?? "");
          expect(await asked(), `${key} ${o.text}`).toEqual(o.id === null ? undefined : { option: o.id });
          checked++;
        }
        await enter(select, "");
      }
      if (f.minMax) {
        await enter(box().all("input", "min")[0]!, "2,5");
        await enter(box().all("input", "max")[0]!, "9");
        expect(await asked(), key).toEqual({ min: 2.5, max: 9 });
        checked++;
      }
      if (f.input) {
        await enter(box().all("input", "text")[0]!, " Name#1234 ");
        expect(await asked(), key).toEqual({ input: "Name#1234" });
        checked++;
      }
    }
  }
  expect(checked).toBe(182);
  expect(problems).toEqual([]);
  close();
}, 120_000);

it("a section switched off keeps its filters without applying them", async () => {
  const { root, close } = open();
  await fresh(root);
  const ilvl = () => root.all("div", "filter").find((d) => d.props["data-filter"] === "type_filters.ilvl")!;
  await enter(ilvl().all("input", "min")[0]!, "80");
  await (root.all("label", "applied")[0]!.all("input")[0]!.props.onChange as () => void)();
  await flush();
  expect((await siteQuery(root)).query.filters.type_filters.disabled).toBe(true);
  await click(button(root, "primary"));
  await flush();
  expect(sent("trade_search")[0].query.query.filters).toBeUndefined();
  close();
});

it("searches only on the button, 10 listings at a time, and never while filters change", async () => {
  const { root, problems, close } = open(rareGloves);
  await fresh(root);
  await enter(root.all("input", "finder")[0]!, "maximum life");
  await click(button(root, "found-stat"));
  await enter(root.all("input", "finder")[0]!, "");
  expect(sent("trade_search")).toEqual([]);
  await click(button(root, "primary"));
  await flush();
  expect(sent("trade_search")).toHaveLength(1);
  expect(sent("trade_search")[0].query.query.stats[0].filters).toHaveLength(1);
  expect(sent("trade_fetch").map((a) => a.ids.length)).toEqual([10]);
  await click(button(root, "load-more"));
  await flush();
  await click(button(root, "load-more"));
  await flush();
  expect(sent("trade_fetch").map((a) => a.ids.length)).toEqual([10, 10, 5]);
  expect(root.all("button", "load-more")).toEqual([]);
  expect(root.all("table", "listings")[0]!.all("tr")).toHaveLength(25);
  expect(problems).toEqual([]);
  close();
});

it("every kind of modifier group can be added, filled and removed; a weighted one isn't sent without a login", async () => {
  const { root, problems, close } = open();
  await fresh(root);
  const kinds = root.all("button", "new-group");
  expect(kinds.map((k) => k.text)).toEqual(["+ And", "+ Not", "+ If", "+ Count", "+ Weighted Sum", "+ Weighted Sum v2"]);
  for (const k of kinds) await click(k);
  const groups = () => root.all("section", "group");
  expect(groups()).toHaveLength(7);
  for (let i = 1; i < 7; i++) {
    await enter(groups()[i]!.all("input").find((x) => x.props.type === "search")!, "maximum life");
    await click(groups()[i]!.all("button", "stat")[0]!);
  }
  await enter(groups()[5]!.all("input", "weight")[0]!, "3");
  await enter(groups()[4]!.all("input", "max")[0]!, "4");
  const { stats } = (await siteQuery(root)).query;
  expect(stats.map((g: any) => g.type)).toEqual(["and", "and", "not", "if", "count", "weight", "weight2"]);
  expect(stats.slice(1).every((g: any) => g.filters.length === 1)).toBe(true);
  expect(stats[5].filters[0].value).toEqual({ weight: 3 });
  expect(stats[4].value).toEqual({ min: 1, max: 4 });
  await click(button(root, "primary"));
  await flush();
  expect(sent("trade_search")).toEqual([]);
  expect(root.all("p", "error")[0]!.text).toContain("logged in");
  for (let i = 0; i < 2; i++) await click(groups()[5]!.all("button", "remove")[0]!);
  await click(button(root, "primary"));
  await flush();
  expect(sent("trade_search")).toHaveLength(1);
  for (const cls of ["affix", "affix", "affix"]) await click(button(root, cls));
  expect(problems).toEqual([]);
  close();
});

it("opens filled from the item, keeps the edits, restarts from the item and clears everything", async () => {
  const item = readItem(rareGloves)!;
  const first = open(undefined, { item });
  const start = startFromItem(item, modData).search;
  expect((await siteQuery(first.root)).query.filters.type_filters.filters.category.option).toBe("armour.gloves");
  await enter(first.root.all("select", "status")[0]!, "any");
  first.close();
  const again = open(undefined, { item });
  expect((await siteQuery(again.root)).query.status.option).toBe("any");
  await click(button(again.root, "from-item"));
  expect((await siteQuery(again.root)).query.status.option).toBe(start.status);
  await click(button(again.root, "clear"));
  expect((await siteQuery(again.root)).query).toEqual({ status: { option: "securable" }, stats: [{ type: "and", filters: [] }] });
  again.close();
});

it("names are found without an item: a unique, then any item again", async () => {
  const { root, close } = open();
  await fresh(root);
  await enter(root.all("input").find((i) => i.props.id === "trade-name")!, "headhunter");
  await click(button(root, "name-choice"));
  expect((await siteQuery(root)).query).toMatchObject({ name: "Headhunter", type: expect.any(String) });
  await click(button(root, "unname"));
  expect((await siteQuery(root)).query.name).toBeUndefined();
  close();
});

it("a search left for the browser or a click in the game is found again when the same item is copied again", async () => {
  const { rememberItem } = await import("../item/item-work");
  const copied = () => { const item = readItem(rareGloves)!; rememberItem(item, rareGloves); return item; };
  const first = open(undefined, { item: copied() });
  await fresh(first.root);
  const level = (root: ViewNode) => root.all("div", "filter").find((d) => d.props["data-filter"] === "type_filters.ilvl")!.all("input", "min")[0]!;
  await enter(level(first.root), "77");
  await click(button(first.root, "primary"));
  await flush();
  expect(first.root.all("section", "results")).toHaveLength(1);
  first.close();

  const again = open(undefined, { item: copied() });
  expect(level(again.root).props.value).toBe(77);
  expect(again.root.all("section", "results")).toHaveLength(1);
  // Restart from the item is still one click away.
  await click(button(again.root, "from-item"));
  expect(again.root.all("section", "results")).toHaveLength(0);
  again.close();
});
