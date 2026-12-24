import { describe, expect, it } from "vitest";
import { compareVersions, isBeforePatch, keepMissing, patchedBases, patchedMods, patchedRecipes, patchedWeight, trustedRecipes } from "./game-patch.mjs";

const mod = (text, tag = "ring") => ({ text, groups: ["G"], spawn_weights: [{ tag, weight: 1 }] });
const patch = {
  version: "1.0.1",
  texts: { A: ["(8-12)% increased Fire Damage", "(12-14)% increased Fire Damage"] },
  tags: { B: ["scepter", "sceptre"] },
  mods: { N: mod("new") },
  bases: { New: { name: "New Amulet" }, Known: { name: "Known Ring" } },
  baseChanges: { Vest: { evasion: [187, 340], energy_shield: [58, null] } },
  weights: [{ pages: ["Rings"], groups: ["G"], from: 500, to: 750 }],
  recipes: [{ input: "Maji Platemail", inputUnique: "Pragmatism", output: "Runemastered Maji Platemail" }],
  recipesRemoved: ["Pragmatism|Runemastered Explorer Armour"],
  names: {},
};
const mods = { A: mod("(8-12)% increased [Fire] Damage"), B: mod("b", "scepter") };
const bases = { v: { name: "Vest", properties: { evasion: { min: 187, max: 187 }, energy_shield: { min: 58, max: 58 }, ward: 1 } }, k: { name: "Known Ring" } };

describe("a patch laid over an export older than it", () => {
  it("compares game versions by number", () => {
    expect(compareVersions("1.0.0.5.3", "1.0.1")).toBeLessThan(0);
    expect(compareVersions("1.0.10", "1.0.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.1", "1.0.1.0")).toBe(0);
    expect([isBeforePatch("1.0.0.5.3", patch), isBeforePatch("1.0.1", patch), isBeforePatch("1.0.1.2", patch), isBeforePatch("unknown", patch)]).toEqual([true, false, false, false]);
  });
  it("changes the modifiers, bases and recipes it names, and leaves the source untouched", () => {
    const result = patchedMods(mods, "1.0.0", patch);
    expect(result.A.text).toBe("(12-14)% increased Fire Damage");
    expect(result.B.spawn_weights[0].tag).toBe("sceptre");
    expect(result.N.text).toBe("new");
    expect(mods.A.text).toContain("8-12");
    const items = patchedBases(bases, "1.0.0", patch);
    expect(items.v.properties).toEqual({ evasion: { min: 340, max: 340 }, ward: 1 });
    expect(Object.values(items).map((b) => b.name)).toEqual(["Vest", "Known Ring", "New Amulet"]);
    const old = { input: "Maji Platemail", inputUnique: "Pragmatism", output: "Runemastered Explorer Armour" };
    expect(patchedRecipes([old], "1.0.0", patch)).toEqual(patch.recipes);
  });
  it("does nothing once the export has the patch", () => {
    expect(patchedMods(mods, "1.0.1", patch)).toBe(mods);
    expect(patchedBases(bases, "1.0.1", patch)).toBe(bases);
    expect(patchedRecipes([], "1.0.1", patch)).toEqual([]);
  });
  it("stops when the export isn't what the patch file was written for", () => {
    expect(() => patchedMods({ ...mods, A: mod("(9-12)% increased Fire Damage") }, "1.0.0.6", patch)).toThrow("Patch 1.0.1: A");
    expect(() => patchedBases({ v: { name: "Vest", properties: {} } }, "1.0.0.6", patch)).toThrow("Vest");
  });
});

it("applies the weight GGG announced only while poe2db shows the old one", () => {
  expect(patchedWeight("Rings", mod(""), 500, patch)).toBe(750);
  expect(patchedWeight("Rings", mod(""), 760, patch)).toBeUndefined();
  expect(patchedWeight("Amulets", mod(""), 500, patch)).toBeUndefined();
});

it("keeps the weights of modifiers a rebuilt page lost", () => {
  const weights = { a: 5, b: null };
  const before = { a: 1, b: 2, c: 3, d: null };
  expect(keepMissing(weights, ["a", "b", "c", "d", "e"].map((id) => ({ id })), (m) => before[m.id])).toBe(2);
  expect(weights).toEqual({ a: 5, b: null, c: 3, d: null });
});

it("doesn't trust recipes whose bases are a few rows off", () => {
  const recipe = (input, name) => ({ input, inputUnique: "", output: `Runeforged ${name}` });
  const good = [recipe("Rusted Cuirass", "Rusted Cuirass"), recipe("Fur Plate", "Fur Plate")];
  const shifted = [recipe("Raider Plate", "Rusted Cuirass"), recipe("Maraketh Cuirass", "Fur Plate")];
  expect(trustedRecipes(good, [])).toBe(good);
  expect(trustedRecipes(shifted, good)).toBe(good);
  expect(() => trustedRecipes(shifted, undefined)).toThrow("name another base");
});
