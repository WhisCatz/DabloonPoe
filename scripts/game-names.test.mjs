import { describe, expect, it } from "vitest";
import { fillNames, localNames } from "./game-names.mjs";

const item = (name, release_state = "released") => ({ name, release_state });
const english = { a: item("Bat Idol"), b: item("Bear Idol"), c: item("New Amulet"), d: item("[DNT] Axe"), e: item("Old", "unreleased"), f: item("Untranslated") };
const french = { a: item("Idole chauve-souris"), b: item("Idole ours"), c: item("Nouvelle amulette"), d: item("x"), e: item("y") };

describe("names from the game files", () => {
  it("pairs both languages by the game's own ids, without the leftovers", () => {
    expect([...localNames(english, french)]).toEqual([["Bat Idol", "Idole chauve-souris"], ["Bear Idol", "Idole ours"], ["New Amulet", "Nouvelle amulette"]]);
  });
  it("only fills what is missing", () => {
    const target = { bases: { "Ancienne base": "Old Base" }, names: { "Bear Idol": "Idole de l'ours" } };
    fillNames(target, { names: localNames(english, french), bases: { "New Amulet": {}, "Old Base": {} }, wanted: (n) => / Idol$/.test(n) });
    expect(target).toEqual({
      bases: { "Ancienne base": "Old Base", "Nouvelle amulette": "New Amulet" },
      names: { "Bear Idol": "Idole de l'ours", "Bat Idol": "Idole chauve-souris" },
    });
  });
  it("keeps the previous names when the export can't be read", () => {
    const previous = { bases: { "Nouvelle amulette": "New Amulet" }, names: { "Bat Idol": "Idole chauve-souris" } };
    const target = fillNames({ bases: {}, names: {} }, { names: null, previous, bases: { "New Amulet": {} }, wanted: () => true });
    expect(target).toEqual(previous);
  });
});
