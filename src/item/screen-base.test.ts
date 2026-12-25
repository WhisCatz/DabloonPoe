import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { ruleKey } from "./item-rules";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { inTooltip, readBase, wellNotes } from "./screen-base";
import { readTiers, screenItem, tierColumnX, tierRankFor } from "./screen-families";
import type { ScreenLine } from "./screen-read";
import { ruleFromRank } from "./stat-ranking";

const data = modData as unknown as ModData;
/** A line centred on `cx`, as in a tooltip or the Well's list. */
const at = (text: string, cx: number, y: number, height = 28): ScreenLine => ({ text, x: Math.round(cx - text.length * 9), y, width: text.length * 18, height });

/** The three options of the user's screenshot (23 December 2026), where they were. */
const OPTIONS = [
  at("42% INCREASED EVASION RATING", 646, 1003),
  at("+153 TO EVASION RATING", 646, 1165),
  at("41% INCREASED EVASION RATING", 646, 1303),
  at("+98 TO STUN THRESHOLD", 646, 1348),
];
const NOTE = "TAKE THIS ITEM TO THE WELL OF SOULS TO REVEAL THE DESECRATED MODIFIER";
/** The boots' tooltip in the same screenshot, with this name. */
const tooltip = (name: string[], note = NOTE, cx = 1418) => [
  at("PHOENIX TRAIL", cx, -10 - 44 * (name.length - 1)),
  ...name.map((n, i) => at(n, cx, 20 - 44 * (name.length - 1 - i))),
  at("BOOTS", cx, 93),
  at("EVASION RATING: 233", cx, 138),
  at("REQUIRES: LEVEL 70, 89 DEX", cx, 200),
  at("30% INCREASED MOVEMENT SPEED", cx, 262),
  at("+125 TO MAXIMUM LIFE", cx, 306),
  at("+44% TO FIRE RESISTANCE", cx, 351),
  at("+36% TO COLD RESISTANCE", cx, 396),
  at("46% REDUCED FREEZE DURATION ON YOU", cx, 440),
  ...(note ? [at(note, cx, 570)] : []),
];
const WELL = at("THE WELL OF SOULS", 646, 384);
const boots = [...tooltip(["CAVALRY BOOTS"]), WELL, ...OPTIONS];

const rare = (itemClass: string, base: string) => parseItem([`Item Class: ${itemClass}`, "Rarity: Rare", "Grim Shell", base, "--------", "Item Level: 80"].join("\n"))!;
const buckler = rare("Bucklers", "Leather Buckler");
const vest = rare("Body Armours", "Leather Vest");
const checkedBoots = rare("Boots", "Cavalry Boots");

const inWell = (checked: typeof buckler | null, lines: ScreenLine[]) => {
  const { target, matches } = readTiers(checked, lines, data);
  const notes = wellNotes(lines);
  const options = matches.filter((m) => m.y > 900 && !notes.some((n) => inTooltip(m, n)));
  return { target, tiers: options.map((m) => (m.unsure ? "?" : `T${m.rank}/${m.of}`)) };
};
const RIGHT = ["T6/7", "T1/7", "T1/6"];

describe("the Well of Souls' tiers are the ones of the item on screen", () => {
  it("gives the boots' tiers whatever was checked before", () => {
    for (const checked of [buckler, vest, null, checkedBoots]) {
      const { target, tiers } = inWell(checked, boots);
      expect(target).toMatchObject({ from: "screen", base: "Cavalry Boots" });
      expect(tiers).toEqual(RIGHT);
    }
  });

  it("uses the last item checked when no base could be read, and says so", () => {
    const unread = [...tooltip(["C V LR B TS"]), WELL, ...OPTIONS];
    expect(inWell(checkedBoots, unread)).toMatchObject({ target: { from: "last", base: "Cavalry Boots" }, tiers: RIGHT });
    expect(inWell(buckler, OPTIONS).target).toMatchObject({ from: "last", base: "Leather Buckler" });
  });

  // Evasion with stun threshold only goes on boots and shields, with the same six tiers.
  it("gives no tier that depends on the item when nothing says which one it is", () => {
    expect(inWell(null, OPTIONS)).toMatchObject({ target: { from: "unknown" }, tiers: ["?", "?", "T1/6"] });
    // The same on every item that can have it.
    const { matches } = readTiers(null, [at("35% INCREASED MOVEMENT SPEED", 646, 1003)], data);
    expect(matches.map((m) => [m.rank, m.unsure])).toEqual([[1, undefined]]);
  });

  it("doesn't join two options in a modifier of two lines", () => {
    // A body armour has a modifier with both lines: "42% increased" and "+153 to" aren't it.
    expect(inWell(vest, OPTIONS).tiers.slice(0, 2)).toEqual(["T7/8", "T5/11"]);
  });

  it("isn't misled by a name on the ground", () => {
    const drop = at("GLASS SHANK", 200, 700);
    expect(inWell(buckler, [...boots, drop]).tiers).toEqual(RIGHT);
    expect(inWell(checkedBoots, [drop, ...OPTIONS])).toMatchObject({ target: { from: "last", base: "Cavalry Boots" }, tiers: RIGHT });
  });
});

