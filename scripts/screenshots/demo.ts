// Renders a LazyPoe2 view for a screenshot, with a fake Tauri backend.
// URL: /scripts/screenshots/index.html?view=overlay|main&item=<fixture>&lang=en|fr|es&pick=exalted,chaos&options=1
// Captured by scripts/screenshots.ps1.

import { createApp, nextTick } from "vue";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import App from "../../src/App.vue";
import LabelsView from "../../src/views/LabelsView.vue";
import { applyChanges } from "../../src/settings";
import { WINDOW_ANSWERS } from "./window-answers";
import currencyLayout from "../../src/wealth/currency-layout.json";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "overlay";
const fixtures = import.meta.glob("../../src/item/fixtures/*.txt", { query: "?raw", import: "default", eager: true });
const EMOTIONS = ["Diluted Liquid Greed", "Diluted Liquid Guilt", "Diluted Liquid Ire", "Liquid Despair", "Liquid Disgust", "Liquid Envy", "Liquid Paranoia", "Concentrated Liquid Fear", "Concentrated Liquid Isolation", "Concentrated Liquid Suffering"];
/** With &stash=: a price for most of the Currency tab, the Perfect Jeweller's Orb without one. */
const stashNames = new URLSearchParams(location.search).has("stash") ? Object.values(currencyLayout.slots).filter((name) => !/^(Divine|Exalted|Chaos|Greater Chaos|Regal|Perfect Jeweller's) Orb$|Annulment|Alchemy/.test(name)) : [];
let stashPixels: ArrayBuffer | undefined;
/** Items no fixture shows: written for the demo, not copied from the game. */
const MADE: Record<string, string> = {
  "made-jewel": `Item Class: Jewels
Rarity: Rare
Dusk Shard
Emerald
--------
Item Level: 80
--------
{ Prefix Modifier "Fletcher's" (Tier: 1) — Damage, Attack }
12(6-16)% increased Damage with Bows
{ Suffix Modifier "of Haste" (Tier: 1) — Attack, Speed }
3(2-4)% increased Attack Speed`,
  "made-dagger": `Item Class: Daggers
Rarity: Rare
Viper Stinger
Charged Dirk
--------
Quality: +10% (augmented)
--------
Item Level: 60
--------
{ Prefix Modifier "Serrated" (Tier: 7) — Damage, Physical, Attack }
53(50-64)% increased Physical Damage
{ Prefix Modifier "Champion's" (Tier: 4) — Damage, Physical, Attack }
53(45-54)% increased Physical Damage
+120(98-123) to Accuracy Rating
{ Suffix Modifier "of Shining" (Tier: 3) — Attack }
+10(10-20) to Accuracy Rating
5% increased Light Radius`,
  "made-dagger-full": `Item Class: Daggers
Rarity: Rare
Viper Stinger
Charged Dirk
--------
Item Level: 60
--------
{ Prefix Modifier "Serrated" (Tier: 7) — Damage, Physical, Attack }
53(50-64)% increased Physical Damage
{ Prefix Modifier "Champion's" (Tier: 4) — Damage, Physical, Attack }
53(45-54)% increased Physical Damage
+120(98-123) to Accuracy Rating
{ Suffix Modifier "of Shining" (Tier: 3) — Attack }
+10(10-20) to Accuracy Rating
5% increased Light Radius
{ Suffix Modifier "of Ease" (Tier: 5) — Attack, Speed }
9(8-10)% increased Attack Speed
{ Suffix Modifier "of Menace" (Tier: 6) — Attack, Critical }
12(10-14)% increased Critical Hit Chance`,
  "made-amulet": `Item Class: Amulets
Rarity: Rare
Dusk Charm
Gold Amulet
--------
Item Level: 80
--------
{ Implicit Modifier }
14(12-20)% increased Rarity of Items found
--------
{ Prefix Modifier "Virile" (Tier: 3) — Life }
+92(85-99) to maximum Life
{ Suffix Modifier "of the Furnace" (Tier: 6) — Elemental, Fire, Resistance }
+17(16-20)% to Fire Resistance`,
  "made-amulet-instilled": `Item Class: Amulets
Rarity: Rare
Dusk Charm
Gold Amulet
--------
Item Level: 80
--------
Allocates Succour (enchant)
--------
{ Prefix Modifier "Virile" (Tier: 3) — Life }
+92(85-99) to maximum Life`,
  "made-gem": `Item Class: Skill Gems
Rarity: Gem
Repulsion
--------
Level: 13
Quality: +5%
--------
Sockets: G G G`,
};
const wanted = params.get("item") ?? "rare-crossbow";
const plainText = MADE[wanted] ?? (fixtures[`../../src/item/fixtures/${wanted}.txt`] as string);
/** &corrupted=1: the same item, Corrupted. */
const fixtureText = params.get("corrupted") ? `${plainText.trimEnd()}\n--------\nCorrupted` : plainText;
// &fractured=1: the first prefix is fractured.
const itemText = params.get("fractured") ? fixtureText.replace("{ Prefix Modifier", "{ Fractured Prefix Modifier") : fixtureText;

const settings = {
  notepad: [],
  noteDetails: [],
  shortcuts: {
    // ?modkey=F5: the mod check on a plain key, to show the warning in the options (&modctrl=1: with Ctrl).
    modCheck: params.get("modkey")
      ? params.get("modctrl")
        ? { code: params.get("modkey")!, vk: 0x56, modifiers: ["Ctrl"], label: `Ctrl + ${params.get("modkey")!.replace("Key", "")}` }
        : { code: params.get("modkey")!, vk: 0x74, modifiers: [], label: params.get("modkey")! }
      : { code: "KeyV", vk: 0x56, modifiers: ["Alt"], label: "Alt + V" },
    modCheckSticky: { code: "", vk: 0, modifiers: [], label: "Not set" },
    screenRead: { code: "KeyB", vk: 0x42, modifiers: ["Alt"], label: "Alt + B" },
    tradeSearch: { code: "KeyF", vk: 0x46, modifiers: ["Alt"], label: "Alt + F" },
    tradeSite: { code: "KeyT", vk: 0x54, modifiers: ["Alt"], label: "Alt + T" },
    compare: { code: "", vk: 0, modifiers: [], label: "Not set" },
    hideout: { code: "F5", vk: 0x74, modifiers: [], label: "F5" },
    keepOpen: { code: "ShiftLeft", vk: 0x10, modifiers: [], label: "Shift" },
    closeOverlay: { code: "Escape", vk: 0x1b, modifiers: [], label: "Escape" },
    notepad: { code: "", vk: 0, modifiers: [], label: "Not set" },
    advancedCrafting: { code: "", vk: 0, modifiers: [], label: "Not set" },
    advancedTrading: { code: "", vk: 0, modifiers: [], label: "Not set" },
    showWindow: { code: "", vk: 0, modifiers: [], label: "Not set" },
  },
  hotCorner: { enabled: true, corner: "topRight", delayMs: 2000, inGame: true },
  overlay: { scale: Number(params.get("scale") ?? 1), position: null, opacity: Number(params.get("opacity") ?? 0.96), hiddenSections: (params.get("hide") ?? "").split(",").filter(Boolean), twoColumns: params.get("columns") !== "1", currencyBar: params.get("currencies") !== "0", pinnedStays: true, strikeRemoved: params.get("strike") !== "0" },
  theme: params.get("theme") ?? "glass",
  themeMigrated: true,
  glassMigrated: true,
  language: params.get("lang") ?? "en",
  showChances: true,
  // &marks=1: a few waystone mods marked, and a second profile.
  itemCheck: {
    enabled: true,
    showScore: params.get("score") !== "0",
    compare: true,
    levels: ((params.get("levels") ?? "0,300,420").split(",").map(Number) as number[]).map((min, i, all) => ({
      min: i ? min : null,
      max: all[i + 1] ?? null,
      label: ["Bad gear", "Good gear", "Awesome gear"][i] ?? "",
      color: ["#ff8a8a", "#f0a65a", "#8fd6a8"][i] ?? "",
      listing: (params.get("looks")?.split(",")[i] ?? "") as "",
    })),
    tradeVerdicts: true,
    gradeFrame: (params.get("gradeFrame") ?? "none") as "none",
    scoreFrame: (params.get("scoreFrame") ?? "none") as "none",
    scoreSkip: params.get("scoreSkip")?.split(",") ?? ["Unique", "Charms", "Life Flasks", "Mana Flasks", "Coins", "Tablets", "Relics"],
    weaponSets: (params.get("sets") ?? "swap") as "swap",
    activeSet: Number(params.get("set") ?? 1) as 1,
    tradeSkip: params.get("tradeSkip")?.split(",") ?? ["Unique", "Charms", "Life Flasks", "Mana Flasks", "Coins", "Tablets", "Relics"],
  },
  myGear: params.get("gear")
    ? {
        Gloves: fixtures["../../src/item/fixtures/rare-gloves.txt"] as string,
        "Body Armours": fixtures["../../src/item/fixtures/unique-body.txt"] as string,
        "Weapon 1": fixtures["../../src/item/fixtures/rare-crossbow.txt"] as string,
        "Weapon 2": fixtures["../../src/item/fixtures/magic-sword.txt"] as string,
      }
    : {},
  // &rules=1: item rules on the gloves' fire resistance (low) and life hybrid (good).
  mapCheck: params.get("rules")
    ? {
        enabled: true,
        active: 0,
        profiles: [
          {
            name: "Ranger",
            brick: [],
            danger: [],
            wanted: [],
            items: {
              mode: "exceptions",
              rules: [
                { type: "#% to fire resistance", itemClass: "", good: [1, 2], low: [5, 8], score: 10 },
                { type: "#% increased evasion and energy shield / # to maximum life", itemClass: "", good: [1, 2], fair: [3, 4], score: 15 },
              ],
            },
          },
        ],
      }
    : params.get("marks")
    ? { enabled: true, active: 0, profiles: [{ name: "Ranger", brick: ["monsters deal #% of damage as extra fire"], danger: ["players are periodically cursed with elemental weakness"], wanted: ["#% increased monster damage"] }, { name: "Witch", danger: [], wanted: [] }] }
    : { enabled: true, active: 0, profiles: [{ name: "Default", danger: [], wanted: [] }] },
  screenRead: true,
  screenReadFollow: true,
  screenReadInterval: 2,
  screenReadBest: true,
  screenReadBestColor: "#2fd6a6",
  // &colors=dark: a user's own colours, hard to read on the panes (they are lightened where they are drawn).
  textColors: params.get("colors") ? { currentMods: "#5a2bd0", possibleMods: "#6b7a2a", canRoll: "#0f6b2f", destructive: "#8a1010", priceBars: "#ff2fd0" } : { currentMods: "#8888ff", possibleMods: "#c9c2ad", canRoll: "#7bc67b", destructive: "#e05a4f", priceBars: "#4f8f7b" },
  defaultCurrencies: (params.get("pick") ?? "").split(",").filter(Boolean),
  currencyMulti: params.get("multi") === "1",
  prices: { enabled: true, league: "", units: (params.get("units") ?? "exalted").split(",") },
  trade: { sameBase: false, minPercent: 100, saleType: "securable", tickTierMin: 1, tickTier: 2, bestTiers: 2, listings: 10, totals: "both", uniqueTicks: "rolled", alwaysTick: [], startTicks: "settings", account: "", rarityFilter: "none" },
  chatCommands: params.get("chat") === "1",
  travelAccepted: 0,
  playedCommand: params.get("played") === "1",
  altShortcuts: Object.fromEntries(
    ["modCheck", "modCheckSticky", "screenRead", "tradeSearch", "tradeSite", "compare", "hideout", "keepOpen", "closeOverlay", "showWindow", "notepad", "advancedCrafting", "advancedTrading"].map((k) => [
      k,
      k === "modCheck" && params.get("alt") ? { code: "Mouse4", vk: 0x05, modifiers: [], label: "Mouse Back" } : { code: "", vk: 0, modifiers: [], label: "None" },
    ]),
  ),
  optionsOrder: [],
  optionsCollapsed: [],
  optionsHidden: [],
  checkUpdates: true,
  quitWithGame: false,
  lastUpdateCheck: Math.floor(Date.now() / 1000),
  supporter: null,
  lastSeenVersion: params.get("seen") ?? "0.3.6",
};

// The overlay view loads with ?view=overlay, like the real overlay window.
if (view === "overlay" && !location.search.includes("view=overlay")) history.replaceState(null, "", `?view=overlay&${location.search.slice(1)}`);
mockWindows(view === "overlay" ? "overlay" : "main");
interface Saved { id: string; kind: string; name: string; [key: string]: unknown }
/** The saved crafts and trades, kept while the page is open. */
let saved: Saved[] = [];
let travel = { on: !!params.get("travel"), login: params.get("travel") === "login" };
mockIPC(
  (cmd, args) => {
    switch (cmd) {
      case "get_settings":
        return settings;
      case "save_settings":
        // Kept, so the next read sees it (as the app does).
        return Object.assign(settings, applyChanges<object>(settings, (args as { changes: object }).changes));
      case "saved_list":
        return { entries: saved.filter((e) => e.kind === (args as { kind: string }).kind).map(({ data: _data, ...e }) => e), unreadable: 0, source: "saved" };
      case "saved_get":
        return structuredClone(saved.find((e) => e.id === (args as { id: string }).id));
      case "saved_put": {
        const { entry } = args as { entry: Saved };
        saved = [...saved.filter((e) => e.id !== entry.id), JSON.parse(JSON.stringify(entry))];
        return;
      }
      case "saved_rename":
        saved = saved.map((e) => (e.id === (args as { id: string }).id ? { ...e, name: (args as { name: string }).name } : e));
        return;
      case "saved_delete":
        saved = saved.filter((e) => e.id !== (args as { id: string }).id);
        return;
      case "price_leagues":
        return [
          { name: "Conquerors of Wraeclast", displayName: "Conquerors of Wraeclast", hardcore: false, indexed: true },
          { name: "HC Conquerors of Wraeclast", displayName: "HC Conquerors of Wraeclast", hardcore: true, indexed: false },
          { name: "Standard", displayName: "Standard", hardcore: false, indexed: false },
          { name: "Hardcore", displayName: "Hardcore", hardcore: true, indexed: false },
          { name: "Early Access", displayName: "Early Access", hardcore: false, indexed: false },
        ];
      case "price_overview":
        // &missing=Runes,Idols: these poe.ninja categories don't answer.
        if (params.get("missing")?.split(",").includes((args as { category: string }).category)) throw new Error("no answer");
        // Prices in divines (sample values).
        return {
          items: [
            { id: "divine", name: "Divine Orb" }, { id: "exalted", name: "Exalted Orb" }, { id: "chaos", name: "Chaos Orb" },
            { id: "greater-chaos", name: "Greater Chaos Orb" }, { id: "annul", name: "Orb of Annulment" },
            { id: "regal", name: "Regal Orb" }, { id: "alch", name: "Orb of Alchemy" },
            // The Potent ones without a price, on purpose.
            ...EMOTIONS.map((name) => ({ id: name, name })),
            ...stashNames.map((name) => ({ id: name, name })),
          ],
          lines: [
            { id: "divine", primaryValue: 1, volumePrimaryValue: 4.8, sparkline: { totalChange: 12.4, data: [0, 1.5, 3, 2.2, 6, 9.1, 12.4] } },
            { id: "exalted", primaryValue: 0.00667 }, { id: "chaos", primaryValue: 0.0383 },
            { id: "greater-chaos", primaryValue: 0.21 }, { id: "annul", primaryValue: 0.12 },
            { id: "regal", primaryValue: 0.0021 }, { id: "alch", primaryValue: 0.0018 },
            ...EMOTIONS.map((id, i) => ({ id, primaryValue: 0.002 * (i + 1) ** 2 })),
            ...stashNames.map((id, i) => ({ id, primaryValue: 0.0002 * (i + 1) ** 2 })),
          ],
        };
      // &travel=on|login: turned on, without or with a (made up) login.
      case "travel_status":
        return travel;
      case "travel_turn_on":
        travel = { on: true, login: false };
        return travel;
      case "travel_turn_off":
        travel = { on: false, login: false };
        return travel;
      case "travel_sign_in":
      case "travel_sign_out":
        travel = { on: true, login: cmd === "travel_sign_in" };
        return travel;
      case "trade_travel":
        // &refuse=…: the error of the app.
        if (params.get("refuse")) throw params.get("refuse");
        return;
      case "trade_exchange":
        return {
          total: 562,
          result: Object.fromEntries(
            ["Oswald", "MistyRain", "Kiwi_Bow", "Tarn", "Farrow"].map((name, i) => [
              `x${i}`,
              {
                id: `x${i}`,
                listing: {
                  hideout_token: travel.login ? "demo" : undefined,
                  indexed: new Date(Date.now() - (i + 1) * 33 * 60000).toISOString(),
                  account: { name: `${name}#1234`, lastCharacterName: name },
                  offers: [{ exchange: { currency: "exalted", amount: [148, 149, 150, 152, 155][i] }, item: { currency: "divine", amount: 1, stock: [3, 12, 40, 7, 25][i] } }],
                },
              },
            ]),
          ),
        };
      case "trade_search":
        return { id: "demo", total: 1234, result: Array.from({ length: 30 }, (_, i) => `l${i}`) };
      case "trade_fetch":
        return (args as { ids: string[] }).ids.map((id, i) => ({
          id,
          listing: {
            price: { amount: [1, 1, 2, 3, 3, 5, 8, 10, 15, 20][i] ?? 25, currency: i < 7 ? "exalted" : "divine" },
            account: { name: `${["Oswald", "MistyRain", "Kiwi_Bow", "Tarn"][i % 4]}#1234` },
            hideout_token: travel.login ? "demo" : undefined,
            whisper: i % 3 ? undefined : "@Oswald Hi, I would like to buy…",
            indexed: new Date(Date.now() - (i + 1) * 47 * 60000).toISOString(),
          },
          item: {
            ilvl: 80,
            name: ["Eagle Core", "Storm Bolt", "Dread Thirst"][i % 3],
            typeLine: "Siege Crossbow",
            properties: [
              { name: "[Crossbow]", values: [] },
              { name: "[Quality]", values: [["+20%", 1]] },
              { name: "[Physical] Damage", values: [["48-191", 1]] },
              { name: "Attacks per Second", values: [["1.65", 0]] },
            ],
            implicitMods: ["Grenade Skills have +1 Cooldown Use"],
            explicitMods: [
              { description: "Adds 18 to 31 [Physical] Damage", mods: [{ tier: "P3" }] },
              { description: "Leeches 5.49% of [Physical] Damage as Mana", mods: [{ tier: "S4" }] },
              { description: "Gain 35 Mana per enemy killed", mods: [{ tier: "S2" }] },
              { description: "+30% to [Fire] Resistance", mods: [{ tier: `S${(i % 6) + 1}` }] },
            ],
          },
        }));
      // A screen note (view=note): unlocked unless locked=1; moves and resizes are only recorded.
      case "read_note":
        return {
          text: params.get("note") ?? "poison nodes",
          details: { mode: "text", lines: [], title: "", showTitle: false, appearance: { pinned: true, font: "sans-serif", size: 20, color: "#e8e2d0", background: 0.8, x: 100, y: 200, width: 320, height: 180 } },
          unlocked: params.get("locked") !== "1",
        };
      case "move_note":
      case "resize_note":
      case "edit_note":
        ((window as unknown as { noteCalls?: unknown[] }).noteCalls ??= []).push({ cmd, ...(args as object) });
        return null;
      case "screen_read_stash":
        return stashPixels;
      case "show_labels":
        return emit("labels", args);
      case "overlay_max_height":
        return Number(params.get("maxh") ?? 4000);
      case "take_pending_crash":
        return params.get("crash") ? "called `Option::unwrap()` on a `None` value (src\\overlay.rs:120:42)" : null;
      case "supporter_status":
        // &supporter=1: a donor, without the donate bar.
        return params.get("supporter") === "1";
      case "plugin:app|version":
        return params.get("version") ?? "0.1.0";
      case "plugin:autostart|is_enabled":
        return true;
      default:
        return WINDOW_ANSWERS[cmd] ?? null;
    }
  },
  { shouldMockEvents: true },
);

// &wealth=1: sample Wealth data (never over existing data), and its panel opened. &played=1: with its button.
if (params.get("wealth") && !localStorage.getItem("lazypoe2-wealth-v2")) {
  const league = "Conquerors of Wraeclast", day = 86_400_000, start = Date.now() - 3 * day;
  const values = { "Orb of Transmutation": 0.0018, "Chaos Orb": 0.0383, "Exalted Orb": 0.00667, "Divine Orb": 1, "Regal Orb": 0.0021 };
  const exact = (value: number) => ({ kind: "exact", value });
  const points = [0, 1, 2, 3].map((i) => ({
    id: `p${i}`, league, at: start + i * day, tabId: "t1",
    readings: {
      t1: { at: start + i * day, counts: {
        "Orb of Transmutation": exact(204), "Chaos Orb": exact(40 + i * 9), "Exalted Orb": { kind: "approximate", lower: 1200, upperExclusive: 1300 },
        "Divine Orb": exact(12 + i * 5), "Regal Orb": { kind: "unknown" }, "Orb of Alchemy": exact(31),
      } },
    },
    quote: { fetchedAt: start + i * day, units: { exalted: 0.00667, divine: 1 }, values },
    played: i ? { at: start + i * day - 5000, seconds: 40_000 + i * 5400 } : null,
  }));
  const tabs = ["C", "Gremio"].map((name, i) => ({ id: `t${i + 1}`, name, league }));
  localStorage.setItem("lazypoe2-wealth-v2", JSON.stringify({ version: 2, tabs, points }));
}

document.documentElement.classList.add("screenshot", view);
createApp(App).mount("#app");

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  await wait(400);
  if (params.get("options")) {
    (document.querySelector(".gear") as HTMLElement | null)?.click();
  } else {
    // &item=none: the shortcut pressed with no item under the cursor.
    if (wanted === "none") await emit("item-copy", { status: "failed", error: "No item", trade: params.get("trade") ?? undefined });
    else await emit("item-copy", { status: "copied", text: itemText, trade: (params.get("trade") as "panel" | null) ?? undefined });
    await wait(200);
    if (view === "overlay") (document.querySelector(".currency-toggle") as HTMLElement | null)?.click();
  }
  // &stash=<image of your own, in private/>: a screen read of the game's Currency tab, over that image
  // (its left part, the whole height of the game window).
  if (params.get("stash")) {
    const picture = new Image();
    picture.src = params.get("stash")!;
    await picture.decode();
    const { naturalWidth, naturalHeight } = picture;
    const width = Math.min(naturalWidth, Math.floor(naturalHeight * 0.65)), height = Math.floor(naturalHeight * 0.75);
    const canvas = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d")!;
    canvas.drawImage(picture, 0, 0);
    const { data } = canvas.getImageData(0, 0, width, height);
    for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2]!, data[i]!];
    stashPixels = data.buffer;
    document.body.replaceChildren(Object.assign(picture, { style: `position:absolute;left:0;top:0;width:${naturalWidth / devicePixelRatio}px` }));
    createApp(LabelsView).mount(document.body.appendChild(document.createElement("div")));
    await wait(200);
    await emit("screen-stash", { session: 1, window: "overlay", stash: { width, height, x: 0, y: 0, game: { width: Math.round((naturalHeight * 16) / 9), height: naturalHeight } } });
    await emit("screen-read", { lines: [], error: null, window: "overlay", auto: false, session: 1 });
  }
  // &screen=well|options|none: a screen read at the Well of Souls (Cavalry Boots), its labels over
  // the page: with the item's tooltip, with the options only (item=none: not recognised), with
  // nothing readable (the panel).
  const screen = params.get("screen");
  if (screen) {
    createApp(LabelsView).mount(document.body.appendChild(document.createElement("div")));
    await wait(200);
    const at = (text: string, x: number, y: number, width: number) => ({ text, x, y, width, height: 28 });
    const tooltip = [at("CAVALRY BOOTS", 1270, 20, 296), at("BOOTS", 1370, 93, 98), at("EVASION RATING: 233", 1246, 138, 345), at("TAKE THIS ITEM TO THE WELL OF SOULS TO REVEAL THE DESECRATED MODIFIER", 797, 570, 1240)];
    const options = [at("42% INCREASED EVASION RATING", 380, 1003, 532), at("+153 TO EVASION RATING", 444, 1165, 405), at("41% INCREASED EVASION RATING", 380, 1303, 532), at("+98 TO STUN THRESHOLD", 444, 1348, 404)];
    const lines = screen === "none" ? [at("Inventory", 20, 20, 90)] : [...(screen === "well" ? tooltip : []), ...options];
    await emit("screen-read", { lines, error: null, window: "overlay", auto: false, session: 1 });
  }
  await nextTick();
  await wait(300);
  // &edit=<text>: opens the item check editor of the modifier line holding that text.
  const edit = params.get("edit");
  if (edit) [...document.querySelectorAll<HTMLElement>("li.rule-click")].find((li) => li.innerText.includes(edit))?.click();
  // &scroll=<selector>: brings that part of the page to the top (for screenshots of the options).
  const scroll = params.get("scroll");
  if (scroll) document.querySelector(scroll)?.closest(".option")?.scrollIntoView();
  // &search=<text>: types it in the first search box of that part.
  const search = params.get("search");
  if (scroll && search) {
    const box = document.querySelector<HTMLInputElement>(`${scroll} input[type=search]`);
    if (box) {
      box.value = search;
      box.dispatchEvent(new Event("input"));
    }
  }
  if (params.get("wealth")) (document.querySelector(".wealth-access") as HTMLElement | null)?.click();
  await wait(100);
  // &click=<selector>|<selector>: clicks them one after the other.
  for (const selector of (params.get("click") ?? "").split("|").filter(Boolean)) {
    (document.querySelector(selector) as HTMLElement | null)?.click();
    await wait(150);
  }
  // &switch=es: picks that language in the options' menu, as a user does.
  const menu = document.querySelector<HTMLSelectElement>("select.language");
  if (params.get("switch") && menu) {
    menu.value = params.get("switch")!;
    menu.dispatchEvent(new Event("change"));
  }
  await wait(300);
  // &overflow=1: lists the texts cut or wider than their box, over the page.
  if (params.get("overflow")) {
    const wide = [...document.querySelectorAll<HTMLElement>("#app *")].filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible");
    const out = [...document.querySelectorAll<HTMLElement>("#app button, #app label, #app h1, #app h2, #app p, #app th, #app select")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1);
    const report = document.createElement("pre");
    report.id = "overflow";
    report.hidden = true;
    report.textContent = [...wide, ...out].map((el) => `${el.tagName.toLowerCase()}.${el.className} ${el.scrollWidth}/${el.clientWidth} ${(el.textContent ?? "").trim().slice(0, 60)}`).join("\n");
    document.body.append(report);
  }
  document.title = "ready";
})();