describe("reading the base", () => {
  const base = (...name: string[]) => readBase([...tooltip(name), WELL, ...OPTIONS], data);
  const one = (name: string) => ({ kind: "one", base: name, tooltip: true });

  it("takes OCR slips, affix names, Runeforged variants and a name on two lines", () => {
    expect(base("CAVALRY B00TS")).toEqual(one("Cavalry Boots"));
    expect(base("CAVAIRY BOOTS")).toEqual(one("Cavalry Boots"));
    expect(base("CAVALRYBOOTS")).toEqual(one("Cavalry Boots"));
    expect(base("CAVA LRY BOOT5")).toEqual(one("Cavalry Boots"));
    expect(base("STALWART CAVALRY BOOTS OF THE FOX")).toEqual(one("Cavalry Boots"));
    expect(base("RUNEFORGED CAVALRY BOOTS")).toEqual(one("Runeforged Cavalry Boots"));
    expect(base("RUNEFORCED CAVALRY BOOTS")).toEqual(one("Runeforged Cavalry Boots"));
    expect(base("STALWART CAVALRY", "BOOTS OF THE FOX")).toEqual(one("Cavalry Boots"));
  });

  it("takes the item to reveal, not the one compared with it", () => {
    const worn = [at("DREAD SHELL", 400, 0), at("LEATHER VEST", 400, 40), at("BODY ARMOUR", 400, 100), at("EVASION RATING: 50", 400, 140)];
    expect(readBase([...boots, ...worn], data)).toEqual(one("Cavalry Boots"));
    // No note read: neither is sure, unless one of them was checked.
    const both = [...tooltip(["CAVALRY BOOTS"], ""), ...worn, ...OPTIONS];
    expect(readBase(both, data).kind).toBe("several");
    expect(inWell(null, both)).toMatchObject({ target: { from: "unknown" }, tiers: ["?", "?", "T1/6"] });
    expect(inWell(buckler, both).target.from).toBe("unknown");
    expect(inWell(checkedBoots, both)).toMatchObject({ target: { base: "Cavalry Boots" }, tiers: RIGHT });
  });

  it("finds every base by its own name, or one with the same modifiers", () => {
    for (const [label, name] of Object.keys(data.bases).map((b) => [b, b]).filter((_, i) => i % 23 === 0)) {
      const read = readBase([at(label.toUpperCase(), 500, 0), at("REQUIRES: LEVEL 70", 500, 40)], data);
      expect(read, `${label}: ${JSON.stringify(read)}`).toMatchObject({ kind: "one" });
      expect(readTiers(null, [at(label, 500, 0)], data).target.base, name).toBeTruthy();
    }
  }, 30_000);
});

describe("screenItem", () => {
  it("keeps the item checked before an omen", () => {
    const omen = parseItem(["Item Class: Omen", "Rarity: Currency", "Omen of Light", "--------", "Stack Size: 1/10"].join("\n"))!;
    expect(screenItem(omen, checkedBoots, data)).toBe(checkedBoots);
  });
});

describe("Well of Souls stale-base guard, alignment, and stat ranks", () => {
  it("rejects a stale last-checked helmet when most Well of Souls lines are weapon mods", () => {
    const hood = rare("Helmets", "Trapper Hood");
    const swordWell = [
      at("ADDS 34 TO 60 COLD DAMAGE", 960, 620),
      at("+90 TO ACCURACY RATING", 960, 740),
      at("CHANNELLING SKILLS DEAL 90% INCREASED DAMAGE", 960, 860),
    ];
    const { target, matches } = readTiers(hood, swordWell, data);
    expect(target.from).toBe("unknown");
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it("aligns Well of Souls tier badges to a single far-right column beyond the widest line", () => {
    const lines = [
      at("ADDS 34 TO 60 COLD DAMAGE", 960, 620, 24),
      at("+90 TO ACCURACY RATING", 960, 740, 24),
      at("CHANNELLING SKILLS DEAL 90% INCREASED DAMAGE", 960, 860, 24),
    ];
    const x = tierColumnX(lines);
    for (const l of lines) expect(x).toBeGreaterThanOrEqual(l.x + l.width);
  });

  it("resolves S+, S, A, B native stat ranks and omits C/unranked", () => {
    const { target, matches } = readTiers(checkedBoots, [at("35% INCREASED MOVEMENT SPEED", 646, 1003), at("+153 TO EVASION RATING", 646, 1165)], data);
    const msKey = ruleKey((matches[0].family.allTiers[0] ?? matches[0].family.tiers[0]).text);
    const evKey = ruleKey((matches[1].family.allTiers[0] ?? matches[1].family.tiers[0]).text);
    const rules = {
      mode: "global" as const,
      rules: [
        { type: msKey, itemClass: "", ...ruleFromRank("S+") },
        { type: evKey, itemClass: "", ...ruleFromRank("C") },
      ],
    };
    expect(tierRankFor(matches[0], target, rules, data)).toBe("S+");
    expect(tierRankFor(matches[1], target, rules, data)).toBeUndefined();
  });
});
